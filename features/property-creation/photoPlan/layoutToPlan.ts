import type { FinishSpec, HousePlan, PlanItem, PlanOpening, PlanPoint, PlanRect, PlanRoom, PlanStorey, PlanWall, SurfaceTexture } from "@/features/explorer/types/housePlan";
import { subtractRects } from "@/features/explorer/utils/planLayout";
import { arcPoints, cornerArcs, fitRadii, hasCorners, NO_CORNERS, offsetRadii, spanAt } from "@/features/explorer/utils/planOutline";
import type { CornerRadii } from "@/features/explorer/types/housePlan";
import { readPhotoLayout, type LayoutRoomType, type PhotoLayout } from "./photoLayout";

/**
 * Turns the compact layout Claude reads from a photo into a full HousePlan.
 *
 * Claude only says where rooms are and how the outside looks. Everything that
 * has to be exact is worked out here: walls on the room edges, a door joining
 * every room to the rest of the house, windows on the outside walls, a stair
 * between storeys, and furniture that keeps clear of doors and the stair.
 *
 * Plan coordinates follow housePlan.ts: x left to right, z from the back (−z)
 * to the street (+z). Exterior walls sit on centrelines 0.1 m inside the footprint.
 */

const EXTERIOR = .2;
const FACADE = .24;
const PARTITION = .12;
/** Gap between a wall's centreline and anything standing against it. */
const CLEAR = .12;
/** Room edges this close are pulled onto one line, so shared walls coincide. */
const SNAP = .3;
/** The narrowest piece of a room worth keeping. */
const MIN_ROOM = .9;
const UPPER_SLAB = .22;
/** Ground beyond the house on each side, faded into the backdrop by the explorer's fog. */
const PLOT_MARGIN = 40;
/** Landscape this close to the front lifts away with the façade, so it never stands in a room camera's way. */
const CAMERA_ZONE = 7;
const STAIR_WIDTH = 1;
const EPS = .02;

type Rect = PlanRect;
type Side = "back" | "front" | "left" | "right";
type Room = { id: string; name: string; type: LayoutRoomType; rects: Rect[] };
type Line = { axis: "x" | "z"; at: number; from: number; to: number; wall: PlanWall };
type Stair = { item: PlanItem; footprint: Rect; landing: Rect; hole: Rect; roomId: string };

const SIDES: Side[] = ["back", "left", "right", "front"];
const OPPOSITE: Record<Side, Side> = { back: "front", front: "back", left: "right", right: "left" };
/** The rotation that turns an item to face into the room from a wall: see PlanItem.rotate. */
const FACING: Record<Side, number> = { back: 0, front: 180, left: 90, right: -90 };
/**
 * Living rooms and kitchens open into each other, and pieces of hall into each
 * other; every other pair gets a door, near a corner, so the rest of the wall
 * is free for furniture.
 */
const openPlan = (a: LayoutRoomType, b: LayoutRoomType) => (a === "circulation" && b === "circulation") || ((a === "living" || a === "kitchen") && (b === "living" || b === "kitchen"));
/** Which neighbour a room would rather be entered from, best first. */
const ENTERED_FROM: Record<LayoutRoomType, LayoutRoomType[]> = {
  bedroom: ["circulation", "living", "kitchen", "bedroom", "bathroom"],
  bathroom: ["circulation", "bedroom", "living", "kitchen", "bathroom"],
  kitchen: ["living", "circulation", "kitchen", "bedroom", "bathroom"],
  living: ["circulation", "kitchen", "living", "bedroom", "bathroom"],
  circulation: ["circulation", "living", "kitchen", "bedroom", "bathroom"],
};
const FLOOR_FINISH: Record<LayoutRoomType, "oak" | "stone"> = { living: "oak", bedroom: "oak", kitchen: "stone", bathroom: "stone", circulation: "stone" };
const FACADE_ROUGHNESS: Record<PhotoLayout["facade"]["material"], number> = { render: .9, brick: .88, stone: .8, timber: .7, concrete: .85, cladding: .6 };
/** The surface each wall material shows, at its real size: bricks 22.5 cm, stone blocks 60 cm, boards 15 cm. */
const FACADE_TEXTURE: Record<PhotoLayout["facade"]["material"], SurfaceTexture> = {
  render: { pattern: "render", scale: 2, strength: .28, bump: .18 },
  brick: { pattern: "brick", scale: .9, strength: .5, bump: .35 },
  stone: { pattern: "stoneCladding", scale: 2.4, strength: .38, bump: .3 },
  timber: { pattern: "boards", scale: 1.2, strength: .5, bump: .3 },
  concrete: { pattern: "concrete", scale: 3, strength: .38, bump: .18 },
  cladding: { pattern: "panels", scale: 1.2, strength: .38, bump: .22 },
};

const round = (value: number) => Math.round(value * 100) / 100;
const grid = (value: number) => Math.round(value / .05) * .05;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const width = (r: Rect) => r[2] - r[0];
const depth = (r: Rect) => r[3] - r[1];
const area = (r: Rect) => width(r) * depth(r);
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const intersects = (a: Rect, b: Rect) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > EPS && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > EPS;
const inside = (inner: Rect, outer: Rect) => inner[0] >= outer[0] - EPS && inner[1] >= outer[1] - EPS && inner[2] <= outer[2] + EPS && inner[3] <= outer[3] + EPS;
const holds = (r: Rect, [x, z]: PlanPoint) => x >= r[0] - EPS && x <= r[2] + EPS && z >= r[1] - EPS && z <= r[3] + EPS;
const largest = (rects: Rect[]) => rects.reduce((best, r) => (area(r) > area(best) ? r : best));
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "room";

/** Groups values lying within SNAP of each other onto one line; anchors (the outside walls) win. */
function snapper(values: number[], anchors: number[]) {
  const sorted = [...new Set([...values, ...anchors])].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const value of sorted) {
    const group = groups[groups.length - 1];
    if (group && value - group[0] <= SNAP) group.push(value);
    else groups.push([value]);
  }
  const lineOf = new Map<number, number>();
  for (const group of groups) {
    const anchor = anchors.find((candidate) => group.includes(candidate));
    const line = anchor ?? grid(group.reduce((sum, value) => sum + value, 0) / group.length);
    group.forEach((value) => lineOf.set(value, line));
  }
  return (value: number) => lineOf.get(value) ?? value;
}

/** The wall two rects share, if they touch along an edge. */
function shared(a: Rect, b: Rect): { axis: "x" | "z"; at: number; from: number; to: number } | null {
  if (near(a[2], b[0]) || near(a[0], b[2])) {
    const from = Math.max(a[1], b[1]), to = Math.min(a[3], b[3]);
    if (to - from > EPS) return { axis: "z", at: near(a[2], b[0]) ? a[2] : a[0], from, to };
  }
  if (near(a[3], b[1]) || near(a[1], b[3])) {
    const from = Math.max(a[0], b[0]), to = Math.min(a[2], b[2]);
    if (to - from > EPS) return { axis: "x", at: near(a[3], b[1]) ? a[3] : a[1], from, to };
  }
  return null;
}

function longestShared(a: Room, b: Room) {
  let best: ReturnType<typeof shared> = null;
  for (const ra of a.rects) for (const rb of b.rects) {
    const segment = shared(ra, rb);
    if (segment && (!best || segment.to - segment.from > best.to - best.from)) best = segment;
  }
  return best;
}

