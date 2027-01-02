import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { isWall, UNITS } from "./recurring";

export { type BoardColumn, type ColumnId, type CustomColumn } from "./columns";

export const columnIdSchema = z.enum(["todo", "in-progress", "in-review", "done"]);

// A GitHub issue type, or an option of the Priority issue field. `color` is GitHub's name for it ("RED").
const optionSchema = z.object({ name: z.string(), color: z.string() });
export type Option = z.infer<typeof optionSchema>;

// The GitHub project whose Status decides the columns; null uses kanban labels.
const boardId = z.string().nullable();

export const cardSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string(),
  url: z.string(),
  column: columnIdSchema,
  // Its Status on the GitHub project; null without one.
  status: z.string().nullable(),
  // Whether the issue is in the chosen GitHub project; always true without one.
  onBoard: z.boolean(),
  // Non-kanban labels only; the kanban labels are expressed by `column`.
  labels: z.array(z.object({ name: z.string(), color: z.string() })),
  assignees: z.array(z.string()),
  type: optionSchema.nullable(),
  // `rank` is the option's place in the Priority field, highest first.
  priority: optionSchema.extend({ rank: z.number() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // The pull request that closes it.
  pull: z.object({ state: z.enum(["open", "merged", "blocked", "draft"]) }).nullable(),
  // GitHub leaves deleting to a repo's admins.
  canDelete: z.boolean(),
});
export type Card = z.infer<typeof cardSchema>;

export const repoSchema = z.object({ nameWithOwner: z.string(), url: z.string() });
export type Repo = z.infer<typeof repoSchema>;

// What this repo offers to pick from.
const fieldsSchema = z.object({
  types: z.array(optionSchema),
  priorities: z.array(optionSchema),
  labels: z.array(z.object({ name: z.string(), color: z.string() })),
});
export type Fields = z.infer<typeof fieldsSchema>;

export const listBoardsRpc = defineRpc({
  name: "boards.list",
  input: z.object({}),
  // `owner` is null for your own projects.
  output: z.object({ boards: z.array(z.object({ id: z.string(), title: z.string(), url: z.string(), owner: z.string().nullable() })) }),
});

export const loadBoardRpc = defineRpc({
  name: "board.load",
  // Absolute path of the Paseo project checkout; its GitHub remote is the board.
  input: z.object({ cwd: z.string(), boardId }),
  output: z.object({ repo: repoSchema, fields: fieldsSchema, cards: z.array(cardSchema) }),
});

// The statuses of a GitHub project, in its own order.
export const listStatusesRpc = defineRpc({ name: "statuses.list", input: z.object({ boardId: z.string() }), output: z.object({ statuses: z.array(z.string()) }) });

export const createCardRpc = defineRpc({
  name: "card.create",
  input: z.object({
    repo: z.string(),
    boardId,
    // What you typed. It becomes an issue as it is; then the agent writes it up.
    text: z.string().trim().min(1),
    files: z.array(z.object({ name: z.string(), text: z.string() })),
    // For the agent only: GitHub has no API to put images in an issue.
    images: z.array(z.object({ data: z.string(), mimeType: z.string() })),
    // Null, or no labels, leaves it to the agent.
    type: z.string().nullable(),
    priority: z.string().nullable(),
    labels: z.array(z.string()),
    // The issue in the same repo this goes on from.
    followUp: z.number().int().positive().optional(),
    // What the agent can choose from.
    fields: fieldsSchema,
    project: z.object({ projectId: z.string(), projectRootPath: z.string() }),
    // Null when no agent is ready: the issue then stays as you typed it.
    config: z.looseObject({ provider: z.string() }).nullable(),
  }),
  output: cardSchema,
});

// A new issue an agent is writing up. Gone when it's done; `error` is set when it failed.
export const draftSchema = z.object({ repo: z.string(), number: z.number(), error: z.string().nullable() });
export type DraftStatus = z.infer<typeof draftSchema>;

export const listDraftsRpc = defineRpc({
  name: "drafts.list",
  input: z.object({}),
  output: z.object({ drafts: z.array(draftSchema) }),
});

export const moveCardRpc = defineRpc({
  name: "card.move",
  input: z.object({
    repo: z.string(),
    boardId,
    number: z.number().int().positive(),
    column: columnIdSchema,
    // A status of its own, when more than one column has this role.
    status: z.string().optional(),
  }),
  output: cardSchema,
});

