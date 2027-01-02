import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { randomUUID } from "node:crypto";
import type { cancelScheduleRpc, createScheduleRpc, deleteCardRpc, listSchedulesRpc, Schedule } from "../shared/board";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { deleteIssue, moveCard, readCard } from "./board";
import { readCommentsForAgent } from "./comments";
import { lastPaseo, type PaseoApi, rememberPaseo } from "./paseo";
import { dropIssue } from "./queue";
import { listFile } from "./store";

type Stored = Schedule & Omit<RpcInput<typeof createScheduleRpc>, "repo" | "runAt">;

const locked = listFile<Stored>("schedules.json");

const summary = ({ id, repo, number, runAt, error }: Stored): Schedule => ({ id, repo, number, runAt, error });

export function createSchedule(
  input: RpcInput<typeof createScheduleRpc>,
  context: { paseo: PaseoApi },
): Promise<RpcOutput<typeof createScheduleRpc>> {
  rememberPaseo(context);
  const schedule: Stored = { ...input, number: input.card.number, id: randomUUID(), error: null };
  // One schedule per card: a new time replaces the old one.
  return locked(async (list) => ({
    list: [...list.filter((s) => !(s.repo === input.repo && s.number === input.card.number)), schedule],
    result: summary(schedule),
  }));
}

export function listSchedules(
  _input: RpcInput<typeof listSchedulesRpc>,
  context: { paseo: PaseoApi },
): Promise<RpcOutput<typeof listSchedulesRpc>> {
  rememberPaseo(context);
  return locked(async (list) => ({ result: { schedules: list.map(summary) } }));
}

export function cancelSchedule({ id }: RpcInput<typeof cancelScheduleRpc>): Promise<RpcOutput<typeof cancelScheduleRpc>> {
  return locked(async (list) => ({ list: list.filter((s) => s.id !== id), result: {} }));
}

export async function deleteCard({ repo, number }: RpcInput<typeof deleteCardRpc>): Promise<RpcOutput<typeof deleteCardRpc>> {
  await deleteIssue(repo, number);
  // A build would otherwise still start, from the copy of the issue it was scheduled with.
  await locked(async (list) => ({ list: list.filter((s) => !(s.repo === repo && s.number === number)), result: null }));
  await dropIssue({ repo, number });
  return {};
}

let running = false;
export async function runDueSchedules() {
  const paseo = lastPaseo();
  if (running || !paseo) return;
  running = true;
  try {
    for (;;) {
      // Take the next due run out of the file first, so it can't start twice.
      const due = await locked(async (list) => {
        const next = list.find((s) => !s.error && Date.parse(s.runAt) <= Date.now());
        return { list: next ? list.filter((s) => s !== next) : undefined, result: next };
      });
      if (!due) return;
      try {
        // The issue may have been worked out further since you scheduled this.
        const card = await readCard(due.repo, due.number, due.boardId ?? null).catch(() => due.card);
        const comments = await readCommentsForAgent(due.repo, due.number);
        await startAgent(paseo, { ...due, card, comments, goal: "build", config: due.config as AgentConfig });
        // It may be in another column for work in progress already.
        if (card.column !== "in-progress") await moveCard({ repo: due.repo, number: due.number, column: "in-progress", boardId: due.boardId ?? null }).catch(() => {});
      } catch (error) {
        const failed = { ...due, error: error instanceof Error ? error.message : String(error) };
        await locked(async (list) => ({ list: [...list, failed], result: null }));
      }
    }
  } finally {
    running = false;
  }
}
