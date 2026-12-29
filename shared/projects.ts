export type RawProject = { id: string; title: string; closed: boolean; owner: { login?: string } | null };
export type GitHubBoard = { id: string; title: string; owner: string | null };

// The open projects, each once and yours first. GitHub leaves a null where you have no access.
export function openBoards(projects: readonly (RawProject | null)[], login: string): GitHubBoard[] {
  const boards = new Map<string, GitHubBoard>();
  for (const project of projects) {
    if (!project || project.closed) continue;
    const owner = project.owner?.login ?? null;
    boards.set(project.id, { id: project.id, title: project.title, owner: owner === login ? null : owner });
  }
  return [...boards.values()].sort((a, b) => Number(a.owner !== null) - Number(b.owner !== null));
}
