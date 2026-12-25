import type { CornerRadii, PlanPoint, PlanRect } from "../types/housePlan";

/**
 * The outline of a house with rounded corners, and the questions the layout asks
 * of it: where its edge runs at a given line, and what part of a rect lies inside.
 *
 * Corners are named as seen from the street, in plan coordinates: front is +z,
 * left is −x. A radius of 0 is a square corner.
 */

export const NO_CORNERS: CornerRadii = { backLeft: 0, backRight: 0, frontRight: 0, frontLeft: 0 };

/** Arc pieces are about this long, so a curve reads smooth without costing many parts. */
const ARC_STEP = .35;

export const hasCorners = (radii?: CornerRadii) => !!radii && (radii.backLeft > 0 || radii.backRight > 0 || radii.frontRight > 0 || radii.frontLeft > 0);

/** Radii that fit the rect: no corner larger than half a side, and neighbours never overlapping. */
export function fitRadii(rect: PlanRect, radii: CornerRadii): CornerRadii {
  const w = rect[2] - rect[0], d = rect[3] - rect[1];
  const limit = Math.max(0, Math.min(w, d) / 2 - .02);
  const r = (value: number) => Math.max(0, Math.min(limit, value));
  return { backLeft: r(radii.backLeft), backRight: r(radii.backRight), frontRight: r(radii.frontRight), frontLeft: r(radii.frontLeft) };
}

/** The same outline moved `by` metres outward (inward when negative): corners keep their centres. */
export function offsetRadii(radii: CornerRadii, by: number): CornerRadii {
  const r = (value: number) => (value > 0 ? Math.max(0, value + by) : 0);
  return { backLeft: r(radii.backLeft), backRight: r(radii.backRight), frontRight: r(radii.frontRight), frontLeft: r(radii.frontLeft) };
}

type Corner = { centre: PlanPoint; radius: number; from: number; to: number };

/** Each corner's arc, in order around the outline: back-left, back-right, front-right, front-left. */
export function cornerArcs([x1, z1, x2, z2]: PlanRect, radii: CornerRadii): Corner[] {
  return [
    { centre: [x1 + radii.backLeft, z1 + radii.backLeft], radius: radii.backLeft, from: Math.PI, to: Math.PI * 1.5 },
    { centre: [x2 - radii.backRight, z1 + radii.backRight], radius: radii.backRight, from: Math.PI * 1.5, to: Math.PI * 2 },
    { centre: [x2 - radii.frontRight, z2 - radii.frontRight], radius: radii.frontRight, from: 0, to: Math.PI / 2 },
    { centre: [x1 + radii.frontLeft, z2 - radii.frontLeft], radius: radii.frontLeft, from: Math.PI / 2, to: Math.PI },
  ];
}

/** Points along an arc, both ends included. */
export function arcPoints({ centre, radius, from, to }: Corner): PlanPoint[] {
  if (radius <= 0) return [centre];
  const pieces = Math.max(2, Math.ceil((radius * (to - from)) / ARC_STEP));
  return Array.from({ length: pieces + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / pieces;
    return [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)];
  });
}

/** The rect with rounded corners as a polygon, going round once. */
export function roundedOutline(rect: PlanRect, radii: CornerRadii): PlanPoint[] {
  return cornerArcs(rect, radii).flatMap(arcPoints);
}

/**
 * Where the outline runs along a line across the house: for a line of constant z
 * (axis "x") the x range inside the outline there, for a line of constant x
 * (axis "z") the z range.
 */
export function spanAt(axis: "x" | "z", at: number, [x1, z1, x2, z2]: PlanRect, radii: CornerRadii): [number, number] {
  // How far a corner of radius r pulls the edge in, `d` along the other axis from where its arc starts.
  const inset = (r: number, d: number) => (r > 0 && d > 0 ? r - Math.sqrt(Math.max(0, r * r - Math.min(d, r) ** 2)) : 0);
  if (axis === "x") {
    const left = Math.max(inset(radii.backLeft, z1 + radii.backLeft - at), inset(radii.frontLeft, at - (z2 - radii.frontLeft)));
    const right = Math.max(inset(radii.backRight, z1 + radii.backRight - at), inset(radii.frontRight, at - (z2 - radii.frontRight)));
    return [x1 + left, x2 - right];
  }
  const back = Math.max(inset(radii.backLeft, x1 + radii.backLeft - at), inset(radii.backRight, at - (x2 - radii.backRight)));
  const front = Math.max(inset(radii.frontLeft, x1 + radii.frontLeft - at), inset(radii.frontRight, at - (x2 - radii.frontRight)));
  return [z1 + back, z2 - front];
}

const signedArea = (points: PlanPoint[]) => points.reduce((sum, [x, z], i) => {
  const [nx, nz] = points[(i + 1) % points.length];
  return sum + x * nz - nx * z;
}, 0) / 2;

/** The part of a polygon inside a convex outline (Sutherland–Hodgman). A rounded rect is always convex. */
export function clipToConvex(subject: PlanPoint[], clip: PlanPoint[]): PlanPoint[] {
  const turn = Math.sign(signedArea(clip)) || 1;
  let output = subject;
  for (let i = 0; i < clip.length && output.length; i += 1) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inside = ([x, z]: PlanPoint) => turn * ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) >= -1e-9;
    const cross = (p: PlanPoint, q: PlanPoint): PlanPoint => {
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const t = (ex * (a[1] - p[1]) - ez * (a[0] - p[0])) / (ex * (q[1] - p[1]) - ez * (q[0] - p[0]));
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const input = output;
    output = [];
    input.forEach((current, j) => {
      const previous = input[(j + input.length - 1) % input.length];
      if (inside(current)) {
        if (!inside(previous)) output.push(cross(previous, current));
        output.push(current);
      } else if (inside(previous)) output.push(cross(previous, current));
    });
  }
  return output;
}

export const rectPolygon = ([x1, z1, x2, z2]: PlanRect): PlanPoint[] => [[x1, z1], [x2, z1], [x2, z2], [x1, z2]];

export const polygonArea = (points: PlanPoint[]) => Math.abs(signedArea(points));
