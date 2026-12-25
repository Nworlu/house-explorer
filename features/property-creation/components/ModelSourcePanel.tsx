"use client";

import { LAYOUT_FILES_ALLOWED } from "../photoPlan/photoPlanClient";

type Props = {
  photoName: string | null;
  onPhoto: (file: File | null) => void;
  modelName: string | null;
  scanName: string | null;
  scanError: string | null;
  splatName: string | null;
  notice: string | null;
  onModel: (file: File | null) => void;
  onScan: (file: File | null) => void;
  onSplat: (file: File | null) => void;
};

function SourceSlot({ title, detail, fileName, accept, onFile, onClear, error }: { title: string; detail: string; fileName: string | null; accept: string; onFile: (file: File) => void; onClear: () => void; error?: string | null }) {
  return (
    <article className={`model-source${fileName ? " is-set" : ""}`}>
      {/* A slot holding only an error still needs a way out, or the error blocks the whole draft. */}
      <header><span>{title}</span>{fileName || error ? <button type="button" onClick={onClear}>{fileName ? "Remove" : "Dismiss"}</button> : null}</header>
      <p>{detail}</p>
      {fileName ? <strong>{fileName}</strong> : (
        <label className="model-source-add">
          <input type="file" accept={accept} onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file); event.target.value = ""; }} />
          <span>Choose file</span>
        </label>
      )}
      {error ? <small className="model-source-error">{error}</small> : null}
    </article>
  );
}

export function ModelSourcePanel({ photoName, onPhoto, modelName, scanName, scanError, splatName, notice, onModel, onScan, onSplat }: Props) {
  return (
    <section className="model-sources">
      <header>
        <span>The 3D house</span>
        <h2>Start from a photo, a model or a scan.</h2>
        <p>A photo of the house is the quickest start: Claude reads it and draws a house buyers can walk room by room. A GLB or a LiDAR scan gives exact geometry. A splat adds a photoreal walk. Pick one of the first three; the photos below become the listing gallery.</p>
      </header>
      <div>
        <SourceSlot title="From a photo" detail={`A clear photo of the front of the house. Claude lays out the rooms from it; add a floor plan below and it follows that instead.${LAYOUT_FILES_ALLOWED ? " In development, a layout .json works here too, with no API call." : ""}`} fileName={photoName} accept={LAYOUT_FILES_ALLOWED ? "image/*,.json,application/json" : "image/*"} onFile={(file) => onPhoto(file)} onClear={() => onPhoto(null)} />
        <SourceSlot title="Architectural model" detail="A .glb from Blender, or a mesh export from Polycam. You will name the floors and frame each room." fileName={modelName} accept=".glb,model/gltf-binary" onFile={(file) => onModel(file)} onClear={() => onModel(null)} />
        <SourceSlot title="LiDAR dollhouse" detail="RoomPlan JSON from an iPhone, or a room list with width and depth in metres." fileName={scanName} accept=".json,application/json" onFile={(file) => onScan(file)} onClear={() => onScan(null)} error={scanError} />
        <SourceSlot title="Walk capture" detail="A .splat or gaussian-splat .ply. Buyers can stand in the space. It does not create rooms." fileName={splatName} accept=".splat,.ply" onFile={(file) => onSplat(file)} onClear={() => onSplat(null)} />
      </div>
      {notice ? <p className="model-source-error">{notice}</p> : null}
      <a href="/samples/lekki-rooms.json" download>Download a sample room list</a>
    </section>
  );
}
