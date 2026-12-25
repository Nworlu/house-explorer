import type { ReconstructionJob, ReconstructionProvider, ReconstructionResult } from "./types";

/**
 * Real photogrammetry via KIRI Engine (kiriengine.app). Talks only to this app's
 * own /api/reconstruction/kiri/* routes — never to KIRI directly — so the API key
 * stays server-side and out of the client bundle.
 *
 * Unlike the proxy, this returns real geometry with no floor, room or hotspot
 * structure: KIRI reconstructs a mesh, it does not segment a house into rooms.
 * Everything structural goes into needsReview for the Structure editor to fill in.
 */
export const kiriProvider: ReconstructionProvider = {
  id: "kiri",
  label: "KIRI Engine (photogrammetry)",
  // KIRI's API rejects a job under 20 photos regardless of category mix — see
  // https://docs.kiriengine.app, Photo Scan / Image Upload.
  capturePolicy: { consumesCaptures: true, requiredCategories: ["exterior", "living"], minimumTotalCaptures: 20 },

  async start({ files }): Promise<ReconstructionJob> {
    const body = new FormData();
    for (const item of files) body.append("imagesFiles", item.file, item.file.name);
    const response = await fetch("/api/reconstruction/kiri/start", { method: "POST", body });
    const data = await response.json();
    if (!response.ok) return { id: "", status: "failed", progress: 0, error: data.error ?? "Upload failed" };
    return { id: data.jobId, status: "queued", progress: 5 };
  },

  async poll(jobId): Promise<ReconstructionJob> {
    const response = await fetch(`/api/reconstruction/kiri/status?jobId=${encodeURIComponent(jobId)}`);
    const data = await response.json();
    if (!response.ok) return { id: jobId, status: "failed", progress: 0, error: data.error ?? "Status check failed" };
    return { id: jobId, status: data.status, progress: data.progress };
  },

  async collect(jobId): Promise<ReconstructionResult> {
    const response = await fetch(`/api/reconstruction/kiri/result?jobId=${encodeURIComponent(jobId)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not retrieve the reconstructed model");
    return {
      modelUrl: data.modelUrl,
      source: "photogrammetry",
      floors: [],
      rooms: [],
      hotspots: [],
      cameraPresets: [{ id: "exterior-front", name: "Exterior overview", camera: { position: [15, 8.8, 17], target: [0, 2.7, 0.4] } }],
      needsReview: [
        "This geometry has no floors or rooms yet — assign mesh groups to floors in the structure editor",
        "Frame and save a camera view for every room a buyer should be able to select",
        "The exterior camera above is a generic default, not derived from this model — reframe it",
        "Reconstructed meshes rarely arrive named by room; check what the structure editor's mesh groups actually contain before assigning them",
      ],
    };
  },
};
