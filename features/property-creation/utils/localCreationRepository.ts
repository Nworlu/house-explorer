import type { Property } from "@/features/explorer/types/property";
import type { ReconstructionResult } from "../reconstruction/types";
import type { CaptureCategory, CaptureFile, PropertyDraft, SavedCreationSession } from "../types/propertyCreation";

const SESSION_KEY = "homeview:creation-session:v1";
const PROPERTY_PREFIX = "homeview:property:";
const DB_NAME = "homeview-captures";
const STORE_NAME = "files";

type StoredFile = { id: string; category: CaptureCategory; file: File };

/** `photo` is absent from drafts saved before photo-to-plan existed. */
export type StoredSources = { model: File | null; photo?: File | null; scanName: string | null; scanText: string | null; splat: File | null };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id" });
      if (!db.objectStoreNames.contains("sources")) db.createObjectStore("sources");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveSources(sources: StoredSources) {
  const db = await openDb();
  const transaction = db.transaction("sources", "readwrite");
  transaction.objectStore("sources").put(sources, "draft");
  await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
  db.close();
}

export async function loadSources(): Promise<StoredSources | null> {
  const db = await openDb();
  const request = db.transaction("sources", "readonly").objectStore("sources").get("draft");
  const record = await new Promise<StoredSources | undefined>((resolve, reject) => { request.onsuccess = () => resolve(request.result as StoredSources | undefined); request.onerror = () => reject(request.error); });
  db.close();
  return record ?? null;
}

export async function clearSources() {
  const db = await openDb();
  const transaction = db.transaction("sources", "readwrite");
  transaction.objectStore("sources").delete("draft");
  await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
  db.close();
}

export function saveSession(session: SavedCreationSession) { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); }
export function loadSession(): SavedCreationSession | null { const value = localStorage.getItem(SESSION_KEY); return value ? JSON.parse(value) as SavedCreationSession : null; }
export function clearSession() { localStorage.removeItem(SESSION_KEY); }

export async function saveCaptureFiles(files: CaptureFile[]) {
  const db = await openDb();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  store.clear();
  files.forEach(({ id, category, file }) => store.put({ id, category, file } satisfies StoredFile));
  await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
  db.close();
}

export async function loadCaptureFiles(): Promise<CaptureFile[]> {
  const db = await openDb();
  const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
  const records = await new Promise<StoredFile[]>((resolve, reject) => { request.onsuccess = () => resolve(request.result as StoredFile[]); request.onerror = () => reject(request.error); });
  db.close();
  return records.map((record) => ({ ...record, previewUrl: record.file.type.startsWith("image/") ? URL.createObjectURL(record.file) : undefined }));
}

export function saveGeneratedProperty(property: Property) { localStorage.setItem(`${PROPERTY_PREFIX}${property.id}`, JSON.stringify(property)); }
export function loadGeneratedProperty(id: string): Property | null { const value = localStorage.getItem(`${PROPERTY_PREFIX}${id}`); return value ? JSON.parse(value) as Property : null; }

export function slugify(value: string) { return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "property"; }

const REVIEW_PREFIX = "homeview:review:";
export type ReconstructionSummary = Pick<ReconstructionResult, "source" | "needsReview">;

export function saveReconstructionSummary(id: string, summary: ReconstructionSummary) { localStorage.setItem(`${REVIEW_PREFIX}${id}`, JSON.stringify(summary)); }
export function loadReconstructionSummary(id: string): ReconstructionSummary | null {
  try { const value = localStorage.getItem(`${REVIEW_PREFIX}${id}`); return value ? JSON.parse(value) as ReconstructionSummary : null; } catch { return null; }
}

/**
 * Folds a reconstruction result into a Property. Only what the provider actually
 * established is carried over; rooms it could not segment stay empty for the
 * editor rather than being invented from the brief.
 */
export function createGeneratedProperty(draft: PropertyDraft, reconstruction: ReconstructionResult): Property {
  const id = `${slugify(draft.title)}-${crypto.randomUUID().slice(0, 6)}`;
  return {
    id, slug: id, name: draft.title, location: draft.location,
    description: draft.description || "Generated property preview.",
    modelUrl: reconstruction.modelUrl,
    thumbnailUrl: "/images/courtyard-house.webp",
    area: 0,
    bedrooms: draft.bedrooms,
    floors: reconstruction.floors,
    rooms: reconstruction.rooms,
    hotspots: reconstruction.hotspots,
    cameraPresets: reconstruction.cameraPresets,
  };
}
