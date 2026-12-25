import type { Group } from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

/** Packs a built model into one binary GLB, keeping mesh names so floors and the cutaway still find their parts. */
export async function exportGlb(group: Group): Promise<Blob> {
  group.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const data = await exporter.parseAsync(group, { binary: true, onlyVisible: true });
  if (!(data instanceof ArrayBuffer)) throw new Error("The model could not be exported.");
  return new Blob([data], { type: "model/gltf-binary" });
}
