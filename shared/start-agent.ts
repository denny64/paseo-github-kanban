import type { Card } from "./board";
import { type AgentGoal, CHECK_TOOL, GOAL_KEY, ISSUE_KEY, READ_TOOL, UPDATE_TOOL } from "./chats";

export type AgentConfig = { provider: string; modeId?: string; systemPrompt?: string };
type ToolPolicy = {
  preapproved: ({ kind: "tool"; name: string } | { kind: "mcp"; server: string; tool: string })[];
  // Left out, anything else goes the way the agent's own mode says.
  unmatched?: "deny";
  denyMessage?: string;
};
export type AgentImages = { data: string; mimeType: string }[];

type AgentInput<Config> = {
  config: Config & { toolPolicy?: ToolPolicy };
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
    source:
      | { kind: "worktree"; cwd: string; projectId: string; action: "branch-off" }
      | { kind: "worktree"; cwd: string; projectId: string; action: "checkout"; refName: string }
      | { kind: "directory"; path: string; projectId: string };
    firstAgentContext: { prompt: string };
  }): Promise<Workspace & { agents: { create(input: AgentInput<Config>): Promise<{ id: string }> } }>;
  archive(workspace: Workspace): Promise<unknown>;
};

// Your usual mode may approve everything, and then the tool policy is never asked.
const READ_ONLY_MODE: Record<string, { modeId: string; options?: Record<string, string> }> = {
  claude: { modeId: "default" },
  codex: { modeId: "auto", options: { sandbox_mode: "read-only" } },
  opencode: { modeId: "plan" },
};

// The same agent, but only able to read files and use the given plugin tools.
export function readOnly<Config extends AgentConfig>(config: Config, denyMessage: string, tools: readonly string[] = []) {
  const toolPolicy: ToolPolicy = {
    preapproved: [
      ...["Read", "Grep", "Glob"].map((name) => ({ kind: "tool" as const, name })),
      // Paseo offers the tools of a plugin through its own server.
      ...tools.map((tool) => ({ kind: "mcp" as const, server: "paseo", tool })),
    ],
    unmatched: "deny",
    denyMessage,
  };
  return { ...config, ...READ_ONLY_MODE[config.provider.split("/")[0]], toolPolicy };
}

// Building gets a fresh worktree per card, so several agents can work the board
// at once. A discussion only reads, so it runs in the project's own checkout.
// Runs in the app for "Start agent" and on the daemon for scheduled starts.
export async function startAgent<Workspace, Config extends AgentConfig>(
  paseo: { workspaces: Workspaces<Workspace, Config> },
  {
    card,
    project,
    config,
    prompt,
    goal,
    comments = "",
    branch,
    images = [],
  }: {
    card: Card;
    project: { projectId: string; projectRootPath: string };
    config: Config;
    prompt: string;
    goal: AgentGoal;
    // From commentsForAgent, or what a follow-up goes on from: the attachment has no place of its own for them.
    comments?: string;
    // Goes on with the work that is on it, instead of starting a new one.
    branch?: string;
    images?: AgentImages;
  },
): Promise<string> {
  const workspace = await paseo.workspaces.create({
    title: `#${card.number} ${card.title}`,
    source:
      goal === "discuss"
        ? { kind: "directory", path: project.projectRootPath, projectId: project.projectId }
        : { kind: "worktree", cwd: project.projectRootPath, projectId: project.projectId, ...(branch ? { action: "checkout", refName: branch } : { action: "branch-off" }) },
    firstAgentContext: { prompt },
  });
  try {
    const created = await workspace.agents.create({
      config:
        goal === "discuss"
          ? readOnly(config, "In this chat you can only read files and update the issue. Building happens in a separate chat.", [READ_TOOL, UPDATE_TOOL])
          : { ...config, toolPolicy: { preapproved: [{ kind: "mcp", server: "paseo", tool: CHECK_TOOL }] } },
      prompt,
      images,
      metadata: { [ISSUE_KEY]: card.url, [GOAL_KEY]: goal },
      attachments: [
        {
          type: "github_issue",
          mimeType: "application/github-issue",
          number: card.number,
          title: card.title,
          url: card.url,
          body: [card.body, comments].filter(Boolean).join("\n\n---\n\n"),
        },
      ],
    });
    return created.id;
  } catch (error) {
    // Don't leave an empty workspace behind for an agent that never started.
    await paseo.workspaces.archive(workspace).catch(() => {});
    throw error;
  }
}
