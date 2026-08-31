import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { SkeletonUtils } from "three-stdlib";
import type { Group, Mesh } from "three";
import type { Floor, Vector3Tuple } from "../types/property";

type PropertyModelProps = { url: string; cutaway: boolean; floors?: Floor[]; visibleFloorId?: string | null; onPointSelect?: (position: Vector3Tuple) => void };

const isShell = (name: string) => name.startsWith("Exterior") || name.startsWith("Roof");

/** The floor a mesh belongs to, by prefix match, or null when it is shell or shared structure. */
function floorIdForMesh(name: string, floors: Floor[]) {
  return floors.find((floor) => floor.meshNames.some((prefix) => name.startsWith(prefix)))?.id ?? null;
}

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

      // Isolating a floor also drops the façade and roof, otherwise the floor stays boxed in.
      if (visibleFloorId) {
        const owner = floorIdForMesh(object.name, floors);
        object.visible = isShell(object.name) ? false : owner === null || owner === visibleFloorId;
        return;
      }

      object.visible = isShell(object.name) ? !cutaway : true;
    });
  }, [cutaway, floors, model, visibleFloorId]);

  return <primitive object={model} onClick={onPointSelect ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onPointSelect([event.point.x, event.point.y, event.point.z]); } : undefined} />;
}
