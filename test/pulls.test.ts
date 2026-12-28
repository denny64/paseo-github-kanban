import assert from "node:assert/strict";
import { test } from "node:test";
import { checksSummary, mergeBlocker, readChecks } from "../shared/pulls.ts";

const run = (name: string, conclusion: string | null, startedAt = "1", workflow = "CI") => ({
  name,
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  conclusion,
  startedAt,
  checkSuite: { workflowRun: { workflow: { name: workflow } } },
});

test("readChecks reads check runs and commit statuses", () => {
  const checks = readChecks([run("a", "SUCCESS"), run("b", "SKIPPED"), run("c", null), run("d", "TIMED_OUT"), { context: "e", state: "SUCCESS" }, { context: "f", state: "ERROR" }]);
  assert.deepEqual(checks.map((c) => c.state), ["passed", "skipped", "running", "failed", "passed", "failed"]);
});

test("a check that ran again counts once, with its latest run", () => {
  const checks = readChecks([run("test", "SUCCESS", "2"), run("test", "FAILURE", "1"), run("test", "SUCCESS", "1", "Other")]);
  assert.deepEqual(checks.map((c) => c.state), ["passed", "passed"]);
});

test("checksSummary: skipped is fine, failed wins over running", () => {
  assert.equal(checksSummary(readChecks([run("a", "SUCCESS"), run("b", "SKIPPED")])).state, "passed");
  assert.equal(checksSummary(readChecks([run("a", null), run("b", "FAILURE")])).state, "failed");
  assert.equal(checksSummary([]).state, "none");
});

test("mergeBlocker only lets through what GitHub would merge", () => {
  const ok = { draft: false, mergeable: "MERGEABLE", mergeState: "CLEAN", canWrite: true, base: "main" };
  assert.equal(mergeBlocker(ok), null);
  assert.equal(mergeBlocker({ ...ok, mergeState: "UNSTABLE" }), null);
  for (const change of [{ draft: true }, { canWrite: false }, { mergeable: "UNKNOWN" }, { mergeable: "CONFLICTING" }, { mergeState: "BLOCKED" }, { mergeState: "BEHIND" }]) {
    assert.ok(mergeBlocker({ ...ok, ...change }));
  }
});
