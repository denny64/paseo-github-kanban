// No imports: the test runs this file directly under Node's type stripping.

export type CheckState = "passed" | "failed" | "running" | "skipped";
export type Check = { name: string; state: CheckState; url: string | null };

// A check run (GitHub Actions and apps) or an older commit status.
export type RawCheck = {
  name?: string;
  status?: string;
  conclusion?: string | null;
  startedAt?: string | null;
  detailsUrl?: string | null;
  checkSuite?: { workflowRun: { workflow: { name: string } } | null } | null;
  context?: string;
  state?: string;
  createdAt?: string;
  targetUrl?: string | null;
};

function checkState(raw: RawCheck): CheckState {
  const result = raw.context === undefined ? (raw.status === "COMPLETED" ? raw.conclusion : "PENDING") : raw.state;
  if (result === "SUCCESS") return "passed";
  if (result === "SKIPPED" || result === "NEUTRAL") return "skipped";
  if (result === "PENDING" || result === "EXPECTED") return "running";
  return "failed";
}

// One entry per check. A check that ran again counts with its latest run.
export function readChecks(raw: readonly RawCheck[]): Check[] {
  const time = (check: RawCheck) => check.startedAt ?? check.createdAt ?? "";
  const latest = new Map<string, RawCheck>();
  for (const check of raw) {
    const key = `${check.checkSuite?.workflowRun?.workflow.name ?? ""}/${check.name ?? check.context}`;
    const other = latest.get(key);
    if (!other || time(check) >= time(other)) latest.set(key, check);
  }
  return [...latest.values()].map((check) => ({
    name: check.name ?? check.context ?? "Check",
    state: checkState(check),
    url: check.detailsUrl ?? check.targetUrl ?? null,
  }));
}

export function checksSummary(checks: readonly Check[]): { state: CheckState | "none"; text: string } {
  const count = (state: CheckState) => checks.filter((check) => check.state === state).length;
  if (checks.length === 0) return { state: "none", text: "No checks" };
  const total = checks.length - count("skipped");
  if (total === 0) return { state: "skipped", text: "Checks skipped" };
  return { state: count("failed") > 0 ? "failed" : count("running") > 0 ? "running" : "passed", text: `${count("passed")}/${total} passed` };
}

// "blocked" is for what needs work first, not for checks that are still running.
export type PullState = "open" | "merged" | "blocked" | "draft";
export function pullState(pull: { merged: boolean; draft: boolean; mergeable: string; mergeState: string; checksRunning: boolean }): PullState {
  if (pull.merged) return "merged";
  if (pull.draft) return "draft";
  if (pull.mergeable === "CONFLICTING" || ["DIRTY", "BEHIND"].includes(pull.mergeState)) return "blocked";
  return pull.mergeState === "BLOCKED" && !pull.checksRunning ? "blocked" : "open";
}

export type RawCardPull = {
  state: string;
  isDraft: boolean;
  mergeable: string;
  mergeStateStatus: string;
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] };
};

// The one pull request a card shows: the latest open one, otherwise the one that was merged.
export function cardPull(pulls: readonly RawCardPull[]): { state: PullState } | null {
  const pull = pulls.findLast(({ state }) => state === "OPEN") ?? pulls.findLast(({ state }) => state === "MERGED");
  if (!pull) return null;
  const checks = pull.commits.nodes[0]?.commit.statusCheckRollup?.state;
  return {
    state: pullState({
      merged: pull.state === "MERGED",
      draft: pull.isDraft,
      mergeable: pull.mergeable,
      mergeState: pull.mergeStateStatus,
      checksRunning: checks === "PENDING" || checks === "EXPECTED",
    }),
  };
}

// Whether GitHub would merge it now, and if not, why.
export function mergeBlocker(pull: { draft: boolean; mergeable: string; mergeState: string; canWrite: boolean; base: string }): string | null {
  if (!pull.canWrite) return "You may not merge in this repository.";
  if (pull.draft) return "This is still a draft.";
  if (pull.mergeable === "CONFLICTING" || pull.mergeState === "DIRTY") return `Conflicts with ${pull.base}. Resolve them first.`;
  if (pull.mergeState === "BLOCKED") return "GitHub is waiting for a required check or review.";
  if (pull.mergeState === "BEHIND") return `The branch is behind ${pull.base}. Update it first.`;
  if (pull.mergeable !== "MERGEABLE") return "GitHub is checking whether this can be merged…";
  return null;
}
