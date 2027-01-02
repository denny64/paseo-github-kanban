// No imports: the test runs this file directly under Node's type stripping.

export type TextFile = { name: string; text: string };

const TITLE_LENGTH = 80;

// The issue as it is saved right away: your first line is the title, and the
// description has whatever the title leaves out.
export function noteToIssue(text: string): { title: string; body: string } {
  const note = text.trim();
  const line = note.split("\n", 1)[0].trim();
  if (line.length <= TITLE_LENGTH) return { title: line, body: note === line ? "" : note };
  const cut = line.slice(0, TITLE_LENGTH);
  const space = cut.lastIndexOf(" ");
  return { title: `${(space > TITLE_LENGTH / 2 ? cut.slice(0, space) : cut).trimEnd()}…`, body: note };
}

// Attached text files as they go into the description, each in a fence longer
// than any run of backticks inside it.
export function filesSection(files: readonly TextFile[]): string {
  return files
    .map(({ name, text }) => {
      const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(longest + 1);
      return `**${name}**\n\n${fence}\n${text.trimEnd()}\n${fence}`;
    })
    .join("\n\n");
}

export const joinSections = (...sections: string[]) => sections.filter(Boolean).join("\n\n");
