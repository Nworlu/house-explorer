import type { HousePlan, PlanRect, PlanRoom } from "../types/housePlan";
import type { CameraConfig, Property, Vector3Tuple } from "../types/property";
import { gableRise, layoutPlan, rectArea, rectContains, storeyPrefix, subtractRects } from "./planLayout";

/** Rooms a visitor can choose as a view. Halls and courtyards shape the plan but are not destinations. */
const VIEWABLE = new Set<PlanRoom["type"]>(["living", "kitchen", "bedroom", "bathroom"]);

const round = (value: number) => Math.round(value * 100) / 100;
const roundAll = (values: number[]) => values.map(round) as Vector3Tuple;

function bounds(rects: PlanRect[]): PlanRect {
  return [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
}

/** Interiors are framed with a wide lens, as rooms are photographed for listings. */
const INTERIOR_FOV = 64;

/**
 * Where to stand to look into a room. Rooms on the street side are seen from
 * outside, through the façade that lifts away in room views, at eye level.
 * Rooms further back are seen from inside, high in a front corner with a wide
 * lens, looking across the room. The camera takes the corner farther from the
 * room's doors, so an open leaf never fills the frame.
 */
export function roomCamera(room: PlanRoom, storeyIndex: number, plan: HousePlan): CameraConfig {
  if (room.camera) return room.camera;
  const storey = plan.storeys[storeyIndex];
  const [x1, z1, x2, z2] = bounds(room.rects);
  const width = x2 - x1, depth = z2 - z1;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const onStreet = z2 >= plan.footprint[3] - .5;
  if (onStreet) {
    const standOff = Math.min(6, Math.max(2.4, width * .75 + .15));
    return { position: roundAll([cx, storey.level + 1.55, z2 + standOff]), target: roundAll([cx, storey.level + .85, cz - depth * .05]) };
  }
  return interiorCamera(rectAreaMax(room.rects), storey, plan);
}

/** The biggest of a room's rects. An L-shaped room's bounding box has a corner outside the room. */
const rectAreaMax = (rects: PlanRect[]) => rects.reduce((best, rect) => (rectArea(rect) > rectArea(best) ? rect : best));

/** Seen from inside, from a front corner of the room's main rect, so the camera never stands in the room next door. */
function interiorCamera([x1, z1, x2, z2]: PlanRect, storey: HousePlan["storeys"][number], plan: HousePlan): CameraConfig {
  const width = x2 - x1, depth = z2 - z1;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;

  const doors = storey.walls.flatMap((wall) => {
    const length = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]) || 1;
    return (wall.openings ?? []).filter((opening) => opening.kind !== "window").map((opening) => [
      wall.from[0] + ((wall.to[0] - wall.from[0]) / length) * opening.at,
      wall.from[1] + ((wall.to[1] - wall.from[1]) / length) * opening.at,
    ]);
  }).filter(([x, z]) => x >= x1 - .2 && x <= x2 + .2 && z >= z1 - .2 && z <= z2 + .2); // only this room's doors
  const clearance = (x: number) => Math.min(Infinity, ...doors.map(([dx, dz]) => Math.hypot(dx - x, dz - z2)));
  const left = x1 + .25, right = x2 - .25;
  // With no door to avoid, stand on the side nearer the middle of the house and look outward.
  const standRight = Math.abs(clearance(right) - clearance(left)) > .5 ? clearance(right) > clearance(left) : cx <= (plan.footprint[0] + plan.footprint[2]) / 2;
  const away = standRight ? -1 : 1;
  return {
    position: roundAll([standRight ? right : left, storey.level + storey.height - .2, z2 - .2]),
    target: roundAll([cx + away * width * .12, storey.level + .5, cz - depth * .1]),
    fov: INTERIOR_FOV,
  };
}

/** The explorer's lens, and the share of the frame a house may fill around the side panels. */
const EXTERIOR_FOV = 38;
const FRAME_ASPECT = 1.6;
const FILL_ACROSS = .72;
const FILL_UP = .67;

/**
 * A three-quarter view from the front right, a little above eye level, close
 * enough that the house's bounding box just fills the open middle of the frame.
 * Fitting the box rather than scaling by the longest side keeps long, low houses
 * from shrinking to a strip in the middle of the screen.
 */
