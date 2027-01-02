import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { randomUUID } from "node:crypto";
import type { deletePlanRpc, listPlansRpc, pausePlanRpc, Plan, runPlanRpc, savePlanRpc } from "../shared/board";
import { buildPrompt } from "../shared/chats";
import { nextRun } from "../shared/recurring";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { moveCard, openIssue, placeIssue, readCard, readFields } from "./board";
import { gh } from "./gh";
import { lastPaseo } from "./paseo";
import { listFile } from "./store";

type Result = Plan["results"][number];
type Stored = Omit<Plan, "busy"> & {
  // Repos that still get their issue. `at` is later than now after a failure.
  pending: { repo: string; at: number }[];
  // Issues waiting for their builder.
  builds: { repo: string; number: number }[];
};

const RETRY = 30 * 60_000;
// After this the next builder starts, whatever the one before is doing.
const BUILD_TIMEOUT = 2 * 60 * 60_000;
// Enough for the mark on the cards: the board doesn't show more closed issues.
const MAX_ISSUES = 300;

const locked = listFile<Stored>("plans.json");
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const shown = ({ pending, builds: _builds, ...plan }: Stored): Plan => ({ ...plan, busy: pending.some(({ at }) => at <= Date.now()) });

function change(id: string, apply: (plan: Stored) => Stored): Promise<Plan> {
  return locked(async (list) => {
    const plan = list.find((p) => p.id === id);
    if (!plan) throw new Error("This planned issue no longer exists.");
    const next = apply(plan);
    return { list: list.map((p) => (p === plan ? next : p)), result: shown(next) };
  });
}

export const listPlans = (): Promise<RpcOutput<typeof listPlansRpc>> => locked(async (list) => ({ result: { plans: list.map(shown) } }));

export function savePlan({ id, ...input }: RpcInput<typeof savePlanRpc>): Promise<RpcOutput<typeof savePlanRpc>> {
  const nextAt = nextRun(input.start, input.every, input.zone, Date.now());
  const has = ({ repo }: { repo: string }) => input.projects.some((project) => project.repo === repo);
  if (id) return change(id, (plan) => ({ ...plan, ...input, nextAt, pending: plan.pending.filter(has), results: plan.results.filter(has) }));
  const plan: Stored = { ...input, id: randomUUID(), nextAt, paused: false, issues: [], results: [], pending: [], builds: [] };
  return locked(async (list) => ({ list: [...list, plan], result: shown(plan) }));
}

export const deletePlan = ({ id }: RpcInput<typeof deletePlanRpc>): Promise<RpcOutput<typeof deletePlanRpc>> =>
  locked(async (list) => ({ list: list.filter((plan) => plan.id !== id), result: {} }));

export const pausePlan = ({ id, paused }: RpcInput<typeof pausePlanRpc>): Promise<RpcOutput<typeof pausePlanRpc>> =>
  change(id, (plan) => ({
    ...plan,
    paused,
    // What passed while it was paused is skipped.
    nextAt: nextRun(plan.start, plan.every, plan.zone, Date.now()),
    pending: paused ? [] : plan.pending,
  }));

const allOf = (plan: Stored) => plan.projects.map(({ repo }) => ({ repo, at: 0 }));

export async function runPlan({ id }: RpcInput<typeof runPlanRpc>): Promise<RpcOutput<typeof runPlanRpc>> {
  const plan = await change(id, (plan) => ({ ...plan, pending: allOf(plan) }));
  void runDuePlans();
  return plan;
}

let stopped = false;
// A reload of the plugin starts this file anew, and the old one shouldn't go on beside it.
export const stopPlans = () => void (stopped = true);

const isOpen = async (repo: string, number: number) => {
  try {
    return (JSON.parse(await gh(["issue", "view", String(number), "--repo", repo, "--json=state"])) as { state: string }).state === "OPEN";
  } catch (error) {
    // Deleted or moved away. Not "could not resolve host", which is no network.
    if (/could not resolve to/i.test(message(error))) return false;
    throw error;
  }
};

let running: Promise<void> | null = null;
let again = false;
// Creates what is due. Needs no Paseo API, so it works right after a restart.
export function runDuePlans(): Promise<void> {
  again = true;
  running ??= (async () => {
    while (again && !stopped) {
      again = false;
      await createDue();
    }
  })()
    .catch((error) => console.error("paseo-github-kanban: planned issues failed", error))
    .finally(() => (running = null));
  return running;
}

