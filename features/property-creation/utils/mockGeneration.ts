import type { Property } from "@/features/explorer/types/property";
import type { CaptureFile, PropertyDraft } from "../types/propertyCreation";
import { getReconstructionProvider, type ReconstructionJob } from "../reconstruction";
import { createGeneratedProperty, type ReconstructionSummary } from "./localCreationRepository";

export type MockGenerationResult = {
  propertyId: string;
  modelUrl: string;
  roomCount: number;
  confidence: number;
  property: Property;
  reconstruction: ReconstructionSummary;
};

/** Runs the configured reconstruction provider and folds its output into a Property. */
export async function generatePropertyPreview(draft: PropertyDraft, files: CaptureFile[] = [], onStage?: (job: ReconstructionJob) => void): Promise<MockGenerationResult> {
  const provider = getReconstructionProvider();
  const job = await provider.start({ draft, files });
  let current = job;
  while (current.status !== "succeeded" && current.status !== "failed") {
    await new Promise((resolve) => window.setTimeout(resolve, 200));
    current = await provider.poll(job.id);
    onStage?.(current);
  }
  if (current.status === "failed") throw new Error(current.error ?? "Reconstruction failed");
  const reconstruction = await provider.collect(job.id);
  const property = createGeneratedProperty(draft, reconstruction);
  return {
    propertyId: property.id,
    modelUrl: property.modelUrl,
    roomCount: reconstruction.rooms.length,
    confidence: reconstruction.source === "proxy" ? 0 : 92,
    property,
    reconstruction: { source: reconstruction.source, needsReview: reconstruction.needsReview },
  };
}
