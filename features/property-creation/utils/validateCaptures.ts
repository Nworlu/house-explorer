import type { CaptureFile, CaptureRequirement, CaptureValidationIssue, CaptureValidationReport } from "../types/propertyCreation";
import type { CapturePolicy } from "../reconstruction/types";

const IMAGE_LIMIT = 25 * 1024 * 1024;
const VIDEO_LIMIT = 500 * 1024 * 1024;
// Below this in either axis, an image has nothing a reconstruction engine can use —
// this is what actually caught a browser session still holding synthetic gate-testing
// fixtures that had passed every other check, including the total-count minimum.
const MIN_IMAGE_DIMENSION = 400;

function supported(item: CaptureFile) {
  const type = item.file.type.toLowerCase();
  const name = item.file.name.toLowerCase();
  return item.category === "floorplan" ? type.startsWith("image/") || type === "application/pdf" || name.endsWith(".pdf") : type.startsWith("image/") || type.startsWith("video/");
}

function readableSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Requirements arrive with their minimums already scaled to the draft, so this is the
 * only place a shortfall is decided. What actually *blocks* comes from the provider:
 * a pipeline that never opens the files has no grounds to hold anyone up over them.
 */
export function validateCaptures(files: CaptureFile[], requirements: Array<CaptureRequirement & { count: number }>, policy: CapturePolicy): CaptureValidationReport {
  const issues: CaptureValidationIssue[] = [];
  const seen = new Set<string>();
  let duplicateFiles = 0;
  files.forEach((item) => {
    const key = `${item.file.name.toLowerCase()}:${item.file.size}:${item.file.lastModified}`;
    if (seen.has(key)) duplicateFiles += 1;
    seen.add(key);
    if (!supported(item)) issues.push({ id: `type-${item.id}`, severity: "error", category: item.category, title: `${item.file.name} cannot be used`, detail: "Use JPG, PNG, WEBP, HEIC, MP4, MOV, or a PDF floor plan." });
    const limit = item.file.type.startsWith("video/") ? VIDEO_LIMIT : IMAGE_LIMIT;
    if (item.file.size > limit) issues.push({ id: `size-${item.id}`, severity: "error", category: item.category, title: `${item.file.name} is too large`, detail: `This file is ${readableSize(item.file.size)}. Use images under 25 MB and videos under 500 MB.` });
    if (item.file.size === 0) issues.push({ id: `empty-${item.id}`, severity: "error", category: item.category, title: `${item.file.name} is empty`, detail: "Remove it and upload the original file again." });
    // Dimensions resolve asynchronously after upload; undefined means "not measured yet",
    // not "too small" — don't flag a file before its own probe has had a chance to run.
    if (policy.consumesCaptures && item.width !== undefined && item.height !== undefined && item.category !== "floorplan" && (item.width < MIN_IMAGE_DIMENSION || item.height < MIN_IMAGE_DIMENSION)) {
      issues.push({ id: `dimensions-${item.id}`, severity: "error", category: item.category, title: `${item.file.name} is too small to reconstruct`, detail: `This image is ${item.width}×${item.height}px. Use the original photo from your camera, not a thumbnail or a placeholder.` });
    }
  });
  if (!files.length && policy.consumesCaptures) issues.push({ id: "no-media", severity: "error", title: "No property media supplied", detail: "Add at least one exterior and one interior capture before processing." });
  if (policy.minimumTotalCaptures && files.length > 0 && files.length < policy.minimumTotalCaptures) {
    const short = policy.minimumTotalCaptures - files.length;
    issues.push({ id: "total-minimum", severity: "error", title: `${short} more ${short === 1 ? "capture" : "captures"} needed`, detail: `The reconstruction service requires at least ${policy.minimumTotalCaptures} photos per property, regardless of category mix.` });
  }
  if (duplicateFiles) issues.push({ id: "duplicates", severity: "warning", title: `${duplicateFiles} duplicate ${duplicateFiles === 1 ? "file" : "files"} detected`, detail: "Duplicates do not improve reconstruction coverage and will be ignored by the production worker." });
  requirements.forEach((requirement) => {
    if (!requirement.minimum || requirement.count >= requirement.minimum) return;
    const missing = requirement.minimum - requirement.count;
    const blocking = policy.requiredCategories.includes(requirement.id);
    issues.push({ id: `coverage-${requirement.id}`, category: requirement.id, severity: blocking ? "error" : "warning", title: `${requirement.label} needs ${missing} more ${missing === 1 ? "capture" : "captures"}`, detail: blocking ? "This space anchors the reconstruction and must be present." : "You can continue with a preview, but this area may contain gaps or incorrect geometry." });
  });
  if (!files.some((item) => item.category === "floorplan")) issues.push({ id: "floorplan", category: "floorplan", severity: "warning", title: "No floor plan supplied", detail: "Optional, but a plan improves scale, wall alignment, and floor relationships." });
  const blockingIssues = issues.filter((issue) => issue.severity === "error").length;
  if (!policy.consumesCaptures) issues.unshift({ id: "proxy-preview", severity: "ready", title: policy.standInNote?.title ?? "This preview does not read your captures", detail: policy.standInNote?.detail ?? "The model is a stand-in asset, so nothing below can hold you up. These notes describe the set you would need once reconstruction is connected." });
  else if (!issues.length) issues.push({ id: "ready", severity: "ready", title: "Capture set ready", detail: "Required spaces, file formats, and upload sizes passed preflight." });
  return { totalFiles: files.length, totalBytes: files.reduce((sum, item) => sum + item.file.size, 0), duplicateFiles, blockingIssues, issues };
}
