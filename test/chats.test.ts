import assert from "node:assert/strict";
import { test } from "node:test";
import { isIssueWorkspace } from "../shared/chats.ts";

const issue = { number: 12, projectId: "p", branches: ["feature/x"] };
const workspace = { projectId: "p", branch: "other", title: null, name: "other" };

test("isIssueWorkspace matches the board's title or the pull request's branch", () => {
  assert.equal(isIssueWorkspace({ ...workspace, title: "#12 Fix it" }, issue), true);
  assert.equal(isIssueWorkspace({ ...workspace, branch: "feature/x" }, issue), true);
  assert.equal(isIssueWorkspace(workspace, issue), false);
});

test("isIssueWorkspace leaves out other issues and other projects", () => {
  assert.equal(isIssueWorkspace({ ...workspace, title: "#123 Other" }, issue), false);
  assert.equal(isIssueWorkspace({ ...workspace, title: "#12 Fix it", projectId: "q" }, issue), false);
});
