const SH_C0 = 0.28209479177387814;
const MAX_SPLATS = 3_000_000;

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function headerEnd(bytes: Uint8Array) {
  const marker = [101, 110, 100, 95, 104, 101, 97, 100, 101, 114]; // end_header
  const limit = Math.min(bytes.length - marker.length, 2_000_000);
  for (let i = 0; i <= limit; i += 1) {
    let matched = true;
    for (let j = 0; j < marker.length; j += 1) if (bytes[i + j] !== marker[j]) { matched = false; break; }
    if (!matched) continue;
    let end = i + marker.length;
    if (bytes[end] === 13) end += 1;
    if (bytes[end] === 10) end += 1;
    return end;
  }
  throw new Error("This PLY is missing its header.");
}

function typeSize(type: string) {
  switch (type) {
    case "char": case "uchar": case "int8": case "uint8": return 1;
    case "short": case "ushort": case "int16": case "uint16": return 2;
    case "int": case "uint": case "int32": case "uint32": case "float": case "float32": return 4;
    case "double": case "float64": return 8;
    default: throw new Error(`Unsupported PLY property type "${type}".`);
  }
}

function readProp(view: DataView, offset: number, type: string) {
  switch (type) {
    case "float": case "float32": return view.getFloat32(offset, true);
    case "double": case "float64": return view.getFloat64(offset, true);
    case "uchar": case "uint8": return view.getUint8(offset);
    case "char": case "int8": return view.getInt8(offset);
    case "ushort": case "uint16": return view.getUint16(offset, true);
    case "short": case "int16": return view.getInt16(offset, true);
    case "uint": case "uint32": return view.getUint32(offset, true);
    case "int": case "int32": return view.getInt32(offset, true);
    default: throw new Error(`Unsupported PLY property type "${type}".`);
  }
}

/**
 * Packs a binary 3D Gaussian splat PLY into the .splat layout drei's viewer reads.
 * Positions and rotations are both stored as the PLY has them; the viewer applies
 * its own axis flip to both.
 */
export function plyToSplat(buffer: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(buffer);
  const dataStart = headerEnd(bytes);
  const header = new TextDecoder().decode(bytes.subarray(0, dataStart));
  if (!header.startsWith("ply")) throw new Error("This file is not a PLY.");
  if (!/format binary_little_endian 1\.0/.test(header)) throw new Error("Export a binary little-endian PLY. ASCII splat files cannot be shown here.");

  const props: { name: string; type: string; size: number }[] = [];
  let vertexCount = 0;
  let inVertex = false;
  for (const line of header.split(/\r?\n/)) {
    if (line.startsWith("element ")) {
      inVertex = line.startsWith("element vertex ");
      if (inVertex) vertexCount = Number(line.split(/\s+/)[2]);
      continue;
    }
    if (!inVertex || !line.startsWith("property ")) continue;
    const parts = line.trim().split(/\s+/);
    if (parts[1] === "list") throw new Error("This PLY is a regular mesh, not a gaussian splat.");
    props.push({ type: parts[1], name: parts[2], size: typeSize(parts[1]) });
  }

  const required = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];
  const names = new Set(props.map((prop) => prop.name));
  const missing = required.filter((name) => !names.has(name));
  if (missing.length) throw new Error("This PLY is not a gaussian splat. Export a .splat file, or a 3DGS .ply from Polycam or Scaniverse.");
  if (!Number.isFinite(vertexCount) || vertexCount < 1) throw new Error("This splat has no points.");
  if (vertexCount > MAX_SPLATS) throw new Error("This splat is too large to view in the browser. Export a smaller capture.");

  const stride = props.reduce((sum, prop) => sum + prop.size, 0);
  if (dataStart + vertexCount * stride > buffer.byteLength) throw new Error("This PLY is incomplete.");

  const view = new DataView(buffer);
  const out = new ArrayBuffer(vertexCount * 32);
  const outFloat = new Float32Array(out);
  const outBytes = new Uint8Array(out);

  // A 3DGS PLY carries ~62 properties per point; only these 14 are read, at
  // offsets worked out once rather than per point.
  const offsets: Record<string, number> = {};
  let running = 0;
  for (const prop of props) { offsets[prop.name] = running; running += prop.size; }
  const field = (name: string) => ({ offset: offsets[name], type: props.find((prop) => prop.name === name)!.type });
  const fields = required.map(field);
  const values = new Float64Array(required.length);
  const [X, Y, Z, DC0, DC1, DC2, OPACITY, S0, S1, S2, R0, R1, R2, R3] = required.map((_, index) => index);

  for (let i = 0; i < vertexCount; i += 1) {
    const row = dataStart + i * stride;
    for (let f = 0; f < fields.length; f += 1) values[f] = readProp(view, row + fields[f].offset, fields[f].type);
    const length = Math.hypot(values[R0], values[R1], values[R2], values[R3]) || 1;
    const base = i * 8;
    outFloat[base] = values[X];
    outFloat[base + 1] = values[Y];
    outFloat[base + 2] = values[Z];
    outFloat[base + 3] = Math.exp(values[S0]);
    outFloat[base + 4] = Math.exp(values[S1]);
    outFloat[base + 5] = Math.exp(values[S2]);
    const colorAt = i * 32 + 24;
    outBytes[colorAt] = clampByte((0.5 + SH_C0 * values[DC0]) * 255);
    outBytes[colorAt + 1] = clampByte((0.5 + SH_C0 * values[DC1]) * 255);
    outBytes[colorAt + 2] = clampByte((0.5 + SH_C0 * values[DC2]) * 255);
    outBytes[colorAt + 3] = clampByte((1 / (1 + Math.exp(-values[OPACITY]))) * 255);
    // The standard .splat order, rot_0..rot_3 (w, x, y, z), with no sign changes.
    // drei's loader flips both positions and rotations itself; pre-flipping the
    // rotation here would leave every splat turned against its position.
    const rotAt = i * 32 + 28;
    outBytes[rotAt] = clampByte((values[R0] / length) * 128 + 128);
    outBytes[rotAt + 1] = clampByte((values[R1] / length) * 128 + 128);
    outBytes[rotAt + 2] = clampByte((values[R2] / length) * 128 + 128);
    outBytes[rotAt + 3] = clampByte((values[R3] / length) * 128 + 128);
  }
  return out;
}

/** A .splat file is raw 32-byte records. Anything else is rejected before the viewer tries to parse it. */
export function assertSplat(buffer: ArrayBuffer, filename: string): ArrayBuffer {
  const bytes = new Uint8Array(buffer, 0, Math.min(3, buffer.byteLength));
  const looksLikePly = bytes[0] === 112 && bytes[1] === 108 && bytes[2] === 121;
  if (looksLikePly || filename.toLowerCase().endsWith(".ply")) return plyToSplat(buffer);
  if (buffer.byteLength < 32 || buffer.byteLength % 32 !== 0) throw new Error("This walk file is not a .splat capture or a gaussian-splat .ply.");
  if (buffer.byteLength / 32 > MAX_SPLATS) throw new Error("This splat is too large to view in the browser. Export a smaller capture.");
  return buffer;
}
