"use client";

import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import type { Mesh } from "three";

export type MeshGroup = { prefix: string; count: number; sample: string[] };

/**
 * "LivingSofaBase" -> "Living", "Stair7" -> "Stair". Letters only: keeping digits
 * would split a numbered run like Stair1..Stair12 into twelve useless groups.
 */
function leadingToken(name: string) {
  const match = name.match(/^[A-Z][a-z]*/);
  return match ? match[0] : name;
}

/**
 * Reads the real mesh names out of the model and folds them into assignable groups.
 * A house exports well over a hundred meshes; grouping by leading token turns that
 * into a short list an operator can actually work through, and the group name is
 * already a valid `Floor.meshNames` prefix.
 */
export function useModelMeshGroups(modelUrl: string): MeshGroup[] {
  const { scene } = useGLTF(modelUrl);
  return useMemo(() => {
    const groups = new Map<string, string[]>();
    scene.traverse((object) => {
      if (!(object as Mesh).isMesh || !object.name) return;
      const prefix = leadingToken(object.name);
      groups.set(prefix, [...(groups.get(prefix) ?? []), object.name]);
    });
    return [...groups.entries()]
      .map(([prefix, names]) => ({ prefix, count: names.length, sample: names.slice(0, 3) }))
      .sort((a, b) => b.count - a.count);
  }, [scene]);
}