export function exteriorCamera(plan: HousePlan): CameraConfig {
  const [x1, z1, x2, z2] = plan.footprint;
  const reach = plan.roof.overhang;
  const top = plan.storeys[plan.storeys.length - 1];
  const height = top.level + top.height + plan.roof.thickness + gableRise(plan);
  const target: Vector3Tuple = [(x1 + x2) / 2, height * .42, (z1 + z2) / 2 + (z2 - z1) * .05];

  const azimuth = (36 * Math.PI) / 180, elevation = (15 * Math.PI) / 180;
  const back: Vector3Tuple = [Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)];
  // Camera axes: right is horizontal, up is square to the view.
  const right: Vector3Tuple = [back[2], 0, -back[0]].map((v) => v / Math.hypot(back[2], back[0])) as Vector3Tuple;
  const up: Vector3Tuple = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  const dot = (a: Vector3Tuple, b: Vector3Tuple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const halfUp = Math.tan((EXTERIOR_FOV * Math.PI) / 360);
  const tanUp = halfUp * FILL_UP, tanAcross = halfUp * FRAME_ASPECT * FILL_ACROSS;
  let distance = 0;
  for (const x of [x1 - reach, x2 + reach]) for (const y of [0, height]) for (const z of [z1 - reach, z2 + reach]) {
    const v: Vector3Tuple = [x - target[0], y - target[1], z - target[2]];
    const toward = dot(v, back);
    distance = Math.max(distance, toward + Math.abs(dot(v, right)) / tanAcross, toward + Math.abs(dot(v, up)) / tanUp);
  }
  return { position: roundAll([target[0] + back[0] * distance, target[1] + back[1] * distance, target[2] + back[2] * distance]), target: roundAll(target) };
}

/** Floor area under cover on every storey: the footprint less its courtyards. */
export function planArea(plan: HousePlan) {
  // A rounded corner gives up the sliver between its arc and the square corner: r² (1 − π/4).
  const corners = plan.corners ? Object.values(plan.corners).reduce((sum, r) => sum + r * r * (1 - Math.PI / 4), 0) : 0;
  const perStorey = subtractRects([plan.footprint], plan.courtyards ?? []).reduce((sum, rect) => sum + rectArea(rect), 0) - corners;
  return Math.round(perStorey * plan.storeys.length);
}

/**
 * Everything the explorer needs about a property that the plan already knows:
 * floors, rooms with their cameras and areas, bedrooms, hotspots and the opening
 * view. Name, location and copy stay with the property record.
 */
export function derivePlanProperty(plan: HousePlan): Pick<Property, "area" | "bedrooms" | "floors" | "rooms" | "hotspots" | "cameraPresets"> {
  const { anchors } = layoutPlan(plan);
  const viewable = plan.storeys.flatMap((storey, storeyIndex) => storey.rooms.filter((room) => VIEWABLE.has(room.type)).map((room) => ({ room, storey, storeyIndex })));

  const hotspots = (plan.hotspots ?? []).flatMap(({ on, lift = .22, ...hotspot }) => {
    const anchor = anchors[on];
    if (!anchor) return [];
    const storey = anchor.storey === null ? undefined : plan.storeys[anchor.storey];
    const room = storey?.rooms.find((candidate) => candidate.rects.some((rect) => rectContains(rect, anchor.at)));
    return [{ ...hotspot, roomId: room && VIEWABLE.has(room.type) ? room.id : undefined, position: roundAll([anchor.at[0], anchor.top + lift, anchor.at[1]]) }];
  });

  return {
    area: planArea(plan),
    bedrooms: viewable.filter(({ room }) => room.type === "bedroom").length,
    floors: plan.storeys.map((storey, index) => ({ id: storey.id, name: storey.name, order: index, meshNames: [storeyPrefix(index)] })),
    rooms: viewable.map(({ room, storey, storeyIndex }) => ({
      id: room.id,
      name: room.name,
      floorId: storey.id,
      description: room.description,
      area: Math.round(room.rects.reduce((sum, rect) => sum + rectArea(rect), 0)),
      camera: roomCamera(room, storeyIndex, plan),
    })),
    hotspots,
    cameraPresets: [{ id: "exterior-front", name: "Exterior overview", camera: exteriorCamera(plan) }],
  };
}
