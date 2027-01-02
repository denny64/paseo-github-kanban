import assert from "node:assert/strict";
import { test } from "node:test";
import { filesSection, followUpContext, noteToIssue } from "../shared/draft.ts";

test("noteToIssue makes the first line the title and loses nothing", () => {
  assert.deepEqual(noteToIssue("  Dark mode \n"), { title: "Dark mode", body: "" });
  assert.deepEqual(noteToIssue("Dark mode\nalso on phones"), { title: "Dark mode", body: "Dark mode\nalso on phones" });
  const long = "word ".repeat(40).trim();
  const issue = noteToIssue(long);
  assert.ok(issue.title.length <= 81 && issue.title.endsWith("word…"));
  assert.equal(issue.body, long);
});

test("filesSection fences files that have fences of their own", () => {
  assert.equal(filesSection([]), "");
  assert.equal(filesSection([{ name: "a.md", text: "```\nx\n```\n" }]), "**a.md**\n\n````\n```\nx\n```\n````");
});

test("followUpContext has the earlier issue and what was merged, or says it is missing", () => {
  const files = Array.from({ length: 102 }, (_, index) => `src/${index}.ts`);
  const text = followUpContext({ number: 7, title: "Dark mode", body: "Wanted.", comments: "", pulls: [{ number: 8, title: "Add it", body: "Done.", files }] });
  assert.match(text, /issue #7: Dark mode\n\nWanted\.\n\nMerged pull request #8: Add it\n\nDone\./);
  assert.match(text, /src\/99\.ts\n- and 2 more$/);
  assert.match(followUpContext({ number: 7, title: null, body: "", comments: "", pulls: [] }), /couldn't be loaded/);
});