// Only the keys that are present change; null clears a type or priority.
export const updateCardRpc = defineRpc({
  name: "card.update",
  input: z.object({
    repo: z.string(),
    boardId,
    number: z.number().int().positive(),
    type: z.string().nullable().optional(),
    priority: z.string().nullable().optional(),
    addLabel: z.string().optional(),
    removeLabel: z.string().optional(),
    // Tick or untick one task-list item, found by its line and text.
    task: z.object({ line: z.number().int().nonnegative(), text: z.string(), checked: z.boolean() }).optional(),
    // New title and description. `from` is what they were when editing began.
    edit: z.object({ title: z.string().trim().min(1), body: z.string(), from: z.object({ title: z.string(), body: z.string() }) }).optional(),
  }),
  output: cardSchema,
});
export type CardPatch = Omit<z.infer<(typeof updateCardRpc)["input"]>, "repo" | "boardId" | "number">;

// Gone for good, unlike an archived one.
export const deleteCardRpc = defineRpc({
  name: "card.delete",
  input: z.object({ repo: z.string(), number: z.number().int().positive() }),
  output: z.object({}),
});

export const listCommentsRpc = defineRpc({
  name: "comments.list",
  input: z.object({ repo: z.string(), number: z.number().int().positive() }),
  output: z.object({
    comments: z.array(z.object({ id: z.string(), url: z.string(), author: z.string(), body: z.string(), createdAt: z.string(), trusted: z.boolean() })),
  }),
});

// Hide a card: an open issue is closed as "not planned"; a done one gets the
// kanban:archived label so its completed status stays. Both are hidden.
export const archiveCardRpc = defineRpc({
  name: "card.archive",
  input: z.object({ repo: z.string(), number: z.number().int().positive() }),
  output: z.object({}),
});

const pullSchema = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  merged: z.boolean(),
  draft: z.boolean(),
  // GitHub's own words, read by mergeBlocker.
  mergeable: z.string(),
  mergeState: z.string(),
  base: z.string(),
  branch: z.string(),
  head: z.string(),
  canWrite: z.boolean(),
  // How you last merged in this repo.
  method: z.enum(["MERGE", "SQUASH", "REBASE"]),
  checks: z.array(z.object({ name: z.string(), state: z.enum(["passed", "failed", "running", "skipped"]), url: z.string().nullable() })),
});
export type Pull = z.infer<typeof pullSchema>;

export const listPullsRpc = defineRpc({
  name: "pulls.list",
  input: z.object({ repo: z.string(), number: z.number().int().positive() }),
  output: z.object({ pulls: z.array(pullSchema) }),
});

export const mergePullRpc = defineRpc({
  name: "pull.merge",
  input: pullSchema.pick({ id: true, head: true, method: true }),
  output: z.object({}),
});

