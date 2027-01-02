import { type AgentToolDefinition, defineAgentTool, type PluginHookPayload } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { Card } from "../shared/board";
import { CHECK_TOOL, GOAL_KEY, ISSUE_KEY, issueFromUrl, READ_TOOL, UPDATE_TOOL } from "../shared/chats";
import { joinSections } from "../shared/draft";
import { sameText, type Text } from "../shared/edit";
import { checkTasks, openTasks } from "../shared/tasks";
import { readCard, updateCard } from "./board";
import { readCommentsForAgent } from "./comments";
import { draftFiles, endDraft } from "./drafts";
import { gh } from "./gh";

// What each agent last saw of its issue. An update based on anything older is
// refused, so a change you made on the board or on GitHub is never overwritten.
// ponytail: in memory; after a restart the agent just has to read the issue again.
const seen = new Map<string, Text>();
export const forgetAgent = (agentId: string) => void seen.delete(agentId);

// Only ever the issue the chat is about, whatever the agent asks for.
function issueOf(agent: { metadata: Record<string, unknown> }) {
  const issue = issueFromUrl(agent.metadata[ISSUE_KEY]);
  if (!issue) throw new Error("This chat isn't about an issue.");
  return issue;
}

const asText = ({ title, body, type, priority, labels }: Card) =>
  `Title: ${title}\nType: ${type?.name ?? "none"}\nPriority: ${priority?.name ?? "none"}\nLabels: ${labels.map((label) => label.name).join(", ") || "none"}\n\n${body}`;

const readIssue = defineAgentTool({
  name: READ_TOOL,
  title: "Read the issue",
  description: "Read this chat's GitHub issue as it is now: title, type, priority, labels, description and comments. Do this before you update it.",
  input: z.object({}),
  async execute(_input, { agent }) {
    const { repo, number } = issueOf(agent);
    const [current, comments] = await Promise.all([readCard(repo, number, null), readCommentsForAgent(repo, number)]);
    seen.set(agent.id, current);
    return { text: [asText(current), comments].filter(Boolean).join("\n\n---\n\n") };
  },
});

const updateIssue = defineAgentTool({
  name: UPDATE_TOOL,
  title: "Update the issue",
  description:
    "Change this chat's GitHub issue. Leave out what stays the same. `body` is the complete new Markdown description, not just the part that changes. `addLabels` only adds.",
  input: z.object({
    title: z.string().trim().min(1).optional(),
    body: z.string().optional(),
    type: z.string().optional(),
    priority: z.string().optional(),
    addLabels: z.array(z.string()).optional(),
  }),
  async execute({ title, body, type, priority, addLabels = [] }, { agent }) {
    const { repo, number } = issueOf(agent);
    const current = await readCard(repo, number, null);
    const known = seen.get(agent.id);
    seen.set(agent.id, current);
    if (!known || !sameText(known, current)) {
      return {
        isError: true,
        text: `Nothing was saved, because the issue is not what you last read. This is how it is now; make your change in this text and try again.\n\n${asText(current)}`,
      };
    }
    // Set while the issue is being written up for the first time. What you chose stays.
    const files = draftFiles(repo, number);
    const fresh = files !== undefined;
    const next = { title: title ?? current.title, body: body === undefined ? current.body : fresh ? joinSections(body, files) : body };
    const saved = await updateCard({
      repo,
      boardId: null,
      number,
      edit: { ...next, from: { title: current.title, body: current.body } },
      ...(type && !(fresh && current.type) ? { type } : {}),
      ...(priority && !(fresh && current.priority) ? { priority } : {}),
    });
    seen.set(agent.id, saved);
    if (title !== undefined || body !== undefined) endDraft(repo, number);
    const labels = fresh && current.labels.length > 0 ? [] : addLabels.filter((label) => !label.startsWith("kanban:"));
    if (labels.length > 0) await gh(["issue", "edit", String(number), "--repo", repo, ...labels.map((label) => `--add-label=${label}`)]);
    return { text: "Saved." };
  },
});

// One change to a task list at a time: an agent may send several at once, and each
// saves the whole description.
let checking: Promise<unknown> = Promise.resolve();

const checkIssueTasks = defineAgentTool({
  name: CHECK_TOOL,
  title: "Tick off tasks",
  description:
    "Tick off items in the task list of this chat's GitHub issue, once they are really done. `tasks` holds the text of each item as the issue has it. With `done: false` they are unticked. Nothing else in the issue changes. Answers with what is still open.",
  input: z.object({ tasks: z.array(z.string().trim().min(1)).min(1), done: z.boolean().optional() }),
  async execute({ tasks, done = true }, { agent }) {
    const { repo, number } = issueOf(agent);
    const run = async () => {
      const { title, body } = await readCard(repo, number, null);
      const next = checkTasks(body, tasks, done);
      if (next.body !== body) await updateCard({ repo, boardId: null, number, edit: { title, body: next.body, from: { title, body } } });
      const left = openTasks(next.body);
      const open = left.length > 0 ? `Still open:\n${left.map((task) => `- ${task}`).join("\n")}` : "Every task is ticked off.";
      if (next.missing.length === 0) return { text: `Saved. ${open}` };
      return { isError: true, text: `Not in the task list: ${next.missing.map((task) => JSON.stringify(task)).join(", ")}. The rest is saved. ${open}` };
    };
    const result = checking.then(run, run);
    checking = result.catch(() => {});
    return result;
  },
});

// Gives an agent its tools, each time its session opens: a discussion can read and
// change the issue, a build can only tick off tasks.
export async function addIssueTools({ request }: PluginHookPayload<"agent.open.before">) {
  const goal = request.metadata[GOAL_KEY];
  const own = goal === "discuss" ? [readIssue, updateIssue] : goal === "build" ? [checkIssueTasks] : [];
  if (own.length === 0 || !issueFromUrl(request.metadata[ISSUE_KEY]) || !request.capabilities.tools) return;
  const tools: AgentToolDefinition[] = [...request.tools, ...own];
  return { ...request, tools };
}
