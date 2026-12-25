import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, UnsignedByteType, type MeshStandardMaterial } from "three";
import type { SurfaceTexture, TexturePattern } from "../types/housePlan";

/**
 * Surface textures for plan-built houses, painted in code rather than loaded.
 *
 * Each pattern is a small tileable texture: R varies the finish's own colour
 * around 1× (so the colour Claude read from the photo stays the average), G is
 * a height used for relief, such as mortar joints and plank gaps, and B is a
 * smooth, pattern-free noise for slow drifts in tone across open ground.
 *
 * Every part of a plan shares a unit box scaled to size, so ordinary UVs would
 * stretch with each part. The shader instead projects the texture from world
 * position along whichever axis a face looks down (triplanar mapping): a brick
 * is 22.5 cm wide on every wall, and courses run on around corners.
 */

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const frac = (v: number) => v - Math.floor(v);
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Value noise that tiles over the unit square, with `px` × `py` lattice cells across it. */
function noise(u: number, v: number, px: number, py: number, seed: number) {
  const fx = u * px, fy = v * py;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = smooth(fx - ix), ty = smooth(fy - iy);
  const at = (x: number, y: number) => hash(wrap(x, px), wrap(y, py), seed);
  const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
  const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
  return top + (bottom - top) * ty;
}

/** Octaves of tileable noise, 0–1, starting from `base` cells across. */
function fbm(u: number, v: number, base: number, octaves: number, seed: number) {
  let sum = 0, weight = .5, total = 0;
  for (let i = 0; i < octaves; i += 1) {
    const cells = base * 2 ** i;
    sum += noise(u, v, cells, cells, seed + i * 17) * weight;
    total += weight;
    weight *= .5;
  }
  return sum / total;
}

// ---------------------------------------------------------------------------
// Patterns: each maps a point in the tile to [colour, height], both 0–1, colour 0.5 neutral
// ---------------------------------------------------------------------------

type Painter = (u: number, v: number) => [number, number];

/** Rows of blocks in running bond: `cols` × `rows` per tile, joints as a fraction of a block. */
function bond(u: number, v: number, cols: number, rows: number, jointU: number, jointV: number) {
  const row = Math.floor(v * rows);
  const shifted = u * cols + (row % 2) * .5;
  return { col: wrap(Math.floor(shifted), cols), row, joint: frac(shifted) < jointU || frac(v * rows) < jointV };
}

