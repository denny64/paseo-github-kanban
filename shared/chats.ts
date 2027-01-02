// No imports: the test runs this file directly under Node's type stripping.

// Marks an agent with the issue it was started on.
export const ISSUE_KEY = "paseo-github-kanban.issue";

// "discuss" talks an issue through and keeps it up to date; "build" ends in a pull request.
export type AgentGoal = "build" | "discuss";
export const GOAL_KEY = "paseo-github-kanban.goal";

// What an agent in a discussion can do besides reading files.
export const READ_TOOL = "kanban_read_issue";
export const UPDATE_TOOL = "kanban_update_issue";

// The one thing an agent that builds can change in the issue.
export const CHECK_TOOL = "kanban_check_tasks";

// The issue behind a GitHub link, or null for anything else.
export function issueFromUrl(url: unknown): { repo: string; number: number } | null {
  const match = typeof url === "string" ? /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(url) : null;
  return match && { repo: match[1], number: Number(match[2]) };
}

// What an agent that builds is told.
export const ISSUE_RULES = `The issue is attached, with its comments from GitHub if there are any. Take those into account; where they differ from the description, the latest comment counts.

If the issue has a task list, keep it up to date: tick off each item with ${CHECK_TOOL} as soon as it is done. Without that tool, change "- [ ]" to "- [x]" with gh and leave the rest of the issue as it is.`;
export const DONE_RULES = "Go through the task list once more. Tick off what is done. Leave the rest open, and say in the pull request what is open and why.";

export function buildPrompt(card: { number: number; title: string }, repo: string): string {
  return `Work on GitHub issue #${card.number} in ${repo}: ${card.title}
${ISSUE_RULES}

When you're done:
${DONE_RULES}
Commit your work and open a pull request whose description includes "Closes #${card.number}".`;
}

type Named = { name: string };
export type NewIssue = { types: readonly Named[]; priorities: readonly Named[]; labels: readonly Named[]; images: number; followUp?: number };

const names = (options: readonly Named[]) => options.map((option) => JSON.stringify(option.name)).join(", ");

// What an agent in a discussion is told out of sight, so the chat starts with your
// own words. With `fresh`, the issue still holds the note as you typed it.
export function discussInstructions(issue: { repo: string; number: number }, fresh?: NewIssue): string {
  const base = `This chat is about GitHub issue #${issue.number} in ${issue.repo}. The user reads it next to the issue, on a kanban board.

You can read the issue and the project's files, but not change files or run commands. The one thing you can change is this issue: read it with ${READ_TOOL} and save it with ${UPDATE_TOOL}.

- Look at the code the issue touches before you give your view. Answer briefly, in the user's language.
- As soon as the user decides something or asks for a change, save it in the issue yourself and say in one line what you changed. They don't have to ask for it. Ideas of your own only go in once the user agrees.
- Take the comments on GitHub into account. You can't write one, and they don't belong in the description.
- Leave everything else in the issue as it is.
- Don't build. The user starts a separate agent for that with "Start build". It never sees this chat and only knows what the issue says.`;
  if (!fresh) return base;
  const fields = [
    fresh.types.length > 0 && `type, one of: ${names(fresh.types)}`,
    fresh.priorities.length > 0 && `priority, one of: ${names(fresh.priorities)}`,
    fresh.labels.length > 0 && `labels, from: ${names(fresh.labels)}. Only ones that clearly fit`,
  ].filter((line) => line !== false);
  return `${base}

The issue is new and still holds the user's first message as they typed it. Write it up first, before you answer:

1. Read the issue, and briefly the code it is about, so it names the right places.
2. Save it once with ${UPDATE_TOOL}:
   - Write in the language of the message. Keep everything it asks for and don't add wishes of your own.
   - title: short and specific, without a type or number in front.
   - body: Markdown. Say what is wanted and why, then a task list ("- [ ] ...") if there are separate steps. Keep it as short as the message allows. Attached text files are kept below your text for you, so leave them out.${
     fresh.followUp ? `\n   - It is a follow-up to #${fresh.followUp}. That issue and its merged pull request came along with your first message. Their work is done, so use them to understand the message and don't repeat them. The files you see may not have that work yet. A line that links to #${fresh.followUp} is kept below your text for you.` : ""
   }${
     fresh.images > 0 ? "\n   - Images can't be put in the issue, so describe in the body what matters in them." : ""
   }${fields.length > 0 ? `\n   - Fill in what is still empty, following the project's own rules if it has any:\n${fields.map((line) => `     - ${line}`).join("\n")}` : ""}
3. Then answer in a few lines. Ask what you need the user to decide, if anything; don't repeat the issue.`;
}

type Workspace = { projectId: string | null; branch: string | null; title: string | null; name: string };

// Whether a workspace is about an issue: the board named it "#12 …", or it is on
// the branch of a pull request that closes the issue.
export function isIssueWorkspace(
  workspace: Workspace,
  issue: { number: number; projectId: string; branches: readonly string[] },
): boolean {
  if (workspace.projectId !== issue.projectId) return false;
  if (workspace.branch && issue.branches.includes(workspace.branch)) return true;
  return new RegExp(`^#${issue.number}(?!\\d)`).test(workspace.title ?? workspace.name);
}
