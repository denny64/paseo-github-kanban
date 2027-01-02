import type { PaseoProject } from "./paseo-types";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  archiveCardRpc,
  cancelScheduleRpc,
  type Card,
  type CardPatch,
  type ColumnId,
  createScheduleRpc,
  deleteCardRpc,
  type DraftStatus,
  type Fields,
  listBoardsRpc,
  listDraftsRpc,
  listSchedulesRpc,
  loadBoardRpc,
  moveCardRpc,
  type Repo,
  type Schedule,
  updateCardRpc,
} from "../shared/board";
import { setTask } from "../shared/tasks";

type Board = { repo: Repo; fields: Fields; cards: Card[] };

export type BoardRepo = { project: PaseoProject; repo: Repo; fields: Fields };

// A card plus where it lives, so one view can mix repos.
export type BoardCard = Card & { key: string; repo: Repo; project: PaseoProject };

export function boardCard(card: Card, repo: Repo, project: PaseoProject): BoardCard {
  return { ...card, key: `${repo.nameWithOwner}#${card.number}`, repo, project };
}

const boardKey = (project: PaseoProject, boardId: string | null) => ["board", project.projectRootPath, boardId];

// Your open GitHub projects, one of which can decide the columns.
export function useGitHubBoards() {
  const listBoards = useRpc(listBoardsRpc);
  return useQuery({ queryKey: ["github-boards"], queryFn: () => listBoards({}), staleTime: 600_000, retry: 1 });
}

export const repoName = (card: BoardCard) => card.repo.nameWithOwner.split("/")[1];

// GitHub's own cross-repo reference ("api#12"), for titles and messages. Tiles
// and rows show "#12" with the project icon instead.
export function cardRef(card: BoardCard): string {
  return `${repoName(card)}#${card.number}`;
}

// One query per project, shared with the single-project view's cache.
// Waits while `boardId` is undefined: the GitHub project to use isn't known yet.
export function useBoards(projects: readonly PaseoProject[], boardId: string | null | undefined, { refetchInterval, refetchOnWindowFocus }: { refetchInterval: number | false; refetchOnWindowFocus: boolean }) {
  const loadBoard = useRpc(loadBoardRpc);
  const queries = useQueries({
    queries: projects.map((project) => ({
      queryKey: boardKey(project, boardId ?? null),
      queryFn: () => loadBoard({ cwd: project.projectRootPath, boardId: boardId ?? null }),
      enabled: boardId !== undefined,
      refetchInterval,
      // Also when you come back to the board, if what it shows isn't brand new.
      refetchOnMount: true,
      refetchOnWindowFocus,
      staleTime: 30_000,
    })),
  });

  const cards: BoardCard[] = [];
  const repos: BoardRepo[] = [];
  const failed: { project: PaseoProject; error: unknown }[] = [];
  queries.forEach((query, index) => {
    const project = projects[index];
    if (query.error) failed.push({ project, error: query.error });
    // Two checkouts of the same repo would show every card twice; keep the first.
    if (!query.data || repos.some((r) => r.repo.nameWithOwner === query.data.repo.nameWithOwner)) return;
    const { repo, fields } = query.data;
    repos.push({ project, repo, fields });
    for (const card of query.data.cards) cards.push(boardCard(card, repo, project));
  });

  return {
    cards,
    repos,
    failed,
    // Show whatever has arrived rather than waiting on the slowest repo.
    ready: queries.some((q) => q.data) || queries.every((q) => !q.isPending),
    fetching: queries.some((q) => q.isFetching),
    refetch: () => Promise.all(queries.map((q) => q.refetch())),
  };
}

export function usePutCard(boardId: string | null) {
  const queryClient = useQueryClient();
  return (project: PaseoProject, card: Card) =>
    queryClient.setQueryData<Board>(boardKey(project, boardId), (board) =>
      board && {
        ...board,
        cards: board.cards.some((c) => c.number === card.number)
          ? board.cards.map((c) => (c.number === card.number ? card : c))
          : [card, ...board.cards],
      },
    );
}

// Shows a change right away, then replaces it with what GitHub made of it.
function useCardMutation<Input extends { card: BoardCard }>(
  boardId: string | null,
  options: { send(input: Input): Promise<Card>; apply(card: Card, input: Input): Card; onError(error: unknown): void },
) {
  const queryClient = useQueryClient();
  const putCard = usePutCard(boardId);
  return useMutation({
    mutationFn: options.send,
    onMutate: async (input: Input) => {
      const { key: _key, repo: _repo, project, ...data } = input.card;
      await queryClient.cancelQueries({ queryKey: boardKey(project, boardId) });
      putCard(project, options.apply(data, input));
      return { previous: data };
    },
    onError: (error, { card }, context) => {
      if (context) putCard(card.project, context.previous);
      options.onError(error);
    },
    onSuccess: (updated, { card }) => putCard(card.project, updated),
  });
}

export function useMoveCard(boardId: string | null, onError: (error: unknown) => void) {
  const moveCard = useRpc(moveCardRpc);
  return useCardMutation<{ card: BoardCard; column: ColumnId; status?: string }>(boardId, {
    send: ({ card, column, status }) => moveCard({ repo: card.repo.nameWithOwner, boardId, number: card.number, column, status }),
    apply: (card, { column, status }) => ({ ...card, column, status: status ?? card.status }),
    onError,
  });
}

