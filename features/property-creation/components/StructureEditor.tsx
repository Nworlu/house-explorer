"use client";

import { ContactShadows, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useState } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { PropertyModel } from "@/features/explorer/components/PropertyModel";
import type { CameraConfig, Floor, Property, Room } from "@/features/explorer/types/property";
import { useModelMeshGroups } from "../hooks/useModelMeshGroups";
import { slugify } from "../utils/localCreationRepository";
import { SceneLighting } from "@/features/explorer/components/SceneLighting";
import { ACESFilmicToneMapping } from "three";

type Props = { property: Property; onChange: (property: Property) => void };

/** Reports the live orbit framing so a room can be saved from whatever the operator is looking at. */
function FramingCapture({ controls, onChange }: { controls: OrbitControlsImpl | null; onChange: (camera: CameraConfig) => void }) {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    if (!controls) return;
    const capture = () => onChange({ position: camera.position.toArray() as [number, number, number], target: controls.target.toArray() as [number, number, number] });
    capture();
    controls.addEventListener("end", capture);
    return () => controls.removeEventListener("end", capture);
  }, [camera, controls, onChange]);
  return null;
}

function StructureEditorBody({ property, onChange }: Props) {
  const groups = useModelMeshGroups(property.modelUrl);
  const [floors, setFloors] = useState<Floor[]>(property.floors);
  const [rooms, setRooms] = useState<Room[]>(property.rooms);
  const [previewFloorId, setPreviewFloorId] = useState<string | null>(null);
  const [controls, setControls] = useState<OrbitControlsImpl | null>(null);
  const [framing, setFraming] = useState<CameraConfig>(property.cameraPresets[0]?.camera ?? { position: [15, 8.8, 17], target: [0, 2.7, 0.4] });
  const [roomName, setRoomName] = useState("");
  const [roomFloorId, setRoomFloorId] = useState("");

  // Which floor claims each mesh group, derived from the floors themselves so the
  // editor and the explorer read the same data rather than keeping a parallel map.
  const assignment = useMemo(() => {
    const map: Record<string, string> = {};
    for (const floor of floors) for (const prefix of floor.meshNames) map[prefix] = floor.id;
    return map;
  }, [floors]);

  const assignGroup = (prefix: string, floorId: string) =>
    setFloors((current) => current.map((floor) => ({
      ...floor,
      meshNames: floor.id === floorId ? [...new Set([...floor.meshNames, prefix])] : floor.meshNames.filter((item) => item !== prefix),
    })));

  const addFloor = () => setFloors((current) => [...current, { id: `floor-${current.length + 1}`, name: current.length === 0 ? "Ground floor" : `Floor ${current.length + 1}`, order: current.length, meshNames: [] }]);
  const renameFloor = (id: string, name: string) => setFloors((current) => current.map((floor) => (floor.id === id ? { ...floor, name } : floor)));
  const removeFloor = (id: string) => {
    setFloors((current) => current.filter((floor) => floor.id !== id));
    setRooms((current) => current.filter((room) => room.floorId !== id));
    if (previewFloorId === id) setPreviewFloorId(null);
  };

  const addRoom = () => {
    if (!roomName.trim() || !roomFloorId) return;
    setRooms((current) => [...current, { id: `${slugify(roomName)}-${current.length + 1}`, name: roomName.trim(), floorId: roomFloorId, camera: { position: [...framing.position], target: [...framing.target] } }]);
    setRoomName("");
  };

  // A floor can carry a prefix the model does not surface as a group — hand-authored
  // data, or a narrower prefix than the leading token. List those too, so nothing the
  // editor holds is invisible to the person editing it.
  const rows = useMemo(() => {
    const known = new Set(groups.map((group) => group.prefix));
    const extra = floors.flatMap((floor) => floor.meshNames).filter((prefix) => !known.has(prefix));
    return [...groups, ...[...new Set(extra)].map((prefix) => ({ prefix, count: 0, sample: [] as string[] }))];
  }, [floors, groups]);

  const unassigned = rows.filter((group) => !assignment[group.prefix]).length;
  const apply = () => onChange({ ...property, floors, rooms });

  return (
    <section className="structure-editor">
      <div className="structure-heading">
        <div>
          <span>Structure</span>
          <h2>Tell the model what its parts are.</h2>
          <p>Reconstruction returns geometry, not meaning. Assign each group of meshes to a floor, then save a view for every room. The explorer reads exactly this.</p>
        </div>
        <button className="creation-primary" type="button" onClick={apply}>Apply structure →</button>
      </div>

      <div className="structure-grid">
        <div className="structure-panel">
          <header><strong>Floors</strong><button type="button" onClick={addFloor}>+ Add floor</button></header>
          {floors.length === 0 && <p className="structure-empty">No floors yet. Add one, then assign meshes to it.</p>}
          {floors.map((floor) => (
            <div className="structure-floor" key={floor.id}>
              <input aria-label={`Floor name for ${floor.name}`} value={floor.name} onChange={(event) => renameFloor(floor.id, event.target.value)} />
              <small>{floor.meshNames.length} groups</small>
              <button type="button" onClick={() => setPreviewFloorId(previewFloorId === floor.id ? null : floor.id)} aria-pressed={previewFloorId === floor.id}>{previewFloorId === floor.id ? "Previewing" : "Preview"}</button>
              <button type="button" onClick={() => removeFloor(floor.id)} aria-label={`Remove ${floor.name}`}>×</button>
            </div>
          ))}

          <header className="structure-subhead"><strong>Mesh groups</strong><small>{unassigned} unassigned</small></header>
          <p className="structure-note">Anything left unassigned stays visible on every floor, which is what you want for shared structure like party walls and landscape.</p>
          <ul className="structure-groups">
            {rows.map((group) => (
              <li key={group.prefix}>
                <span title={group.sample.join(", ")}>{group.prefix}<small>{group.count || "custom"}</small></span>
                <select aria-label={`Floor for ${group.prefix}`} value={assignment[group.prefix] ?? ""} onChange={(event) => assignGroup(group.prefix, event.target.value)}>
                  <option value="">Unassigned</option>
                  {floors.map((floor) => <option key={floor.id} value={floor.id}>{floor.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </div>

        <div className="structure-panel">
          <div className="structure-stage">
            <Canvas camera={{ position: framing.position, fov: 38, near: 0.1, far: 2000 }} dpr={[1, 1.5]} shadows gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }} onCreated={({ gl }) => { gl.setClearColor("#d7d2c8"); gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}>
              <SceneLighting />
              <Suspense fallback={null}><PropertyModel url={property.modelUrl} cutaway={false} floors={floors} visibleFloorId={previewFloorId} /></Suspense>
              <ContactShadows position={[0, -0.02, 0]} opacity={0.38} scale={24} blur={2.5} far={12} />
              <FramingCapture controls={controls} onChange={setFraming} />
              <OrbitControls ref={setControls} makeDefault target={framing.target} minDistance={0.35} maxDistance={400} enablePan={false} enableDamping dampingFactor={0.06} />
            </Canvas>
            <span className="structure-stage-label">{previewFloorId ? floors.find((floor) => floor.id === previewFloorId)?.name : "Whole model"}</span>
          </div>

          <header className="structure-subhead"><strong>Rooms</strong><small>{rooms.length} saved</small></header>
          <p className="structure-note">Frame the view you want a buyer to land on, then save it as a room.</p>
          <div className="structure-room-add">
            <input aria-label="Room name" placeholder="e.g. Living room" value={roomName} onChange={(event) => setRoomName(event.target.value)} />
            <select aria-label="Room floor" value={roomFloorId} onChange={(event) => setRoomFloorId(event.target.value)}>
              <option value="">Floor…</option>
              {floors.map((floor) => <option key={floor.id} value={floor.id}>{floor.name}</option>)}
            </select>
            <button type="button" onClick={addRoom} disabled={!roomName.trim() || !roomFloorId}>Save this view</button>
          </div>
          <ul className="structure-rooms">
            {rooms.map((room) => (
              <li key={room.id}>
                <span>{room.name}<small>{floors.find((floor) => floor.id === room.floorId)?.name ?? "—"}</small></span>
                <button type="button" onClick={() => setRooms((current) => current.filter((item) => item.id !== room.id))} aria-label={`Remove ${room.name}`}>×</button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function StructureEditor(props: Props) {
  return <Suspense fallback={<section className="structure-editor"><p className="structure-empty">Reading the model…</p></section>}><StructureEditorBody {...props} /></Suspense>;
}
