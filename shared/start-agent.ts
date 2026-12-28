import type { Card } from "./board";
import { ISSUE_KEY } from "./chats";

export type AgentConfig = { provider: string };
export type AgentImages = { data: string; mimeType: string }[];

type AgentInput<Config> = {
  config: Config;
  prompt: string;
  images: AgentImages;
  metadata: Record<string, string>;
  attachments: {
    type: "github_issue";
    mimeType: "application/github-issue";
    number: number;
    title: string;
    url: string;
    body: string;
  }[];
};

// The part of the Paseo API used here, written out on purpose. A GitHub install
// has no node_modules, so "@getpaseo/client" can't be found, and shared/ may not
// import the client or server half of the plugin SDK.
type Workspaces<Workspace, Config> = {
  create(input: {
    title: string;
    source: { kind: "worktree"; cwd: string; projectId: string; action: "branch-off" };
    firstAgentContext: { prompt: string };
  }): Promise<Workspace & { agents: { create(input: AgentInput<Config>): Promise<{ id: string }> } }>;
  archive(workspace: Workspace): Promise<unknown>;
};

// A fresh worktree per card, so several agents can work the board at once.
// Runs in the app for "Start agent" and on the daemon for scheduled starts.
export async function startAgent<Workspace, Config extends AgentConfig>(
  paseo: { workspaces: Workspaces<Workspace, Config> },
  {
    card,
    project,
    config,
    prompt,
    images = [],
  }: {
    card: Card;
    project: { projectId: string; projectRootPath: string };
    config: Config;
    prompt: string;
    images?: AgentImages;
  },
): Promise<string> {
  const workspace = await paseo.workspaces.create({
    title: `#${card.number} ${card.title}`,
    source: { kind: "worktree", cwd: project.projectRootPath, projectId: project.projectId, action: "branch-off" },
    firstAgentContext: { prompt },
  });
  try {
    const created = await workspace.agents.create({
      config,
      prompt,
      images,
      metadata: { [ISSUE_KEY]: card.url },
      attachments: [
        {
          type: "github_issue",
          mimeType: "application/github-issue",
          number: card.number,
          title: card.title,
          url: card.url,
          body: card.body,
        },
      ],
    });
    return created.id;
  } catch (error) {
    // Don't leave an empty worktree behind for an agent that never started.
    await paseo.workspaces.archive(workspace).catch(() => {});
    throw error;
  }
}
