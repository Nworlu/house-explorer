import type { HousePlan, PlanItem, PlanPart, PlanPoint, PlanRect, PlanWall } from "../types/housePlan";
import { itemParts, type CatalogueContext } from "./planCatalogue";
import { clipToConvex, fitRadii, hasCorners, offsetRadii, polygonArea, rectPolygon, roundedOutline } from "./planOutline";

/**
 * Turns a HousePlan into world-space parts: slabs, walls with their openings,
 * furniture, stairs and the roof. Pure data in, pure data out; planGeometry makes
 * meshes from the result.
 *
 * Part names carry the visibility contract the explorer already uses for GLBs:
 * `Level{n}_` parts belong to storey n (Floor.meshNames), `Exterior` and `Roof`
 * parts are the shell that lifts away in room and floor views, and `Site` parts
 * always stay.
 */

type Vec3 = [number, number, number];

export type PlanAnchor = { storey: number | null; at: PlanPoint; top: number };

export type PlanLayout = {
  parts: PlanPart[];
  /** Where each item with an id stands, and the height of its top, for hotspots. */
  anchors: Record<string, PlanAnchor>;
};

/** The name prefix of every part on storey n, and so the Floor.meshNames entry for it. */
export const storeyPrefix = (index: number) => `Level${index}_`;

const EPS = 1e-3;
const WALL_THICKNESS = .2;
const GUARD_HEIGHT = .9;

export const rectArea = ([x1, z1, x2, z2]: PlanRect) => (x2 - x1) * (z2 - z1);
export const rectContains = ([x1, z1, x2, z2]: PlanRect, [x, z]: PlanPoint) => x >= x1 - EPS && x <= x2 + EPS && z >= z1 - EPS && z <= z2 + EPS;

/** a minus b, as up to four rectangles that do not overlap. */
function subtractRect(a: PlanRect, b: PlanRect): PlanRect[] {
  const [ax1, az1, ax2, az2] = a;
  const ix1 = Math.max(ax1, b[0]), iz1 = Math.max(az1, b[1]), ix2 = Math.min(ax2, b[2]), iz2 = Math.min(az2, b[3]);
  if (ix2 - ix1 < EPS || iz2 - iz1 < EPS) return [a];
  const pieces: PlanRect[] = [];
  if (ix1 - ax1 > EPS) pieces.push([ax1, az1, ix1, az2]);
  if (ax2 - ix2 > EPS) pieces.push([ix2, az1, ax2, az2]);
  if (iz1 - az1 > EPS) pieces.push([ix1, az1, ix2, iz1]);
  if (az2 - iz2 > EPS) pieces.push([ix1, iz2, ix2, az2]);
  return pieces;
}

export const subtractRects = (base: PlanRect[], holes: PlanRect[]) => holes.reduce((rects, hole) => rects.flatMap((rect) => subtractRect(rect, hole)), base);

/** What is cut out of a storey's floor: courtyards, and the holes the stairs below climb through. */
function floorHoles(plan: HousePlan, storeyIndex: number): PlanRect[] {
  if (storeyIndex === 0) return [];
  const stairHoles = plan.storeys[storeyIndex - 1].items.flatMap((item) => (item.kind === "stair" ? [stairHole(item)] : []));
  return [...(plan.courtyards ?? []), ...stairHoles];
}

/** The parts of a storey's floor slab. */
export const slabRects = (plan: HousePlan, storeyIndex: number) => subtractRects([plan.footprint], floorHoles(plan, storeyIndex));

const pascal = (text: string) => text.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, char: string) => char.toUpperCase());

const boxPart = (name: string, size: Vec3, position: Vec3, finish: PlanPart["finish"], yaw = 0): PlanPart => ({ name, shape: "box", size, position, finish, rotation: yaw ? [0, yaw, 0] : undefined });

/** How far a part reaches above its centre once it is turned: the y row of its YXZ rotation. */
function halfHeight(part: PlanPart) {
  const [rx, , rz] = part.rotation ?? [0, 0, 0];
  const [hx, hy, hz] = part.size.map((value) => value / 2);
  return Math.abs(Math.cos(rx) * Math.sin(rz)) * hx + Math.abs(Math.cos(rx) * Math.cos(rz)) * hy + Math.abs(Math.sin(rx)) * hz;
}

