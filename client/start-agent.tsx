import type { PaseoAgentConfig, PaseoApi } from "./paseo-types";
import { useAgent, usePaseo, useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { boardSettings, type Card, listCommentsRpc, updateCardRpc } from "../shared/board";
import { buildPrompt, discussInstructions, DONE_RULES, ISSUE_RULES } from "../shared/chats";
import { commentsForAgent } from "../shared/comments";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { runAtLabel, schedulePresets } from "../shared/time";
import { Button, errorMessage, GREEN, IconButton, inputStyle, ScheduleBadge, type Theme } from "./controls";
import { MenuButton } from "./filter-bar";
import { AttachmentThumbs, canAttach, useAttachments } from "./images";
import { ChatStatus } from "./issue-chats";
import { Menu, useMenu } from "./menu";
import { type BoardCard, cardRef, useScheduleActions, useSchedules } from "./use-boards";
import { isWeb } from "./web";

const NOW = "now";

type PullRef = { number: number; branch: string; draft: boolean };

// For a new agent that takes over from one whose chat can't be woken any more.
function continuePrompt(card: Card, repo: string, pull: PullRef | null, lastAnswer: string | null): string {
  return `Go on with GitHub issue #${card.number} in ${repo}: ${card.title}
An earlier agent worked on it and stopped. ${
    pull
      ? `Its work is on this branch, in ${pull.draft ? "draft " : ""}pull request #${pull.number}. Read the pull request and its commits first, to see what is done and what is left.`
      : "It left no pull request. Look whether there is a branch with its work before you start over."
  }${lastAnswer ? `\n\nThe last thing it said:\n${lastAnswer.replace(/^/gm, "> ")}` : ""}

If it was waiting for something, check whether that is there now. If not, say so and stop.

${ISSUE_RULES}

When you're done:
${DONE_RULES}
${
  pull
    ? `Commit and push to this branch. Update the description of pull request #${pull.number}${pull.draft ? ", and mark it as ready for review once nothing is in the way any more" : ""}.`
    : `Commit your work and open a pull request whose description includes "Closes #${card.number}".`
}`;
}

type Choice = { value: string; label: string };
type AgentOption = Choice & { config: PaseoAgentConfig; thinking: Choice[]; defaultThinking?: string };

// ponytail: hand-picked "provider/model", in menu order; edit when a new model ships.
const PINNED_MODELS = ["claude/claude-fable-5-1", "claude/claude-opus-5-5", "codex/gpt-6-astra", "codex/gpt-5.6-sol"];

type Model = NonNullable<Awaited<ReturnType<PaseoApi["providers"]["snapshot"]>>["entries"][number]["models"]>[number];

const thinkingOf = (model: Model | undefined) => ({
  thinking: (model?.thinkingOptions ?? []).map((option) => ({ value: option.id, label: option.label })),
  defaultThinking: model?.defaultThinkingOptionId ?? model?.thinkingOptions?.find((option) => option.isDefault)?.id,
});

// Your Paseo agent profiles (they carry mode and feature settings), then the
// pinned models no profile already covers, in PINNED_MODELS order.
async function loadAgentOptions(paseo: PaseoApi, cwd: string) {
  const [{ config }, { entries }] = await Promise.all([paseo.config.get(), paseo.providers.snapshot({ cwd })]);
  const ready = entries.filter((entry) => entry.enabled !== false && entry.status === "ready");
  // Without a mode, Claude asks permission for everything, whatever Paseo's own default is.
  const defaultModes = new Map(ready.map((entry) => [entry.provider, entry.defaultModeId ?? undefined]));
  const models = new Map<string, { entry: (typeof ready)[number]; model: Model }>(
    ready.flatMap((entry) => (entry.models ?? []).map((model) => [`${entry.provider}/${model.id}`, { entry, model }])),
  );
  const profiles = (config.agentProfiles ?? [])
    .filter((profile) => defaultModes.has(profile.provider))
    .map((profile) => {
      const key = profile.model ? `${profile.provider}/${profile.model}` : profile.provider;
      const { thinking, defaultThinking } = thinkingOf(models.get(key)?.model);
      return {
        key,
        value: `profile:${profile.id}`,
        label: profile.name,
        config: {
          provider: key,
          modeId: profile.modeId ?? defaultModes.get(profile.provider),
          thinkingOptionId: profile.thinkingOptionId,
          featureValues: profile.featureValues,
        },
        thinking,
        defaultThinking: profile.thinkingOptionId ?? defaultThinking,
      };
    });
  const pinned = PINNED_MODELS.filter((key) => models.has(key) && !profiles.some((p) => p.key === key)).map((key) => {
    const { entry, model } = models.get(key)!;
    return {
      key,
      value: `model:${key}`,
      label: `${entry.label ?? entry.provider} · ${model.label}`,
      config: { provider: key, modeId: defaultModes.get(entry.provider) },
      ...thinkingOf(model),
    };
  });
  // Profiles for unpinned models go last.
  const rank = (key: string) => (PINNED_MODELS.includes(key) ? PINNED_MODELS.indexOf(key) : PINNED_MODELS.length);
  const options: AgentOption[] = [...profiles, ...pinned].sort((a, b) => rank(a.key) - rank(b.key));
  return { options, loading: entries.some((entry) => entry.status === "loading") };
}

function choose(options: AgentOption[], wanted: string | null | undefined, level: string | null | undefined) {
  const agent = options.find((o) => o.value === wanted) ?? (options[0] as AgentOption | undefined);
  // A level the new model doesn't have falls back to its default.
  const thinking = agent?.thinking.find((t) => t.value === level)?.value ?? agent?.defaultThinking ?? agent?.thinking[0]?.value;
  const config = agent && (thinking ? { ...agent.config, thinkingOptionId: thinking } : agent.config);
  return { agent, thinking, config };
}

// The agent you used last, without asking.
export async function savedAgent(paseo: PaseoApi, cwd: string, saved: { agent: string | null; thinking: string | null }): Promise<PaseoAgentConfig> {
  for (let tries = 0; ; tries += 1) {
    const { options, loading } = await loadAgentOptions(paseo, cwd);
    // Just after a start Paseo may still be looking which ones there are.
    const known = options.some((option) => option.value === saved.agent);
    const { config } = choose(options, saved.agent, saved.thinking);
    if (config && (known || !loading || tries >= 5)) return config;
    if (!loading || tries >= 5) throw new Error("No agents are ready on this host.");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

// Starts a builder on an issue as it is on GitHub now.
export function useStartBuild(boardId: string | null) {
  const paseo = usePaseo();
  const readCard = useRpc(updateCardRpc);
  const listComments = useRpc(listCommentsRpc);
  return async (card: BoardCard, config: AgentConfig, promptFor?: (latest: Card) => string) => {
    const repo = card.repo.nameWithOwner;
    // The discussion may have changed the issue a moment ago, and the builder only
    // knows what it is given. Without a change, this answers with the card as it is.
    const [latest, { comments }] = await Promise.all([readCard({ repo, boardId, number: card.number }), listComments({ repo, number: card.number })]);
    return startAgent(paseo, { card: latest, comments: commentsForAgent(comments), project: card.project, config, prompt: promptFor?.(latest) ?? buildPrompt(latest, repo), goal: "build" });
  };
}

// Agent and thinking level for a new agent in `cwd`, defaulting to the last ones started, or to `picked`.
export function useAgentPicker(cwd: string, picked?: { agent: string; thinking: string | null }) {
  const paseo = usePaseo();
  const settings = useSettings(boardSettings);
  const query = useQuery({
    queryKey: ["agents", cwd],
    queryFn: () => loadAgentOptions(paseo, cwd),
    refetchInterval: (query) => (query.state.data?.loading ? 2_000 : false),
  });
  const [pickedAgent, setAgent] = useState<string | null>(picked?.agent ?? null);
  const [pickedThinking, setThinking] = useState<string | null>(picked?.thinking ?? null);

  const options = query.data?.options ?? [];
  const saved = settings.status === "ready" ? settings.values : null;
  const { agent, thinking, config } = choose(options, pickedAgent ?? saved?.agent, pickedThinking ?? saved?.thinking);

  const remember = () => {
    if (settings.status !== "ready" || !agent) return;
    const values = { ...settings.values, agent: agent.value, thinking: thinking ?? settings.values.thinking };
    if (values.agent !== settings.values.agent || values.thinking !== settings.values.thinking) {
      void settings.save(values, settings.revision);
    }
  };

  return { query, options, agent, thinking, config, setAgent, setThinking, remember };
}

type Picker = ReturnType<typeof useAgentPicker>;

// The agent and thinking level, as two buttons that open a menu.
export function AgentButtons({ theme, picker, onOpen }: { theme: Theme; picker: Picker; onOpen(id: string, button: View | null): void }) {
  const { query, agent, thinking } = picker;
  if (!agent) {
    return (
      <Text style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 13 }}>
        {query.isError ? errorMessage(query.error) : query.isLoading || query.data?.loading ? "Loading agents…" : "No agents are ready on this host."}
      </Text>
    );
  }
  return (
    <>
      <MenuButton theme={theme} label={agent.label} accessibilityLabel="Agent" onOpen={(button) => onOpen("agent", button)} />
      {thinking ? (
        <MenuButton
          theme={theme}
          icon="Brain"
          label={agent.thinking.find((t) => t.value === thinking)?.label ?? thinking}
          accessibilityLabel="Thinking"
          onOpen={(button) => onOpen("thinking", button)}
        />
      ) : null}
    </>
  );
}

type Choices = Record<string, { options: Choice[]; selected: string; onSelect(value: string): void }>;
export const agentChoices = ({ options, agent, thinking, setAgent, setThinking }: Picker): Choices => ({
  agent: { options, selected: agent?.value ?? "", onSelect: setAgent },
  thinking: { options: agent?.thinking ?? [], selected: thinking ?? "", onSelect: setThinking },
});

// Drawn at the root of the card: inside a panel a menu would be clipped.
function choiceMenu(theme: Theme, menu: ReturnType<typeof useMenu>, choices: Choices): ReactNode {
  const open = menu.menu && choices[menu.menu.id];
  if (!menu.menu || !open) return null;
  return <Menu theme={theme} menu={menu.menu} options={open.options} selected={[open.selected]} onSelect={open.onSelect} onClose={menu.close} />;
}

// What you typed per issue and didn't send, so closing the card doesn't lose it.
export const unsent = new Map<string, string>();
export function useUnsent(key: string) {
  const [text, setText] = useState(unsent.get(key) ?? "");
  const set = (value: string) => {
    if (value) unsent.set(key, value);
    else unsent.delete(key);
    setText(value);
  };
  return [text, set] as const;
}

// The field that talks to an agent about the issue. The first message starts the chat,
// later ones go to it, so you can have something changed without leaving the issue.
export function useChatField({
  theme,
  compact,
  card,
  rootRef,
  active,
  focus,
  slim,
  agentId,
  waiting,
  onStarted,
  onShow,
}: {
  theme: Theme;
  compact: boolean;
  card: BoardCard;
  rootRef: RefObject<View | null>;
  // On screen, so it gets the images you paste.
  active: boolean;
  // Ready to type in as soon as it shows.
  focus: boolean;
  // Little room: a single line until you tap it.
  slim: boolean;
  // The chat your message goes to; null starts one.
  agentId: string | null;
  // The chat of a new issue is on its way, so don't start another.
  waiting: boolean;
  onStarted(agentId: string): void;
  onShow(): void;
}): { status: ReactNode; field: ReactNode; folded: ReactNode; menu: ReactNode; typed: boolean } {
  const paseo = usePaseo();
  const toast = useToast();
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(card.project.projectRootPath);
  const agent = useAgent(agentId ?? "");
  const [message, setMessage] = useUnsent(card.key);
  const [opened, setOpened] = useState(message !== "");
  const folded = slim && !opened;
  // Only the tap that opens it brings up the keyboard, not coming back to it later.
  const tapped = useRef(false);
  useEffect(() => void (tapped.current = false));
  const images = useAttachments(active, toast.error);
  const sent = () => {
    setMessage("");
    images.clear();
    setOpened(false);
  };
  const listComments = useRpc(listCommentsRpc);
  const start = useMutation({
    mutationFn: async (config: AgentConfig) =>
      startAgent(paseo, {
        comments: commentsForAgent((await listComments({ repo: card.repo.nameWithOwner, number: card.number })).comments),
        card,
        project: card.project,
        config: { ...config, systemPrompt: discussInstructions({ repo: card.repo.nameWithOwner, number: card.number }) },
        prompt: message.trim() || "What do you think of this issue?",
        goal: "discuss",
        images: images.images,
      }),
    onSuccess: (id) => {
      picker.remember();
      sent();
      onStarted(id);
    },
    onError: (error) => toast.error(`Couldn't start the chat: ${errorMessage(error)}`),
  });
  const working = agent?.status === "running" || agent?.status === "initializing";
  const say = useMutation({
    // Queued, as the default would stop an answer, or the write-up of a new issue, halfway.
    mutationFn: (id: string) => paseo.agents.ref(id).send(message.trim(), { images: images.images, activeTurnBehavior: "queue" }),
    onSuccess: () => {
      sent();
      if (working) toast.show("Sent. It's next, after the current answer.");
    },
    onError: (error) => toast.error(`Couldn't send your message: ${errorMessage(error)}`),
  });
  const pending = start.isPending || say.isPending;
  const ready = !pending && !waiting && (agentId ? message.trim() !== "" : !!picker.config);
  const send = () => {
    if (!ready) return;
    if (agentId) say.mutate(agentId);
    else start.mutate(picker.config!);
  };

  const status = agentId || waiting ? <ChatStatus theme={theme} agentId={agentId} onShow={onShow} /> : null;
  const line = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Write a message"
      onPress={() => {
        tapped.current = true;
        setOpened(true);
      }}
      style={{ justifyContent: "center", minHeight: 44, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14 }} numberOfLines={1}>
        {message.trim() || "Ask or change…"}
      </Text>
    </Pressable>
  );
  const field = folded ? line : (
    <View>
      <View style={{ gap: 8, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
        {images.images.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 6 }}>
            <AttachmentThumbs theme={theme} attachments={images} />
          </View>
        ) : null}
        <TextInput
          accessibilityLabel="Your message"
          value={message}
          onChangeText={setMessage}
          editable={!pending}
          multiline
          // On a phone the keyboard would cover the card, unless you tapped the field.
          autoFocus={(focus && !compact) || tapped.current}
          placeholder="Ask a question, or say what should change"
          placeholderTextColor={theme.colors.foregroundMuted}
          onKeyPress={(event) => {
            // Enter sends, as in a chat; Shift+Enter, and Enter on a phone, starts a new line.
            const { key, shiftKey, isComposing } = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
            if (!isWeb || compact || key !== "Enter" || shiftKey || isComposing) return;
            event.preventDefault();
            if (message.trim()) send();
          }}
          style={[
            // Grows with what you type, up to about eight lines.
            { height: Math.min(180, Math.max(48, 12 + 21 * message.split("\n").length)), padding: 6, color: theme.colors.foreground, fontSize: 15, lineHeight: 21, textAlignVertical: "top" },
            // The box around it already shows where you type.
            isWeb ? ({ outlineStyle: "none" } as object) : null,
          ]}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {canAttach ? <IconButton theme={theme} icon="ImagePlus" size={16} accessibilityLabel="Add images" onPress={images.pick} /> : null}
          {agentId || waiting ? null : <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto" }}>
            {slim ? <IconButton theme={theme} icon="ChevronDown" size={16} accessibilityLabel="Make the field small" onPress={() => setOpened(false)} /> : null}
            <Button theme={theme} label={start.isPending ? "Starting…" : "Send"} icon="ArrowUp" accessibilityLabel="Send" primary disabled={!ready} onPress={send} />
          </View>
        </View>
      </View>
    </View>
  );
  return {
    status,
    field,
    // The field's stand-in on a tab you aren't on: two real ones would take each other's focus.
    folded: line,
    menu: choiceMenu(theme, menu, agentChoices(picker)),
    typed: message.trim() !== "",
  };
}