function subtractInterval(intervals: [number, number][], [cutFrom, cutTo]: [number, number]): [number, number][] {
  return intervals.flatMap(([from, to]): [number, number][] => {
    if (cutTo <= from + EPS || cutFrom >= to - EPS) return [[from, to]];
    return ([[from, cutFrom], [cutTo, to]] as [number, number][]).filter(([a, b]) => b - a > EPS);
  });
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

function readRooms(layout: PhotoLayout, inner: Rect, notes: string[]): Room[][] {
  const halfW = layout.width / 2, halfD = layout.depth / 2;
  const raw = layout.storeys.map((storey) => storey.rooms.map((room) => {
    const x1 = clamp(-halfW + room.left, inner[0], inner[2]);
    const z2 = clamp(halfD - room.fromFront, inner[1], inner[3]);
    const rect: Rect = [x1, clamp(z2 - room.depth, inner[1], inner[3]), clamp(x1 + room.width, inner[0], inner[2]), z2];
    return { room, rect };
  }));

  // Snap every storey together so walls stack from floor to floor.
  const snapX = snapper(raw.flat().flatMap(({ rect }) => [rect[0], rect[2]]), [inner[0], inner[2]]);
  const snapZ = snapper(raw.flat().flatMap(({ rect }) => [rect[1], rect[3]]), [inner[1], inner[3]]);
  const used = new Set<string>();
  const uniqueId = (name: string, storey: number) => {
    const base = `${slug(name)}-${storey}`;
    let id = base;
    for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
    used.add(id);
    return id;
  };

  return raw.map((entries, storeyIndex) => {
    const rooms: Room[] = [];
    const taken: Rect[] = [];
    for (const { room, rect } of entries) {
      const snapped: Rect = [snapX(rect[0]), snapZ(rect[1]), snapX(rect[2]), snapZ(rect[3])];
      // Earlier rooms keep their space; a later room keeps whatever is left of it.
      const pieces = subtractRects([snapped], taken).filter((piece) => width(piece) >= MIN_ROOM && depth(piece) >= MIN_ROOM);
      if (!pieces.length) {
        notes.push(`${room.name} overlapped other rooms or was too small to draw, so it was left out.`);
        continue;
      }
      taken.push(...pieces);
      rooms.push({ id: uniqueId(room.name, storeyIndex), name: room.name, type: room.type, rects: pieces });
    }

    // Space no room claims becomes hallway, so every room has somewhere to open onto.
    // A piece touching a hall Claude drew joins that hall; the rest are grouped
    // with the pieces they touch and become halls of their own.
    const touches = (piece: Rect, rects: Rect[]) => rects.some((other) => { const s = shared(piece, other); return s !== null && s.to - s.from > .3; });
    let gaps = subtractRects([inner], taken).filter((piece) => width(piece) >= MIN_ROOM && depth(piece) >= MIN_ROOM && area(piece) >= 1.2);
    // Repeat until nothing more joins: a piece can touch a hall only through another piece.
    for (let joinedAny = true; joinedAny;) {
      joinedAny = false;
      gaps = gaps.filter((gap) => {
        const hall = rooms.find((room) => room.type === "circulation" && touches(gap, room.rects));
        if (!hall) return true;
        hall.rects.push(gap);
        joinedAny = true;
        return false;
      });
    }
    const groups: Rect[][] = [];
    for (const gap of gaps) {
      const joined = groups.filter((group) => touches(gap, group));
      for (const group of joined) groups.splice(groups.indexOf(group), 1);
      groups.push([gap, ...joined.flat()]);
    }
    const names = new Set(rooms.map((room) => room.name));
    groups.forEach((rects) => {
      const base = storeyIndex === 0 ? "Hall" : "Landing";
      let name = base;
      for (let n = 2; names.has(name); n += 1) name = `${base} ${n}`;
      names.add(name);
      rooms.push({ id: uniqueId(name, storeyIndex), name, type: "circulation", rects });
    });
    return rooms;
  });
}

// ---------------------------------------------------------------------------
// Stairs
// ---------------------------------------------------------------------------

const TYPE_SCORE: Record<LayoutRoomType, number> = { circulation: 6, living: 3, kitchen: 1, bedroom: -6, bathroom: -8 };

/**
 * Finds the best spot on `lower` for a straight flight up to `upper`: against a
 * wall, with a landing at its foot, and ideally rising into a hall upstairs.
 */
function placeStair(lower: Room[], upper: Room[], rise: number, index: number, avoid: Rect[] = []): Stair | null {
  const steps = clamp(Math.round(rise / .2), 12, 20);
  const ideal = round(clamp(steps * .25, 3, 4.2));
  let best: (Stair & { score: number }) | null = null;

  for (const room of lower) for (const r of room.rects) for (const run of [ideal, 3.2, 2.8]) for (const rotate of [0, 180, 90, -90]) {
    const alongZ = rotate === 0 || rotate === 180;
    const length = alongZ ? depth(r) : width(r);
    const span = alongZ ? width(r) : depth(r);
    if (length < CLEAR + run + .8 || span < STAIR_WIDTH + CLEAR * 2) continue;
    for (const side of [-1, 1]) {
      const lo = alongZ ? r[0] : r[1], hi = alongZ ? r[2] : r[3];
      const across = side < 0 ? lo + CLEAR + STAIR_WIDTH / 2 : hi - CLEAR - STAIR_WIDTH / 2;
      // At rotate 0 a stair rises toward −z, so its top end goes against the back of the room.
      const start = alongZ ? r[1] : r[0], end = alongZ ? r[3] : r[2];
      const risesToLow = rotate === 0 || rotate === 90;
      const centre = risesToLow ? start + CLEAR + run / 2 : end - CLEAR - run / 2;
      const foot = risesToLow ? [centre + run / 2, centre + run / 2 + .8] : [centre - run / 2 - .8, centre - run / 2];
      const half = STAIR_WIDTH / 2;
      const footprint: Rect = alongZ ? [across - half, centre - run / 2, across + half, centre + run / 2] : [centre - run / 2, across - half, centre + run / 2, across + half];
      const landing: Rect = alongZ ? [across - half, foot[0], across + half, foot[1]] : [foot[0], across - half, foot[1], across + half];
      const hole: Rect = alongZ ? [footprint[0] - .05, footprint[1], footprint[2] + .05, footprint[3]] : [footprint[0], footprint[1] - .05, footprint[2], footprint[3] + .05];
      if (avoid.some((zone) => intersects(zone, hole) || intersects(zone, landing))) continue;

      const above = upper.flatMap((upperRoom) => upperRoom.rects.map((ur) => ({ type: upperRoom.type, id: upperRoom.id, cover: overlap(hole, ur) }))).filter((entry) => entry.cover > .05);
      const hall = above.filter((entry) => entry.type === "circulation").reduce((sum, entry) => sum + entry.cover, 0) / area(hole);
      const privateCover = above.filter((entry) => entry.type === "bedroom" || entry.type === "bathroom").reduce((sum, entry) => sum + entry.cover, 0) / area(hole);
      const split = new Set(above.map((entry) => entry.id)).size - 1;
      const score = TYPE_SCORE[room.type] + hall * 8 - privateCover * 6 - Math.max(0, split) * 2 + (run === ideal ? 1 : 0);
      if (best && score <= best.score) continue;

      // Looking up the flight with the wall on one side, the open side takes the rail.
      const localX: PlanPoint = [Math.cos((rotate * Math.PI) / 180), -Math.sin((rotate * Math.PI) / 180)];
      const open: PlanPoint = alongZ ? [-side, 0] : [0, -side];
      const rail = localX[0] * open[0] + localX[1] * open[1] > 0 ? "right" : "left";
      const at: PlanPoint = alongZ ? [round(across), round(centre)] : [round(centre), round(across)];
      best = { score, footprint, landing, hole, roomId: room.id, item: { id: `stair-${index}`, kind: "stair", at, rotate, width: STAIR_WIDTH, run, steps, rail } };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Walls and openings
// ---------------------------------------------------------------------------

/**
 * The outside walls on the centreline box. With rounded corners each side keeps
 * only its straight run, which is all a window or door can be cut into, and each
 * corner becomes an arc of short walls. Arc walls are lengthened a little at both
 * ends, so the joints between them close on the outside face.
 */
function exteriorWalls(inner: Rect, radii: CornerRadii): { lines: Line[]; arcs: PlanWall[] } {
  const [x1, z1, x2, z2] = inner;
  const { backLeft: bl, backRight: br, frontRight: fr, frontLeft: fl } = radii;
  const wall = (from: PlanPoint, to: PlanPoint, thickness = EXTERIOR): PlanWall => ({ from, to, thickness, finish: "facade", openings: [] });
  const lines: Line[] = [
    { axis: "x", at: z2, from: x1 + fl, to: x2 - fr, wall: { ...wall([x1 + fl, z2], [x2 - fr, z2], FACADE), cutaway: true } },
    { axis: "x", at: z1, from: x1 + bl, to: x2 - br, wall: wall([x1 + bl, z1], [x2 - br, z1]) },
    { axis: "z", at: x1, from: z1 + bl, to: z2 - fl, wall: wall([x1, z1 + bl], [x1, z2 - fl]) },
    { axis: "z", at: x2, from: z1 + br, to: z2 - fr, wall: wall([x2, z1 + br], [x2, z2 - fr]) },
  ];
  const arcs: PlanWall[] = [];
  cornerArcs(inner, radii).forEach((corner, index) => {
    if (corner.radius <= 0) return;
    // Front corners belong to the street face, and lift away with it in room views.
    const front = index >= 2;
    const points = arcPoints(corner);
    const turn = (corner.to - corner.from) / (points.length - 1);
    for (let i = 0; i < points.length - 1; i += 1) {
      const [a, b] = [points[i], points[i + 1]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
      const extend = ((front ? FACADE : EXTERIOR) / 2) * Math.tan(turn / 2) + .01;
      arcs.push({ ...wall([a[0] - ux * extend, a[1] - uz * extend], [b[0] + ux * extend, b[1] + uz * extend], front ? FACADE : EXTERIOR), cutaway: front || undefined });
    }
  });
  return { lines: lines.filter((line) => line.to - line.from > EPS), arcs };
}

/** How far in front of the façade's centreline a screen's middle stands: past the wall's face, with a gap. */
const SCREEN_OUT = FACADE / 2 + .12;
/** Arc panels are about this wide, so a screen bends smoothly round a curve. */
const SCREEN_PANEL = .55;

/**
 * A front screen as flat panels: one along the straight run, and a run of narrow
 * panels round each curved front corner it reaches, set just outside the curved
 * wall and turned to face out. `from` and `to` are its extent across the front as
 * seen from the street, which is how a photo shows a screen that wraps a corner:
 * on a curve that width covers the part of the arc in front of it.
 */
function screenPanels(from: number, to: number, inner: Rect, radii: CornerRadii, run: [number, number]) {
  const panels: { at: PlanPoint; width: number; rotate: number }[] = [];
  const a = Math.max(from, run[0]), b = Math.min(to, run[1]);
  if (b - a >= .4) panels.push({ at: [round((a + b) / 2), round(inner[3] + SCREEN_OUT)], width: round(b - a), rotate: 0 });

  // Front-right sweeps from the side (angle 0) to the front (π/2); front-left from the front to the side (π).
  cornerArcs(inner, radii).slice(2).forEach(({ centre: [cx, cz], radius }) => {
    if (radius <= 0) return;
    const r = radius + SCREEN_OUT;
    const lo = Math.max(from, cx - r), hi = Math.min(to, cx + r);
    // The left corner's arc lies left of its centre, the right corner's right of it.
    const onLeft = cx < (inner[0] + inner[2]) / 2;
    const [x0, x1] = onLeft ? [lo, Math.min(hi, cx)] : [Math.max(lo, cx), hi];
    if (x1 - x0 < .2) return;
    const start = Math.acos(clamp((x1 - cx) / r, -1, 1)), end = Math.acos(clamp((x0 - cx) / r, -1, 1));
    const pieces = Math.max(1, Math.ceil((r * (end - start)) / SCREEN_PANEL));
    const step = (end - start) / pieces;
    for (let i = 0; i < pieces; i += 1) {
      const angle = start + (i + .5) * step;
      // A screen faces +z at rotate 0 and +x at 90: facing outward along the angle is 90° less it.
      panels.push({
        at: [round(cx + r * Math.cos(angle)), round(cz + r * Math.sin(angle))],
        width: round(2 * r * Math.sin(step / 2) + .03),
        rotate: round(90 - (angle * 180) / Math.PI),
      });
    }
  });
  return panels;
}

/**
 * Strips of each room that lie outside a rounded corner's curve, for furniture
 * and stairs to keep clear of, in 0.25 m bands down each curved side.
 */
function cornerBlocks(inner: Rect, radii: CornerRadii): Rect[] {
  const blocks: Rect[] = [];
  if (!hasCorners(radii)) return blocks;
  const step = .25;
  for (let z = inner[1]; z < inner[3] - EPS; z += step) {
    const zTop = Math.min(z + step, inner[3]);
    const [loA, hiA] = spanAt("x", z, inner, radii), [loB, hiB] = spanAt("x", zTop, inner, radii);
    const lo = Math.max(loA, loB), hi = Math.min(hiA, hiB);
    if (lo > inner[0] + EPS) blocks.push([inner[0] - .5, z, lo + CLEAR, zTop]);
    if (hi < inner[2] - EPS) blocks.push([hi - CLEAR, z, inner[2] + .5, zTop]);
  }
  return blocks;
}

/** Partitions along every room edge that is not an outside wall, merged where rooms share them. */
function partitionLines(rooms: Room[], inner: Rect, radii: CornerRadii = NO_CORNERS): Line[] {
  const runs = new Map<string, { axis: "x" | "z"; at: number; intervals: [number, number][] }>();
  for (const room of rooms) for (const r of room.rects) {
    const edges = [
      { axis: "x" as const, at: r[1], from: r[0], to: r[2] }, { axis: "x" as const, at: r[3], from: r[0], to: r[2] },
      { axis: "z" as const, at: r[0], from: r[1], to: r[3] }, { axis: "z" as const, at: r[2], from: r[1], to: r[3] },
    ];
    for (const edge of edges) {
      const outside = edge.axis === "x" ? near(edge.at, inner[1]) || near(edge.at, inner[3]) : near(edge.at, inner[0]) || near(edge.at, inner[2]);
      if (outside) continue;
      // No wall between two pieces of the same room.
      let intervals: [number, number][] = [[edge.from, edge.to]];
      for (const other of room.rects) {
        if (other === r) continue;
        const s = shared(r, other);
        if (s && s.axis === edge.axis && near(s.at, edge.at)) intervals = subtractInterval(intervals, [s.from, s.to]);
      }
      const key = `${edge.axis}:${round(edge.at)}`;
      const entry = runs.get(key) ?? { axis: edge.axis, at: edge.at, intervals: [] };
      entry.intervals.push(...intervals);
      runs.set(key, entry);
    }
  }

  const lines: Line[] = [];
  for (const { axis, at, intervals } of runs.values()) {
    const sorted = intervals.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const interval of sorted) {
      const last = merged[merged.length - 1];
      if (last && interval[0] <= last[1] + EPS) last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    for (const [mergedFrom, mergedTo] of merged) {
      // A partition that runs into a curved corner stops at the curve.
      const [lo, hi] = spanAt(axis, at, inner, radii);
      const from = Math.max(mergedFrom, lo), to = Math.min(mergedTo, hi);
      if (to - from < .3) continue;
      const wall: PlanWall = axis === "x" ? { from: [round(from), round(at)], to: [round(to), round(at)], thickness: PARTITION, openings: [] } : { from: [round(at), round(from)], to: [round(at), round(to)], thickness: PARTITION, openings: [] };
      lines.push({ axis, at, from, to, wall });
    }
  }
  return lines;
}

/**
 * Cuts an opening centred at `centre` into whichever wall runs there, unless it
 * would come within `gap` of one already cut. A thin gap is a mullion, as between
 * a door and its glazed sidelights.
 */
function cut(lines: Line[], axis: "x" | "z", at: number, centre: number, opening: Omit<PlanOpening, "at">, gap = .15) {
  const line = lines.find((candidate) => candidate.axis === axis && near(candidate.at, at) && centre - opening.width / 2 >= candidate.from + .1 - EPS && centre + opening.width / 2 <= candidate.to - .1 + EPS);
  if (!line) return false;
  const along = centre - line.from;
  const openings = (line.wall.openings ??= []);
  if (openings.some((other) => Math.abs(other.at - along) < (other.width + opening.width) / 2 + gap)) return false;
  openings.push({ ...opening, width: round(opening.width), at: round(along) });
  return true;
}

function windowFor(type: LayoutRoomType, glazing: PhotoLayout["glazing"], length: number, height: number) {
  const headMax = height - .25;
  let spec: { width: number; sill: number; head: number };
  if (type === "bathroom") spec = { width: Math.min(.9, length - .5), sill: 1.45, head: Math.min(2.05, headMax) };
  else if (type === "circulation") {
    if (length < 1.6) return null;
    spec = { width: Math.min(1, length - .6), sill: 1, head: Math.min(2.1, headMax) };
  } else if (glazing === "large") spec = { width: clamp(length * .72, 1.2, 4.2), sill: type === "bedroom" ? .5 : .1, head: Math.min(2.5, headMax) };
  else if (glazing === "small") spec = { width: clamp(length * .35, .8, 1.4), sill: 1, head: Math.min(2.1, headMax) };
  else spec = { width: clamp(length * .5, .9, 2.2), sill: .9, head: Math.min(2.15, headMax) };
  spec.width = Math.min(spec.width, length - .5);
  return spec.width >= .6 && spec.head - spec.sill >= .4 ? spec : null;
}

// ---------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------

/**
 * One side of a room's main rect, in coordinates along it from its middle.
 * `walls` are the stretches an actual wall runs along: where the main rect meets
 * another rect of the same room there is none, and nothing can stand against it.
 */
type Edge = { length: number; reach: number; walls: [number, number][]; openings: { from: number; to: number; window: boolean }[] };

/** Each side of a room's main rect: its length, how far the room reaches from it, its walls and what is cut into them. */
function roomEdges(r: Rect, lines: Line[]): Record<Side, Edge> {
  const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  const edge = (axis: "x" | "z", at: number, from: number, to: number, mid: number, reach: number): Edge => ({
    length: to - from,
    reach,
    walls: lines.filter((line) => line.axis === axis && near(line.at, at)).map((line): [number, number] => [Math.max(line.from, from) - mid, Math.min(line.to, to) - mid]).filter(([a, b]) => b - a > EPS),
    openings: lines.filter((line) => line.axis === axis && near(line.at, at)).flatMap((line) => (line.wall.openings ?? []).map((opening) => ({
      from: line.from + opening.at - opening.width / 2 - mid,
      to: line.from + opening.at + opening.width / 2 - mid,
      window: opening.kind === "window",
    }))).filter((opening) => opening.to > from - mid && opening.from < to - mid),
  });
  return {
    back: edge("x", r[1], r[0], r[2], cx, depth(r)),
    front: edge("x", r[3], r[0], r[2], cx, depth(r)),
    left: edge("z", r[0], r[1], r[3], cz, width(r)),
    right: edge("z", r[2], r[1], r[3], cz, width(r)),
  };
}

function furnish(room: Room, lines: Line[], blocked: Rect[]): PlanItem[] {
  const r = largest(room.rects);
  const edges = roomEdges(r, lines);
  const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  const items: PlanItem[] = [];
  const placed: Rect[] = [];

  /** Where a point `along` the wall and `out` from it lands, and the box an item of size w × d there covers. */
  const spot = (side: Side, along: number, out: number, w: number, d: number) => {
    const at: PlanPoint = side === "back" ? [cx + along, r[1] + out] : side === "front" ? [cx + along, r[3] - out] : side === "left" ? [r[0] + out, cz + along] : [r[2] - out, cz + along];
    const box: Rect = side === "back" || side === "front" ? [at[0] - w / 2, at[1] - d / 2, at[0] + w / 2, at[1] + d / 2] : [at[0] - d / 2, at[1] - w / 2, at[0] + d / 2, at[1] + w / 2];
    return { at: [round(at[0]), round(at[1])] as PlanPoint, box };
  };
  /**
   * Stands an item against a wall, facing into the room, if it clears doors, the
   * stair and what is already placed. `shift` moves the clearance box off the
   * item's own centre, for things like an island whose stools reach out one side.
   */
  const put = (side: Side, along: number, out: number, size: [number, number], item: PlanItem, options: { tall?: boolean; rotate?: number; solid?: boolean; shift?: number } = {}) => {
    const [w, d] = size;
    const shift = options.shift ?? 0;
    const reachesWall = out + shift - d / 2 < CLEAR + .1;
    if (reachesWall && !edges[side].walls.some(([a, b]) => a <= along - w / 2 + .05 && b >= along + w / 2 - .05)) return false;
    if (reachesWall && edges[side].openings.some((o) => (!o.window || options.tall) && o.from < along + w / 2 + .1 && o.to > along - w / 2 - .1)) return false;
    const { at } = spot(side, along, out, w, d);
    const { box } = spot(side, along, out + shift, w, d);
    if (!inside(box, [r[0] + .05, r[1] + .05, r[2] - .05, r[3] - .05])) return false;
    if (options.solid !== false && [...blocked, ...placed].some((other) => intersects(other, box))) return false;
    items.push({ ...item, at, rotate: options.rotate ?? FACING[side] } as PlanItem);
    if (options.solid !== false) placed.push(box);
    return true;
  };
  // Walls without a door or a gap first, and among those, walls without windows.
  const byPreference = (tall: boolean) => [...SIDES].sort((a, b) => {
    const cost = (side: Side) => (edges[side].openings.some((o) => !o.window) ? 2 : 0) + (tall && edges[side].openings.some((o) => o.window) ? 1 : 0);
    return cost(a) - cost(b);
  });

  /** The centre of a wall, then each end, for an item `w` wide: where the main piece of a room may go. */
  const alongs = (side: Side, w: number) => {
    const end = Math.max(0, edges[side].length / 2 - w / 2 - CLEAR);
    return end > .05 ? [0, -end, end] : [0];
  };

  if (room.type === "bedroom") {
    for (const side of byPreference(false)) {
      const edge = edges[side];
      const bed = edge.length >= 3 ? 1.8 : edge.length >= 2.5 ? 1.5 : edge.length >= 2 ? 1.2 : 0;
      if (!bed || edge.reach < 2.05 + CLEAR + .7) continue;
      // Bedsides need room either side, so the bed tries the middle of the wall first.
      const along = alongs(side, bed + .1).find((candidate) => put(side, candidate, CLEAR + 1.025, [bed + .1, 2.05], { kind: "bed", width: bed, at: [0, 0] }));
      if (along === undefined) continue;
      if (edge.length >= bed + 1.2) for (const s of [-1, 1]) put(side, along + s * (bed / 2 + .32), CLEAR + .2, [.44, .4], { kind: "bedside", at: [0, 0] });
      const opposite = edges[OPPOSITE[side]];
      const wardrobe = round(Math.min(2, opposite.length - .8));
      if (wardrobe >= 1 && edge.reach >= CLEAR * 2 + 2.05 + .8 + .6) {
        for (const along of [0, -(opposite.length / 2 - wardrobe / 2 - CLEAR), opposite.length / 2 - wardrobe / 2 - CLEAR]) {
          if (put(OPPOSITE[side], along, CLEAR + .3, [wardrobe, .6], { kind: "wardrobe", width: wardrobe, at: [0, 0] }, { tall: true })) break;
        }
      }
      break;
    }
  }

  if (room.type === "living") {
    /** A sofa `sofaOut` from a wall, facing what stands `facing` out from it, with a rug and a low table between. */
    const sofaGroup = (side: Side, along: number, sofaOut: number, facing: number) => {
      const edge = edges[side];
      const sofa = round(Math.min(2.6, edge.length - 1));
      if (sofaOut - facing < 1.5 || sofa < 1.6) return false;
      if (!put(side, along, sofaOut, [sofa, .9], { kind: "sofa", width: sofa, at: [0, 0] }, { rotate: FACING[side] + 180 })) return false;
      const rugOut = (facing + sofaOut) / 2 + .15;
      const rug: [number, number] = [round(Math.min(sofa + .6, edge.length - .8)), round(Math.min(sofaOut - facing - .3, 2.4))];
      if (rug[1] >= .8) put(side, along, rugOut, rug, { kind: "rug", size: rug, at: [0, 0] }, { solid: false });
      put(side, along, rugOut, [1.1, .6], { kind: "table", size: [1.1, .6], height: .38, at: [0, 0] });
      for (const s of [1, -1]) if (put(side, along + s * (sofa / 2 + .35), sofaOut, [.4, .4], { kind: "lamp", at: [0, 0] })) break;
      return true;
    };
    let furnished = false;
    for (const side of byPreference(true)) {
      const edge = edges[side];
      if (edge.length < 2.4 || edge.reach < 3) continue;
      const media = round(Math.min(2.4, edge.length - .8));
      const along = alongs(side, media).find((candidate) => put(side, candidate, CLEAR + .2, [media, .4], { kind: "mediaWall", width: media, at: [0, 0] }, { tall: true }));
      if (along === undefined) continue;
      sofaGroup(side, along, Math.min(edge.reach - CLEAR - .5, CLEAR + .4 + 3), CLEAR + .4);
      furnished = true;
      break;
    }
    // No solid wall for a screen, as in a room glazed on every side: the sofa faces the biggest window instead.
    if (!furnished) {
      const glazed = [...SIDES].filter((side) => edges[side].openings.some((o) => o.window)).sort((a, b) => {
        const glass = (side: Side) => edges[side].openings.filter((o) => o.window).reduce((sum, o) => sum + (o.to - o.from), 0);
        return glass(b) - glass(a);
      });
      for (const side of glazed) if (sofaGroup(side, 0, Math.min(edges[side].reach - CLEAR - .5, CLEAR + 2.8), CLEAR + .3)) break;
    }
  }

  if (room.type === "kitchen") {
    let kitchenSide: Side | null = null;
    for (const side of byPreference(true)) {
      const edge = edges[side];
      if (edge.length < 1.8 || edge.reach < 1.9) continue;
      // Longest run that fits between the doors and windows on this wall.
      let run = 0;
      for (const candidate of new Set([4.2, 3.4, 2.6, 1.8].map((w) => round(Math.min(w, edge.length - .3))))) {
        if (candidate < 1.6) continue;
        if (alongs(side, candidate).some((along) => put(side, along, CLEAR + .31, [candidate, .62], { kind: "kitchenRun", width: candidate, at: [0, 0] }, { tall: true }))) { run = candidate; break; }
      }
      if (!run) continue;
      kitchenSide = side;
      break;
    }
    // No clear wall: the run goes under a window, without wall cabinets, and the
    // window's sill rises to clear the worktop, the way kitchens are usually built.
    if (!kitchenSide) for (const side of byPreference(false)) {
      const edge = edges[side];
      if (edge.length < 1.8 || edge.reach < 1.9) continue;
      const candidate = round(Math.min(3.4, edge.length - .3));
      const along = alongs(side, candidate).find((option) => put(side, option, CLEAR + .31, [candidate, .62], { kind: "kitchenRun", width: candidate, upper: false, at: [0, 0] }));
      if (along === undefined) continue;
      const [axis, at, mid] = side === "back" ? ["x", r[1], cx] as const : side === "front" ? ["x", r[3], cx] as const : side === "left" ? ["z", r[0], cz] as const : ["z", r[2], cz] as const;
      for (const line of lines) {
        if (line.axis !== axis || !near(line.at, at)) continue;
        for (const opening of line.wall.openings ?? []) {
          const centre = line.from + opening.at - mid;
          if (opening.kind === "window" && Math.abs(centre - along) < (opening.width + candidate) / 2) opening.sill = Math.max(opening.sill ?? .9, 1.05);
        }
      }
      kitchenSide = side;
      break;
    }
    if (kitchenSide) {
      const side = kitchenSide;
      const edge = edges[side];
      const islandOut = CLEAR + .62 + 1.05 + .5;
      const island = round(Math.min(2.4, edge.length - 1.8));
      const placedIsland = edge.reach >= islandOut + .5 + .52 + .8 && island >= 1.2
        && put(side, 0, islandOut, [island, 1.52], { kind: "island", size: [island, 1], sink: true, stools: island >= 2 ? 3 : 2, at: [0, 0] }, { shift: .26 });
      // Pendants hang in a row along x, so only over an island that runs along x.
      if (placedIsland && (side === "back" || side === "front")) {
        const { at } = spot(side, 0, islandOut, 0, 0);
        items.push({ kind: "pendants", at, count: island >= 2 ? 3 : 2, spacing: .6 });
      }
      if (!placedIsland && edge.reach >= CLEAR + .62 + 1 + 2) {
        const table = round(Math.min(1.8, edge.length - 1.4));
        const out = edge.reach - CLEAR - .95;
        if (table >= 1.1) put(side, 0, out, [table + .2, 1.9], { kind: "dining", size: [table, .9], chairs: table >= 1.6 ? 6 : 4, at: [0, 0] });
      }
    }
  }

  if (room.type === "bathroom") {
    for (const side of byPreference(false)) {
      const edge = edges[side];
      const vanity = round(Math.min(1.2, edge.length - 1));
      if (vanity < .6 || edge.reach < 1.5) continue;
      let placedVanity = false;
      for (const sign of [-1, 1]) {
        const along = sign * (edge.length / 2 - CLEAR - vanity / 2 - .05);
        if (!put(side, along, CLEAR + .24, [vanity, .48], { kind: "vanity", width: vanity, at: [0, 0] })) continue;
        put(side, along - sign * (vanity / 2 + .45), CLEAR + .34, [.45, .7], { kind: "toilet", at: [0, 0] });
        placedVanity = true;
        break;
      }
      if (!placedVanity) continue;
      const opposite = edges[OPPOSITE[side]];
      const tub = round(Math.min(1.7, opposite.length - .3));
      if (tub >= 1.4 && edge.reach >= CLEAR * 2 + .48 + .8 + .8) put(OPPOSITE[side], 0, CLEAR + .4, [tub, .8], { kind: "tub", length: tub, at: [0, 0] });
      break;
    }
  }

  return items;
}

// ---------------------------------------------------------------------------
// The ground around the house
// ---------------------------------------------------------------------------

const GROUND_FINISH = { lawn: "lawn", gravel: "gravel", paving: "stone" } as const;

/**
 * The plot, the driveway, the steps up to the door, columns holding the roof's
 * front edge, and the plants the photo shows. Flat ground sits just below y = 0;
 * anything near the front that could block a room camera lifts away with the façade.
 */
function siteItems(layout: PhotoLayout, house: { halfW: number; halfD: number; doorX: number; doorWidth: number; radii: CornerRadii; footprint: Rect; roofTop: number }): PlanItem[] {
  const { halfW, halfD, doorX, doorWidth, radii, footprint, roofTop } = house;
  const items: PlanItem[] = [];
  const plotW = halfW * 2 + PLOT_MARGIN * 2, plotD = halfD * 2 + PLOT_MARGIN * 2;
  items.push({ id: "plot", kind: "box", at: [0, 0], size: [round(plotW), .04, round(plotD)], finish: GROUND_FINISH[layout.site.ground], elevation: -.045 });

  // The driveway runs from the house to the edge of the plot; without one, a path leads to the door.
  const drive = layout.site.drivewayWidth >= .8
    ? { x: clamp(-halfW + layout.site.drivewayCentre, -halfW - PLOT_MARGIN / 2, halfW + PLOT_MARGIN / 2), width: layout.site.drivewayWidth, finish: GROUND_FINISH[layout.site.drivewaySurface] }
    : { x: doorX, width: Math.max(1.2, doorWidth + .4), finish: "stone" as const };
  const driveLength = PLOT_MARGIN - .5;
  items.push({ id: "driveway", kind: "box", at: [round(drive.x), round(halfD + driveLength / 2)], size: [round(drive.width), .04, round(driveLength)], finish: drive.finish, elevation: -.035 });
  if (Math.abs(drive.x - doorX) > drive.width / 2) {
    items.push({ kind: "box", at: [round(doorX), round(halfD + 1.4)], size: [round(doorWidth + .4), .04, 2.8], finish: "stone", elevation: -.03 });
  }

  // Steps up to the plinth, as many as the photo's floor height needs.
  const steps = Math.max(1, Math.ceil(layout.groundRaise / .18));
  const rise = layout.groundRaise / steps;
  for (let step = 0; step < steps; step += 1) {
    const height = rise * (steps - step);
    items.push({ kind: "box", at: [round(doorX), round(halfD + .15 + step * .32)], size: [round(doorWidth + .8), round(height), .32], finish: "stone", cutaway: true });
  }

  // Columns stand under the front edge of the roof.
  const overhang = layout.roof.shape === "flat" ? clamp(layout.roof.overhang, 0, 1.8) : clamp(layout.roof.overhang, .2, 1);
  for (const left of layout.columns) {
    const x = clamp(-halfW + left, -halfW + .2, halfW - .2);
    // Under the roof's front edge, which follows the curve where a corner is rounded.
    const front = spanAt("z", x, footprint, radii)[1];
    items.push({ kind: "cylinder", at: [round(x), round(front + Math.max(overhang - .25, .35))], radius: .14, height: round(roofTop), finish: "facade", cutaway: true });
  }

  for (const plant of layout.site.plants) {
    const at: PlanPoint = [round(-halfW + plant.left), round(halfD + plant.out)];
    // Nothing grows inside the house.
    if (at[0] > -halfW - .4 && at[0] < halfW + .4 && at[1] < halfD + .4 && at[1] > -halfD - .4) continue;
    const cutaway = plant.out > -1 && plant.out < CAMERA_ZONE;
    if (plant.kind === "palm") items.push({ kind: "palm", at, height: round(clamp(plant.height, 3, 16)), cutaway });
    else if (plant.kind === "tree") items.push({ kind: "tree", form: "round", at, height: round(clamp(plant.height, 2, 10)), canopy: round(clamp(plant.height * .3, .6, 3)), cutaway });
    else items.push({ kind: "shrub", at, radius: round(clamp(plant.height * .45, .3, 1.2)), height: round(clamp(plant.height, .4, 2)), cutaway });
  }
  return items;
}

// ---------------------------------------------------------------------------
// The whole house
// ---------------------------------------------------------------------------

export type PhotoPlanResult = { plan: HousePlan; notes: string[] };

/**
 * From layout JSON, however it was written (by Claude through the API, or by
 * hand for testing), to the house and the notes the studio shows. The route
 * and the studio's layout-file path both go through here, so they build alike.
 */
export function photoPlanFrom(raw: unknown, requested: { bedrooms?: number; floors?: number } = {}) {
  const layout = readPhotoLayout(raw);
  const { plan, notes } = layoutToPlan(layout, requested);
  return { plan, observations: layout.observations, notes: [...layout.notes, ...notes] };
}

export function layoutToPlan(layout: PhotoLayout, requested: { bedrooms?: number; floors?: number } = {}): PhotoPlanResult {
  const notes: string[] = [];
  const halfW = grid(layout.width) / 2, halfD = grid(layout.depth) / 2;
  const footprint: Rect = [-halfW, -halfD, halfW, halfD];
  const inner: Rect = [-halfW + EXTERIOR / 2, -halfD + EXTERIOR / 2, halfW - EXTERIOR / 2, halfD - EXTERIOR / 2];

  const roomsByStorey = readRooms(layout, inner, notes);
  // Rounded corners: radii on the footprint's outer face, and on the walls' centrelines 0.1 m inside it.
  const radii = fitRadii(footprint, { frontLeft: layout.corners.frontLeft, frontRight: layout.corners.frontRight, backLeft: layout.corners.backLeft, backRight: layout.corners.backRight });
  const wallRadii = offsetRadii(radii, -EXTERIOR / 2);
  const curved = cornerBlocks(inner, wallRadii);
  const levels: number[] = [];
  layout.storeys.forEach((storey, index) => levels.push(index === 0 ? layout.groundRaise : levels[index - 1] + layout.storeys[index - 1].height + UPPER_SLAB));

  // Stairs first: they decide what furniture must keep clear of, on both storeys they join.
  const blocked: Rect[][] = layout.storeys.map(() => []);
  const stairItems: PlanItem[][] = layout.storeys.map(() => []);
  const arrivals: (PlanPoint | null)[] = layout.storeys.map(() => null);
  for (let index = 0; index < layout.storeys.length - 1; index += 1) {
    const stair = placeStair(roomsByStorey[index], roomsByStorey[index + 1], levels[index + 1] - levels[index], index, curved);
    if (!stair) {
      notes.push(`No room on the ${layout.storeys[index].name.toLowerCase()} is long enough for a stair. Add one in the structure editor.`);
      continue;
    }
    stairItems[index].push(stair.item);
    blocked[index].push(stair.footprint, stair.landing);
    blocked[index + 1].push([stair.hole[0] - .1, stair.hole[1] - .1, stair.hole[2] + .1, stair.hole[3] + .1]);
    arrivals[index + 1] = [(stair.hole[0] + stair.hole[2]) / 2, (stair.hole[1] + stair.hole[3]) / 2];
    const startsIn = roomsByStorey[index].find((room) => room.id === stair.roomId);
    const landsIn = roomsByStorey[index + 1].find((room) => room.rects.some((r) => overlap(r, stair.hole) > area(stair.hole) / 2));
    if (startsIn && (startsIn.type === "bedroom" || startsIn.type === "bathroom")) notes.push(`The stair up from the ${layout.storeys[index].name.toLowerCase()} starts in ${startsIn.name}, the only room long enough for it. Check where the stair really is.`);
    else if (landsIn && landsIn.type !== "circulation") notes.push(`The stair rises into ${landsIn.name}. Check where the stair really is.`);
  }

  const doorWidth = layout.frontDoorWidth;
  // The door goes in the front's straight run, between any curved corners.
  const frontRun: [number, number] = [inner[0] + wallRadii.frontLeft, inner[2] - wallRadii.frontRight];
  const doorX = clamp(-halfW + layout.frontDoorOffset, frontRun[0] + doorWidth / 2 + .3, frontRun[1] - doorWidth / 2 - .3);

  const storeys: PlanStorey[] = layout.storeys.map((source, index) => {
    const rooms = roomsByStorey[index];
    const outside = exteriorWalls(inner, wallRadii);
    const lines = [...outside.lines, ...partitionLines(rooms, inner, wallRadii)];
    const roomBlocked = new Map<string, Rect[]>(rooms.map((room) => [room.id, [...blocked[index], ...curved]]));

    // The front door, then a window in every outside wall a room has.
    if (index === 0) cut(lines, "x", inner[3], doorX, { kind: "door", width: doorWidth, height: Math.min(layout.frontDoorWidth > 1.4 ? 2.6 : 2.3, source.height - .2) });

    // The front as the photo shows it: its openings where they are, instead of windows worked out from the rooms.
    const photoOpenings = layout.frontOpenings.filter((opening) => opening.storey === index);
    const storeyItems: PlanItem[] = [];
    for (const opening of photoOpenings) {
      const sill = clamp(opening.sill, 0, source.height - .6);
      const head = clamp(opening.head, sill + .4, source.height - .1);
      // Measurements from a photo are approximate: an opening that runs into one
      // already cut (the door, usually) keeps the longest stretch that is free.
      const facadeLine = lines.find((line) => line.axis === "x" && near(line.at, inner[3]));
      const taken = (facadeLine?.wall.openings ?? []).map((other): [number, number] => [facadeLine!.from + other.at - other.width / 2 - .06, facadeLine!.from + other.at + other.width / 2 + .06]);
      // Only the part on the straight run, if enough of it is there.
      const wanted: [number, number] = [Math.max(-halfW + opening.left, frontRun[0] + .15), Math.min(-halfW + opening.left + opening.width, frontRun[1] - .15)];
      if (wanted[1] - wanted[0] < .3) continue;
      const [from, to] = taken.reduce((spans, span) => subtractInterval(spans, span), [wanted]).reduce((best, span) => (span[1] - span[0] > best[1] - best[0] ? span : best), [0, 0] as [number, number]);
      if (to - from < .3 || !cut(lines, "x", inner[3], (from + to) / 2, { kind: "window", width: to - from, sill: round(sill), height: round(head) }, .04)) {
        notes.push(`A window on the front of the ${source.name.toLowerCase()} overlapped another opening and was left out.`);
        continue;
      }
      // Open shutters stand flat against the façade either side of the window.
      if (opening.shutters) for (const side of [-1, 1]) {
        const leaf = (to - from) / 2;
        storeyItems.push({ kind: "box", at: [round(side < 0 ? from - leaf / 2 - .03 : to + leaf / 2 + .03), round(inner[3] + FACADE / 2 + .03)], size: [round(leaf), round(head - sill), .04], finish: "accent", elevation: round(sill), cutaway: true });
      }
    }
    for (const screen of layout.screens.filter((entry) => entry.storey === index)) {
      const height = clamp(screen.height, .4, source.height + (index === layout.storeys.length - 1 ? 0 : UPPER_SLAB));
      const elevation = round(clamp(screen.bottom, 0, source.height - .4));
      const panels = screenPanels(-halfW + screen.left, -halfW + screen.left + screen.width, inner, wallRadii, frontRun);
      if (!panels.length) {
        notes.push(`A ${screen.pattern === "breeze" ? "breeze-block" : "fin"} screen on the front was too narrow to draw.`);
        continue;
      }
      for (const panel of panels) storeyItems.push({ kind: "screen", at: panel.at, rotate: panel.rotate || undefined, width: panel.width, height: round(height), pattern: screen.pattern, elevation, cutaway: true });
    }

    for (const room of rooms) for (const r of room.rects) {
      const sides: { axis: "x" | "z"; at: number; from: number; to: number }[] = [];
      if (near(r[3], inner[3])) sides.push({ axis: "x", at: inner[3], from: r[0], to: r[2] });
      if (near(r[1], inner[1])) sides.push({ axis: "x", at: inner[1], from: r[0], to: r[2] });
      if (near(r[0], inner[0])) sides.push({ axis: "z", at: inner[0], from: r[1], to: r[3] });
      if (near(r[2], inner[2])) sides.push({ axis: "z", at: inner[2], from: r[1], to: r[3] });
      for (const side of sides) {
        // Only the straight run of an outside wall takes windows.
        const run = lines.find((line) => line.axis === side.axis && near(line.at, side.at));
        if (!run) continue;
        side.from = Math.max(side.from, run.from + .15);
        side.to = Math.min(side.to, run.to - .15);
        if (side.to - side.from < .6) continue;
        if (photoOpenings.length && side.axis === "x" && near(side.at, inner[3])) continue;
        let spans: [number, number][] = [[side.from, side.to]];
        if (index === 0 && side.axis === "x" && near(side.at, inner[3])) spans = subtractInterval(spans, [doorX - doorWidth / 2 - .35, doorX + doorWidth / 2 + .35]);
        for (const [from, to] of spans) {
          const length = to - from;
          const spec = windowFor(room.type, layout.glazing, length, source.height);
          if (!spec) continue;
          const pair = length >= 5.2 && layout.glazing !== "large";
          const windowWidth = pair ? Math.min(spec.width, length / 2 - .7) : spec.width;
          const centres = pair ? [from + length / 4, from + (3 * length) / 4] : [(from + to) / 2];
          for (const centre of centres) cut(lines, side.axis, side.at, centre, { kind: "window", width: windowWidth, sill: spec.sill, height: spec.head });
        }
      }
    }

    // Doors: grow outward from where you arrive, each room joining through the neighbour it would rather be entered from.
    const entry = index === 0
      ? rooms.find((room) => room.rects.some((r) => holds(r, [doorX, inner[3] - .3])))
      : rooms.find((room) => arrivals[index] && room.rects.some((r) => holds(r, arrivals[index]!)));
    const root = entry ?? rooms.find((room) => room.type === "circulation") ?? rooms[0];
    const reached = new Set<string>(root ? [root.id] : []);
    for (;;) {
      let best: { from: Room; to: Room; segment: NonNullable<ReturnType<typeof shared>>; score: number } | null = null;
      for (const from of rooms) {
        if (!reached.has(from.id)) continue;
        for (const to of rooms) {
          if (reached.has(to.id)) continue;
          const segment = longestShared(from, to);
          if (!segment || segment.to - segment.from < .95) continue;
          const score = (5 - ENTERED_FROM[to.type].indexOf(from.type)) * 10 + Math.min(segment.to - segment.from, 3);
          if (!best || score > best.score) best = { from, to, segment, score };
        }
      }
      if (!best) break;
      const { from, to, segment } = best;
      reached.add(to.id);
      const length = segment.to - segment.from;
      const open = openPlan(from.type, to.type) && length >= 1.4;
      const doorWidth = open ? Math.min(length - .4, 2.6) : to.type === "bathroom" || from.type === "bathroom" ? .75 : .85;
      const mid = (segment.from + segment.to) / 2;
      const centres = open ? [mid] : [segment.from + .25 + doorWidth / 2, segment.to - .25 - doorWidth / 2, mid];
      // A door opens into the room it leads to. On a wall drawn along +x "left" is −z; along +z it is +x.
      const toRect = to.rects.find((r) => (segment.axis === "x" ? near(r[3], segment.at) || near(r[1], segment.at) : near(r[0], segment.at) || near(r[2], segment.at))) ?? to.rects[0];
      const toLowSide = segment.axis === "x" ? near(toRect[3], segment.at) : near(toRect[2], segment.at);
      const opensTo = segment.axis === "x" ? (toLowSide ? "left" : "right") : (toLowSide ? "right" : "left");
      const centre = centres.find((candidate) => candidate - doorWidth / 2 >= segment.from + .1 && candidate + doorWidth / 2 <= segment.to - .1
        && cut(lines, segment.axis, segment.at, candidate, open ? { kind: "gap", width: doorWidth } : { kind: "door", width: doorWidth, opensTo }));
      if (centre === undefined) {
        notes.push(`No door could be fitted between ${from.name} and ${to.name}.`);
        continue;
      }
      // Keep furniture out of the doorway and the swing of the leaf, on both sides.
      const swing = (open ? .8 : doorWidth + .1);
      const zone = (lowSide: boolean, reach: number): Rect => segment.axis === "x"
        ? [centre - doorWidth / 2 - .05, lowSide ? segment.at - reach : segment.at, centre + doorWidth / 2 + .05, lowSide ? segment.at : segment.at + reach]
        : [lowSide ? segment.at - reach : segment.at, centre - doorWidth / 2 - .05, lowSide ? segment.at : segment.at + reach, centre + doorWidth / 2 + .05];
      roomBlocked.get(to.id)?.push(zone(toLowSide, swing));
      roomBlocked.get(from.id)?.push(zone(!toLowSide, .7));
    }
    for (const room of rooms) if (!reached.has(room.id)) notes.push(`${room.name} shares no wall long enough for a door with the rest of the ${source.name.toLowerCase()}. Add one in the structure editor.`);
    if (index === 0) {
      const frontRoom = entry;
      roomBlocked.get(frontRoom?.id ?? "")?.push([doorX - doorWidth / 2 - .1, inner[3] - 1.1, doorX + doorWidth / 2 + .1, inner[3]]);
    }

    const items = [...stairItems[index], ...storeyItems, ...rooms.flatMap((room) => furnish(room, lines, roomBlocked.get(room.id) ?? []))];
    const planRooms: PlanRoom[] = rooms.map((room) => ({ id: room.id, name: room.name, type: room.type, rects: room.rects.map((r) => r.map(round) as Rect), floor: FLOOR_FINISH[room.type] }));
    return {
      id: index === 0 ? "ground-floor" : `floor-${index + 1}`,
      name: source.name,
      level: round(levels[index]),
      height: source.height,
      // The ground slab is the plinth the house stands on, so it fills down to the ground.
      slab: index === 0 ? round(layout.groundRaise) : UPPER_SLAB,
      rooms: planRooms,
      walls: [...lines.map((line) => line.wall.openings?.length ? line.wall : { ...line.wall, openings: undefined }), ...outside.arcs],
      items,
    };
  });

  const finishes: Partial<Record<"facade" | "roofing" | "frame" | "accent" | "screen", FinishSpec>> = {
    facade: { color: layout.facade.color, roughness: FACADE_ROUGHNESS[layout.facade.material], texture: FACADE_TEXTURE[layout.facade.material] },
    roofing: { color: layout.roof.color, roughness: .72 },
    frame: { color: layout.frameColor, roughness: .55 },
    accent: { color: layout.accentColor, roughness: .6 },
    // Fin screens are timber and show grain; breeze blocks are cast and show a cement grain.
    screen: { color: layout.screenColor, roughness: .88, texture: layout.screens.some((screen) => screen.pattern === "fins") ? { pattern: "grain", scale: 1, strength: .45, bump: .12 } : { pattern: "concrete", scale: 1, strength: .3, bump: .1 } },
  };
  const pitched = layout.roof.shape !== "flat";
  if (layout.roof.shape === "hip") notes.push("The photo shows a hipped roof. It is drawn as a gable, the closest roof the model can build.");
  if (pitched && hasCorners(radii)) notes.push("Rounded corners are drawn in the walls and floors; the pitched roof above them stays square.");

  const bedrooms = storeys.flatMap((storey) => storey.rooms).filter((room) => room.type === "bedroom").length;
  if (requested.bedrooms && bedrooms !== requested.bedrooms) notes.push(`The listing says ${requested.bedrooms} bedrooms; the layout has ${bedrooms}.`);
  if (requested.floors && storeys.length !== requested.floors) notes.push(`The listing says ${requested.floors} floors; the photo shows ${storeys.length}.`);

  const plan: HousePlan = {
    footprint,
    storeys,
    roof: {
      thickness: round(layout.roof.edge),
      overhang: round(pitched ? clamp(layout.roof.overhang, .2, 1) : clamp(layout.roof.overhang, 0, 1.8)),
      finish: "roofing",
      shape: pitched ? "gable" : "flat",
      ridge: layout.roof.ridge === "front-to-back" ? "z" : "x",
      pitch: layout.roof.pitch >= 10 ? layout.roof.pitch : 30,
    },
    corners: hasCorners(radii) ? radii : undefined,
    site: siteItems(layout, { halfW, halfD, doorX, doorWidth, radii, footprint, roofTop: levels[levels.length - 1] + layout.storeys[layout.storeys.length - 1].height }),
    finishes,
  };
  return { plan, notes };
}