const painters: Record<TexturePattern, Painter> = {
  render: (u, v) => {
    const fine = noise(u, v, 32, 32, 2);
    return [.5 + .1 * (fbm(u, v, 4, 3, 1) - .5) + .07 * (fine - .5), .3 + .4 * fine];
  },

  concrete: (u, v) => {
    const pore = hash(Math.floor(u * 96), Math.floor(v * 96), 9) < .035;
    return [.5 + .16 * (fbm(u, v, 4, 4, 4) - .5) + .08 * (fbm(u, v, 48, 2, 5) - .5) - (pore ? .09 : 0), .5 + .3 * (fbm(u, v, 16, 3, 6) - .5) - (pore ? .3 : 0)];
  },

  // 0.6 × 0.3 m blocks with 6 mm joints, over a 2.4 m tile.
  stoneCladding: (u, v) => {
    const { col, row, joint } = bond(u, v, 4, 8, .012, .024);
    if (joint) return [.3, .1];
    const grain = noise(u, v, 24, 24, 12);
    return [.5 + (hash(col, row, 11) - .5) * .14 + .06 * (grain - .5), .62 + .08 * (grain - .5)];
  },

  // 215 × 65 mm bricks with 10 mm mortar, over a 0.9 m tile.
  brick: (u, v) => {
    const { col, row, joint } = bond(u, v, 4, 12, .044, .133);
    if (joint) return [.74, .1];
    return [.47 + (hash(col, row, 21) - .5) * .24 + .06 * (fbm(u, v, 24, 2, 22) - .5), .7];
  },

  // Vertical boards 15 cm wide with grooves, grain running up the board, over a 1.2 m tile.
  boards: (u, v) => {
    const board = Math.floor(u * 8);
    if (frac(u * 8) < .04) return [.24, .05];
    const grain = .08 * (noise(u, v, 64, 4, 31) - .5) + .05 * (noise(u, v, 160, 8, 32) - .5);
    return [.5 + (hash(board, 0, 33) - .5) * .16 + grain, .6 + grain];
  },

  // Horizontal panels 30 cm high, over a 1.2 m tile.
  panels: (u, v) => {
    const row = Math.floor(v * 4);
    if (frac(v * 4) < .025) return [.3, .1];
    return [.5 + (hash(row, 0, 41) - .5) * .07 + .03 * (fbm(u, v, 8, 3, 42) - .5), .6];
  },

  // Floor planks 20 cm wide and 1.2 m long, staggered row to row, over a 2.4 m tile.
  planks: (u, v) => {
    const row = Math.floor(v * 12);
    const along = u * 2 + hash(row, 0, 51);
    const plank = wrap(Math.floor(along), 2);
    if (frac(v * 12) < .025 || frac(along) < .005) return [.32, .1];
    const grain = .09 * (noise(u, v, 6, 96, 52) - .5) + .05 * (noise(u, v, 12, 240, 53) - .5);
    return [.5 + (hash(plank, row, 54) - .5) * .18 + grain, .62 + grain * .5];
  },

  // Grain running up the piece, for fins, treads, tables and palm trunks.
  grain: (u, v) => {
    const grain = .12 * (noise(u, v, 48, 3, 61) - .5) + .06 * (noise(u, v, 160, 8, 62) - .5);
    return [.5 + grain, .55 + grain * .6];
  },

  // 60 cm square tiles with narrow joints, over a 2.4 m tile.
  tiles: (u, v) => {
    const i = Math.floor(u * 4), j = Math.floor(v * 4);
    if (frac(u * 4) < .008 || frac(v * 4) < .008) return [.4, .15];
    return [.5 + (hash(i, j, 71) - .5) * .09 + .05 * (noise(u, v, 12, 12, 72) - .5), .62];
  },

  grass: (u, v) => {
    const blades = noise(u, v, 200, 200, 81);
    return [.5 + .2 * (fbm(u, v, 6, 3, 82) - .5) + .26 * (blades - .5), .4 + .4 * blades];
  },

  // Packed pebbles: the nearest of a jittered grid of stones, darker in the gaps.
  gravel: (u, v) => {
    const cells = 36;
    const cx = Math.floor(u * cells), cy = Math.floor(v * cells);
    let best = 9, tone = .5;
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
      const gx = cx + dx, gy = cy + dy;
      const px = (gx + .2 + .6 * hash(wrap(gx, cells), wrap(gy, cells), 91)) / cells;
      const py = (gy + .2 + .6 * hash(wrap(gx, cells), wrap(gy, cells), 92)) / cells;
      const d = Math.hypot(u - px, v - py) * cells;
      if (d < best) { best = d; tone = hash(wrap(gx, cells), wrap(gy, cells), 93); }
    }
    const stone = best < .48;
    return stone ? [.42 + tone * .34, .4 + (.48 - best)] : [.26, .1];
  },

  foliage: (u, v) => [.5 + .26 * (noise(u, v, 40, 40, 101) - .5) + .16 * (fbm(u, v, 6, 3, 102) - .5), noise(u, v, 40, 40, 101)],
};

/** Textures are made once per pattern and shared by every house on the page. */
const cache = new Map<TexturePattern, Promise<DataTexture>>();
const FINE: ReadonlySet<TexturePattern> = new Set(["stoneCladding", "brick", "boards", "planks", "tiles"]);
/** Rows painted per turn even when the browser has no idle time to give, so painting still finishes on a busy page. */
const MIN_ROWS = 8;

type Deadline = { timeRemaining: () => number };

/**
 * Waits for the browser to be idle and returns how long it may be used for.
 * Where there are no idle callbacks (Node, older Safari) it waits a task and
 * allows a few milliseconds.
 */
