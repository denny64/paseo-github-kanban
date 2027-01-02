import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Card, createCardRpc, DraftStatus, listDraftsRpc } from "../shared/board";
import { discussInstructions } from "../shared/chats";
import { filesSection, joinSections, noteToIssue } from "../shared/draft";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { createCard } from "./board";

type PaseoApi = PluginHandlerContext["paseo"];
type Input = RpcInput<typeof createCardRpc>;

const TIMEOUT = 10 * 60_000;
// Long enough to notice on the card; the issue itself is fine.
const SHOW_ERROR = 30 * 60_000;

// New issues that still read as you typed them, with the text files that go below
// the agent's version.
// ponytail: in memory, so after a restart a card no longer says it's being written up.
const drafts = new Map<string, { status: DraftStatus; files: string }>();
const keyOf = (repo: string, number: number) => `${repo}#${number}`;

export function listDrafts(): RpcOutput<typeof listDraftsRpc> {
  return { drafts: [...drafts.values()].map(({ status }) => status) };
}

export const draftFiles = (repo: string, number: number) => drafts.get(keyOf(repo, number))?.files;
export const endDraft = (repo: string, number: number) => void drafts.delete(keyOf(repo, number));

// Saves the note as an issue first, so it can't get lost, and answers. After that
// a discussion starts on it, whose agent writes it up.
export async function createIssue(
  input: Input,
  { paseo }: { paseo: PaseoApi },
): Promise<RpcOutput<typeof createCardRpc>> {
  const { repo, boardId, type, priority, labels } = input;
  const files = filesSection(input.files);
  const issue = noteToIssue(input.text);
  const card = await createCard({ repo, boardId, type, priority, labels, title: issue.title, body: joinSections(issue.body, files) });
  if (input.config) {
    const key = keyOf(repo, card.number);
    const draft = { status: { repo, number: card.number, error: null as string | null }, files };
    drafts.set(key, draft);
    void discuss(paseo, input, card)
      .then(() => {
        // Saving the issue already ended it.
        if (drafts.get(key) === draft) throw new Error("The agent answered without changing the issue.");
      })
      .catch((error) => {
        if (drafts.get(key) !== draft) return;
        draft.status = { ...draft.status, error: error instanceof Error ? error.message : String(error) };
        setTimeout(() => drafts.get(key) === draft && drafts.delete(key), SHOW_ERROR).unref();
      });
  }
  return card;
}

async function discuss(paseo: PaseoApi, { repo, text, images, fields, project, config }: Input, card: Card) {
  const systemPrompt = discussInstructions({ repo, number: card.number }, { ...fields, images: images.length });
  const id = await startAgent(paseo, { card, project, config: { ...(config as AgentConfig), systemPrompt }, prompt: text, goal: "discuss", images });
  const result = await paseo.agents.ref(id).waitForFinish(TIMEOUT);
  if (result.status !== "idle") {
    throw new Error(result.error ?? (result.status === "timeout" ? "The agent took too long." : "The agent stopped before it was done."));
  }
}
