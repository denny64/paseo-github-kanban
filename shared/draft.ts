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

// Links the two on GitHub, without closing anything.
export const followUpLine = (number: number) => `Follow-up to #${number}`;

export type FollowUp = {
  number: number;
  // Null when it couldn't be read.
  title: string | null;
  body: string;
  comments: string;
  // The ones that were merged.
  pulls: { number: number; title: string; body: string; files: string[] }[];
};

// Enough to know what was touched; a pull request can have thousands.
const MAX_FILES = 100;

// The earlier issue as the agent that writes up a follow-up gets it.
export function followUpContext({ number, title, body, comments, pulls }: FollowUp): string {
  if (title === null) return `The earlier issue #${number} couldn't be loaded.`;
  return joinSections(
    `For context only, the earlier issue #${number}: ${title}`,
    body,
    comments,
    ...pulls.map(({ number, title, body, files }) =>
      joinSections(
        `Merged pull request #${number}: ${title}`,
        body,
        `Files it changed:\n${files.slice(0, MAX_FILES).map((file) => `- ${file}`).join("\n")}${files.length > MAX_FILES ? `\n- and ${files.length - MAX_FILES} more` : ""}`,
      ),
    ),
  );
}

export const joinSections = (...sections: string[]) => sections.filter(Boolean).join("\n\n");
