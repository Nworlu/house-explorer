"use client";

import { OrbitControls, Splat } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import { ACESFilmicToneMapping } from "three";
import type { CameraConfig } from "../types/property";

export function SplatWalk({ url, initialCamera }: { url: string; initialCamera: CameraConfig }) {
  return (
    <Canvas
      camera={{ position: initialCamera.position, fov: 55, near: 0.05, far: 200 }}
      dpr={[1, 1.5]}
      gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
      fallback={<div className="scene-error"><span>3D unavailable</span><h2>This browser could not start WebGL.</h2><p>Try refreshing the page or enabling hardware acceleration.</p></div>}
      onCreated={({ gl }) => { gl.setClearColor("#cfc8bc"); gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1; }}
    >
      <Suspense fallback={null}>
        <Splat src={url} />
      </Suspense>
      <OrbitControls makeDefault target={initialCamera.target} enableDamping dampingFactor={0.08} enablePan minDistance={0.05} maxDistance={40} />
    </Canvas>
  );
}
