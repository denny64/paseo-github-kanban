import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { Text, View } from "react-native";
import { addToQueueRpc, listQueueRpc, type QueueItem, stopQueueRpc } from "../shared/board";
import { GOAL_KEY, ISSUE_KEY } from "../shared/chats";
import { Button, errorMessage, GREEN, type Theme } from "./controls";
import { Dialog } from "./dialog";
import { useMenu } from "./menu";
import { RepoIcon } from "./repo-icon";
import { AgentButtons, agentChoices, useAgentPicker } from "./start-agent";
import { type BoardCard, repoName } from "./use-boards";

const QUEUE = ["build-queue"];

// The builds that wait for each other, by issue. The daemon starts them and moves the issues, so
// the board of a project loads again when one of its issues has its turn.
export function useQueue(onError: (error: unknown) => void) {
  const listQueue = useRpc(listQueueRpc);
  const addToQueue = useRpc(addToQueueRpc);
  const stopQueue = useRpc(stopQueueRpc);
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: QUEUE,
    queryFn: () => listQueue({}),
    refetchInterval: (query) => (query.state.data?.items.some((item) => !item.error) ? 4_000 : 60_000),
  });
  const items = useMemo(() => new Map((data?.items ?? []).map((item) => [`${item.repo}#${item.number}`, item])), [data]);
  const before = useRef(items);
  useEffect(() => {
    const paths = new Set([...before.current].filter(([key, item]) => item.state !== items.get(key)?.state).map(([, item]) => item.path));
    before.current = items;
    for (const path of paths) void queryClient.invalidateQueries({ queryKey: ["board", path] });
  }, [items]);
  const onSuccess = (data: { items: QueueItem[] }) => queryClient.setQueryData(QUEUE, data);
  const all = [...items.values()];
  return {
    items,
    waiting: all.filter((item) => item.state === "waiting").length,
    failed: all.filter((item) => item.state === "failed").length,
    add: useMutation({ mutationFn: addToQueue, onSuccess, onError }),
    stop: useMutation({ mutationFn: () => stopQueue({}), onSuccess, onError }),
  };
}

// On a card that waits for its turn.
export function QueueBadge({ theme, item }: { theme: Theme; item: QueueItem }) {
  if (item.state === "building") return null;
  const color = item.error ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  return (
    <View accessibilityLabel={item.error ? `Couldn't start the build: ${item.error}` : "Waiting for its build"} style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
      <Icon name={item.error ? "TriangleAlert" : "Hourglass"} size={12} color={color} />
      <Text style={{ flexShrink: 1, color, fontSize: 12 }} numberOfLines={1}>
        {item.error ? "Start failed" : "In the queue"}
      </Text>
    </View>
  );
}

// Asks before it builds everything in To do, as that can keep an agent busy for hours.
export function RunAll({ theme, column, cards, filtered, boardId, queue, skip, onClose }: {
  theme: Theme;
  // Its name.
  column: string;
  cards: readonly BoardCard[];
  // Only what the filters show.
  filtered: boolean;
  boardId: string | null;
  queue: ReturnType<typeof useQueue>;
  // Has a start of its own planned, or is still being written up.
  skip(card: BoardCard): boolean;
  onClose(): void;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(cards[0]?.project.projectRootPath ?? "");
  const building = useQuery({
    queryKey: ["running-builds"],
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const { entries } = await paseo.agents.list({ page: { limit: 200 } });
      return entries.flatMap(({ agent }) => (agent.metadata?.[GOAL_KEY] === "build" ? [String(agent.metadata[ISSUE_KEY])] : []));
    },
  });
  const run = cards.filter((card) => !skip(card) && !building.data?.includes(card.url) && (queue.items.get(card.key)?.state ?? "failed") === "failed");
  const left = cards.length - run.length;
  const projects = [...new Map(run.map((card) => [card.repo.nameWithOwner, card])).values()].map((card) => ({
    card,
    count: run.filter((other) => other.repo.nameWithOwner === card.repo.nameWithOwner).length,
  }));
  const text = { color: theme.colors.foreground, fontSize: 14, lineHeight: 20 };
  const muted = { color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  const issues = (count: number) => `${count} ${count === 1 ? "issue" : "issues"}`;
  const start = () => {
    picker.remember();
    queue.add.mutate(
      {
        issues: run.map(({ repo, number, project }) => ({ repo: repo.nameWithOwner, number, project: { projectId: project.projectId, projectRootPath: project.projectRootPath } })),
        config: { ...picker.config! },
        boardId,
      },
      {
        onSuccess: () => {
          toast.show(`${issues(run.length)} will be built, one at a time.`);
          onClose();
        },
      },
    );
  };
  return (
    <Dialog
      theme={theme}
      title={building.isPending ? `Run everything in ${column}?` : run.length === 0 ? "Nothing to run" : `Run ${issues(run.length)}?`}
      rootRef={rootRef}
      menu={menu}
      menus={agentChoices(picker)}
      onClose={onClose}
      footer={
        <>
          <Button theme={theme} label="Cancel" onPress={onClose} />
          <Button theme={theme} label={queue.add.isPending ? "Starting…" : "Run all"} icon="Hammer" color={GREEN} disabled={building.isPending || run.length === 0 || !picker.config || queue.add.isPending} onPress={start} />
        </>
      }
    >
      {run.length > 0 ? (
        <>
          <Text style={text}>
            {filtered ? `Only the issues in ${column} that your filters show.` : `Every issue in ${column}.`} An agent builds them one at a time, from the top, and opens a pull request for each.
          </Text>
          <View style={{ gap: 8 }}>
            {projects.map(({ card, count }) => (
              <View key={card.repo.nameWithOwner} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <RepoIcon project={card.project} name={repoName(card)} />
                <Text style={{ ...text, flexShrink: 1 }} numberOfLines={1}>
                  {repoName(card)}
                </Text>
                <Text style={muted}>{issues(count)}</Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />
          </View>
          {projects.some(({ count }) => count > 1) ? <Text style={muted}>A build doesn't wait for the pull request before it to be merged, so those of one project can conflict.</Text> : null}
        </>
      ) : null}
      {left > 0 && !building.isPending ? <Text style={muted}>{issues(left)} left out: already being built, in the queue, planned for later or still being written up.</Text> : null}
      {building.isError ? <Text style={muted}>{errorMessage(building.error)}</Text> : null}
    </Dialog>
  );
}