async function createDue() {
  await locked(async (list) => {
    const now = Date.now();
    const due = (plan: Stored) => !plan.paused && Date.parse(plan.nextAt) <= now;
    return {
      list: list.some(due) ? list.map((plan) => (due(plan) ? { ...plan, nextAt: nextRun(plan.start, plan.every, plan.zone, now), pending: allOf(plan) } : plan)) : undefined,
      result: null,
    };
  });
  while (!stopped) {
    // Out of the file first: rather one issue too few than two of the same.
    const next = await locked(async (list) => {
      const now = Date.now();
      const plan = list.find((p) => p.pending.some(({ at }) => at <= now));
      const item = plan?.pending.find(({ at }) => at <= now);
      if (!plan || !item) return { result: null };
      return { list: list.map((p) => (p === plan ? { ...p, pending: p.pending.filter((other) => other !== item) } : p)), result: { plan, repo: item.repo } };
    });
    if (!next) return;
    await createFor(next.plan, next.repo);
  }
}

async function createFor(plan: Stored, repo: string) {
  const last = plan.results.find((result) => result.repo === repo)?.number ?? null;
  const save = (result: Omit<Result, "repo" | "at">, more: (plan: Stored) => Partial<Stored> = () => ({})) =>
    // It may be deleted by now.
    change(plan.id, (now) => ({
      ...now,
      ...more(now),
      results: [...now.results.filter((other) => other.repo !== repo), { ...result, repo, at: new Date().toISOString() }],
    })).catch(() => {});
  let number: number;
  try {
    if (last && (await isOpen(repo, last))) return void (await save({ state: "skipped", number: last, message: null }));
    const fields = await readFields(repo);
    const known = (options: { name: string }[], name: string | null) => (options.some((option) => option.name === name) ? name : null);
    const priority = known(fields.priorities, plan.priority);
    number = await openIssue({
      repo,
      title: plan.title,
      body: plan.body,
      type: known(fields.types, plan.type),
      labels: plan.labels.filter((label) => known(fields.labels, label)),
    });
    await save({ state: "created", number, message: null }, (now) => ({
      issues: [...now.issues, `${repo}#${number}`].slice(-MAX_ISSUES),
      builds: now.build ? [...now.builds, { repo, number }] : now.builds,
    }));
    // It exists now, so trying again would make a second one.
    await placeIssue({ repo, number, boardId: plan.boardId, priority }).catch((error) =>
      save({ state: "failed", number, message: `Created #${number}, but couldn't put it on the board: ${message(error)}` }),
    );
  } catch (error) {
    await save({ state: "failed", number: last, message: message(error) }, (now) => ({
      pending: [...now.pending.filter((item) => item.repo !== repo), { repo, at: Date.now() + RETRY }],
    }));
  }
}

let building = false;
// Starts the builders one after the other, so a plan for ten projects doesn't run ten at once.
export async function runPlannedBuilds() {
  if (building) return;
  building = true;
  try {
    while (!stopped) {
      const paseo = lastPaseo();
      if (!paseo) return;
      const next = await locked(async (list) => {
        const plan = list.find((p) => p.builds.length > 0);
        if (!plan) return { result: null };
        const [issue, ...builds] = plan.builds;
        return { list: list.map((p) => (p === plan ? { ...p, builds } : p)), result: { plan, issue } };
      });
      if (!next) return;
      const { plan, issue: { repo, number } } = next;
      const project = plan.projects.find((p) => p.repo === repo);
      if (!project || !plan.build) continue;
      try {
        const card = await readCard(repo, number, plan.boardId);
        // You were first.
        if (card.column !== "todo") continue;
        const id = await startAgent(paseo, { card, project, config: plan.build.config as AgentConfig, prompt: buildPrompt(card, repo), goal: "build" });
        await moveCard({ repo, number, column: "in-progress", boardId: plan.boardId }).catch(() => {});
        await paseo.agents.ref(id).waitForFinish(BUILD_TIMEOUT).catch(() => {});
      } catch (error) {
        await change(plan.id, (now) => ({
          ...now,
          results: now.results.map((result) => (result.repo === repo ? { ...result, state: "failed" as const, message: `Created #${number}, but couldn't start the build: ${message(error)}` } : result)),
        })).catch(() => {});
      }
    }
  } catch (error) {
    console.error("paseo-github-kanban: planned builds failed", error);
  } finally {
    building = false;
  }
}
