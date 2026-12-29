import assert from "node:assert/strict";
import { test } from "node:test";
import { openBoards } from "../shared/projects.ts";

const project = (id: string, login: string, closed = false) => ({ id, title: id, closed, owner: { login } });

test("lists each open project once, your own first", () => {
  const boards = openBoards(
    [project("team", "acme"), project("mine", "me"), null, project("old", "me", true), project("team", "acme")],
    "me",
  );
  assert.deepEqual(boards, [
    { id: "mine", title: "mine", owner: null },
    { id: "team", title: "team", owner: "acme" },
  ]);
});
