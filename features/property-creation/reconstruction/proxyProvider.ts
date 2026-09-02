import { courtyardFloors, courtyardModelUrl } from "@/features/explorer/utils/courtyardModel";
import type { ReconstructionInput, ReconstructionProvider, ReconstructionResult } from "./types";

const jobs = new Map<string, { input: ReconstructionInput; startedAt: number }>();

/**
 * Stands in until a real reconstruction service is connected. It does not look at
 * the captures: it returns the courtyard model as a proxy, so everything it reports
 * is declared as needing review rather than presented as detected.
 */
export const proxyProvider: ReconstructionProvider = {
  id: "proxy",
  label: "Preview proxy (no reconstruction)",
  // It never opens the files, so it has no grounds to demand any.
  capturePolicy: { consumesCaptures: false, requiredCategories: [] },

  async start(input) {
    const id = `proxy-${crypto.randomUUID().slice(0, 8)}`;
    jobs.set(id, { input, startedAt: Date.now() });
    return { id, status: "queued", progress: 0 };
  },

  // Non-blocking, like a real job API: the caller polls until it settles.
  async poll(id) {
    const job = jobs.get(id);
    if (!job) return { id, status: "failed", progress: 0, error: "Unknown job" };
    const elapsed = Date.now() - job.startedAt;
    if (elapsed < 400) return { id, status: "queued", progress: 10 };
    if (elapsed < 1400) return { id, status: "reconstructing", progress: 55 };
    if (elapsed < 1900) return { id, status: "optimizing", progress: 85 };
    return { id, status: "succeeded", progress: 100 };
  },

  async collect(id): Promise<ReconstructionResult> {
    const job = jobs.get(id);
    if (!job) throw new Error("Unknown reconstruction job");
    const { draft } = job.input;
    // The proxy asset has two floors. Claiming more would describe a model that
    // cannot show them, so the draft's floor count is clamped to what exists.
    const floors = courtyardFloors.slice(0, Math.max(1, Math.min(draft.floors, courtyardFloors.length)));
    return {
      modelUrl: courtyardModelUrl,
      source: "proxy",
      floors,
      rooms: [],
      hotspots: [],
      cameraPresets: [{ id: "exterior-front", name: "Exterior overview", camera: { position: [15, 8.8, 17], target: [0, 2.7, 0.4] } }],
      needsReview: [
        "Geometry is a stand-in asset — no model was built from these captures",
        `Name and place the rooms (${draft.bedrooms} bedrooms expected from the brief)`,
        "Frame a camera view for each room",
        "Confirm which meshes belong to each floor",
        "Measure the interior area",
      ],
    };
  },
};