/** Builds an item in its own frame, then turns it about y and stands it at its spot. */
function placeItem(item: PlanItem, name: string, floorY: number, context: CatalogueContext) {
  const yaw = ((item.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const [ax, az] = item.at;
  const baseY = floorY + (item.elevation ?? 0);
  const parts = itemParts(item, context).map((part): PlanPart => {
    const [x, y, z] = part.position;
    const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
    const turned = yaw + ry;
    return {
      ...part,
      name: name + part.name,
      position: [ax + x * cos + z * sin, baseY + y, az - x * sin + z * cos],
      rotation: rx || rz || turned ? [rx, turned, rz] : undefined,
    };
  });
  const top = parts.reduce((highest, part) => Math.max(highest, part.position[1] + halfHeight(part)), baseY);
  return { parts, top };
}

/** The opening a stair needs in the slab above: its footprint plus room for the balustrade. */
function stairHole(item: Extract<PlanItem, { kind: "stair" }>): PlanRect {
  const corners = stairCorners(item);
  const xs = corners.map(([x]) => x), zs = corners.map(([, z]) => z);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

function stairCorners(item: Extract<PlanItem, { kind: "stair" }>): PlanPoint[] {
  const yaw = ((item.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const halfWidth = item.width / 2 + .05;
  return [[-halfWidth, -item.run / 2], [halfWidth, -item.run / 2], [halfWidth, item.run / 2], [-halfWidth, item.run / 2]].map(([x, z]) => [item.at[0] + x * cos + z * sin, item.at[1] - x * sin + z * cos]);
}

// ---------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------

const isAxisAligned = (wall: PlanWall) => Math.abs(wall.from[0] - wall.to[0]) < EPS || Math.abs(wall.from[1] - wall.to[1]) < EPS;
const runsAlongX = (wall: PlanWall) => Math.abs(wall.from[1] - wall.to[1]) < EPS;
const samePoint = (a: PlanPoint, b: PlanPoint) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS;
function liesOn(point: PlanPoint, wall: PlanWall) {
  const [x, z] = point;
  return x >= Math.min(wall.from[0], wall.to[0]) - EPS && x <= Math.max(wall.from[0], wall.to[0]) + EPS
    && z >= Math.min(wall.from[1], wall.to[1]) - EPS && z <= Math.max(wall.from[1], wall.to[1]) + EPS;
}

/**
 * How far to lengthen (+) or shorten (−) a wall at one end so junctions close
 * without two faces fighting in the same plane. At an L corner the wall running
 * along x wraps the corner and the other stops at its face; at a T the stem stops
 * at the face of the wall it meets.
 */
function endAdjustment(wall: PlanWall, end: PlanPoint, walls: PlanWall[]) {
  if (!isAxisAligned(wall)) return 0;
  let adjustment = 0;
  for (const other of walls) {
    if (other === wall || !isAxisAligned(other) || runsAlongX(other) === runsAlongX(wall) || !liesOn(end, other)) continue;
    const half = (other.thickness ?? WALL_THICKNESS) / 2;
    const corner = samePoint(end, other.from) || samePoint(end, other.to);
    adjustment = corner && runsAlongX(wall) ? Math.max(adjustment, half) : Math.min(adjustment, -half);
  }
  return adjustment;
}

/** How thick the outer skin of a façade wall is: its material faces out, plaster faces the rooms. */
const SKIN = .04;

function wallParts(wall: PlanWall, name: string, floorY: number, storeyHeight: number, startAdjust: number, endAdjust: number, outward?: PlanPoint): PlanPart[] {
  const [ax, az] = wall.from;
  const length = Math.hypot(wall.to[0] - ax, wall.to[1] - az);
  if (length < EPS) return [];
  const ux = (wall.to[0] - ax) / length, uz = (wall.to[1] - az) / length;
  const yaw = Math.atan2(-uz, ux);
  const thickness = wall.thickness ?? WALL_THICKNESS;
  const height = wall.height ?? storeyHeight;
  const finish = wall.finish ?? "plaster";
  const glassWall = finish === "glass";
  const frameDepth = Math.min(thickness, .1);
  const parts: PlanPart[] = [];

  /** A box spanning distance a→b along the wall and bottom→top above the floor. */
  const piece = (label: string, a: number, b: number, bottom: number, top: number, pieceFinish = finish, depth = thickness) => {
    if (b - a < EPS || top - bottom < EPS) return;
    const s = (a + b) / 2;
    const at: [number, number, number] = [ax + ux * s, floorY + (bottom + top) / 2, az + uz * s];
    // A façade wall is two layers, so a brick or stone outside never shows inside a room.
    if (outward && pieceFinish === "facade" && depth === thickness && thickness > SKIN * 2) {
      const skin = (thickness - SKIN) / 2, core = SKIN / 2;
      parts.push(boxPart(`${name}${label}Skin`, [b - a, top - bottom, SKIN], [at[0] + outward[0] * skin, at[1], at[2] + outward[1] * skin], "facade", yaw));
      parts.push(boxPart(name + label, [b - a, top - bottom, thickness - SKIN], [at[0] - outward[0] * core, at[1], at[2] - outward[1] * core], "plaster", yaw));
      return;
    }
    parts.push(boxPart(name + label, [b - a, top - bottom, depth], at, pieceFinish, yaw));
  };
  const glazing = (label: string, a: number, b: number, bottom: number, top: number) => {
    piece(`${label}Glass`, a, b, bottom, top, "glass", .03);
    piece(`${label}FrameTop`, a, b, top - .05, top, "frame", frameDepth);
    piece(`${label}FrameBottom`, a, b, bottom, bottom + .05, "frame", frameDepth);
    piece(`${label}FrameL`, a, a + .05, bottom, top, "frame", frameDepth);
    piece(`${label}FrameR`, b - .05, b, bottom, top, "frame", frameDepth);
  };
  const solid = (label: string, a: number, b: number, bottom: number, top: number) => (glassWall ? glazing(label, a, b, bottom, top) : piece(label, a, b, bottom, top));

  const start = -startAdjust, end = length + endAdjust;
  let cursor = start;
  const openings = [...(wall.openings ?? [])].sort((first, second) => first.at - second.at);
  openings.forEach((opening, index) => {
    const a = Math.max(start, opening.at - opening.width / 2), b = Math.min(end, opening.at + opening.width / 2);
    if (b - a < EPS) return;
    solid(`Seg${index}`, cursor, a, 0, height);
    cursor = Math.max(cursor, b);
    const head = Math.min(height, opening.height ?? (opening.kind === "gap" ? height : 2.1));
    solid(`Lintel${index}`, a, b, head, height);

    if (opening.kind === "window") {
      const sill = opening.sill ?? .9;
      solid(`Sill${index}`, a, b, 0, sill);
      glazing(`Window${index}`, a, b, sill, head);
    } else if (opening.kind === "door" && !glassWall) {
      // The leaf stands open at right angles, hinged at the jamb nearest `from`.
      const side = opening.opensTo === "right" ? -1 : 1;
      const nx = side * uz, nz = side * -ux;
      const leaf = b - a - .06;
      const along = a + .05, out = thickness / 2 + leaf / 2;
      parts.push(boxPart(`${name}Door${index}`, [leaf, head - .02, .04], [ax + ux * along + nx * out, floorY + (head - .02) / 2, az + uz * along + nz * out], "oak", Math.atan2(-nz, nx)));
    }
  });
  solid(`Seg${openings.length}`, cursor, end, 0, height);
  return parts;
}

/** The unit normal of a façade wall that points away from the middle of the house; other walls have none. */
function outwardOf(wall: PlanWall, footprint: PlanRect): PlanPoint | undefined {
  if (wall.finish !== "facade") return undefined;
  const length = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  if (length < EPS) return undefined;
  const normal: PlanPoint = [(wall.to[1] - wall.from[1]) / length, -(wall.to[0] - wall.from[0]) / length];
  const toCentre = [(footprint[0] + footprint[2]) / 2 - (wall.from[0] + wall.to[0]) / 2, (footprint[1] + footprint[3]) / 2 - (wall.from[1] + wall.to[1]) / 2];
  return normal[0] * toCentre[0] + normal[1] * toCentre[1] > 0 ? [-normal[0], -normal[1]] : normal;
}

/** Glass guards around a stair hole, leaving open the side the stair arrives on and any side a wall already closes. */
function stairGuards(item: Extract<PlanItem, { kind: "stair" }>, name: string, floorY: number, walls: PlanWall[]): PlanPart[] {
  const [x1, z1, x2, z2] = stairHole(item);
  const corners = stairCorners(item);
  const arrival: PlanPoint = [(corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2];
  const edges: { from: PlanPoint; to: PlanPoint }[] = [
    { from: [x1, z1], to: [x2, z1] }, { from: [x2, z1], to: [x2, z2] },
    { from: [x2, z2], to: [x1, z2] }, { from: [x1, z2], to: [x1, z1] },
  ];
  const parts: PlanPart[] = [];
  edges.forEach((edge, index) => {
    const mid: PlanPoint = [(edge.from[0] + edge.to[0]) / 2, (edge.from[1] + edge.to[1]) / 2];
    if (samePoint(mid, arrival)) return;
    const alongX = Math.abs(edge.from[1] - edge.to[1]) < EPS;
    const closed = walls.some((wall) => isAxisAligned(wall) && runsAlongX(wall) === alongX
      && (alongX ? Math.abs(wall.from[1] - mid[1]) : Math.abs(wall.from[0] - mid[0])) < .25 && liesOn(alongX ? [mid[0], wall.from[1]] : [wall.from[0], mid[1]], wall));
    if (closed) return;
    const length = Math.hypot(edge.to[0] - edge.from[0], edge.to[1] - edge.from[1]);
    const yaw = alongX ? 0 : Math.PI / 2;
    parts.push(boxPart(`${name}Guard${index}`, [length, GUARD_HEIGHT, .02], [mid[0], floorY + GUARD_HEIGHT / 2, mid[1]], "glass", yaw));
    parts.push(boxPart(`${name}GuardRail${index}`, [length, .04, .05], [mid[0], floorY + GUARD_HEIGHT + .02, mid[1]], "brass", yaw));
  });
  return parts;
}

// ---------------------------------------------------------------------------
// The whole house
// ---------------------------------------------------------------------------

/** How far a gable roof rises above its ceiling slab, from eave to ridge; 0 for a flat roof. */
export function gableRise(plan: HousePlan) {
  const { shape = "flat", ridge = "x", pitch = 30, overhang } = plan.roof;
  if (shape !== "gable") return 0;
  const [x1, z1, x2, z2] = plan.footprint;
  const across = (ridge === "x" ? z2 - z1 : x2 - x1) + overhang * 2;
  return (across / 2) * Math.tan((Math.min(50, Math.max(10, pitch)) * Math.PI) / 180);
}

/** A flat piece with a shaped outline: `bottom` to `bottom + thickness` above the floor plane. */
const slabPart = (name: string, outline: PlanPoint[], holes: PlanPoint[][], bottom: number, thickness: number, finish: PlanPart["finish"]): PlanPart =>
  ({ name, shape: "slab", size: [1, thickness, 1], position: [0, bottom + thickness / 2, 0], finish, outline, holes });

export function layoutPlan(plan: HousePlan): PlanLayout {
  const parts: PlanPart[] = [];
  const anchors: Record<string, PlanAnchor> = {};
  const { footprint, storeys } = plan;
  // With rounded corners, slabs, floors and a flat roof are cut to the curve.
  const radii = hasCorners(plan.corners) ? fitRadii(footprint, plan.corners!) : null;
  const outline = radii ? roundedOutline(footprint, radii) : null;
  // Floor finishes stop at the walls' centrelines, 0.1 m inside the footprint.
  const [fx1, fz1, fx2, fz2] = footprint;
  const finishOutline = radii ? roundedOutline([fx1 + .1, fz1 + .1, fx2 - .1, fz2 - .1], offsetRadii(radii, -.1)) : null;

  storeys.forEach((storey, index) => {
    const next = storeys[index + 1];
    const prefix = storeyPrefix(index);
    const context: CatalogueContext = { ceiling: storey.height, rise: next ? next.level - storey.level : storey.height };

    if (outline) {
      // One shaped slab, with the stair holes cut through it. Holes must sit clear of the edge.
      const holes = floorHoles(plan, index).filter(([x1, z1, x2, z2]) => x1 > fx1 + EPS && z1 > fz1 + EPS && x2 < fx2 - EPS && z2 < fz2 - EPS).map(rectPolygon);
      parts.push(slabPart(`${prefix}Slab0`, outline, holes, storey.level - storey.slab, storey.slab, "concrete"));
    } else slabRects(plan, index).forEach((rect, slab) => {
      const [x1, z1, x2, z2] = rect;
      parts.push(boxPart(`${prefix}Slab${slab}`, [x2 - x1, storey.slab, z2 - z1], [(x1 + x2) / 2, storey.level - storey.slab / 2, (z1 + z2) / 2], "concrete"));
    });

    // Finishes sit 1 cm proud of the slab and skip anything cut out of it.
    storey.rooms.forEach(({ id, rects, floor }) => {
      if (!floor) return;
      subtractRects(rects, floorHoles(plan, index)).forEach((rect, piece) => {
        const [x1, z1, x2, z2] = rect;
        const name = `${prefix}${pascal(id)}Floor${piece}`;
        // A piece the curve passes through is cut to it; the rest stay plain boxes.
        const clipped = finishOutline ? clipToConvex(rectPolygon(rect), finishOutline) : null;
        if (clipped && polygonArea(clipped) < (x2 - x1) * (z2 - z1) - 1e-4) {
          if (clipped.length >= 3) parts.push(slabPart(name, clipped, [], storey.level, .01, floor));
          return;
        }
        parts.push(boxPart(name, [x2 - x1, .01, z2 - z1], [(x1 + x2) / 2, storey.level + .005, (z1 + z2) / 2], floor));
      });
    });

    storey.walls.forEach((wall, wallIndex) => {
      const name = `${wall.cutaway ? `ExteriorL${index}` : prefix}Wall${wallIndex}`;
      parts.push(...wallParts(wall, name, storey.level, storey.height, endAdjustment(wall, wall.from, storey.walls), endAdjustment(wall, wall.to, storey.walls), outwardOf(wall, footprint)));
    });

    storey.items.forEach((item, itemIndex) => {
      const name = `${item.cutaway ? `ExteriorL${index}` : prefix}${pascal(item.id ?? `${item.kind}-${itemIndex}`)}`;
      const placed = placeItem(item, name, storey.level, context);
      parts.push(...placed.parts);
      if (item.id) anchors[item.id] = { storey: index, at: item.at, top: placed.top };
      if (item.kind === "stair" && next) parts.push(...stairGuards(item, `${storeyPrefix(index + 1)}${pascal(item.id ?? `stair-${itemIndex}`)}`, next.level, next.walls));
    });
  });

  // The roof overhangs the walls, and its courtyard openings shrink by the same
  // amount. An opening that meets the outline cuts clean through the roof edge.
  const top = storeys[storeys.length - 1];
  const roofBase = top.level + top.height;
  const { thickness, overhang, finish = "charcoal", shape = "flat", ridge = "x" } = plan.roof;

  if (shape === "gable") {
    // A ceiling slab closes the top storey, and the gable sits on it, overhanging
    // the walls on every side. The unit prism's ridge runs along z, so a ridge
    // along x is the prism turned a quarter.
    const cx = (fx1 + fx2) / 2, cz = (fz1 + fz2) / 2;
    parts.push(boxPart("RoofCeiling", [fx2 - fx1, thickness, fz2 - fz1], [cx, roofBase + thickness / 2, cz], finish));
    const across = (ridge === "x" ? fz2 - fz1 : fx2 - fx1) + overhang * 2;
    const along = (ridge === "x" ? fx2 - fx1 : fz2 - fz1) + overhang * 2;
    const rise = gableRise(plan);
    parts.push({ name: "RoofGable", shape: "prism", size: [across, rise, along], position: [cx, roofBase + thickness + rise / 2, cz], finish, rotation: ridge === "x" ? [0, Math.PI / 2, 0] : undefined });
  }
  const roofOutline: PlanRect = [fx1 - overhang, fz1 - overhang, fx2 + overhang, fz2 + overhang];
  const reach = overhang + 1;
  const openings = (plan.courtyards ?? []).map(([x1, z1, x2, z2]): PlanRect => [
    Math.abs(x1 - fx1) < EPS ? fx1 - reach : x1 + overhang,
    Math.abs(z1 - fz1) < EPS ? fz1 - reach : z1 + overhang,
    Math.abs(x2 - fx2) < EPS ? fx2 + reach : x2 - overhang,
    Math.abs(z2 - fz2) < EPS ? fz2 + reach : z2 - overhang,
  ]);
  // A rounded house's flat roof follows the curve out to its overhang; courtyards are not cut through it.
  if (shape === "flat" && radii) parts.push(slabPart("Roof0", roundedOutline(roofOutline, offsetRadii(radii, overhang)), [], roofBase, thickness, finish));
  else if (shape === "flat") subtractRects([roofOutline], openings).forEach(([x1, z1, x2, z2], index) => {
    parts.push(boxPart(`Roof${index}`, [x2 - x1, thickness, z2 - z1], [(x1 + x2) / 2, roofBase + thickness / 2, (z1 + z2) / 2], finish));
  });

  (plan.site ?? []).forEach((item, itemIndex) => {
    const name = `${item.cutaway ? "Exterior" : "Site"}${pascal(item.id ?? `${item.kind}-${itemIndex}`)}`;
    const placed = placeItem(item, name, 0, { ceiling: 0, rise: 0 });
    parts.push(...placed.parts);
    if (item.id) anchors[item.id] = { storey: null, at: item.at, top: placed.top };
  });

  return { parts, anchors };
}