// An agent start waiting for its time. The daemon runs it, so it happens with
// Paseo closed. `error` is set when the start failed; the card shows it.
export const scheduleSchema = z.object({
  id: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  runAt: z.string(),
  error: z.string().nullable(),
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const createScheduleRpc = defineRpc({
  name: "schedule.create",
  input: z.object({
    repo: z.string(),
    card: cardSchema,
    runAt: z.string(),
    // The Paseo project the worktree branches from.
    project: z.object({ projectId: z.string(), projectRootPath: z.string() }),
    config: z.looseObject({ provider: z.string() }),
    prompt: z.string(),
    boardId,
  }),
  output: scheduleSchema,
});

export const listSchedulesRpc = defineRpc({
  name: "schedule.list",
  input: z.object({}),
  output: z.object({ schedules: z.array(scheduleSchema) }),
});

export const cancelScheduleRpc = defineRpc({
  name: "schedule.cancel",
  input: z.object({ id: z.string() }),
  output: z.object({}),
});

// An issue that is created again and again, in one or more repos. The daemon does it, so it
// happens with Paseo closed.
const planInput = z.object({
  title: z.string().trim().min(1).max(256),
  body: z.string(),
  // Left out in a repo that doesn't have them.
  type: z.string().nullable(),
  priority: z.string().nullable(),
  labels: z.array(z.string()),
  projects: z.array(z.object({ repo: z.string(), projectId: z.string(), projectRootPath: z.string() })).min(1),
  every: z.object({ count: z.number().int().min(1).max(999), unit: z.enum(UNITS) }),
  // The first time, on the clock of `zone`.
  start: z.string().refine(isWall, "Not a date and time"),
  zone: z.string(),
  // The agent that starts on each new issue; null only creates them. `agent` and `thinking` are your picks.
  build: z.object({ config: z.looseObject({ provider: z.string() }), agent: z.string(), thinking: z.string().nullable() }).nullable(),
  boardId,
});
export type PlanInput = z.infer<typeof planInput>;

export const planSchema = planInput.extend({
  id: z.string(),
  nextAt: z.string(),
  paused: z.boolean(),
  // Creating issues right now.
  busy: z.boolean(),
  // What came out of it, as "owner/repo#12".
  issues: z.array(z.string()),
  // How the last time went, per repo. Skipped: the issue before (`number`) was still open.
  results: z.array(
    z.object({ repo: z.string(), state: z.enum(["created", "skipped", "failed"]), number: z.number().nullable(), message: z.string().nullable(), at: z.string() }),
  ),
});
export type Plan = z.infer<typeof planSchema>;

const planId = z.object({ id: z.string() });
export const listPlansRpc = defineRpc({ name: "plan.list", input: z.object({}), output: z.object({ plans: z.array(planSchema) }) });
// Without an id, a new one.
export const savePlanRpc = defineRpc({ name: "plan.save", input: planInput.extend({ id: z.string().optional() }), output: planSchema });
export const deletePlanRpc = defineRpc({ name: "plan.delete", input: planId, output: z.object({}) });
export const pausePlanRpc = defineRpc({ name: "plan.pause", input: planId.extend({ paused: z.boolean() }), output: planSchema });
// Creates the issues now. The next time stays the same.
export const runPlanRpc = defineRpc({ name: "plan.run", input: planId, output: planSchema });

// Builds that start one after the other, whatever asked for them.
const queueItem = z.object({
  repo: z.string(),
  number: z.number(),
  // Of its project.
  path: z.string(),
  state: z.enum(["waiting", "building", "failed"]),
  error: z.string().nullable(),
});
export type QueueItem = z.infer<typeof queueItem>;
const queue = z.object({ items: z.array(queueItem) });
export const listQueueRpc = defineRpc({ name: "queue.list", input: z.object({}), output: queue });
export const addToQueueRpc = defineRpc({
  name: "queue.add",
  input: z.object({
    issues: z.array(z.object({ repo: z.string(), number: z.number(), project: z.object({ projectId: z.string(), projectRootPath: z.string() }) })).min(1),
    config: z.looseObject({ provider: z.string() }),
    boardId,
  }),
  output: queue,
});
// Takes out what waits, and what failed.
export const stopQueueRpc = defineRpc({ name: "queue.stop", input: z.object({}), output: queue });

export const boardSettings = defineSettings({
  id: "board",
  scope: "host",
  version: 1,
  schema: z.object({
    // Show the board when Paseo starts.
    home: z.boolean().default(false),
    // Last agent used from "Start agent": "profile:<id>" or "model:<provider>/<model>".
    agent: z.string().nullable().default(null),
    // Last thinking level picked for a model that offers them.
    thinking: z.string().nullable().default(null),
    view: z.enum(["board", "list"]).default("board"),
    sort: z
      .object({ by: z.enum(["priority", "updated", "created", "repo"]), reverse: z.boolean() })
      .default({ by: "priority", reverse: false }),
    filters: z
      .object({
        repos: z.array(z.string()),
        types: z.array(z.string()),
        priorities: z.array(z.string()),
        labels: z.array(z.string()),
      })
      .default({ repos: [], types: [], priorities: [], labels: [] }),
    // A GitHub project id, "labels" for no project, or null to use your only open project.
    board: z.string().nullable().default(null),
    // Your own columns per GitHub project id, or "labels" without one. Left out, the board has the standard four.
    columns: z.record(z.string(), z.array(z.object({ status: z.string().nullable(), name: z.string(), role: columnIdSchema }))).default({}),
    // Dragging an issue from To do to In progress: also start a build?
    dragBuild: z.enum(["ask", "always", "never"]).default("ask"),
    // Fields left off the cards and rows.
    hidden: z.array(z.string()).default([]),
  }),
});
