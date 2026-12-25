"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Property } from "@/features/explorer/types/property";
import { buildDollhouse, buildStage } from "../dollhouse/buildDollhouse";
import { parseScan } from "../dollhouse/parseScan";
import { getReconstructionProvider } from "../reconstruction";
import type { ReconstructionSummary } from "../utils/localCreationRepository";
import { clearSession, clearSources, loadCaptureFiles, loadGeneratedProperty, loadReconstructionSummary, loadSession, loadSources, saveCaptureFiles, saveGeneratedProperty, saveReconstructionSummary, saveSession, saveSources, slugify } from "../utils/localCreationRepository";
import { createAuthoredProperty } from "../utils/authoredProperty";
import { frameModel } from "../utils/frameModel";
import { generatePropertyPreview, type MockGenerationResult } from "../utils/mockGeneration";
import { saveGallery, saveGeneratedFile, saveSplatFile } from "../utils/saveMedia";
import { getCaptureRequirements } from "../utils/captureRequirements";
import { exportPlanGlb, isLayoutFile, LAYOUT_FILES_ALLOWED, planFromLayoutFile, requestPhotoPlan } from "../photoPlan/photoPlanClient";
import { derivePlanProperty } from "@/features/explorer/utils/planDerive";
import { validateCaptures } from "../utils/validateCaptures";
import type { CapturePolicy } from "../reconstruction/types";
import type { CaptureCategory, CaptureFile, CreationStep, GenerationStatus, PropertyDraft } from "../types/propertyCreation";

const initialDraft: PropertyDraft = { title: "", location: "", description: "", bedrooms: 4, floors: 2 };
const SPLAT_NOTE = "The walk view is a separate capture. It is not aligned to the architectural model.";

const AUTHORED_REVIEW = [
  "This geometry was supplied as a GLB. Floors and rooms were not detected from it.",
  "Assign each mesh group to a floor, then frame a camera for every room a buyer should enter.",
  "The exterior camera was framed to the model's bounds. Adjust it if the first view feels wrong.",
];

