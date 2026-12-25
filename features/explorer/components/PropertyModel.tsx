import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { SkeletonUtils } from "three-stdlib";
import type { Group, Mesh } from "three";
import type { Floor, Vector3Tuple } from "../types/property";
import { useShellVisibility } from "../hooks/useShellVisibility";

type PropertyModelProps = { url: string; cutaway: boolean; floors?: Floor[]; visibleFloorId?: string | null; onPointSelect?: (position: Vector3Tuple) => void };

export function PropertyModel({ url, cutaway, floors = [], visibleFloorId = null, onPointSelect }: PropertyModelProps) {
  const { scene } = useGLTF(url);
  // useGLTF caches one scene per URL, and an Object3D can only sit in one graph:
  // without a clone, a second canvas reparents the model and blanks the first.
  const model = useMemo(() => SkeletonUtils.clone(scene) as Group, [scene]);

  useEffect(() => {
    model.traverse((object) => {
      if (!(object as Mesh).isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
  }, [model]);
  useShellVisibility(model, cutaway, floors, visibleFloorId);

  return <primitive object={model} onClick={onPointSelect ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onPointSelect([event.point.x, event.point.y, event.point.z]); } : undefined} />;
}
