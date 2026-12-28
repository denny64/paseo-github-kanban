import assert from "node:assert/strict";
import { test } from "node:test";
import { editFlags } from "../shared/edit.ts";

const from = { title: "Old", body: "text" };

test("editFlags only sends what changed, also an emptied description", () => {
  assert.deepEqual(editFlags(from, { title: "New", body: "text", from }), ["--title=New"]);
  assert.deepEqual(editFlags(from, { title: "Old", body: "", from }), ["--body="]);
  assert.deepEqual(editFlags({ title: "Old", body: "theirs" }, { title: "New", body: "text", from }), ["--title=New"]);
});

test("editFlags refuses to overwrite a change made on GitHub", () => {
  assert.throws(() => editFlags({ title: "Old", body: "theirs" }, { title: "Old", body: "mine", from }), /changed on GitHub/);
});