export function usePropertyCreation() {
  const [step, setStep] = useState<CreationStep>("details");
  const [draft, setDraft] = useState<PropertyDraft>(initialDraft);
  const [files, setFiles] = useState<CaptureFile[]>([]);
  const filesRef = useRef<CaptureFile[]>([]);
  const [modelFile, setModelFileState] = useState<File | null>(null);
  /** A photograph of the house that Claude draws a plan from. Like a GLB or a scan, it decides the geometry. */
  const [housePhoto, setHousePhotoState] = useState<File | null>(null);
  const [scan, setScan] = useState<{ name: string; data: unknown } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [splatFile, setSplatFile] = useState<File | null>(null);
  const [status, setStatus] = useState<GenerationStatus>("idle");
  const [failureDetail, setFailureDetail] = useState<string | null>(null);
  const [result, setResult] = useState<MockGenerationResult | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const coverage = useMemo(() => getCaptureRequirements(draft).map((item) => ({ ...item, count: files.filter((file) => file.category === item.id).length })), [draft, files]);
  const requiredTotal = coverage.reduce((sum, item) => sum + item.minimum, 0);
  const capturedTotal = coverage.reduce((sum, item) => sum + Math.min(item.count, item.minimum), 0);
  const coveragePercent = Math.round((capturedTotal / requiredTotal) * 100);
  const missing = coverage.filter((item) => item.minimum > 0 && item.count < item.minimum);

  const capturePolicy = useMemo<CapturePolicy>(() => {
    if (scan || modelFile) return { consumesCaptures: false, requiredCategories: [], standInNote: { title: "The model comes from the file you attached", detail: "Photos are saved with the listing. They are not rebuilt into geometry, so the coverage notes do not block a preview." } };
    if (housePhoto) return { consumesCaptures: false, requiredCategories: [], standInNote: { title: "The house is drawn from your photo", detail: "Claude reads the photo of the house, and the floor plan if you added one, and lays out the rooms. The other photos become the listing gallery, so the coverage notes do not block a preview." } };
    if (splatFile) return { consumesCaptures: false, requiredCategories: [], standInNote: { title: "A walk capture is attached", detail: "The explorer can open this as a photoreal walk. Add a GLB or a room scan if you also want floors and rooms. Photos stay on the listing." } };
    return getReconstructionProvider().capturePolicy;
  }, [housePhoto, modelFile, scan, splatFile]);

  const validation = useMemo(() => {
    const report = validateCaptures(files, coverage, capturePolicy);
    if (!scanError) return report;
    return { ...report, blockingIssues: report.blockingIssues + 1, issues: [...report.issues, { id: "scan", severity: "error" as const, title: "The scan file could not be read", detail: scanError }] };
  }, [capturePolicy, coverage, files, scanError]);

  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => () => filesRef.current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl)), []);
  useEffect(() => {
    const restore = async () => {
      const session = loadSession();
      const storedFiles = await loadCaptureFiles();
      const sources = await loadSources();
      setFiles(storedFiles);
      if (sources?.model) setModelFileState(sources.model);
      if (sources?.photo) setHousePhotoState(sources.photo);
      if (sources?.splat) setSplatFile(sources.splat);
      if (sources?.scanText) {
        try {
          const data = JSON.parse(sources.scanText) as unknown;
          parseScan(data);
          setScan({ name: sources.scanName ?? "scan.json", data });
        } catch (error) {
          setScanError(error instanceof Error ? error.message : "The stored scan could not be read.");
        }
      }
      if (session) {
        setStep(session.step);
        setDraft(session.draft);
        setStatus(["uploading", "validating", "queued", "reconstructing", "optimizing"].includes(session.status) ? "failed" : session.status);
        if (session.propertyId) {
          const property = loadGeneratedProperty(session.propertyId);
          if (property) {
            const summary = loadReconstructionSummary(property.id) ?? { source: "proxy" as const, needsReview: [] };
            setResult({ propertyId: property.id, modelUrl: property.modelUrl, roomCount: property.rooms.length, property, reconstruction: summary });
          }
        }
      }
      setHydrated(true);
    };
    void restore();
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    saveSession({ step, draft, status, propertyId: result?.propertyId });
  }, [draft, hydrated, result?.propertyId, status, step]);
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => void saveCaptureFiles(files), 250);
    return () => window.clearTimeout(timer);
  }, [files, hydrated]);
  // Kept apart from the photos: the GLB and splat can run to hundreds of MB, and
  // adding one photo should not write them to IndexedDB again.
  useEffect(() => {
    if (!hydrated) return;
    void saveSources({ model: modelFile, photo: housePhoto, scanName: scan?.name ?? null, scanText: scan ? JSON.stringify(scan.data) : null, splat: splatFile });
  }, [housePhoto, hydrated, modelFile, scan, splatFile]);

  const addFiles = (category: CaptureCategory, selected: FileList | null) => {
    if (!selected) return;
    const additions = Array.from(selected).map((file) => ({ id: crypto.randomUUID(), category, file, previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));
    setFiles((current) => [...current, ...additions]);
    additions.forEach((addition) => {
      if (!addition.file.type.startsWith("image/")) return;
      const probe = new Image();
      probe.onload = () => {
        const { naturalWidth: width, naturalHeight: height } = probe;
        setFiles((current) => current.map((item) => (item.id === addition.id ? { ...item, width, height } : item)));
      };
      probe.onerror = () => setFiles((current) => current.map((item) => (item.id === addition.id ? { ...item, width: 0, height: 0 } : item)));
      probe.src = addition.previewUrl!;
    });
  };
  const removeFile = (id: string) => setFiles((current) => current.filter((item) => { if (item.id === id && item.previewUrl) URL.revokeObjectURL(item.previewUrl); return item.id !== id; }));

  const setModelFile = (file: File | null) => {
    if (file && !file.name.toLowerCase().endsWith(".glb")) { setSourceError("Export a single .glb so the mesh and textures travel in one file."); return; }
    setSourceError(null);
    setModelFileState(file);
    if (file) { setScan(null); setScanError(null); setHousePhotoState(null); }
  };
  const setHousePhoto = async (file: File | null) => {
    if (file && LAYOUT_FILES_ALLOWED && isLayoutFile(file)) {
      // Read it now, so a broken layout file is reported here rather than at generate.
      try { await planFromLayoutFile(file, draft); } catch (error) { setSourceError(error instanceof Error ? `${file.name}: ${error.message}` : `${file.name} is not a layout file.`); return; }
    } else if (file && !file.type.startsWith("image/") && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name)) { setSourceError("Choose a photo of the house: a JPG, PNG or WEBP."); return; }
    setSourceError(null);
    setHousePhotoState(file);
    if (file) { setModelFileState(null); setScan(null); setScanError(null); }
  };
  const setScanFile = async (file: File | null) => {
    if (!file) { setScan(null); setScanError(null); return; }
    try {
      const data = JSON.parse(await file.text()) as unknown;
      parseScan(data);
      setScan({ name: file.name, data });
      setScanError(null);
      setSourceError(null);
      setModelFileState(null);
      setHousePhotoState(null);
    } catch (error) {
      setScan(null);
      setScanError(error instanceof Error ? error.message : "The scan file could not be read.");
    }
  };
  const setSplat = (file: File | null) => {
    if (file && !/\.(splat|ply)$/i.test(file.name)) { setSourceError("The walk view needs a .splat file or a gaussian-splat .ply."); return; }
    setSourceError(null);
    setSplatFile(file);
  };

  const finish = (property: Property, reconstruction: ReconstructionSummary) => {
    saveGeneratedProperty(property);
    saveReconstructionSummary(property.id, reconstruction);
    setResult({ propertyId: property.id, modelUrl: property.modelUrl, roomCount: property.rooms.length, property, reconstruction });
    setStatus("review");
    setStep("review");
  };

  const generate = async () => {
    if (validation.blockingIssues) return;
    setFailureDetail(null);
    try {
      const id = `${slugify(draft.title)}-${crypto.randomUUID().slice(0, 6)}`;
      if (scan || modelFile || housePhoto || splatFile) {
        setStatus("uploading");
        // The photo of the house leads the gallery, ahead of the capture photos.
        const galleryFiles = housePhoto ? [{ id: "house-photo", category: "exterior" as const, file: housePhoto }, ...files] : files;
        const gallery = await saveGallery(id, galleryFiles);
        const splatUrl = splatFile ? await saveSplatFile(id, splatFile) : undefined;
        const splatNotes = splatUrl ? [SPLAT_NOTE] : [];
        if (scan) {
          setStatus("reconstructing");
          const built = await buildDollhouse(scan.data);
          setStatus("optimizing");
          const modelUrl = await saveGeneratedFile(built.blob, `${id}.glb`);
          finish(createAuthoredProperty({ id, draft, modelUrl, floors: built.floors, rooms: built.rooms, camera: built.camera, area: built.area, gallery, splatUrl }), { source: "lidar", needsReview: [...built.needsReview, ...splatNotes] });
          return;
        }
        if (modelFile) {
          setStatus("optimizing");
          const camera = await frameModel(await modelFile.arrayBuffer());
          const modelUrl = await saveGeneratedFile(modelFile, `${id}.glb`);
          finish(createAuthoredProperty({ id, draft, modelUrl, floors: [{ id: "ground-floor", name: "Ground floor", order: 0, meshNames: [] }], rooms: [], camera, area: 0, gallery, splatUrl }), { source: "authored", needsReview: [...AUTHORED_REVIEW, ...splatNotes] });
          return;
        }
        if (housePhoto) {
          setStatus("reconstructing");
          const floorplan = files.find((item) => item.category === "floorplan")?.file;
          const fromFile = LAYOUT_FILES_ALLOWED && isLayoutFile(housePhoto);
          const { plan, observations, notes } = fromFile ? await planFromLayoutFile(housePhoto, draft) : await requestPhotoPlan({ photo: housePhoto, floorplan, draft });
          setStatus("optimizing");
          // The explorer builds the plan itself; the GLB is for the studio's editors, which load files.
          const modelUrl = await saveGeneratedFile(await exportPlanGlb(plan), `${id}.glb`);
          const derived = derivePlanProperty(plan);
          const property = { ...createAuthoredProperty({ id, draft, modelUrl, floors: derived.floors, rooms: derived.rooms, camera: derived.cameraPresets[0].camera, area: derived.area, gallery, splatUrl }), plan };
          const review = [
            ...(observations ? [`From the photo: ${observations}`] : []),
            ...notes,
            ...(fromFile ? [`Built from the layout file ${housePhoto.name}, not from a live Claude call. Development only.`] : []),
            // A layout file says in its own notes where its rooms came from.
            ...(fromFile ? [] : [floorplan ? "Rooms follow the floor plan you added. Check names and sizes against the real house." : "No floor plan was added, so the interior is a likely layout, not a survey. Add a floor plan for real rooms."]),
            ...splatNotes,
          ];
          finish(property, { source: "photo", needsReview: review });
          return;
        }
        setStatus("optimizing");
        const stage = await buildStage();
        const modelUrl = await saveGeneratedFile(stage.blob, `${id}.glb`);
        finish(createAuthoredProperty({ id, draft, modelUrl, floors: stage.floors, rooms: stage.rooms, camera: stage.camera, area: 0, gallery, splatUrl }), { source: "splat", needsReview: stage.needsReview });
        return;
      }

      for (const nextStatus of ["uploading", "validating"] as const) { setStatus(nextStatus); await new Promise((resolve) => window.setTimeout(resolve, 350)); }
      const generated = await generatePropertyPreview(draft, files, (job) => { if (job.status !== "succeeded" && job.status !== "failed") setStatus(job.status); });
      // This path builds its preview in the browser, so it must not depend on the server
      // being able to store files (it cannot on a read-only host such as Vercel): if the
      // photos cannot be stored, the preview goes ahead without a gallery.
      const gallery = await saveGallery(generated.property.id, files).catch(() => null);
      const property = gallery?.length ? { ...generated.property, gallery, thumbnailUrl: gallery[0]?.url ?? generated.property.thumbnailUrl } : generated.property;
      const reconstruction = gallery === null && files.length
        ? { ...generated.reconstruction, needsReview: [...generated.reconstruction.needsReview, "The photos could not be stored on this server, so the listing has no gallery yet."] }
        : generated.reconstruction;
      finish(property, reconstruction);
    } catch (error) {
      setFailureDetail(error instanceof Error ? error.message : "The model could not be prepared.");
      setStatus("failed");
    }
  };

  const updateProperty = (property: Property) => { saveGeneratedProperty(property); setResult((current) => current ? { ...current, property, roomCount: property.rooms.length } : current); };
  const publish = () => { if (result) saveGeneratedProperty(result.property); setStatus("published"); };
  const startOver = () => { clearSession(); void clearSources(); setStep("details"); setDraft(initialDraft); setFiles([]); setModelFileState(null); setHousePhotoState(null); setScan(null); setScanError(null); setSourceError(null); setSplatFile(null); setResult(null); setFailureDetail(null); setStatus("idle"); void saveCaptureFiles([]); };

  return { step, setStep, draft, setDraft, files, addFiles, removeFile, modelFile, setModelFile, housePhoto, setHousePhoto, scan, scanError, sourceError, setScanFile, splatFile, setSplat, coverage, coveragePercent, missing, validation, status, failureDetail, result, hydrated, generate, updateProperty, publish, startOver, dismissFailure: () => setStatus("idle") };
}
