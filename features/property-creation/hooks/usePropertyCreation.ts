"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getCaptureRequirements } from "../utils/captureRequirements";
import { generatePropertyPreview, type MockGenerationResult } from "../utils/mockGeneration";
import { getReconstructionProvider } from "../reconstruction";
import { clearSession, loadCaptureFiles, loadGeneratedProperty, loadReconstructionSummary, loadSession, saveCaptureFiles, saveGeneratedProperty, saveReconstructionSummary, saveSession } from "../utils/localCreationRepository";
import type { Property } from "@/features/explorer/types/property";
import type { CaptureCategory, CaptureFile, CreationStep, GenerationStatus, PropertyDraft } from "../types/propertyCreation";
import { validateCaptures } from "../utils/validateCaptures";

const initialDraft: PropertyDraft = { title: "", location: "", description: "", bedrooms: 4, floors: 2 };

export function usePropertyCreation() {
  const [step, setStep] = useState<CreationStep>("details");
  const [draft, setDraft] = useState<PropertyDraft>(initialDraft);
  const [files, setFiles] = useState<CaptureFile[]>([]);
  const filesRef = useRef<CaptureFile[]>([]);
  const [status, setStatus] = useState<GenerationStatus>("idle");
  const [result, setResult] = useState<MockGenerationResult | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const coverage = useMemo(() => getCaptureRequirements(draft).map((item) => ({ ...item, count: files.filter((file) => file.category === item.id).length })), [draft, files]);
  const requiredTotal = coverage.reduce((sum, item) => sum + item.minimum, 0);
  const capturedTotal = coverage.reduce((sum, item) => sum + Math.min(item.count, item.minimum), 0);
  const coveragePercent = Math.round((capturedTotal / requiredTotal) * 100);
  const missing = coverage.filter((item) => item.minimum > 0 && item.count < item.minimum);
  const capturePolicy = getReconstructionProvider().capturePolicy;
  const validation = useMemo(() => validateCaptures(files, coverage, capturePolicy), [capturePolicy, coverage, files]);

  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => () => filesRef.current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl)), []);
  useEffect(() => { const restore = async () => { const session = loadSession(); const storedFiles = await loadCaptureFiles(); setFiles(storedFiles); if (session) { setStep(session.step); setDraft(session.draft); setStatus(["uploading", "validating", "queued", "reconstructing", "optimizing"].includes(session.status) ? "failed" : session.status); if (session.propertyId) { const property = loadGeneratedProperty(session.propertyId); if (property) { const summary = loadReconstructionSummary(property.id) ?? { source: "proxy" as const, needsReview: [] }; setResult({ propertyId: property.id, modelUrl: property.modelUrl, roomCount: property.rooms.length, property, reconstruction: summary }); } } } setHydrated(true); }; void restore(); }, []);
  useEffect(() => { if (!hydrated) return; saveSession({ step, draft, status, propertyId: result?.propertyId }); const timer = window.setTimeout(() => void saveCaptureFiles(files), 250); return () => window.clearTimeout(timer); }, [draft, files, hydrated, result?.propertyId, status, step]);

  const addFiles = (category: CaptureCategory, selected: FileList | null) => {
    if (!selected) return;
    const additions = Array.from(selected).map((file) => ({ id: crypto.randomUUID(), category, file, previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));
    setFiles((current) => [...current, ...additions]);
    // Measured after add, not derived from previewUrl: a thumbnail-sized or corrupt
    // image should fail this even though object-URL creation always succeeds.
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
  const generate = async () => {
    if (validation.blockingIssues) return;
    try {
      for (const nextStatus of ["uploading", "validating"] as const) { setStatus(nextStatus); await new Promise((resolve) => window.setTimeout(resolve, 350)); }
      // Stages now reflect the reconstruction job's real status rather than a fixed script.
      const generated = await generatePropertyPreview(draft, files, (job) => { if (job.status !== "succeeded" && job.status !== "failed") setStatus(job.status); });
      saveGeneratedProperty(generated.property); saveReconstructionSummary(generated.property.id, generated.reconstruction);
      setResult(generated); setStatus("review"); setStep("review");
    } catch { setStatus("failed"); }
  };
  const updateProperty = (property: Property) => { saveGeneratedProperty(property); setResult((current) => current ? { ...current, property, roomCount: property.rooms.length } : current); };
  const publish = () => { if (result) saveGeneratedProperty(result.property); setStatus("published"); };
  const startOver = () => { clearSession(); setStep("details"); setDraft(initialDraft); setFiles([]); setResult(null); setStatus("idle"); void saveCaptureFiles([]); };

  return { step, setStep, draft, setDraft, files, addFiles, removeFile, coverage, coveragePercent, missing, validation, status, result, hydrated, generate, updateProperty, publish, startOver, dismissFailure: () => setStatus("idle") };
}
