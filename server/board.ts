import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type {
  archiveCardRpc,
  Card,
  createCardRpc,
  Fields,
  listBoardsRpc,
  listStatusesRpc,
  loadBoardRpc,
  moveCardRpc,
  Repo,
  updateCardRpc,
} from "../shared/board";
import { ARCHIVED_LABEL, type ColumnId, columnFor, type CustomColumn, KANBAN_LABELS, labelChanges, statusForColumn } from "../shared/columns";
import { editFlags } from "../shared/edit";
import { cardPull, type RawCardPull } from "../shared/pulls";
import { openBoards, type RawProject } from "../shared/projects";
import { setTask } from "../shared/tasks";
import { gh, graphql } from "./gh";
import { customColumns } from "./settings";

const reposWithLabels = new Set<string>();
// ponytail: a checkout's GitHub remote is resolved once per daemon process;
// `paseo plugin reload` picks up a changed remote.
const repoByCwd = new Map<string, Repo>();

type Nodes<T> = { nodes: T[] };
type RawIssue = {
  id: string;
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  stateReason: string | null;
  createdAt: string;
  updatedAt: string;
  viewerCanDelete: boolean;
  labels: Nodes<{ name: string; color: string }>;
  assignees: Nodes<{ login: string }>;
  issueType: { name: string; color: string } | null;
  issueFieldValues: Nodes<{ name?: string; color?: string; field?: { name?: string } }>;
  // Pull requests that will close this issue when merged, or did. GitHub leaves out the ones closed without merging.
  closedByPullRequestsReferences: Nodes<RawCardPull>;
  // Only asked for when a GitHub project decides the columns.
  projectItems?: Nodes<{ id: string; project: { id: string }; fieldValueByName: { name?: string } | null }>;
};
type RawFields = {
  issueTypes: Nodes<{ name: string; color: string }> | null;
  issueFields: Nodes<{ id?: string; name?: string; options?: { id: string; name: string; color: string }[] }> | null;
};

const isPriority = (name: string | undefined) => name?.toLowerCase() === "priority";
const priorityField = (raw: RawFields) => raw.issueFields?.nodes.find((field) => isPriority(field.name) && field.options);

// Reading projects needs a token scope that `gh auth login` doesn't give, so
// the query leaves them out unless a project is in use.
const issueFields = (boardId: string | null) => `
  id number title body url state stateReason createdAt updatedAt viewerCanDelete
  labels(first: 30) { nodes { name color } }
  assignees(first: 10) { nodes { login } }
  issueType { name color }
  issueFieldValues(first: 20) {
    nodes { ... on IssueFieldSingleSelectValue { name color field { ... on IssueFieldSingleSelect { name } } } }
  }
  closedByPullRequestsReferences(first: 10, includeClosedPrs: false) {
    nodes { state isDraft mergeable mergeStateStatus commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
  }
  ${
    boardId
      ? `projectItems(first: 20, includeArchived: false) {
          nodes {
            id
            project { id }
            fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          }
        }`
      : ""
  }`;

const REPO_FIELDS = `
  issueTypes(first: 25) { nodes { name color } }
  issueFields(first: 50) { nodes { ... on IssueFieldSingleSelect { id name options { id name color } } } }`;

function splitRepo(repo: string) {
  const [owner, name] = repo.split("/");
  return { owner, name };
}

