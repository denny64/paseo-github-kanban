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
  const [failed, running] = [count("failed"), count("running")];
  if (checks.length === 0) return { state: "none", text: "No checks" };
  if (failed > 0) return { state: "failed", text: `${failed} of ${checks.length} checks failed` };
  if (running > 0) return { state: "running", text: `${running} of ${checks.length} checks still running` };
  return { state: "passed", text: "All checks have passed" };
}

// Whether GitHub would merge it now, and if not, why.
export function mergeBlocker(pull: { draft: boolean; mergeable: string; mergeState: string; canWrite: boolean; base: string }): string | null {
  if (!pull.canWrite) return "You don't have permission to merge in this repository.";
  if (pull.draft) return "This is still a draft.";
  if (pull.mergeable === "CONFLICTING" || pull.mergeState === "DIRTY") return `Conflicts with ${pull.base}. Resolve them first.`;
  if (pull.mergeState === "BLOCKED") return "GitHub is waiting for a required check or review.";
  if (pull.mergeState === "BEHIND") return `The branch is behind ${pull.base}. Update it first.`;
  if (pull.mergeable !== "MERGEABLE") return "GitHub is checking whether this can be merged…";
  return null;
}
