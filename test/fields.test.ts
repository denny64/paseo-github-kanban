import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldsFor, toggleHidden } from "../shared/fields.ts";

test("only the list offers last updated", () => {
  const ids = (view: "board" | "list") => fieldsFor(view).map((field) => field.id);
  assert.ok(!ids("board").includes("updated"));
  assert.ok(ids("list").includes("updated"));
});

test("toggleHidden hides and shows again", () => {
  assert.deepEqual(toggleHidden([], "type"), ["type"]);
  assert.deepEqual(toggleHidden(["type", "labels"], "type"), ["labels"]);
});
