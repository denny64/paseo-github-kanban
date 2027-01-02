import assert from "node:assert/strict";
import { test } from "node:test";
import { boardColumns, columnFor, columnForStatus, columnOf, columnsProblem, labelChanges, statusForColumn } from "../shared/columns.ts";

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

test("your own columns decide what a status is for", () => {
  const custom = [
    { status: "Backlog", name: "Ideas", role: "todo" },
    { status: "Ready", name: "Ready", role: "todo" },
    { status: "Development", name: "Development", role: "in-progress" },
    { status: "Testing", name: "Testing", role: "in-review" },
    { status: "Shipped it", name: "Completed", role: "done" },
  ] as const;
  const columns = boardColumns(custom);
  const open = { state: "OPEN", labels: [], custom };
  assert.equal(columnFor({ ...open, status: "Development" }), "in-progress");
  // Without a column of its own, the usual words still count.
  assert.equal(columnFor({ ...open, status: "Doing" }), "in-progress");
  assert.equal(columnOf(columns, { column: "in-progress", status: "Doing" }).id, "Development");
  assert.equal(columnOf(columns, { column: "todo", status: "Ready" }).id, "Ready");
  assert.equal(columnOf(columns, { column: "todo", status: null }).title, "Ideas");
  // An open pull request means in review, and closed means done, whatever the status says.
  assert.equal(columnOf(columns, { column: "in-review", status: "Development" }).id, "Testing");
  assert.equal(columnOf(columns, { column: "done", status: "Testing" }).id, "Shipped it");
  const options = [{ name: "Doing" }, ...custom.map(({ status }) => ({ name: status }))];
  assert.equal(statusForColumn(options, "in-progress", custom)?.name, "Development");
  assert.equal(statusForColumn(options, "done", custom)?.name, "Shipped it");
});

test("without columns of your own there are the standard four", () => {
  assert.deepEqual(boardColumns(undefined).map(({ title }) => title), ["To do", "In progress", "In review", "Done"]);
  assert.equal(columnOf(boardColumns([]), { column: "in-review", status: "Todo" }).title, "In review");
  const named = boardColumns([{ status: null, name: "Backlog", role: "todo" }, { status: null, name: "Busy", role: "in-progress" }, { status: null, name: "Finished", role: "done" }]);
  assert.equal(columnOf(named, { column: "todo", status: null }).title, "Backlog");
});

test("a board needs a place for new issues, builds and finished issues", () => {
  const column = (role: "todo" | "in-progress" | "in-review" | "done", name = role as string) => ({ status: name, name, role });
  assert.equal(columnsProblem([column("todo"), column("in-progress"), column("done")]), null);
  assert.match(columnsProblem([column("todo"), column("done")])!, /In progress/);
  assert.match(columnsProblem([column("todo"), column("in-progress"), { ...column("done"), name: " " }])!, /name/);
});
