import { Box3, Vector3 } from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { CameraConfig } from "@/features/explorer/types/property";

/**
 * The decoders drei's useGLTF turns on by default, at the same decoder path, so a
 * compressed GLB that the explorer can show is never rejected here first.
 */
const DRACO_DECODER_PATH = "https://www.gstatic.com/draco/versioned/decoders/1.5.5/";

/** Frames the exterior camera on whatever bounds the supplied GLB actually has. */
export async function frameModel(buffer: ArrayBuffer): Promise<CameraConfig> {
  const draco = new DRACOLoader().setDecoderPath(DRACO_DECODER_PATH);
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  let scene;
  try {
    scene = (await loader.parseAsync(buffer.slice(0), "")).scene;
  } catch {
    throw new Error("This file is not a readable GLB. Export a single .glb from Blender or Polycam.");
  } finally {
    draco.dispose();
  }
  const box = new Box3().setFromObject(scene);
  if (box.isEmpty()) throw new Error("This GLB has no visible geometry.");
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const span = Math.max(size.x, size.y, size.z, 1);
  return {
    position: [center.x + span * 0.85, center.y + span * 0.5, center.z + span],
    target: [center.x, center.y, center.z],
  };
}
