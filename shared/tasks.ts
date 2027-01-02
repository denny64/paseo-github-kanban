// No imports: the tests run this file directly under Node's type stripping.

const TASK = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*?)\r?$/;
const HEADING = /^ {0,3}(#{1,6})\s+\S/;
const COMMENT = /<!--[\s\S]*?-->/g;
const FENCE = /^\s*(`{3,}|~{3,})/;

export type BodyPart =
  | { kind: "text"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "task"; line: number; indent: number; checked: boolean; text: string };

// Splits an issue body into headings, task-list items and the Markdown between
// them, so items can be ticked and each part gets its own spacing. `line` is the
// item's line in the original body.
export function splitBody(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let text: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    const joined = text.join("\n");
    if (joined.trim()) parts.push({ kind: "text", text: joined });
    text = [];
  };
  // Issue templates leave HTML comments behind that GitHub doesn't show. Blank
  // them out but keep their line breaks, so line numbers still match.
  const original = body.split("\n");
  const visible = body.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, ""));
  visible.split("\n").forEach((source, line) => {
    const marker = FENCE.exec(source)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker && fence && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    const heading = fence || marker ? null : HEADING.exec(source);
    if (heading) {
      flush();
      parts.push({ kind: "heading", level: heading[1].length, text: source.trim() });
      return;
    }
    const task = fence || marker || !TASK.test(source) ? null : TASK.exec(original[line]);
    if (!task) {
      text.push(source);
      return;
    }
    flush();
    parts.push({
      kind: "task",
      line,
      indent: Math.floor(task[1].replaceAll("\t", "  ").length / 2),
      checked: task[2] !== " ",
      text: task[3],
    });
  });
  flush();
  return parts;
}

export function taskProgress(body: string): { done: number; total: number } {
  const tasks = splitBody(body).filter((part) => part.kind === "task");
  return { done: tasks.filter((task) => task.checked).length, total: tasks.length };
}

// Ticks or unticks one item. Null when that line no longer holds the same item,
// so an edit made on GitHub in the meantime is never overwritten.
export function setTask(body: string, line: number, text: string, checked: boolean): string | null {
  const lines = body.split("\n");
  const task = TASK.exec(lines[line] ?? "");
  if (!task || task[3] !== text) return null;
  lines[line] = lines[line].replace(/\[[ xX]\]/, checked ? "[x]" : "[ ]");
  return lines.join("\n");
}

// How an agent may write an item down: with its list marker, or without the Markdown marks.
const plainItem = (text: string) =>
  text
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+/, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// Ticks or unticks items by their text. `missing` are the ones that aren't in the list;
// of two items with the same text, the first that still has to change is taken.
export function checkTasks(body: string, wanted: readonly string[], checked: boolean): { body: string; missing: string[] } {
  const missing: string[] = [];
  for (const name of wanted) {
    const same = splitBody(body).filter((part) => part.kind === "task" && plainItem(part.text) === plainItem(name));
    const item = same.find((part) => part.kind === "task" && part.checked !== checked) ?? same[0];
    if (item?.kind !== "task") missing.push(name);
    else body = setTask(body, item.line, item.text, checked) ?? body;
  }
  return { body, missing };
}

// The items that still have to be done.
export const openTasks = (body: string): string[] => splitBody(body).flatMap((part) => (part.kind === "task" && !part.checked ? [part.text] : []));

// The first line with words in it, without Markdown marks, to show an answer on one line.
export function firstLine(text: string): string | null {
  for (const line of text.split("\n")) {
    const plain = line
      .replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|__|`/g, "")
      .trim();
    if (/[\p{L}\p{N}]/u.test(plain)) return plain;
  }
  return null;
}