function toCard(raw: RawIssue, fields: RawFields, boardId: string | null, custom: readonly CustomColumn[]): Card {
  const labelNames = raw.labels.nodes.map((label) => label.name);
  const priority = raw.issueFieldValues.nodes.find((value) => isPriority(value.field?.name));
  const options = priorityField(fields)?.options ?? [];
  const rank = options.findIndex((option) => option.name === priority?.name);
  const item = raw.projectItems?.nodes.find((node) => node.project.id === boardId);
  const status = item?.fieldValueByName?.name ?? null;
  return {
    number: raw.number,
    title: raw.title,
    body: raw.body,
    url: raw.url,
    column: columnFor({
      state: raw.state,
      labels: labelNames,
      hasOpenPullRequest: raw.closedByPullRequestsReferences.nodes.some((pr) => pr.state === "OPEN"),
      status: boardId ? status : undefined,
      custom,
    }),
    status,
    onBoard: !boardId || !!item,
    labels: raw.labels.nodes.filter((label) => !KANBAN_LABELS.includes(label.name) && label.name !== ARCHIVED_LABEL),
    assignees: raw.assignees.nodes.map((assignee) => assignee.login),
    type: raw.issueType,
    priority: priority?.name
      ? { name: priority.name, color: priority.color ?? "GRAY", rank: rank < 0 ? options.length : rank }
      : null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    pull: cardPull(raw.closedByPullRequestsReferences.nodes),
    canDelete: raw.viewerCanDelete,
  };
}

const PROJECT = "id title url closed owner { ... on User { login } ... on Organization { login } }";

// The open GitHub projects you can use: your own, those of your organizations, and
// those linked to a repo you work on. Empty when gh may not read them: the board then uses labels.
export async function listBoards(): Promise<RpcOutput<typeof listBoardsRpc>> {
  type Projects = { projectsV2: Nodes<RawProject | null> } | null;
  const noScope = (error: unknown) => {
    if (/scope/i.test(error instanceof Error ? error.message : "")) return null;
    throw error;
  };
  const [own, shared] = await Promise.all([
    graphql<{ viewer: { login: string } & NonNullable<Projects> }>(
      `query { viewer { login projectsV2(first: 50) { nodes { ${PROJECT} } } } }`,
    ).catch(noScope),
    // One organization can refuse access (single sign-on) while the rest is fine.
    // ponytail: looks at the 100 repos pushed to last; paginate if a shared project is missed.
    graphql<{ viewer: { organizations: Nodes<Projects>; repositories: Nodes<Projects> } }>(
      `query {
        viewer {
          organizations(first: 20) { nodes { projectsV2(first: 50) { nodes { ${PROJECT} } } } }
          repositories(
            first: 100
            affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
            ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
            orderBy: { field: PUSHED_AT, direction: DESC }
          ) { nodes { projectsV2(first: 10) { nodes { ${PROJECT} } } } }
        }
      }`,
      {},
      { partial: true },
    ).catch(noScope),
  ]);
  if (!own) return { boards: [] };
  const others = [...(shared?.viewer?.organizations?.nodes ?? []), ...(shared?.viewer?.repositories?.nodes ?? [])];
  return {
    boards: openBoards([...own.viewer.projectsV2.nodes, ...others.flatMap((o) => o?.projectsV2?.nodes ?? [])], own.viewer.login),
  };
}

