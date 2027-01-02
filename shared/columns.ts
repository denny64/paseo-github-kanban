// No imports: the test runs this file directly under Node's type stripping.

// The board has no storage of its own. A card is a GitHub issue and its column
// is derived from the issue: closed = done, an open linked pull request = in
// review, otherwise its Status on the chosen GitHub project. Without a project
// the kanban label decides, else todo.
export const COLUMNS = [
  { id: "todo", title: "To do", label: null },
  { id: "in-progress", title: "In progress", label: "kanban:in-progress" },
  { id: "in-review", title: "In review", label: "kanban:in-review" },
  { id: "done", title: "Done", label: null },
] as const;

export type ColumnId = (typeof COLUMNS)[number]["id"];

// A column of your own. `role` says what it is for: where new issues land, what a builder works
// on, what waits for you and what closes an issue. `status` is the Status on the GitHub project
// behind it, or null on a board without one, where only the name can differ.
export type CustomColumn = { status: string | null; name: string; role: ColumnId };
export type BoardColumn = { id: string; title: string; role: ColumnId; status: string | null };

const STANDARD: BoardColumn[] = COLUMNS.map(({ id, title }) => ({ id, title, role: id, status: null }));

export const boardColumns = (custom: readonly CustomColumn[] | undefined): BoardColumn[] =>
  custom?.length ? custom.map(({ status, name, role }) => ({ id: status ?? role, title: name, role, status })) : STANDARD;

const isToDo = (name: string | null) => /^to[\s-]?do$/i.test(name ?? "");

// Where issues with this role go that say nothing more.
export function mainColumn(columns: readonly BoardColumn[], role: ColumnId): BoardColumn | undefined {
  const fitting = columns.filter((column) => column.role === role);
  return fitting.find((column) => isToDo(column.status)) ?? fitting[0];
}

// The column a card is in. Its role comes first: an open pull request means in review, whatever the status says.
export function columnOf(columns: readonly BoardColumn[], card: { column: ColumnId; status?: string | null }): BoardColumn {
  const own = card.status ? columns.find((column) => column.status === card.status) : undefined;
  if (own?.role === card.column) return own;
  return mainColumn(columns, card.column) ?? own ?? columns[0];
}

// What keeps these from working as a board, or null.
export function columnsProblem(columns: readonly CustomColumn[]): string | null {
  if (columns.some((column) => column.name.trim() === "")) return "Every column needs a name";
  // Without these, new issues, builds and finished issues have nowhere to go.
  const missing = COLUMNS.find(({ id }) => id !== "in-review" && !columns.some((column) => column.role === id));
  return missing ? `One column has to be for ${missing.title}` : null;
}

export const KANBAN_LABELS: readonly string[] = COLUMNS.flatMap((c) => (c.label ? [c.label] : []));

// Hides a done card without changing why the issue was closed.
export const ARCHIVED_LABEL = "kanban:archived";

export function columnFor(issue: {
  state: string;
  labels: readonly string[];
  hasOpenPullRequest?: boolean;
  // Status on the GitHub project: a name, null when unset, undefined when no project is used.
  status?: string | null;
  custom?: readonly CustomColumn[];
}): ColumnId {
  if (issue.state.toUpperCase() === "CLOSED") return "done";
  // A pull request that will close the issue ("Closes #N") means it's in review,
  // whatever the labels say. Merging closes the issue, which makes it done.
  if (issue.hasOpenPullRequest) return "in-review";
  if (issue.status !== undefined) return issue.status === null ? "todo" : columnForStatus(issue.status, issue.custom);
  // Later columns win when an issue carries more than one kanban label.
  for (const column of [...COLUMNS].reverse()) {
    if (column.label && issue.labels.includes(column.label)) return column.id;
  }
  return "todo";
}

// Projects name their own statuses, so match on the usual words. Anything
// unknown ("Backlog", "Blocked") is still to do. Your own columns know better.
export function columnForStatus(status: string, custom: readonly CustomColumn[] = []): ColumnId {
  const own = custom.find((column) => column.status === status);
  if (own) return own.role;
  if (/\b(done|completed?|closed|shipped)\b/i.test(status)) return "done";
  if (/\breview/i.test(status)) return "in-review";
  if (/\b(progress|doing|active|started)\b/i.test(status) && !/\bnot\b/i.test(status)) return "in-progress";
  return "todo";
}

// The status to set when a card moves to `column`, if the project has one.
export function statusForColumn<T extends { name: string }>(options: readonly T[], column: ColumnId, custom: readonly CustomColumn[] = []): T | undefined {
  const own = mainColumn(boardColumns(custom).filter(({ status }) => options.some((option) => option.name === status)), column);
  if (own) return options.find((option) => option.name === own.status);
  const fitting = options.filter((option) => columnForStatus(option.name, custom) === column);
  return fitting.find((option) => isToDo(option.name)) ?? fitting[0];
}

// Label edits that put an issue in `target`. Open/close is handled separately.
export function labelChanges(
  current: readonly string[],
  target: ColumnId,
): { add: string[]; remove: string[] } {
  const wanted = COLUMNS.find((c) => c.id === target)?.label ?? null;
  return {
    add: wanted && !current.includes(wanted) ? [wanted] : [],
    remove: current.filter((l) => KANBAN_LABELS.includes(l) && l !== wanted),
  };
}
