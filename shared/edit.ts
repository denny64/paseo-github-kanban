export type Text = { title: string; body: string };

// The `gh issue edit` flags for a new title and description. Throws when someone
// changed the same part on GitHub since `from`, so their edit is never overwritten.
export function editFlags(current: Text, edit: Text & { from: Text }): string[] {
  const flags: string[] = [];
  for (const part of ["title", "body"] as const) {
    if (edit[part] === edit.from[part]) continue;
    if (current[part] !== edit.from[part]) {
      throw new Error("The issue changed on GitHub while you were editing. Copy your text, cancel, refresh the board and try again.");
    }
    flags.push(`--${part}=${edit[part]}`);
  }
  return flags;
}
