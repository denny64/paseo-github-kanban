import assert from "node:assert/strict";
import { test } from "node:test";
import { LABELS, openBoards, pickBoard } from "../shared/projects.ts";

const project = (id: string, login: string, closed = false) => ({ id, title: id, url: `https://github.com/${id}`, closed, owner: { login } });

test("lists each open project once, your own first", () => {
  const boards = openBoards(
    [project("team", "acme"), project("mine", "me"), null, project("old", "me", true), project("team", "acme")],
    "me",
  );
  assert.deepEqual(boards, [
    { id: "mine", title: "mine", url: "https://github.com/mine", owner: null },
    { id: "team", title: "team", url: "https://github.com/team", owner: "acme" },
  ]);
});

test("pickBoard uses the saved board, else your only one", () => {
  const mine = { id: "mine", title: "mine", url: "", owner: null };
  const team = { id: "team", title: "team", url: "", owner: "acme" };
  assert.equal(pickBoard([mine, team], "team"), "team");
  assert.equal(pickBoard([mine, team], null), "mine");
  assert.equal(pickBoard([mine, team], "gone"), "mine");
  assert.equal(pickBoard([mine, { ...mine, id: "second" }], null), null);
  assert.equal(pickBoard([mine], LABELS), null);
});
