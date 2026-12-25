import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Path, Shape, SphereGeometry } from "three";
import type { FinishSpec, PlanFinish, PlanPart, PlanPoint } from "../types/housePlan";
import { applySurfaceTexture } from "./planTextures";

/** The demo model's palette. A plan can override any finish through `finishes`. */
export const defaultFinishes: Record<PlanFinish, FinishSpec> = {
  concrete: { color: "#d9d5cc", roughness: .86, texture: { pattern: "concrete", scale: 3, strength: .4, bump: .2 } },
  // Interior walls stay nearly plain: a room should read as calm, not textured.
  plaster: { color: "#f2efe8", roughness: .92, texture: { pattern: "render", scale: 2, strength: .12, bump: .06 } },
  charcoal: { color: "#252a29", roughness: .62 },
  timber: { color: "#805334", roughness: .66, texture: { pattern: "grain", scale: 1, strength: .5, bump: .12 } },
  oak: { color: "#b58d62", roughness: .72, texture: { pattern: "planks", scale: 2.4, strength: .45, bump: .25 } },
  fabric: { color: "#7d8782", roughness: .98 },
  cream: { color: "#e4ded2", roughness: .96 },
  stone: { color: "#aaa59b", roughness: .78, texture: { pattern: "tiles", scale: 2.4, strength: .35, bump: .25 } },
  green: { color: "#466156", roughness: .88 },
  water: { color: "#76a2a1", roughness: .12, metalness: .08 },
  glass: { color: "#91b3b2", roughness: .08, metalness: .03, opacity: .56 },
  brass: { color: "#b08d57", roughness: .32, metalness: .8 },
  matteBlack: { color: "#1b1f1e", roughness: .48 },
  linen: { color: "#d8d2c4", roughness: .95 },
  slate: { color: "#3d4442", roughness: .7 },
  // The outside of the house and its ground. Plans drawn from a photo override these with the photo's colours.
  facade: { color: "#f2efe8", roughness: .92, texture: { pattern: "render", scale: 2, strength: .28, bump: .18 } },
  roofing: { color: "#252a29", roughness: .62, texture: { pattern: "concrete", scale: 3, strength: .2, bump: .08 } },
  frame: { color: "#252a29", roughness: .62 },
  screen: { color: "#b8643f", roughness: .9, texture: { pattern: "concrete", scale: 1, strength: .3, bump: .1 } },
  accent: { color: "#2f5d8a", roughness: .6 },
  lawn: { color: "#7f9665", roughness: 1, texture: { pattern: "grass", scale: 1.6, strength: .65, bump: .25, macro: true } },
  gravel: { color: "#cdb593", roughness: .98, texture: { pattern: "gravel", scale: 1.2, strength: .75, bump: .35, macro: true } },
  foliage: { color: "#5f7d45", roughness: .9, texture: { pattern: "foliage", scale: .8, strength: .45, bump: .15 } },
  bark: { color: "#8a7b66", roughness: .95, texture: { pattern: "grain", scale: .8, strength: .45, bump: .15 } },
};

/**
 * A unit triangular prism inside the unit box: the triangle (−½,−½) (½,−½) (0,½)
 * across x and y, run from z −½ to ½. Scaled to size it is a gable roof whose
 * ridge runs along z. Unindexed, so each face keeps its own flat normal.
 */
function unitPrism() {
  const a = [-.5, -.5, .5], b = [.5, -.5, .5], c = [0, .5, .5];
  const a2 = [-.5, -.5, -.5], b2 = [.5, -.5, -.5], c2 = [0, .5, -.5];
  const triangles = [
    a, b, c, // street-side end
    a2, c2, b2, // far end
    a, a2, b, b, a2, b2, // base
    a, c, a2, c, c2, a2, // −x slope
    b, b2, c, c, b2, c2, // +x slope
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(triangles.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Light passes through these, so they should not throw shadows. */
const CLEAR: ReadonlySet<PlanFinish> = new Set(["glass", "water"]);

/**
 * A slab's own geometry: its outline on the plan extruded one unit and centred on
 * y = 0, so its height comes from scale.y like every other part's. Plan z becomes
 * the shape's −y, which the quarter turn about x puts back along +z.
 */
function slabGeometry(part: PlanPart) {
  const trace = (points: PlanPoint[], target: Path) => {
    points.forEach(([x, z], i) => (i ? target.lineTo(x, -z) : target.moveTo(x, -z)));
    target.closePath();
  };
  const shape = new Shape();
  trace(part.outline ?? [], shape);
  for (const hole of part.holes ?? []) {
    const path = new Path();
    trace(hole, path);
    shape.holes.push(path);
  }
  const geometry = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -.5, 0);
  return geometry;
}

/**
 * Makes one mesh per part. Every part shares a unit box, cylinder, sphere or prism
 * scaled to size, and every part of a finish shares one material, so a house costs four
 * geometries and a handful of materials however much furniture it holds.
 */
export function buildPlanModel(parts: PlanPart[], overrides: Partial<Record<PlanFinish, FinishSpec>> = {}, { textured = true }: { textured?: boolean } = {}) {
  const geometries = { box: new BoxGeometry(1, 1, 1), cylinder: new CylinderGeometry(.5, .5, 1, 24), sphere: new SphereGeometry(.5, 18, 12), prism: unitPrism() };
  const materials = new Map<PlanFinish, MeshStandardMaterial>();
  const material = (finish: PlanFinish) => {
    let made = materials.get(finish);
    if (!made) {
      const spec = { ...defaultFinishes[finish], ...overrides[finish] };
      made = new MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness ?? 0, transparent: spec.opacity !== undefined, opacity: spec.opacity ?? 1, depthWrite: spec.opacity === undefined });
      // Surface textures are shader-side and projected from world space, so a file export
      // would carry them stretched; exports ask for plain colours instead.
      if (textured && spec.texture) applySurfaceTexture(made, spec.texture);
      materials.set(finish, made);
    }
    return made;
  };

  // Slabs follow their own outline, so each has a geometry of its own.
  const owned: BufferGeometry[] = [];
  const group = new Group();
  group.name = "Plan";
  for (const part of parts) {
    const geometry = part.shape === "slab" ? slabGeometry(part) : geometries[part.shape];
    if (part.shape === "slab") owned.push(geometry);
    const mesh = new Mesh(geometry, material(part.finish));
    mesh.name = part.name;
    mesh.position.set(...part.position);
    if (part.rotation) mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2], "YXZ");
    mesh.scale.set(...part.size);
    mesh.castShadow = !CLEAR.has(part.finish);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const dispose = () => {
    geometries.box.dispose();
    geometries.cylinder.dispose();
    geometries.sphere.dispose();
    geometries.prism.dispose();
    owned.forEach((geometry) => geometry.dispose());
    materials.forEach((made) => made.dispose());
  };
  return { group, dispose };
}
