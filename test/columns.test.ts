import assert from "node:assert/strict";
import { test } from "node:test";
import { columnFor, columnForStatus, labelChanges, statusForColumn } from "../shared/columns.ts";

test("columnFor derives the column from state and labels", () => {
  assert.equal(columnFor({ state: "OPEN", labels: [] }), "todo");
  assert.equal(columnFor({ state: "OPEN", labels: ["bug", "kanban:in-progress"] }), "in-progress");
  assert.equal(columnFor({ state: "OPEN", labels: ["kanban:in-progress", "kanban:in-review"] }), "in-review");
  assert.equal(columnFor({ state: "CLOSED", labels: ["kanban:in-progress"] }), "done");
  assert.equal(columnFor({ state: "OPEN", labels: ["kanban:in-progress"], hasOpenPullRequest: true }), "in-review");
  assert.equal(columnFor({ state: "CLOSED", labels: [], hasOpenPullRequest: true }), "done");
});

test("labelChanges swaps kanban labels and leaves others alone", () => {
  assert.deepEqual(labelChanges(["bug"], "in-progress"), { add: ["kanban:in-progress"], remove: [] });
  assert.deepEqual(labelChanges(["bug", "kanban:in-progress"], "in-review"), {
    add: ["kanban:in-review"],
    remove: ["kanban:in-progress"],
  });
  assert.deepEqual(labelChanges(["kanban:in-review"], "todo"), { add: [], remove: ["kanban:in-review"] });
  assert.deepEqual(labelChanges(["kanban:in-review"], "done"), { add: [], remove: ["kanban:in-review"] });
  assert.deepEqual(labelChanges(["kanban:in-review"], "in-review"), { add: [], remove: [] });
});

test("a project's Status decides the column, except for closed issues and open pull requests", () => {
  const open = { state: "OPEN", labels: ["kanban:in-progress"] };
  assert.equal(columnFor({ ...open, status: "Todo" }), "todo");
  assert.equal(columnFor({ ...open, status: null }), "todo");
  assert.equal(columnFor({ ...open, status: "In Progress" }), "in-progress");
  assert.equal(columnFor({ ...open, status: "Todo", hasOpenPullRequest: true }), "in-review");
  assert.equal(columnFor({ state: "CLOSED", labels: [], status: "Todo" }), "done");
});

test("statuses map to columns and back", () => {
  assert.equal(columnForStatus("Not started"), "todo");
  assert.equal(columnForStatus("👀 In review"), "in-review");
  assert.equal(columnForStatus("✅ Done"), "done");
  const options = [{ name: "Backlog" }, { name: "Todo" }, { name: "In Progress" }, { name: "Done" }];
  assert.equal(statusForColumn(options, "todo")?.name, "Todo");
  assert.equal(statusForColumn(options, "in-progress")?.name, "In Progress");
  assert.equal(statusForColumn(options, "in-review"), undefined);
});
