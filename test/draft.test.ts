import assert from "node:assert/strict";
import { test } from "node:test";
import { filesSection, noteToIssue } from "../shared/draft.ts";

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