const idleTurn = () => new Promise<Deadline>((resolve) => {
  const idle = (globalThis as { requestIdleCallback?: (callback: (deadline: Deadline) => void, options?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(resolve, { timeout: 120 });
  else setTimeout(() => { const until = Date.now() + 6; resolve({ timeRemaining: () => until - Date.now() }); }, 0);
});

function textureFor(pattern: TexturePattern) {
  const cached = cache.get(pattern);
  if (cached) return cached;
  const made = paintTexture(pattern);
  cache.set(pattern, made);
  return made;
}

async function paintTexture(pattern: TexturePattern) {
  // Patterns with joints need the resolution to keep them crisp; noise does not.
  const size = FINE.has(pattern) ? 512 : 256;
  const data = new Uint8Array(size * size * 4);
  const paint = painters[pattern];
  // Paint for as long as each idle period allows, then wait for the next.
  let deadline = await idleTurn();
  let rows = 0;
  for (let y = 0; y < size; y += 1) {
    if (rows >= MIN_ROWS && deadline.timeRemaining() < 1) { deadline = await idleTurn(); rows = 0; }
    rows += 1;
    for (let x = 0; x < size; x += 1) {
      const [colour, height] = paint((x + .5) / size, (y + .5) / size);
      const at = (y * size + x) * 4;
      data[at] = Math.max(0, Math.min(255, Math.round(colour * 255)));
      data[at + 1] = Math.max(0, Math.min(255, Math.round(height * 255)));
      data[at + 2] = Math.round(fbm((x + .5) / size, (y + .5) / size, 2, 3, 7) * 255);
      data[at + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  // Data, not colour: the shader reads it as a multiplier and a height.
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------------------
// Triplanar shading
// ---------------------------------------------------------------------------

const VERTEX_PARS = /* glsl */ `
varying vec3 vTriWorld;
varying vec3 vTriNormal;`;

const VERTEX_MAIN = /* glsl */ `
vTriWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vTriNormal = normalize( mat3( modelMatrix ) * objectNormal );`;

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vTriWorld;
varying vec3 vTriNormal;
uniform sampler2D uTriTexture;
uniform float uTriInvScale;
uniform float uTriStrength;
uniform float uTriBump;

// The pattern seen down each axis, blended by how squarely the face looks down it.
vec4 triSample( float invScale ) {
  vec3 w = pow( abs( normalize( vTriNormal ) ), vec3( 4.0 ) );
  w /= ( w.x + w.y + w.z );
  vec3 p = vTriWorld * invScale;
  return texture2D( uTriTexture, p.zy ) * w.x + texture2D( uTriTexture, p.xz ) * w.y + texture2D( uTriTexture, p.xy ) * w.z;
}

// Bump mapping of unparametrised surfaces (Mikkelsen), as three.js does for bumpMap.
vec3 triPerturbNormal( vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir ) {
  vec3 sigmaX = normalize( dFdx( surfPos ) );
  vec3 sigmaY = normalize( dFdy( surfPos ) );
  vec3 r1 = cross( sigmaY, surfNorm );
  vec3 r2 = cross( surfNorm, sigmaX );
  float det = dot( sigmaX, r1 ) * faceDir;
  vec3 grad = sign( det ) * ( dHdxy.x * r1 + dHdxy.y * r2 );
  return normalize( abs( det ) * surfNorm - grad );
}`;

const FRAGMENT_COLOUR = /* glsl */ `
#include <map_fragment>
vec4 triTexel = triSample( uTriInvScale );
float triShade = 1.0 + ( triTexel.r - 0.5 ) * 2.0 * uTriStrength;
#ifdef TRI_MACRO
  // Slow drifts in tone across open ground, so the small tile never reads as a grid. Read from
  // the smooth channel: sampling the pattern itself this large would blow pebbles up to stones.
  triShade *= 1.0 + ( triSample( uTriInvScale * 0.071 ).b - 0.5 ) * 0.9;
#endif
diffuseColor.rgb *= triShade;`;

const FRAGMENT_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
if ( uTriBump > 0.0 ) {
  vec2 triDh = vec2( dFdx( triTexel.g ), dFdy( triTexel.g ) ) * uTriBump;
  normal = triPerturbNormal( - vViewPosition, normal, triDh, faceDirection );
}`;

/**
 * Gives a plan material a world-space surface texture. The material renders in
 * its plain colour until the texture is painted, then recompiles with it; the
 * texture only varies that colour, so the change is a settling-in, not a jump.
 */
export function applySurfaceTexture(material: MeshStandardMaterial, surface: SurfaceTexture) {
  void textureFor(surface.pattern).then((texture) => attach(material, surface, texture));
}

function attach(material: MeshStandardMaterial, surface: SurfaceTexture, texture: DataTexture) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTriTexture = { value: texture };
    shader.uniforms.uTriInvScale = { value: 1 / surface.scale };
    shader.uniforms.uTriStrength = { value: surface.strength ?? .5 };
    shader.uniforms.uTriBump = { value: surface.bump ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${VERTEX_PARS}`)
      .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>${VERTEX_MAIN}`);
    shader.fragmentShader = `${surface.macro ? "#define TRI_MACRO\n" : ""}${shader.fragmentShader}`
      .replace("#include <common>", `#include <common>${FRAGMENT_PARS}`)
      .replace("#include <map_fragment>", FRAGMENT_COLOUR)
      .replace("#include <normal_fragment_maps>", FRAGMENT_NORMAL);
  };
  // Materials with the same shader code share one compiled program; each keeps its own uniforms.
  material.customProgramCacheKey = () => `plan-surface-${surface.macro ? "macro" : "plain"}`;
  material.needsUpdate = true;
}
