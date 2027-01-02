import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/react-native";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useContext, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Card, listPullsRpc, mergePullRpc, type Pull } from "../shared/board";
import { type CheckState, checksSummary, mergeBlocker, type PullState, pullState } from "../shared/pulls";
import { Button, errorMessage, RED, type Theme, Touch } from "./controls";
import type { BoardCard } from "./use-boards";

// GitHub's own colours, the same on light and dark themes.
const OPEN_GREEN = "#1f883d";
const MERGE_PURPLE = "#8250df";

const CHECK_ICONS: Record<CheckState, string> = { passed: "CircleCheck", failed: "CircleX", running: "CircleDashed", skipped: "CircleSlash" };
function checkColor(theme: Theme, state: CheckState): string {
  if (state === "passed") return theme.colors.statusSuccess;
  if (state === "failed") return theme.colors.statusDanger;
  if (state === "running") return theme.colors.statusWarning;
  return theme.colors.foregroundMuted;
}

const STATES: Record<PullState, { label: string; icon: string; color?: string }> = {
  open: { label: "Open pull request", icon: "GitPullRequest", color: OPEN_GREEN },
  merged: { label: "Merged pull request", icon: "GitMerge", color: MERGE_PURPLE },
  blocked: { label: "Pull request that can't be merged", icon: "GitPullRequest" },
  draft: { label: "Draft pull request", icon: "GitPullRequest" },
};

// The state of an issue's pull request in one icon, in GitHub's colours.
export function PullIcon({ theme, state, size = 15 }: { theme: Theme; state: PullState; size?: number }) {
  const { label, icon, color } = STATES[state];
  return (
    <View accessibilityLabel={label}>
      <Icon name={icon} size={size} color={color ?? (state === "blocked" ? theme.colors.statusDanger : theme.colors.foregroundMuted)} />
    </View>
  );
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

// The pull request that closes the issue: a button to merge it, its checks, and the window that
// asks first. `button` is null without one, and then it's the place to start a build.
export function usePullRequest({ theme, card, small, onMenu }: {
  theme: Theme;
  card: BoardCard;
  small: boolean;
  // The arrow beside the button.
  onMenu(button: View | null): void;
}): {
  button: ReactNode;
  checks: ReactNode;
  confirm: ReactNode;
  // The window is open, and Escape is for that.
  asking: boolean;
  pulls: { number: number; url: string; state: PullState }[];
  pull: Pull | null;
  state: PullState | undefined;
} {
  const toast = useToast();
  const queryClient = useQueryClient();
  const mergePull = useRpc(mergePullRpc);
  const query = usePulls(card);
  // The commit you're confirming. A push in between asks again.
  const [confirming, setConfirming] = useState<string | null>(null);
  // GitHub needs a moment to say so itself.
  const [mergedId, setMergedId] = useState<string | null>(null);
  const merge = useMutation({
    mutationFn: (pull: Pull) => mergePull({ id: pull.id, head: pull.head, method: pull.method }),
    onSuccess: (_result, pull) => {
      setMergedId(pull.id);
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

  const pulls = (query.data?.pulls ?? []).map((pull) => (pull.id === mergedId ? { ...pull, merged: true } : pull));
  // Merged ones are history once another is open.
  const open = pulls.filter((pull) => !pull.merged);
  const shown = open.length > 0 ? open : pulls.slice(-1);
  const pull = shown.at(-1);
  // Until the details are in, the board already knows there is one.
  const state = query.data ? (pull && stateOf(pull)) : card.pull?.state;
  const blocker = pull && !pull.merged ? mergeBlocker(pull) : null;
  // The button itself says that it is a draft.
  const reason = pull?.draft ? null : blocker;
  const summary = pull && !pull.merged ? checksSummary(pull.checks) : null;
  const asking = !!pull && !pull.merged && !blocker && confirming === pull.head;
  const close = () => !merge.isPending && setConfirming(null);
  const warning = summary?.state === "failed" ? "Some checks failed." : summary?.state === "running" ? "Some checks are still running." : null;

  return {
    asking,
    state,
    pull: pull ?? null,
    pulls: shown.map((pull) => ({ number: pull.number, url: pull.url, state: stateOf(pull) })),
    button: !state ? null : state === "merged" ? (
      <PullButton theme={theme} small={small} label="Merged" onMenu={pull && onMenu} />
    ) : state === "draft" ? (
      <PullButton theme={theme} small={small} label="Draft" onMenu={pull && onMenu} />
    ) : (
      <PullButton theme={theme} small={small} label={merge.isPending ? "Merging…" : "Merge"} onPress={pull ? () => setConfirming(pull.head) : undefined} disabled={!pull || !!blocker || merge.isPending} onMenu={pull && onMenu} />
    ),
    checks:
      query.isError && !query.data && card.pull ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>Couldn't load the pull request: {errorMessage(query.error)}</Text>
      ) : pull && !pull.merged && (pull.checks.length > 0 || reason) ? (
        <Checks theme={theme} pull={pull} blocker={reason} />
      ) : null,
    confirm: (
      <Modal title={pull ? `Merge #${pull.number}?` : "Merge?"} open={asking} onOpenChange={(open) => !open && close()}>
        <Modal.Content>
          <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }} numberOfLines={3}>
            {pull?.title}
          </Text>
          <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }}>
            This merges {pull?.branch} into {pull?.base} and closes the issue.{warning ? ` ${warning}` : ""}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button
              theme={theme}
              label={merge.isPending ? "Merging…" : warning ? "Merge anyway" : "Merge"}
              accessibilityLabel="Confirm the merge"
              icon="GitMerge"
              color={summary?.state === "failed" ? RED : MERGE_PURPLE}
              disabled={merge.isPending}
              onPress={() => pull && merge.mutate(pull)}
            />
            <Button theme={theme} label="Cancel" accessibilityLabel="Don't merge" disabled={merge.isPending} onPress={close} />
          </View>
        </Modal.Content>
      </Modal>
    ),
  };
}

