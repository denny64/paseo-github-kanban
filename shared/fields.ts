// No imports: the tests run this file directly under Node's type stripping.

// What a card or row can show besides its title. `list` marks what only the list has.
export const FIELDS = [
  { id: "project", label: "Project" },
  { id: "number", label: "Issue number" },
  { id: "type", label: "Type" },
  { id: "priority", label: "Priority" },
  { id: "pull", label: "Pull request" },
  { id: "tasks", label: "Task progress" },
  { id: "labels", label: "Labels" },
  { id: "assignees", label: "Assignees" },
  { id: "updated", label: "Last updated", list: true },
] as const;
export type FieldId = (typeof FIELDS)[number]["id"];

export const fieldsFor = (view: "board" | "list") => FIELDS.filter((field) => view === "list" || !("list" in field));

// The hidden ones are saved, so a field added later shows up by itself.
export const toggleHidden = (hidden: readonly string[], id: string) =>
  hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
