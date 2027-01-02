import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { deletePlanRpc, listPlansRpc, pausePlanRpc, type Plan, type PlanInput, runPlanRpc, savePlanRpc } from "../shared/board";
import { type Filters, matches } from "../shared/filters";

const PLANS = ["plans"];

// Issues that are created again and again, what comes first on top. Loads the board of a repo
// again when it got one.
export function usePlans() {
  const listPlans = useRpc(listPlansRpc);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: PLANS,
    queryFn: () => listPlans({}),
    refetchInterval: (query) => (query.state.data?.plans.some((plan) => plan.busy) ? 2_000 : 60_000),
  });
  const plans = useMemo(() => [...(query.data?.plans ?? [])].sort((a, b) => Number(a.paused) - Number(b.paused) || a.nextAt.localeCompare(b.nextAt)), [query.data]);
  const issues = useMemo(() => new Set(plans.flatMap((plan) => plan.issues)), [plans]);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!query.data) return;
    const before = known.current;
    known.current = issues;
    if (!before) return;
    const repos = new Set([...issues].filter((key) => !before.has(key)).map((key) => key.split("#")[0]));
    const paths = new Set(plans.flatMap((plan) => plan.projects.filter(({ repo }) => repos.has(repo)).map((project) => project.projectRootPath)));
    for (const path of paths) void queryClient.invalidateQueries({ queryKey: ["board", path] });
  }, [issues]);
  return { plans, issues, ready: !!query.data };
}

export function usePlanActions(onError: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const savePlan = useRpc(savePlanRpc);
  const deletePlan = useRpc(deletePlanRpc);
  const pausePlan = useRpc(pausePlanRpc);
  const runPlan = useRpc(runPlanRpc);
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: PLANS });
  return {
    save: useMutation({ mutationFn: (input: PlanInput & { id?: string }) => savePlan(input), onSuccess, onError }),
    remove: useMutation({ mutationFn: (plan: Plan) => deletePlan({ id: plan.id }), onSuccess, onError }),
    pause: useMutation({ mutationFn: (plan: Plan) => pausePlan({ id: plan.id, paused: !plan.paused }), onSuccess, onError }),
    run: useMutation({ mutationFn: (plan: Plan) => runPlan({ id: plan.id }), onSuccess, onError }),
  };
}

// Whether the board's filters let it through in at least one of its repos.
export const planMatches = (plan: Plan, filters: Filters) =>
  plan.projects.some(({ repo }) =>
    matches(
      {
        repo: { nameWithOwner: repo },
        type: plan.type === null ? null : { name: plan.type },
        priority: plan.priority === null ? null : { name: plan.priority, rank: 0 },
        labels: plan.labels.map((name) => ({ name })),
        createdAt: "",
        updatedAt: "",
      },
      filters,
    ),
  );
