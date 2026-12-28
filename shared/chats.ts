// No imports: the test runs this file directly under Node's type stripping.

// Marks an agent with the issue it was started on.
export const ISSUE_KEY = "paseo-github-kanban.issue";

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
