import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTasks, firstLine, openTasks, setTask, splitBody, taskProgress } from "../shared/tasks.ts";

const BODY = ["Intro", "", "- [ ] one", "  - [x] two `code`", "", "```", "- [ ] not a task", "```", "Outro"].join("\n");

test("splitBody separates task items from Markdown and skips code blocks", () => {
  assert.deepEqual(splitBody(BODY), [
    { kind: "text", text: "Intro\n" },
    { kind: "task", line: 2, indent: 0, checked: false, text: "one" },
    { kind: "task", line: 3, indent: 1, checked: true, text: "two `code`" },
    { kind: "text", text: "\n```\n- [ ] not a task\n```\nOutro" },
  ]);
  assert.deepEqual(taskProgress(BODY), { done: 1, total: 2 });
  assert.deepEqual(splitBody(""), []);
});

test("setTask changes one line and keeps the rest, line endings included", () => {
  assert.equal(setTask("a\r\n- [ ] one\r\n- [ ] two\r\n", 1, "one", true), "a\r\n- [x] one\r\n- [ ] two\r\n");
  assert.equal(setTask("- [X] one", 0, "one", false), "- [ ] one");
});

test("setTask refuses when the item moved or changed", () => {
  assert.equal(setTask("- [ ] other", 0, "one", true), null);
  assert.equal(setTask("- [ ] one", 5, "one", true), null);
});

test("splitBody takes headings apart and hides HTML comments without shifting lines", () => {
  assert.deepEqual(splitBody("<!-- # hidden\n- [ ] hidden -->\n## Plan\r\ntext\n- [ ] one"), [
    { kind: "heading", level: 2, text: "## Plan" },
    { kind: "text", text: "text" },
    { kind: "task", line: 4, indent: 0, checked: false, text: "one" },
  ]);
  assert.equal(splitBody("```\n# not a heading\n```").length, 1);
});

test("firstLine skips what has no words and drops Markdown marks", () => {
  assert.equal(firstLine("\n---\n## **Done**: see [the code](x.ts) in `a_b`\nmore"), "Done: see the code in a_b");
  assert.equal(firstLine("- 2 * 3 is fine"), "2 * 3 is fine");
  assert.equal(firstLine(" \n***"), null);
});

test("checkTasks ticks items however the agent writes them down, and names what it can't find", () => {
  assert.deepEqual(checkTasks(BODY, ["- [ ] One", "nope"], true), { body: BODY.replace("[ ] one", "[x] one"), missing: ["nope"] });
  assert.deepEqual(checkTasks(BODY, ["two code"], false), { body: BODY.replace("[x]", "[ ]"), missing: [] });
  // An item in a code block isn't a task, and one that is ticked already stays so.
  assert.deepEqual(checkTasks(BODY, ["not a task", "two `code`"], true), { body: BODY, missing: ["not a task"] });
  assert.equal(checkTasks("- [ ] same\n- [ ] same", ["same", "same"], true).body, "- [x] same\n- [x] same");
  assert.deepEqual(openTasks(BODY), ["one"]);
});
