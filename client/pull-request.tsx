import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { listPullsRpc, mergePullRpc, type Pull } from "../shared/board";
import { type Check, type CheckState, checksSummary, mergeBlocker } from "../shared/pulls";
import { Button, errorMessage, type Theme } from "./controls";
import type { BoardCard } from "./use-boards";

// GitHub's merge colours, the same on light and dark themes.
const MERGE_GREEN = "#1f883d";
const MERGED_PURPLE = "#8250df";
const METHODS = { MERGE: "Merge pull request", SQUASH: "Squash and merge", REBASE: "Rebase and merge" };

const CHECK_ICONS: Record<CheckState | "none", string> = {
  passed: "CircleCheck",
  failed: "CircleX",
  running: "CircleDashed",
  skipped: "CircleSlash",
  none: "CircleSlash",
};
function checkColor(theme: Theme, state: CheckState | "none"): string {
  if (state === "passed") return theme.colors.statusSuccess;
  if (state === "failed") return theme.colors.statusDanger;
  if (state === "running") return theme.colors.statusWarning;
  return theme.colors.foregroundMuted;
}

// Still changing on GitHub's side, so worth asking again soon.
const unsettled = (pull: Pull) => !pull.merged && (pull.mergeable === "UNKNOWN" || pull.checks.some((check) => check.state === "running"));

export function usePulls(card: BoardCard) {
  const listPulls = useRpc(listPullsRpc);
  return useQuery({
    queryKey: ["pulls", card.key],
    queryFn: () => listPulls({ repo: card.repo.nameWithOwner, number: card.number }),
    refetchInterval: (query) => (query.state.data?.pulls.some(unsettled) ? 10_000 : 60_000),
  });
}

// The pull requests that close this issue: their checks, the changes and merging.
export function PullRequests({ theme, card, padding = 0 }: { theme: Theme; card: BoardCard; padding?: number }) {
  const query = usePulls(card);
  if (query.isError && !query.data) {
    return <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>Couldn't load the pull requests: {errorMessage(query.error)}</Text>;
  }
  const pulls = query.data?.pulls ?? [];
  // Merged ones are history once another is open.
  const open = pulls.filter((pull) => !pull.merged);
  const shown = open.length > 0 ? open : pulls.slice(-1);
  if (shown.length === 0) return null;
  return (
    <View style={{ gap: 8, padding }}>
      {shown.map((pull) => (
        <PullRequest key={pull.id} theme={theme} card={card} pull={pull} />
      ))}
    </View>
  );
}

function PullRequest({ theme, card, pull }: { theme: Theme; card: BoardCard; pull: Pull }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const mergePull = useRpc(mergePullRpc);
  // The commit you're confirming. A push in between asks again.
  const [confirming, setConfirming] = useState<string | null>(null);
  const merge = useMutation({
    mutationFn: () => mergePull({ id: pull.id, head: pull.head, method: pull.method }),
    onSuccess: () => {
      toast.show(`Merged #${pull.number}.`);
      void queryClient.invalidateQueries({ queryKey: ["pulls", card.key] });
      // GitHub closes the issue a moment after the merge.
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["board", card.project.projectRootPath] }), 3_000);
    },
    onError: (error) => {
      toast.error(`Couldn't merge: ${errorMessage(error)}`);
      void queryClient.invalidateQueries({ queryKey: ["pulls", card.key] });
    },
    onSettled: () => setConfirming(null),
  });

  const checks = checksSummary(pull.checks);
  const blocker = mergeBlocker(pull);
  const green = checks.state === "passed" || checks.state === "none";
  const done = pull.merged || merge.isSuccess;
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  return (
    <View
      accessibilityLabel={`Pull request ${pull.number}`}
      style={{ gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: !done && !blocker && green ? MERGE_GREEN : theme.colors.border, backgroundColor: theme.colors.surface1 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={done ? "GitMerge" : "GitPullRequest"} size={15} color={done ? MERGED_PURPLE : pull.draft ? theme.colors.foregroundMuted : MERGE_GREEN} />
        <Pressable accessibilityRole="link" accessibilityLabel={`Open pull request ${pull.number} on GitHub`} onPress={() => void openExternalUrl(pull.url)} style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }} numberOfLines={1}>
            {pull.title} <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>#{pull.number}</Text>
          </Text>
        </Pressable>
        <Text style={{ fontSize: 12, fontVariant: ["tabular-nums"] }}>
          <Text style={{ color: theme.colors.statusSuccess }}>+{pull.additions}</Text> <Text style={{ color: theme.colors.statusDanger }}>−{pull.deletions}</Text>
        </Text>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={CHECK_ICONS[checks.state]} size={15} color={checkColor(theme, checks.state)} />
          <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{checks.text}</Text>
        </View>
        {pull.checks.map((check, index) => (
          <CheckLine key={index} theme={theme} check={check} />
        ))}
      </View>

      {confirming === pull.head && !done && !blocker ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
            Merge into {pull.base}?{green ? "" : checks.state === "failed" ? " Some checks failed." : " Some checks are still running."}
          </Text>
          <Button theme={theme} label={merge.isPending ? "Merging…" : "Confirm merge"} icon="GitMerge" color={green ? MERGE_GREEN : theme.colors.statusDanger} disabled={merge.isPending} onPress={() => merge.mutate()} />
          <Button theme={theme} label="Cancel" disabled={merge.isPending} onPress={() => setConfirming(null)} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {done ? (
            <Text style={{ color: MERGED_PURPLE, fontSize: 13, fontWeight: "600" }}>Merged</Text>
          ) : (
            <Button theme={theme} label={METHODS[pull.method]} icon="GitMerge" color={green && !blocker ? MERGE_GREEN : undefined} disabled={!!blocker} onPress={() => setConfirming(pull.head)} />
          )}
          <Button
            theme={theme}
            label={`View changes (${pull.changedFiles} ${pull.changedFiles === 1 ? "file" : "files"})`}
            icon="FileDiff"
            onPress={() => void openExternalUrl(`${pull.url}/files`)}
          />
          {blocker && !done ? <Text style={{ ...muted, flexShrink: 1 }}>{blocker}</Text> : null}
        </View>
      )}
    </View>
  );
}

function CheckLine({ theme, check }: { theme: Theme; check: Check }) {
  const { url } = check;
  return (
    <Pressable
      accessibilityRole={url ? "link" : undefined}
      accessibilityLabel={`${check.name}: ${check.state}`}
      disabled={!url}
      onPress={() => url && void openExternalUrl(url)}
      style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
    >
      <Icon name={check.state === "passed" ? "Check" : CHECK_ICONS[check.state]} size={13} color={checkColor(theme, check.state)} />
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{check.name}</Text>
    </Pressable>
  );
}
