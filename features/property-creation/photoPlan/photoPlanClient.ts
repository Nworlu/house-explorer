import type { HousePlan } from "@/features/explorer/types/housePlan";
import { buildPlanModel } from "@/features/explorer/utils/planGeometry";
import { layoutPlan } from "@/features/explorer/utils/planLayout";
import type { PropertyDraft } from "../types/propertyCreation";
import { exportGlb } from "../utils/exportGlb";
import { photoPlanFrom } from "./layoutToPlan";

/** Claude reads images at up to this many pixels on the long edge; larger ones are only scaled down on arrival. */
const LONG_EDGE = 1568;

/**
 * Re-encodes an image as a JPEG no larger than Claude reads it, so a phone photo
 * of any size fits the API's per-image limit. Fails on formats the browser
 * cannot open, such as HEIC outside Safari.
 */
export async function prepareImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This photo could not be opened in this browser. Save it as a JPG or PNG and try again.");
  }
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", .88));
  if (!blob) throw new Error("This photo could not be prepared for upload.");
  return blob;
}

export type PhotoPlan = { plan: HousePlan; observations: string; notes: string[] };

/** Sends the photo, and the floor plan if there is one, to Claude through the server, and returns the house it drew. */
export async function requestPhotoPlan(input: { photo: File; floorplan?: File; draft: PropertyDraft }): Promise<PhotoPlan> {
  const body = new FormData();
  body.append("photo", await prepareImage(input.photo), "photo.jpg");
  if (input.floorplan) {
    const isPdf = input.floorplan.type === "application/pdf" || input.floorplan.name.toLowerCase().endsWith(".pdf");
    if (isPdf) body.append("floorplan", new Blob([input.floorplan], { type: "application/pdf" }), "floorplan.pdf");
    else body.append("floorplan", await prepareImage(input.floorplan), "floorplan.jpg");
  }
  const { title, location, description, bedrooms, floors } = input.draft;
  body.append("details", JSON.stringify({ title, location, description, bedrooms, floors }));

  const response = await fetch("/api/plan/from-photo", { method: "POST", body });
  const data = await response.json().catch(() => ({})) as Partial<PhotoPlan> & { error?: string };
  if (!response.ok || !data.plan) throw new Error(typeof data.error === "string" ? data.error : "The house could not be drawn from this photo.");
  return { plan: data.plan, observations: data.observations ?? "", notes: data.notes ?? [] };
}

/**
 * In development, the photo slot also takes a layout .json: the same layout
 * Claude returns from a photo, written some other way (for instance by Claude
 * Code, reading the photo in a chat). It skips the paid API call and builds the
 * house exactly as a live call would. Production builds accept photos only.
 */
export const LAYOUT_FILES_ALLOWED = process.env.NODE_ENV !== "production";
export const isLayoutFile = (file: File) => file.name.toLowerCase().endsWith(".json");

/** Reads a layout file, throwing a message the studio can show if it is not one. */
export async function planFromLayoutFile(file: File, draft: PropertyDraft): Promise<PhotoPlan> {
  let raw: unknown;
  try { raw = JSON.parse(await file.text()); } catch { throw new Error(`${file.name} is not valid JSON.`); }
  return photoPlanFrom(raw, { bedrooms: draft.bedrooms || undefined, floors: draft.floors || undefined });
}

/**
 * The plan as a GLB, for the studio's editors, which load models from files. The
 * explorer builds the plan itself. The plot and driveway are left out: they run
 * tens of metres past the house and only look right faded into the explorer's haze.
 */
export async function exportPlanGlb(plan: HousePlan): Promise<Blob> {
  const parts = layoutPlan(plan).parts.filter((part) => !part.name.startsWith("SitePlot") && !part.name.startsWith("SiteDriveway"));
  const model = buildPlanModel(parts, plan.finishes, { textured: false });
  try {
    return await exportGlb(model.group);
  } finally {
    model.dispose();
  }
}
