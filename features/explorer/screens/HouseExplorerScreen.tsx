"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand/Brand";
import type { Hotspot, Property } from "../types/property";
import { useExplorerStore } from "../hooks/useExplorerStore";
import { ExplorerLoading } from "../components/ExplorerLoading";
import { ExplorerScene } from "../components/ExplorerScene";
import { FloorSelector } from "../components/FloorSelector";
import { PhotoGallery } from "../components/PhotoGallery";
import { SceneErrorBoundary } from "../components/SceneErrorBoundary";
import { SplatWalk } from "../components/SplatWalk";

export function HouseExplorerScreen({ property }: { property: Property }) {
  const initialCamera = property.cameraPresets[0]?.camera ?? { position: [10, 6, 10], target: [0, 2, 0] };
  const selectedRoomId = useExplorerStore((state) => state.selectedRoomId);
  const selectedFloorId = useExplorerStore((state) => state.selectedFloorId);
  const setSelectedRoom = useExplorerStore((state) => state.setSelectedRoom);
  const setSelectedFloor = useExplorerStore((state) => state.setSelectedFloor);
  const resetView = useExplorerStore((state) => state.resetView);
  const selectedRoom = property.rooms.find((room) => room.id === selectedRoomId);
  const [selectedHotspot, setSelectedHotspot] = useState<Hotspot | null>(null);
  // Open on the walk only when the model tab is the empty stage a splat-only listing
  // gets. That stage is the one model with no floors: a supplied GLB starts with one
  // floor and no rooms, and should still open on the model.
  const [presentation, setPresentation] = useState<"model" | "walk">(property.splatUrl && property.floors.length === 0 ? "walk" : "model");
  const activeCamera = selectedRoom?.camera ?? initialCamera;
  // Isolating a floor narrows the room list to that floor's rooms.
  const visibleRooms = selectedFloorId ? property.rooms.filter((room) => room.floorId === selectedFloorId) : property.rooms;
  // Markers follow the geometry they sit on. A room marker only shows once its room is
  // actually open to view — selected, or on an isolated floor — so nothing floats through
  // the closed facade. Markers with no room (courtyard, entrance) read as site-wide.
  const visibleHotspots = property.hotspots.filter((hotspot) => {
    const room = hotspot.roomId ? property.rooms.find((item) => item.id === hotspot.roomId) : undefined;
    if (!room) return !selectedRoom;
    if (selectedRoom) return room.id === selectedRoom.id;
    return room.floorId === selectedFloorId;
  });

  useEffect(() => { resetView(); }, [property.id, resetView]);

  return (
    <main className="viewer-shell">
      <header className="viewer-header">
        <Link href="/" className="viewer-brand"><Brand /></Link>
        <div className="viewer-title"><span>Now viewing</span><strong>{property.name}</strong></div>
        <Link href="/" className="close-viewer" aria-label="Close explorer">Close <span aria-hidden="true">×</span></Link>
      </header>
      <section className="viewer-stage" aria-label={`3D view of ${property.name}`}>
        <SceneErrorBoundary key={presentation}>{presentation === "walk" && property.splatUrl ? <SplatWalk url={property.splatUrl} initialCamera={initialCamera} /> : <ExplorerScene modelUrl={property.modelUrl} plan={property.plan} initialCamera={initialCamera} activeCamera={activeCamera} cutaway={Boolean(selectedRoom)} floors={property.floors} visibleFloorId={selectedFloorId} hotspots={visibleHotspots} onSelectHotspot={setSelectedHotspot} />}</SceneErrorBoundary>
        <ExplorerLoading />
        <aside className={`property-panel${selectedRoom || selectedHotspot ? " property-panel-room" : ""}`}>
          <span className="panel-index">Residence 01</span>
          <p className="location">{property.location}</p><h1>{property.name}</h1><p>{property.description}</p>
          <dl><div><dt>Interior</dt><dd>{property.area ? `${property.area} m²` : "—"}</dd></div><div><dt>Bedrooms</dt><dd>{property.bedrooms}</dd></div><div><dt>Levels</dt><dd>{property.floors.length}</dd></div></dl>
        </aside>
        <div className="viewer-control-rail">
          {property.splatUrl && <div className="view-toggle" role="group" aria-label="Presentation"><button type="button" aria-pressed={presentation === "model"} onClick={() => setPresentation("model")}>Model</button><button type="button" aria-pressed={presentation === "walk"} onClick={() => setPresentation("walk")}>Walk</button></div>}
          {presentation === "walk" ? <p className="walk-note">Drag to look around the capture. Floors and rooms belong to the model.</p> : <><nav className="room-navigator" aria-label="Property views"><span>Choose a view</span><div><button onClick={resetView} aria-pressed={!selectedRoomId}>Exterior</button>{visibleRooms.map((room) => <button key={room.id} onClick={() => setSelectedRoom(room.id)} aria-pressed={room.id === selectedRoomId}>{room.name}</button>)}</div><small>{selectedRoom ? `${selectedRoom.name}${selectedRoom.area ? ` · ${selectedRoom.area} m²` : ""}` : "Drag to orbit · scroll to zoom"}</small></nav><FloorSelector floors={property.floors} selectedFloorId={selectedFloorId} onSelectFloor={setSelectedFloor} /></>}
        </div>
        {selectedHotspot && <aside className="hotspot-detail"><button type="button" onClick={() => setSelectedHotspot(null)} aria-label="Close hotspot">×</button><span>{selectedHotspot.type}</span><h2>{selectedHotspot.label}</h2>{selectedHotspot.description && <p>{selectedHotspot.description}</p>}{selectedHotspot.roomId && <small>{property.rooms.find((room) => room.id === selectedHotspot.roomId)?.name}</small>}</aside>}
        <div className="gesture-help" aria-label="Viewer controls"><span>{presentation === "walk" ? "Drag to look" : "Drag to orbit"}</span><i /><span>Scroll to zoom</span></div>
        {property.gallery && property.gallery.length > 0 && presentation === "model" && <PhotoGallery key={property.id} photos={property.gallery} />}
        <div className="model-status" aria-live="polite"><i /> Model connected</div>
      </section>
    </main>
  );
}