export async function loadBoard(
  { cwd, boardId }: RpcInput<typeof loadBoardRpc>,
): Promise<RpcOutput<typeof loadBoardRpc>> {
  let repo = repoByCwd.get(cwd);
  if (!repo) {
    try {
      repo = JSON.parse(await gh(["repo", "view", "--json", "nameWithOwner,url"], cwd)) as Repo;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`No GitHub repository found for this project: ${message}`);
    }
    repoByCwd.set(cwd, repo);
  }

  const custom = await customColumns(boardId);
  type Page = Nodes<RawIssue> & { pageInfo: { hasNextPage: boolean; endCursor: string } };
  const { repository } = await graphql<{
    repository: RawFields & RawLabels & { open: Page; closed: Nodes<RawIssue> };
  }>(
    `query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) {
        ${REPO_FIELDS}
        ${REPO_LABELS}
        open: issues(states: OPEN, first: 100, orderBy: { field: UPDATED_AT, direction: DESC }) {
          nodes { ${issueFields(boardId)} }
          pageInfo { hasNextPage endCursor }
        }
        closed: issues(states: CLOSED, first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
          nodes { ${issueFields(boardId)} }
        }
      }
    }`,
    splitRepo(repo.nameWithOwner),
  );

  // ponytail: capped at 500 open + 30 closed issues; paginate further if a board outgrows that.
  const openIssues = [...repository.open.nodes];
  let { pageInfo } = repository.open;
  while (pageInfo.hasNextPage && openIssues.length < 500) {
    const next = await graphql<{ repository: { open: Page } }>(
      `query($owner: String!, $name: String!, $after: String!) {
        repository(owner: $owner, name: $name) {
          open: issues(states: OPEN, first: 100, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
            nodes { ${issueFields(boardId)} }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { ...splitRepo(repo.nameWithOwner), after: pageInfo.endCursor },
    );
    openIssues.push(...next.repository.open.nodes);
    pageInfo = next.repository.open.pageInfo;
  }

  const closedIssues = repository.closed.nodes.filter(
    (issue) => issue.stateReason !== "NOT_PLANNED" && issue.stateReason !== "DUPLICATE",
  );
  const cards = [...openIssues, ...closedIssues]
    .filter((issue) => !issue.labels.nodes.some((label) => label.name === ARCHIVED_LABEL))
    .map((issue) => toCard(issue, repository, boardId, custom));
  return { repo, fields: toFields(repository), cards };
}

const REPO_LABELS = "labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name color } }";
type RawLabels = { labels: Nodes<{ name: string; color: string }> };

const toFields = (repository: RawFields & RawLabels): Fields => ({
  types: repository.issueTypes?.nodes ?? [],
  priorities: (priorityField(repository)?.options ?? []).map(({ name, color }) => ({ name, color })),
  labels: repository.labels.nodes.filter((label) => !KANBAN_LABELS.includes(label.name) && label.name !== ARCHIVED_LABEL),
});

// What a repo has to choose from, without its issues.
export async function readFields(repo: string): Promise<Fields> {
  const { repository } = await graphql<{ repository: RawFields & RawLabels }>(
    `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${REPO_FIELDS} ${REPO_LABELS} } }`,
    splitRepo(repo),
  );
  return toFields(repository);
}

async function readIssue(repo: string, number: number, boardId: string | null) {
  const { repository } = await graphql<{ repository: RawFields & { issue: RawIssue } }>(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        ${REPO_FIELDS}
        issue(number: $number) { ${issueFields(boardId)} }
      }
    }`,
    { ...splitRepo(repo), number },
  );
  return { issue: repository.issue, fields: repository };
}

export async function readCard(repo: string, number: number, boardId: string | null): Promise<Card> {
  const { issue, fields } = await readIssue(repo, number, boardId);
  return toCard(issue, fields, boardId, await customColumns(boardId));
}

async function setPriority(issue: RawIssue, fields: RawFields, name: string | null): Promise<void> {
  const field = priorityField(fields);
  if (!field?.id) throw new Error("This repository has no Priority field.");
  const option = field.options!.find((o) => o.name === name);
  if (name !== null && !option) throw new Error(`Priority has no option "${name}".`);
  // Clearing a priority that isn't set is an error on GitHub.
  if (!option && !issue.issueFieldValues.nodes.some((value) => isPriority(value.field?.name))) return;
  await graphql(
    option
      ? `mutation($issue: ID!, $field: ID!, $option: ID!) {
          setIssueFieldValue(input: { issueId: $issue, issueFields: [{ fieldId: $field, singleSelectOptionId: $option }] }) {
            clientMutationId
          }
        }`
      : `mutation($issue: ID!, $field: ID!) {
          setIssueFieldValue(input: { issueId: $issue, issueFields: [{ fieldId: $field, delete: true }] }) { clientMutationId }
        }`,
    { issue: issue.id, field: field.id, ...(option ? { option: option.id } : {}) },
  );
}

type StatusField = { id: string; options: { id: string; name: string }[] };

