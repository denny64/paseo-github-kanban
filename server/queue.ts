import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { randomUUID } from "node:crypto";
import type { addToQueueRpc, listQueueRpc, QueueItem, stopQueueRpc } from "../shared/board";
import { buildPrompt } from "../shared/chats";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { moveCard, readCard } from "./board";
import { readCommentsForAgent } from "./comments";
import { lastPaseo } from "./paseo";
import { listFile } from "./store";

type NewItem = {
  repo: string;
  number: number;
  project: { projectId: string; projectRootPath: string };
  config: { provider: string; [key: string]: unknown };
  boardId: string | null;
  // The planned issue it came from, which is then told what goes wrong.
  planId?: string;
};
type Stored = NewItem & { id: string; startedAt: number | null; agentId: string | null; error: string | null };

// After this the next builder starts, whatever the one before is doing.
const BUILD_TIMEOUT = 2 * 60 * 60_000;
const NO_NETWORK = /error connecting|could not resolve host|timed? ?out|network/i;

const locked = listFile<Stored>("queue.json");
const same = (a: { repo: string; number: number }, b: { repo: string; number: number }) => a.repo === b.repo && a.number === b.number;
const shown = ({ repo, number, project, startedAt, error }: Stored): QueueItem => ({
  repo,
  number,
  path: project.projectRootPath,
  state: error ? "failed" : startedAt ? "building" : "waiting",
  error,
});

export function enqueue(items: NewItem[]): Promise<QueueItem[]> {
  return locked(async (list) => {
    // One that failed gets another chance; one that waits or builds keeps its place.
    const kept = list.filter((item) => !item.error || !items.some((other) => same(item, other)));
    const added = items.filter((item) => !kept.some((other) => same(item, other))).map((item) => ({ ...item, id: randomUUID(), startedAt: null, agentId: null, error: null }));
    const next = [...kept, ...added];
    return { list: next, result: next.map(shown) };
  });
}

const drop = (gone: (item: Stored) => boolean) => locked(async (list) => ({ list: list.some(gone) ? list.filter((item) => !gone(item)) : undefined, result: null }));
export const dropPlan = (planId: string) => drop((item) => item.planId === planId && !item.startedAt);
export const dropIssue = (issue: { repo: string; number: number }) => drop((item) => same(item, issue));

const change = (id: string, patch: Partial<Stored>) => locked(async (list) => ({ list: list.map((item) => (item.id === id ? { ...item, ...patch } : item)), result: null }));

export const listQueue = (): Promise<RpcOutput<typeof listQueueRpc>> => locked(async (list) => ({ result: { items: list.map(shown) } }));

export async function addToQueue({ issues, config, boardId }: RpcInput<typeof addToQueueRpc>): Promise<RpcOutput<typeof addToQueueRpc>> {
  const items = await enqueue(issues.map((issue) => ({ ...issue, config, boardId })));
  void runQueue();
  return { items };
}

// What is being built goes on; the rest stays in To do.
export async function stopQueue(_input: RpcInput<typeof stopQueueRpc>): Promise<RpcOutput<typeof stopQueueRpc>> {
  await drop((item) => !item.startedAt || !!item.error);
  return listQueue();
}

let stopped = false;
// A reload of the plugin starts this file anew, and the old one shouldn't go on beside it.
export const endQueue = () => void (stopped = true);

let onPlanFailed: (planId: string, issue: { repo: string; number: number }, error: string) => Promise<unknown> = async () => {};
export const tellPlans = (tell: typeof onPlanFailed) => void (onPlanFailed = tell);

let running = false;
// Starts the builders one after the other. What it is waiting for is in the file, so a restart
// of the daemon doesn't start a second one beside it.
export async function runQueue() {
  if (running) return;
  running = true;
  try {
    while (!stopped) {
      const paseo = lastPaseo();
      if (!paseo) return;
      // Marked as started first: rather a build too few than the same one twice.
      const item = await locked(async (list) => {
        const first = list.find((item) => item.startedAt && !item.error) ?? list.find((item) => !item.error);
        if (!first || first.startedAt) return { result: first };
        return { list: list.map((item) => (item === first ? { ...item, startedAt: Date.now() } : item)), result: { ...first, startedAt: null } };
      });
      if (!item) return;
      if (item.startedAt) {
        const left = item.startedAt + BUILD_TIMEOUT - Date.now();
        if (item.agentId && left > 0) await paseo.agents.ref(item.agentId).waitForFinish(left).catch(() => {});
        if (!stopped) await drop((other) => other.id === item.id);
        continue;
      }
      const { repo, number, boardId } = item;
      try {
        const card = await readCard(repo, number, boardId);
        // You were first, or it is closed by now.
        if (card.column !== "todo") {
          await drop((other) => other.id === item.id);
          continue;
        }
        const comments = await readCommentsForAgent(repo, number);
        const agentId = await startAgent(paseo, { card, comments, project: item.project, config: item.config as AgentConfig, prompt: buildPrompt(card, repo), goal: "build" });
        await change(item.id, { agentId });
        await moveCard({ repo, number, column: "in-progress", boardId }).catch(() => {});
      } catch (caught) {
        const error = caught instanceof Error ? caught.message : String(caught);
        if (NO_NETWORK.test(error)) {
          // All the others would fail too. The timer tries again.
          await change(item.id, { startedAt: null });
          return;
        }
        if (item.planId) {
          await onPlanFailed(item.planId, item, error);
          await drop((other) => other.id === item.id);
        } else await change(item.id, { error });
      }
    }
  } catch (error) {
    console.error("paseo-github-kanban: the queue of builds failed", error);
  } finally {
    running = false;
  }
}
