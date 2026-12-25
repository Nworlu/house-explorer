import { ContactShadows, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Suspense, useState } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { HousePlan } from "../types/housePlan";
import type { CameraConfig, Floor, Hotspot } from "../types/property";
import { PlanModel } from "./PlanModel";
import { PropertyModel } from "./PropertyModel";
import { CameraController } from "./CameraController";
import { HotspotRenderer } from "./HotspotRenderer";
import { SceneLighting } from "./SceneLighting";
import { ACESFilmicToneMapping } from "three";

type ExplorerSceneProps = { modelUrl: string; plan?: HousePlan; initialCamera: CameraConfig; activeCamera: CameraConfig; cutaway: boolean; floors: Floor[]; visibleFloorId: string | null; hotspots: Hotspot[]; onSelectHotspot: (hotspot: Hotspot) => void };

const BACKDROP = "#d7d2c8";

/**
 * How big the stage must be: the house's longest side for a plan, and the size
 * the demo GLB was lit for otherwise. Shadows, contact shadows and the haze that
 * fades the ground into the backdrop all scale from it.
 */
function stageFor(plan: HousePlan | undefined, camera: CameraConfig) {
  const span = plan ? Math.max(plan.footprint[2] - plan.footprint[0], plan.footprint[3] - plan.footprint[1]) + plan.roof.overhang * 2 : 18;
  const distance = Math.hypot(camera.position[0] - camera.target[0], camera.position[1] - camera.target[1], camera.position[2] - camera.target[2]);
  return { span, distance };
}

export function ExplorerScene({ modelUrl, plan, initialCamera, activeCamera, cutaway, floors, visibleFloorId, hotspots, onSelectHotspot }: ExplorerSceneProps) {
  const [controls, setControls] = useState<OrbitControlsImpl | null>(null);
  const stage = stageFor(plan, initialCamera);
  // Ambient occlusion costs frame time. A device that cannot hold the frame rate with it loses it, once, and keeps everything else.
  const [shading, setShading] = useState(true);
  return (
    <Canvas
      camera={{ position: initialCamera.position, fov: 38, near: 0.1, far: 2000 }}
      dpr={[1, 2]}
      shadows
      fallback={<div className="scene-error"><span>3D unavailable</span><h2>This browser could not start WebGL.</h2><p>Try refreshing the page or enabling hardware acceleration.</p></div>}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.setClearColor(BACKDROP); gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
    >
      {/* Haze in the backdrop's colour from just past the house, so the ground has no hard edge. Room views are far closer than it starts. */}
      {plan && <fog attach="fog" args={[BACKDROP, stage.distance * 1.15, stage.distance * 2.1]} />}
      <SceneLighting extent={stage.span} />
      <Suspense fallback={null}>{plan ? <PlanModel plan={plan} cutaway={cutaway} floors={floors} visibleFloorId={visibleFloorId} /> : <PropertyModel url={modelUrl} cutaway={cutaway} floors={floors} visibleFloorId={visibleFloorId} />}</Suspense>
      <HotspotRenderer hotspots={hotspots} onSelect={onSelectHotspot} />
      {/* A plan's ground sits just below y = 0, so its contact shadows sit just above it. They only
          gather what stands near the ground: a palm's crown far overhead would print a sharp copy below it. */}
      <ContactShadows position={[0, plan ? 0.002 : -0.02, 0]} opacity={0.38} scale={Math.max(24, stage.span * 1.5)} blur={2.5} far={plan ? 4 : 12} />
      <CameraController activeCamera={activeCamera} controls={controls} />
      <OrbitControls
        ref={setControls}
        makeDefault target={initialCamera.target} minDistance={0.35} maxDistance={400}
        minPolarAngle={Math.PI / 7} maxPolarAngle={Math.PI / 2.05}
        enablePan={false} enableDamping dampingFactor={0.06}
      />
      <PerformanceMonitor flipflops={1} onDecline={() => setShading(false)} onFallback={() => setShading(false)} />
      {/* Soft shading where surfaces meet. The composer switches off the renderer's tone mapping, so it is applied again last. */}
      {shading && (
        <EffectComposer multisampling={4}>
          <N8AO halfRes quality="medium" aoRadius={1.1} distanceFalloff={1} intensity={2.2} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
