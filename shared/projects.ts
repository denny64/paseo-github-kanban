export type RawProject = { id: string; title: string; url: string; closed: boolean; owner: { login?: string } | null };
export type GitHubBoard = { id: string; title: string; url: string; owner: string | null };

// The open projects, each once and yours first. GitHub leaves a null where you have no access.
export function openBoards(projects: readonly (RawProject | null)[], login: string): GitHubBoard[] {
  const boards = new Map<string, GitHubBoard>();
  for (const project of projects) {
    if (!project || project.closed) continue;
    const owner = project.owner?.login ?? null;
    boards.set(project.id, { id: project.id, title: project.title, url: project.url, owner: owner === login ? null : owner });
  }
  return [...boards.values()].sort((a, b) => Number(a.owner !== null) - Number(b.owner !== null));
}

// The saved choice for "no GitHub project, use the kanban labels".
export const LABELS = "labels";

// Your saved GitHub project, or without a choice your only one; null uses the labels.
export function pickBoard(boards: readonly GitHubBoard[], saved: string | null): string | null {
  if (saved === LABELS) return null;
  const own = boards.filter((board) => board.owner === null);
  return (boards.find((board) => board.id === saved) ?? (own.length === 1 ? own[0] : null))?.id ?? null;
}