// Under an archived build: goes on with it. Your message wakes the chat itself while its worktree is
// still there; otherwise a new agent takes over on the branch of the pull request.
export function useContinueBuild({ theme, card, boardId, rootRef, agentId, pull, onStarted }: {
  theme: Theme;
  card: BoardCard;
  boardId: string | null;
  rootRef: RefObject<View | null>;
  // The archived chat, or null when there is nothing to go on with.
  agentId: string | null;
  pull: PullRef | null;
  onStarted(agentId: string): void;
}): { field: ReactNode; menu: ReactNode; typed: boolean; focus(): void } {
  const paseo = usePaseo();
  const toast = useToast();
  const menu = useMenu(rootRef);
  const readCard = useRpc(updateCardRpc);
  const listComments = useRpc(listCommentsRpc);
  const picker = useAgentPicker(card.project.projectRootPath);
  const repo = card.repo.nameWithOwner;
  const [message, setMessage] = useUnsent(`continue ${card.key}`);
  const fieldRef = useRef<{ focus(): void } | null>(null);
  // The field may only be drawn by the press that asks for this.
  const [focused, setFocused] = useState(0);
  useEffect(() => void (focused && fieldRef.current?.focus()), [focused]);
  const go = useMutation({
    mutationFn: async ({ agentId, config }: { agentId: string; config: AgentConfig }) => {
      const extra = message.trim();
      const agent = paseo.agents.ref(agentId);
      try {
        await agent.send(extra || "Go on where you stopped. If you were waiting for something, check whether it is there now.");
        return agentId;
      } catch (error) {
        if (!/directory does not exist/i.test(errorMessage(error))) throw error;
      }
      const [latest, { comments }, lastAnswer] = await Promise.all([
        readCard({ repo, boardId, number: card.number }),
        listComments({ repo, number: card.number }),
        // Worth having, but not worth failing for.
        agent.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true }).then(
          ({ entries }) => {
            const last = entries.map(({ item }) => item).findLast((item) => item.type === "assistant_message");
            return last ? last.text.slice(-MAX_ANSWER) : null;
          },
          () => null,
        ),
      ]);
      const prompt = [continuePrompt(latest, repo, pull, lastAnswer), extra].filter(Boolean).join("\n\n");
      const id = await startAgent(paseo, { card: latest, comments: commentsForAgent(comments), project: card.project, config, prompt, goal: "build", branch: pull?.branch });
      picker.remember();
      return id;
    },
    onSuccess: (id) => {
      setMessage("");
      onStarted(id);
    },
    onError: (error) => toast.error(`Couldn't go on with the build: ${errorMessage(error)}`),
  });
  const off = !agentId || !picker.config || go.isPending;
  return {
    typed: message.trim() !== "",
    focus: () => setFocused((times) => times + 1),
    menu: choiceMenu(theme, menu, agentChoices(picker)),
    field: (
      <View style={{ gap: 8, margin: 12, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
        <TextInput
          ref={fieldRef as never}
          accessibilityLabel="Message for the builder"
          value={message}
          onChangeText={setMessage}
          editable={!go.isPending}
          multiline
          placeholder="Go on with this build. Anything to add? (optional)"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={[
            { height: Math.min(180, Math.max(48, 12 + 21 * message.split("\n").length)), padding: 6, color: theme.colors.foreground, fontSize: 15, lineHeight: 21, textAlignVertical: "top" },
            isWeb ? ({ outlineStyle: "none" } as object) : null,
          ]}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />
          <View style={{ marginLeft: "auto" }}>
            <Button theme={theme} label={go.isPending ? "Starting…" : "Continue"} accessibilityLabel="Continue this build" icon="Hammer" color={GREEN} disabled={off} onPress={() => agentId && picker.config && go.mutate({ agentId, config: picker.config })} />
          </View>
        </View>
      </View>
    ),
  };
}
// Enough to say why it stopped.
const MAX_ANSWER = 4_000;

// The big green button. One press builds; the arrow beside it has the options.
export function useBuild({
  theme,
  card,
  boardId,
  rootRef,
  writing,
  built,
  small,
  onStarted,
  onShow,
}: {
  theme: Theme;
  card: BoardCard;
  boardId: string | null;
  rootRef: RefObject<View | null>;
  // The issue is still being written up, so there is nothing to build from yet.
  writing: boolean;
  // There is a build already: the button then goes there, under this name.
  built: string | null;
  // Beside the tabs, with the options below them. A build has a tab there, so nothing leads to it.
  small: boolean;
  onStarted(agentId: string): void;
  onShow(): void;
}): { button: ReactNode; options: ReactNode; menu: ReactNode; typed: boolean; open: boolean; openOptions(): void } {
  const startBuild = useStartBuild(boardId);
  const toast = useToast();
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(card.project.projectRootPath);
  const repo = card.repo.nameWithOwner;
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useUnsent(`build ${card.key}`);
  // Your version of the standard text, once you edit it.
  const [edited, setEdited] = useState<string | null>(null);
  const [showStandard, setShowStandard] = useState(false);
  const promptFor = (latest: Card) => [(edited ?? buildPrompt(latest, repo)).trim(), extra.trim()].filter(Boolean).join("\n\n");
  const scheduled = useSchedules().get(card.key);
  const schedules = useScheduleActions((error) => toast.error(`Couldn't update the schedule: ${errorMessage(error)}`));
  // Fixed when the options open, so "In 1 hour" doesn't drift while you type.
  const [presets, setPresets] = useState(() => schedulePresets());
  const [when, setWhen] = useState(NOW);
  const later = presets.find((p) => p.at === when);

  const start = useMutation({
    mutationFn: (config: AgentConfig) => startBuild(card, config, promptFor),
    onSuccess: (agentId) => {
      picker.remember();
      if (scheduled) schedules.cancel.mutate(scheduled);
      setExtra("");
      setOpen(false);
      onStarted(agentId);
    },
    onError: (error) => toast.error(`Couldn't start the build: ${errorMessage(error)}`),
  });
  const schedule = (config: AgentConfig, at: string) => {
    const { projectId, projectRootPath } = card.project;
    const { key: _key, repo: _repo, project: _project, ...data } = card;
    schedules.create.mutate(
      { repo, card: data, runAt: at, project: { projectId, projectRootPath }, config: { ...config }, prompt: promptFor(card), boardId },
      {
        onSuccess: () => {
          picker.remember();
          toast.show(`${cardRef(card)} starts at ${runAtLabel(at)}.`);
          setExtra("");
          setWhen(NOW);
          setOpen(false);
        },
      },
    );
  };
  const pending = start.isPending || schedules.create.isPending;
  const ready = !!picker.config && !pending && !writing;
  const run = () => {
    if (!ready) return;
    if (open && later) schedule(picker.config!, later.at);
    else start.mutate(picker.config!);
  };
  // With the options open, the button always starts what they say.
  const show = !!built && !open && !pending;
  const label = show ? built : pending ? "Starting…" : open && later ? "Schedule build" : built ? "Start another build" : "Start build";
  const shortLabel = pending ? "Starting…" : open && later ? "Schedule" : "Start build";
  const off = !show && !ready;
  const openOptions = () => {
    setPresets(schedulePresets());
    setWhen(NOW);
    setOpen(true);
  };

  const button =
    small && show ? null : (
      <View style={{ flexDirection: "row", gap: 1, borderRadius: small ? 8 : 10, overflow: "hidden", opacity: off ? 0.5 : 1 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: off }}
          disabled={off}
          onPress={show ? onShow : run}
          style={({ pressed }) => ({ ...(small ? { minHeight: 40, paddingHorizontal: 12, gap: 6 } : { flex: 1, paddingVertical: 13, gap: 8 }), flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: GREEN, opacity: pressed ? 0.8 : 1 })}
        >
          <Icon name={show ? "ArrowRight" : open && later ? "Clock" : "Hammer"} size={small ? 14 : 16} color="#ffffff" />
          <Text style={{ color: "#ffffff", fontSize: small ? 13 : 15, fontWeight: "600" }}>{small ? shortLabel : label}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Hide the build options" : "Build options"}
          accessibilityState={{ expanded: open }}
          disabled={pending}
          onPress={() => (open ? setOpen(false) : openOptions())}
          style={({ pressed }) => ({ width: small ? 40 : 48, alignItems: "center", justifyContent: "center", backgroundColor: GREEN, opacity: pressed ? 0.8 : 1 })}
        >
          <Icon name={open ? "ChevronUp" : "ChevronDown"} size={16} color="#ffffff" />
        </Pressable>
      </View>
    );
  // Agents still loading are worth a line beside the button, but not one that pushes the tabs' content down.
  const agents = open || (!picker.agent && !(small && (picker.query.isPending || picker.query.data?.loading)));
  const options = scheduled || agents ? (
    <View style={{ gap: 10 }}>
      {scheduled ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ScheduleBadge theme={theme} schedule={scheduled} long />
          </View>
          <Button
            theme={theme}
            label={scheduled.error ? "Dismiss" : "Cancel"}
            accessibilityLabel={scheduled.error ? "Dismiss the failed schedule" : "Cancel the scheduled start"}
            disabled={schedules.cancel.isPending}
            onPress={() => schedules.cancel.mutate(scheduled)}
          />
        </View>
      ) : null}
      {agents ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />
          {open ? <MenuButton theme={theme} icon="Clock" label={later?.label ?? "Now"} accessibilityLabel="When" active={!!later} onOpen={(button) => menu.open("when", button)} /> : null}
        </View>
      ) : null}
      {open ? (
        <>
          <TextInput
            accessibilityLabel="Extra instructions for the build"
            value={extra}
            onChangeText={setExtra}
            multiline
            placeholder="Anything to add? (optional)"
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{ ...inputStyle(theme, true), minHeight: 70, height: 70, fontSize: 13, lineHeight: 19 }}
          />
          <View style={{ flexDirection: "row" }}>
            <IconButton
              theme={theme}
              icon={showStandard ? "ChevronDown" : "ChevronRight"}
              label="Standard text"
              accessibilityLabel={showStandard ? "Hide the standard text" : "Show the standard text"}
              onPress={() => setShowStandard(!showStandard)}
            />
          </View>
          {showStandard ? (
            <TextInput
              accessibilityLabel="Standard text"
              value={edited ?? buildPrompt(card, repo)}
              onChangeText={setEdited}
              multiline
              style={{ ...inputStyle(theme, true), height: 150, fontSize: 13, lineHeight: 19 }}
            />
          ) : null}
        </>
      ) : null}
    </View>
  ) : null;
  const choices: Choices = {
    ...agentChoices(picker),
    when: { options: [{ value: NOW, label: "Now" }, ...presets.map((p) => ({ value: p.at, label: p.label }))], selected: when, onSelect: setWhen },
  };
  return { button, options, menu: choiceMenu(theme, menu, choices), typed: extra.trim() !== "", open: open || pending, openOptions };
}
