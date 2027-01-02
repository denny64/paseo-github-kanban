import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { pickBoard } from "../shared/projects";
import { useBoards, useGitHubBoards } from "./use-boards";
import type { usePrefs } from "./use-prefs";

// ponytail: one gh round trip per repo per refresh, so the board polls every
// 5 min instead of every minute; move to a single GraphQL query if that bites.
const REFRESH = 300_000;

// The chosen GitHub project and every repo's cards, for the board and for the
// count in the sidebar. They share one cache, so only one of them has to poll.
export function useBoardData({ prefs, ready }: Pick<ReturnType<typeof usePrefs>, "prefs" | "ready">, { poll, focus }: { poll: boolean; focus: boolean }) {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: async () =>
      (await paseo.projects.list()).projects.filter((p) => p.projectKind === "git"),
  });
  useEffect(
    () => paseo.projects.subscribe(() => queryClient.invalidateQueries({ queryKey: ["projects"] })),
    [paseo, queryClient],
  );

  const gitHubBoards = useGitHubBoards();
  // Undefined until it's known. It stays unknown when loading the projects
  // fails: falling back to labels would show the wrong columns.
  const boardId = ready && gitHubBoards.data ? pickBoard(gitHubBoards.data.boards, prefs.board) : undefined;
  const boards = useBoards(projects.data ?? [], boardId, { refetchInterval: poll ? REFRESH : false, refetchOnWindowFocus: focus });
  return { projects, gitHubBoards, boardId, boards };
}