async function readStatusField(boardId: string): Promise<StatusField> {
  const { node } = await graphql<{ node: { field: Partial<StatusField> | null } | null }>(
    `query($board: ID!) {
      node(id: $board) {
        ... on ProjectV2 { field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } } }
      }
    }`,
    { board: boardId },
  );
  if (!node?.field?.id || !node.field.options) throw new Error("The GitHub project has no Status field.");
  return node.field as StatusField;
}

export const listStatuses = async ({ boardId }: RpcInput<typeof listStatusesRpc>): Promise<RpcOutput<typeof listStatusesRpc>> => ({
  statuses: (await readStatusField(boardId)).options.map(({ name }) => name),
});

async function addToBoard(issue: RawIssue, boardId: string): Promise<string> {
  const added = await graphql<{ addProjectV2ItemById: { item: { id: string } } }>(
    `mutation($board: ID!, $issue: ID!) {
      addProjectV2ItemById(input: { projectId: $board, contentId: $issue }) { item { id } }
    }`,
    { board: boardId, issue: issue.id },
  );
  return added.addProjectV2ItemById.item.id;
}

// Sets the issue's Status on the project, adding the issue to it first if needed.
async function setStatus(issue: RawIssue, boardId: string, fieldId: string, optionId: string): Promise<void> {
  const item = issue.projectItems?.nodes.find((node) => node.project.id === boardId)?.id ?? (await addToBoard(issue, boardId));
  await graphql(
    `mutation($board: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(
        input: { projectId: $board, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option } }
      ) { clientMutationId }
    }`,
    { board: boardId, item, field: fieldId, option: optionId },
  );
}

type NewIssue = Pick<RpcInput<typeof createCardRpc>, "repo" | "type" | "labels"> & { title: string; body: string };

// Only the issue, and its number.
export async function openIssue({ repo, title, body, type, labels }: NewIssue): Promise<number> {
  const url = await gh([
    "issue", "create", "--repo", repo, `--title=${title}`, `--body=${body}`, ...(type ? [`--type=${type}`] : []), ...labels.map((label) => `--label=${label}`),
  ]);
  const match = url.trim().match(/\/(\d+)\/?$/);
  if (!match) throw new Error(`Could not parse issue number from GitHub CLI output: ${url.trim()}`);
  return Number(match[1]);
}