const stateOf = (pull: Pull) =>
  pullState({ merged: pull.merged, draft: pull.draft, mergeable: pull.mergeable, mergeState: pull.mergeState, checksRunning: pull.checks.some((check) => check.state === "running") });

// The size of the build button, whose place it takes, with an arrow for the menu. Without
// `onPress`, gray: it is merged, or still a draft.
export function PullButton({ theme, small, label, icon = "GitMerge", color: fill = MERGE_PURPLE, disabled, onPress, onMenu }: {
  theme: Theme;
  small: boolean;
  label: string;
  icon?: string;
  color?: string;
  disabled?: boolean;
  onPress?(): void;
  onMenu?(button: View | null): void;
}) {
  const ref = useRef<View>(null);
  const gray = !onPress && !disabled;
  const color = gray ? theme.colors.foregroundMuted : "#ffffff";
  const backgroundColor = gray ? theme.colors.surface2 : fill;
  return (
    <View ref={ref} style={{ flexDirection: "row", gap: 1, borderRadius: small ? 8 : 10, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: gray || !!disabled }}
        disabled={gray || disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          ...(small ? { minHeight: 40, paddingHorizontal: 12, gap: 6 } : { flex: 1, paddingVertical: 13, gap: 8 }),
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        <Icon name={icon} size={small ? 14 : 16} color={color} />
        <Text style={{ color, fontSize: small ? 13 : 15, fontWeight: "600" }}>{label}</Text>
      </Pressable>
      {onMenu ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pull request options"
          onPress={() => onMenu(ref.current)}
          style={({ pressed }) => ({ width: small ? 40 : 48, alignItems: "center", justifyContent: "center", backgroundColor, opacity: pressed ? 0.8 : 1 })}
        >
          <Icon name="ChevronDown" size={16} color={color} />
        </Pressable>
      ) : null}
    </View>
  );
}

// More icons than this say nothing; the list has them all.
const MAX_ICONS = 10;

// "3/4 passed" and an icon per job. A press shows which job is which.
function Checks({ theme, pull, blocker }: { theme: Theme; pull: Pull; blocker: string | null }) {
  const touch = useContext(Touch);
  const [open, setOpen] = useState(false);
  const { state, text } = checksSummary(pull.checks);
  return (
    <View accessibilityLabel="Checks" style={{ gap: 6 }}>
      {state === "none" ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${text}. ${open ? "Hide" : "Show"} the checks`}
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          onPress={() => setOpen(!open)}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: touch ? 36 : 20 }}
        >
          <Text style={{ color: checkColor(theme, state), fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{text}</Text>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 3 }}>
            {open ? null : pull.checks.slice(0, MAX_ICONS).map((check, index) => <Icon key={index} name={CHECK_ICONS[check.state]} size={14} color={checkColor(theme, check.state)} />)}
            {!open && pull.checks.length > MAX_ICONS ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>+{pull.checks.length - MAX_ICONS}</Text> : null}
          </View>
          <Icon name={open ? "ChevronUp" : "ChevronDown"} size={14} color={theme.colors.foregroundMuted} />
        </Pressable>
      )}
      {open
        ? pull.checks.map(({ name, state, url }, index) => (
            <Pressable
              key={index}
              accessibilityRole={url ? "link" : undefined}
              accessibilityLabel={`${name}: ${state}`}
              disabled={!url}
              onPress={() => url && void openExternalUrl(url)}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: touch ? 36 : 24 }}
            >
              <Icon name={CHECK_ICONS[state]} size={14} color={checkColor(theme, state)} />
              <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }} numberOfLines={1}>
                {name}
              </Text>
            </Pressable>
          ))
        : null}
      {blocker ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{blocker}</Text> : null}
    </View>
  );
}

// What a card or row on the board shows.
export const CardPull = ({ theme, card }: { theme: Theme; card: Card }) => (card.pull ? <PullIcon theme={theme} state={card.pull.state} /> : null);
