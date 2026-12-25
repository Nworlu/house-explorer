import { useEffect, useMemo } from "react";
import type { HousePlan } from "../types/housePlan";
import type { Floor } from "../types/property";
import { useShellVisibility } from "../hooks/useShellVisibility";
import { buildPlanModel } from "../utils/planGeometry";
import { layoutPlan } from "../utils/planLayout";

type PlanModelProps = { plan: HousePlan; cutaway: boolean; floors?: Floor[]; visibleFloorId?: string | null };

/** A house built from its floor plan at runtime, in place of a loaded GLB. */
export function PlanModel({ plan, cutaway, floors = [], visibleFloorId = null }: PlanModelProps) {
  const model = useMemo(() => buildPlanModel(layoutPlan(plan).parts, plan.finishes), [plan]);
  useEffect(() => model.dispose, [model]);
  useShellVisibility(model.group, cutaway, floors, visibleFloorId);
  return <primitive object={model.group} />;
}