// Its priority, and its place on the board.
export async function placeIssue({ repo, number, boardId, priority }: { repo: string; number: number; boardId: string | null; priority: string | null }): Promise<void> {
  if (!boardId && !priority) return;
  const { issue, fields } = await readIssue(repo, number, boardId);
  const addToTodo = async (boardId: string) => {
    const field = await readStatusField(boardId);
    const option = statusForColumn(field.options, "todo", await customColumns(boardId));
    // Without a To do option it still belongs on the board.
    await (option ? setStatus(issue, boardId, field.id, option.id) : addToBoard(issue, boardId));
  };
  const results = await Promise.allSettled([priority ? setPriority(issue, fields, priority) : null, boardId ? addToTodo(boardId) : null]);
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

export async function createCard({ boardId, priority, ...issue }: NewIssue & { boardId: string | null; priority: string | null }): Promise<Card> {
  const number = await openIssue(issue);
  // The issue exists now. Failing here would invite a second try and a duplicate,
  // so a missing priority or status shows on the card instead.
  await placeIssue({ repo: issue.repo, number, boardId, priority }).catch(() => {});
  return readCard(issue.repo, number, boardId);
}

export async function updateCard(
  { repo, boardId, number, type, priority, addLabel, removeLabel, task, edit }: RpcInput<typeof updateCardRpc>,
): Promise<RpcOutput<typeof updateCardRpc>> {
  const edits: string[] = [];
  if (type !== undefined) edits.push(type === null ? "--remove-type" : `--type=${type}`);
  if (addLabel) edits.push(`--add-label=${addLabel}`);
  if (removeLabel) edits.push(`--remove-label=${removeLabel}`);
  if (task || edit || priority !== undefined) {
    const { issue, fields } = await readIssue(repo, number, boardId);
    if (task) {
      const body = setTask(issue.body, task.line, task.text, task.checked);
      if (body === null) throw new Error("The description changed on GitHub. Refresh the board and try again.");
      edits.push(`--body=${body}`);
    }
    if (edit) edits.push(...editFlags(issue, edit));
    if (priority !== undefined) await setPriority(issue, fields, priority);
  }
  if (edits.length > 0) await gh(["issue", "edit", String(number), "--repo", repo, ...edits]);
  return readCard(repo, number, boardId);
}

const LABELS = [
  { name: "kanban:in-progress", color: "FBCA04", description: "Kanban: in progress" },
  { name: "kanban:in-review", color: "8250DF", description: "Kanban: in review" },
  { name: ARCHIVED_LABEL, color: "D0D7DE", description: "Kanban: archived, hidden from the board" },
];

export async function ensureLabels(repo: string): Promise<void> {
  if (reposWithLabels.has(repo)) return;
  await Promise.all(
    LABELS.map((l) =>
      gh(["label", "create", l.name, "--repo", repo, "--color", l.color, "--description", l.description, "--force"]),
    ),
  );
  reposWithLabels.add(repo);
}

const TITLES: Record<ColumnId, string> = { todo: "Todo", "in-progress": "In Progress", "in-review": "In Review", done: "Done" };

export async function moveCard(
  { repo, boardId, number, column, status: wanted }: RpcInput<typeof moveCardRpc>,
): Promise<RpcOutput<typeof moveCardRpc>> {
  const { issue } = await readIssue(repo, number, boardId);
  const labels = issue.labels.nodes.map((label) => label.name);
  const isOpen = issue.state.toUpperCase() === "OPEN";

  // Check the project before touching the issue, so a refused move changes nothing.
  const status = boardId ? await readStatusField(boardId) : null;
  const option = wanted ? status?.options.find(({ name }) => name === wanted) : status ? statusForColumn(status.options, column, await customColumns(boardId)) : undefined;
  if (status && !option && (wanted || column !== "done")) {
    throw new Error(`the Status field of your GitHub project has no "${wanted ?? TITLES[column]}" option. Add it on GitHub first.`);
  }
  // With a project, leftover kanban labels are only noise: take them off.
  const { add, remove } = labelChanges(labels, boardId ? "todo" : column);

  if (add.length > 0) await ensureLabels(repo);

  if (column === "done" && isOpen) {
    await gh(["issue", "close", String(number), "--repo", repo, "--reason", "completed"]);
  } else if (column !== "done" && !isOpen) {
    await gh(["issue", "reopen", String(number), "--repo", repo]);
  }

  if (boardId && status && option) await setStatus(issue, boardId, status.id, option.id);

  if (add.length > 0 || remove.length > 0) {
    const args = ["issue", "edit", String(number), "--repo", repo];
    if (add.length > 0) args.push("--add-label", add.join(","));
    if (remove.length > 0) args.push("--remove-label", remove.join(","));
    await gh(args);
  }

  return readCard(repo, number, boardId);
}

export async function archiveCard(
  { repo, number }: RpcInput<typeof archiveCardRpc>,
): Promise<RpcOutput<typeof archiveCardRpc>> {
  const { state } = JSON.parse(
    await gh(["issue", "view", String(number), "--repo", repo, "--json", "state"]),
  ) as Pick<RawIssue, "state">;
  if (state.toUpperCase() === "CLOSED") {
    // Already done: hide it with a label so GitHub still says it was completed.
    await ensureLabels(repo);
    await gh(["issue", "edit", String(number), "--repo", repo, "--add-label", ARCHIVED_LABEL]);
  } else {
    await gh(["issue", "close", String(number), "--repo", repo, "--reason", "not planned"]);
  }
  return {};
}

export async function deleteIssue(repo: string, number: number): Promise<void> {
  await gh(["issue", "delete", String(number), "--repo", repo, "--yes"]);
}
