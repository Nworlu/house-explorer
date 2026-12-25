import { useEffect, useState } from "react";
import { useThree } from "@react-three/fiber";
import gsap from "gsap";
import type { PerspectiveCamera } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { CameraConfig } from "../types/property";

export function CameraController({ activeCamera, controls }: { activeCamera: CameraConfig; controls: OrbitControlsImpl | null }) {
  const camera = useThree((state) => state.camera);
  // The canvas's own lens, to return to when a view does not ask for a different one.
  const [baseFov] = useState(() => (camera as PerspectiveCamera).fov);

  useEffect(() => {
    if (!controls) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Spatial camera moves need enough time to preserve orientation between exterior and room views.
    const duration = reduced ? 0.01 : 1.35;
    const positionTween = gsap.to(camera.position, {
      x: activeCamera.position[0], y: activeCamera.position[1], z: activeCamera.position[2],
      duration, ease: "power3.inOut", onUpdate: () => controls.update(),
    });
    const targetTween = gsap.to(controls.target, {
      x: activeCamera.target[0], y: activeCamera.target[1], z: activeCamera.target[2],
      duration, ease: "power3.inOut", onUpdate: () => controls.update(),
    });
    // Small rooms are framed with a wider lens, the way interiors are photographed.
    const lens = camera as PerspectiveCamera;
    const fovTween = lens.isPerspectiveCamera ? gsap.to(lens, {
      fov: activeCamera.fov ?? baseFov, duration, ease: "power3.inOut", onUpdate: () => lens.updateProjectionMatrix(),
    }) : null;
    return () => { positionTween.kill(); targetTween.kill(); fovTween?.kill(); };
  }, [activeCamera, baseFov, camera, controls]);

  return null;
}
