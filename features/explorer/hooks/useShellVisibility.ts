import { useEffect } from "react";
import type { Mesh, Object3D } from "three";
import type { Floor } from "../types/property";

const isShell = (name: string) => name.startsWith("Exterior") || name.startsWith("Roof");

/** The floor a mesh belongs to, by prefix match, or null when it is shell or shared structure. */
function floorIdForMesh(name: string, floors: Floor[]) {
  return floors.find((floor) => floor.meshNames.some((prefix) => name.startsWith(prefix)))?.id ?? null;
}

/**
 * Shows and hides a model's meshes by name: the shell (Exterior…, Roof…) lifts
 * away in cutaway views, and isolating a floor keeps only that floor's meshes
 * plus anything no floor claims. Shared by loaded GLBs and plan-built houses.
 */
export function useShellVisibility(root: Object3D, cutaway: boolean, floors: Floor[], visibleFloorId: string | null) {
  useEffect(() => {
    root.traverse((object) => {
      if (!(object as Mesh).isMesh) return;

      // Isolating a floor also drops the façade and roof, otherwise the floor stays boxed in.
      if (visibleFloorId) {
        const owner = floorIdForMesh(object.name, floors);
        object.visible = isShell(object.name) ? false : owner === null || owner === visibleFloorId;
        return;
      }

      object.visible = isShell(object.name) ? !cutaway : true;
    });
  }, [cutaway, floors, root, visibleFloorId]);
}