export function useUpdateCard(boardId: string | null, onError: (error: unknown) => void) {
  const updateCard = useRpc(updateCardRpc);
  return useCardMutation<{ card: BoardCard; fields: Fields; patch: CardPatch }>(boardId, {
    send: ({ card, patch }) => updateCard({ repo: card.repo.nameWithOwner, boardId, number: card.number, ...patch }),
    apply: (card, { fields, patch }) => {
      const next = { ...card };
      if (patch.type !== undefined) next.type = fields.types.find((t) => t.name === patch.type) ?? null;
      if (patch.priority !== undefined) {
        const rank = fields.priorities.findIndex((p) => p.name === patch.priority);
        next.priority = rank < 0 ? null : { ...fields.priorities[rank], rank };
      }
      const added = fields.labels.find((label) => label.name === patch.addLabel);
      if (added) next.labels = [...next.labels, added];
      if (patch.removeLabel) next.labels = next.labels.filter((label) => label.name !== patch.removeLabel);
      if (patch.task) next.body = setTask(next.body, patch.task.line, patch.task.text, patch.task.checked) ?? next.body;
      if (patch.edit) Object.assign(next, { title: patch.edit.title, body: patch.edit.body });
      return next;
    },
    onError,
  });
}

export function useArchiveCard(boardId: string | null, onError: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const archiveCard = useRpc(archiveCardRpc);
  return useMutation({
    mutationFn: (card: BoardCard) => archiveCard({ repo: card.repo.nameWithOwner, number: card.number }),
    onMutate: async (card) => {
      const key = boardKey(card.project, boardId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Board>(key);
      queryClient.setQueryData<Board>(key, (board) =>
        board && { ...board, cards: board.cards.filter((c) => c.number !== card.number) },
      );
      return { previous };
    },
    onError: (error, card, context) => {
      queryClient.setQueryData(boardKey(card.project, boardId), context?.previous);
      onError(error);
    },
  });
}

// Stays on the board until GitHub has deleted it, as there is no way back.
export function useDeleteCard(boardId: string | null, onError: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const deleteCard = useRpc(deleteCardRpc);
  return useMutation({
    mutationFn: (card: BoardCard) => deleteCard({ repo: card.repo.nameWithOwner, number: card.number }),
    onSuccess: async (_result, card) => {
      const key = boardKey(card.project, boardId);
      // A refresh already under way still has it.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<Board>(key, (board) => board && { ...board, cards: board.cards.filter((c) => c.number !== card.number) });
      void queryClient.invalidateQueries({ queryKey: ["schedules"] });
    },
    onError,
  });
}

// New issues an agent is writing up, by card key. Loads the board again when one is
// done, and keeps it in the list until then, so your note doesn't flash by.
export function useDrafts(boards: { repos: BoardRepo[] }) {
  const listDrafts = useRpc(listDraftsRpc);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: DRAFTS,
    queryFn: () => listDrafts({}),
    refetchInterval: (query) => (query.state.data?.drafts.some((d) => !d.error) ? 2_000 : false),
  });
  const current = useMemo(() => new Map((query.data?.drafts ?? []).map((d) => [keyOf(d), d])), [query.data]);
  const [shown, setShown] = useState(current);
  useEffect(() => {
    const done = [...shown.values()].filter((d) => !d.error && !current.has(keyOf(d)));
    setShown(new Map([...current, ...done.map((d) => [keyOf(d), d] as const)]));
    for (const draft of done) {
      const project = boards.repos.find(({ repo }) => repo.nameWithOwner === draft.repo)?.project;
      void queryClient
        .invalidateQueries({ queryKey: ["board", project?.projectRootPath] })
        .finally(() => setShown((all) => new Map([...all].filter(([, d]) => d !== draft))));
    }
  }, [current]);
  return shown;
}

const DRAFTS = ["drafts"];
const keyOf = (draft: DraftStatus) => `${draft.repo}#${draft.number}`;

// Marks an issue you just created as being written up, before the next time the list is loaded.
export function useAddDraft() {
  const queryClient = useQueryClient();
  return (card: BoardCard) =>
    queryClient.setQueryData<{ drafts: DraftStatus[] }>(DRAFTS, (data) => ({
      drafts: [...(data?.drafts ?? []), { repo: card.repo.nameWithOwner, number: card.number, error: null }],
    }));
}

// Pending and failed scheduled starts, by card key.
export function useSchedules() {
  const listSchedules = useRpc(listSchedulesRpc);
  const query = useQuery({ queryKey: ["schedules"], queryFn: () => listSchedules({}), refetchInterval: 60_000 });
  return useMemo(
    () => new Map((query.data?.schedules ?? []).map((s) => [`${s.repo}#${s.number}`, s])),
    [query.data],
  );
}

export function useScheduleActions(onError: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const createSchedule = useRpc(createScheduleRpc);
  const cancelSchedule = useRpc(cancelScheduleRpc);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["schedules"] });
  return {
    create: useMutation({ mutationFn: createSchedule, onSuccess: refresh, onError }),
    cancel: useMutation({ mutationFn: (schedule: Schedule) => cancelSchedule({ id: schedule.id }), onSuccess: refresh, onError }),
  };
}
