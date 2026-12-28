import type { PaseoAgentConfig, PaseoApi } from "./paseo-types";
import { usePaseo, useSettings } from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { boardSettings, type Card } from "../shared/board";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { runAtLabel, schedulePresets } from "../shared/time";
import { Button, errorMessage, IconButton, inputStyle, ScheduleBadge, type Theme } from "./controls";
import { MenuButton } from "./filter-bar";
import { canAttachImages, ImageThumbs, useImages } from "./images";
import { Menu, useMenu } from "./menu";
import { type BoardCard, cardRef, useScheduleActions, useSchedules } from "./use-boards";
import { isWeb } from "./web";

const NOW = "now";

// "build" goes straight to a pull request; "discuss" talks the issue through first.
export type AgentGoal = "build" | "discuss";
const GOALS = [
  { id: "build", label: "Build", icon: "Hammer" },
  { id: "discuss", label: "Discuss", icon: "MessageCircle" },
] as const;

export function agentPrompt(card: Card, repo: string, goal: AgentGoal = "build"): string {
  const issue = `GitHub issue #${card.number} in ${repo}: ${card.title}\nThe issue is attached.`;
  if (goal === "discuss") {
    return `Let's discuss ${issue}

Don't change anything yet. Read the issue and the code it touches, then tell me briefly whether it is still relevant, how you would approach it and what you need me to decide.

Wait for my go-ahead before you build anything. If we do build it, the pull request's description should include "Closes #${card.number}".`;
  }
  return `Work on ${issue}

When you're done:
Commit your work and open a pull request whose description includes "Closes #${card.number}".`;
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

// Agent and thinking level for a new agent in `cwd`, defaulting to the last ones started.
export function useAgentPicker(cwd: string) {
  const paseo = usePaseo();
  const settings = useSettings(boardSettings);
  const query = useQuery({
    queryKey: ["agents", cwd],
    queryFn: () => loadAgentOptions(paseo, cwd),
    refetchInterval: (query) => (query.state.data?.loading ? 2_000 : false),
  });
  const [pickedAgent, setAgent] = useState<string | null>(null);
  const [pickedThinking, setThinking] = useState<string | null>(null);

  const options = query.data?.options ?? [];
  const saved = settings.status === "ready" ? settings.values : null;
  const agent = options.find((o) => o.value === (pickedAgent ?? saved?.agent)) ?? options[0];
  // A level the new model doesn't have falls back to its default.
  const thinking =
    agent?.thinking.find((t) => t.value === (pickedThinking ?? saved?.thinking))?.value ??
    agent?.defaultThinking ??
    agent?.thinking[0]?.value;
  const config = agent && (thinking ? { ...agent.config, thinkingOptionId: thinking } : agent.config);

  const remember = () => {
    if (settings.status !== "ready" || !agent) return;
    const values = { ...settings.values, agent: agent.value, thinking: thinking ?? settings.values.thinking };
    if (values.agent !== settings.values.agent || values.thinking !== settings.values.thinking) {
      void settings.save(values, settings.revision);
    }
  };

  return { query, options, agent, thinking, config, setAgent, setThinking, remember };
}

export function AgentPicker({ theme, picker }: { theme: Theme; picker: ReturnType<typeof useAgentPicker> }) {
  const { query, options, agent, thinking } = picker;
  if (!agent) {
    return (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
        {query.isError ? errorMessage(query.error) : query.isLoading || query.data?.loading ? "Loading agents…" : "No agents are ready on this host."}
      </Text>
    );
  }
  return (
    <SettingsCard>
      <SettingsSelect
        label="Agent"
        hint="Runs in a new worktree with this issue attached."
        value={agent.value}
        options={options}
        onValueChange={picker.setAgent}
      />
      {thinking ? (
        <SettingsSelect label="Thinking" value={thinking} options={agent.thinking} onValueChange={picker.setThinking} />
      ) : null}
    </SettingsCard>
  );
}

// The chat field at the bottom of an issue. Sending starts the agent and opens
// the real conversation in Paseo. A hook, because the menu has to be drawn at
// the root of the view: inside the panel it would be clipped.
export function useAgentComposer({
  theme,
  compact,
  card,
  boardId,
  rootRef,
  startOpen,
  hidden,
  onStarted,
}: {
  theme: Theme;
  compact: boolean;
  card: BoardCard;
  boardId: string | null;
  rootRef: RefObject<View | null>;
  // Opened with a card's ▶ button: ready to type.
  startOpen: boolean;
  // Out of sight while the issue is being edited; what you typed stays.
  hidden: boolean;
  onStarted(agentId: string, goal: AgentGoal): void;
}): { field: ReactNode; menu: ReactNode; typed: boolean; open(): void } {
  const paseo = usePaseo();
  const toast = useToast();
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(card.project.projectRootPath);
  // A phone has little room, so there it starts as a single line.
  const [open, setOpen] = useState(startOpen || !compact);
  const [focus, setFocus] = useState(startOpen);
  const [goal, setGoal] = useState<AgentGoal>("build");
  // Your version of each goal's standard text, once you edit it.
  const [edited, setEdited] = useState<Partial<Record<AgentGoal, string>>>({});
  const standard = edited[goal] ?? agentPrompt(card, card.repo.nameWithOwner, goal);
  const [showStandard, setShowStandard] = useState(false);
  const [message, setMessage] = useState("");
  const prompt = [standard.trim(), message.trim()].filter(Boolean).join("\n\n");
  const images = useImages(open && !hidden, toast.error);
  const scheduled = useSchedules().get(card.key);
  const schedules = useScheduleActions((error) => toast.error(`Couldn't update the schedule: ${errorMessage(error)}`));
  // Fixed when the view opens, so "In 1 hour" doesn't drift while you type.
  const [presets] = useState(() => schedulePresets());
  const [when, setWhen] = useState(NOW);
  // A conversation needs you there, so only building can be scheduled.
  const later = goal === "build" ? presets.find((p) => p.at === when) : undefined;

  const start = useMutation({
    mutationFn: (config: AgentConfig) => startAgent(paseo, { card, project: card.project, config, prompt, images: images.images }),
    onSuccess: (agentId) => {
      picker.remember();
      if (scheduled) schedules.cancel.mutate(scheduled);
      onStarted(agentId, goal);
    },
    onError: (error) => toast.error(`Couldn't start the agent: ${errorMessage(error)}`),
  });
  const schedule = (config: AgentConfig, at: string) => {
    const { projectId, projectRootPath } = card.project;
    const { key: _key, repo, project: _project, ...data } = card;
    schedules.create.mutate(
      { repo: repo.nameWithOwner, card: data, runAt: at, project: { projectId, projectRootPath }, config: { ...config }, prompt, boardId },
      {
        onSuccess: () => {
          picker.remember();
          toast.show(`${cardRef(card)} starts at ${runAtLabel(at)}.`);
          setMessage("");
          setWhen(NOW);
          images.clear();
        },
      },
    );
  };
  const { agent, config, thinking } = picker;
  const pending = start.isPending || schedules.create.isPending;
  const ready = !!config && !!prompt && !pending;
  const send = () => {
    if (!ready) return;
    if (later) schedule(config, later.at);
    else start.mutate(config);
  };

  const menus: Record<string, { options: Choice[]; selected: string; onSelect(value: string): void }> = {
    agent: { options: picker.options, selected: agent?.value ?? "", onSelect: picker.setAgent },
    thinking: { options: agent?.thinking ?? [], selected: thinking ?? "", onSelect: picker.setThinking },
    when: { options: [{ value: NOW, label: "Now" }, ...presets.map((p) => ({ value: p.at, label: p.label }))], selected: when, onSelect: setWhen },
  };
  const choices = menu.menu ? menus[menu.menu.id] : undefined;
  const box = { borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 };

  const field = (
    <View style={{ display: hidden ? "none" : "flex", gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      {scheduled ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ScheduleBadge theme={theme} schedule={scheduled} long />
          <View style={{ flex: 1 }} />
          <Button
            theme={theme}
            label={scheduled.error ? "Dismiss" : "Cancel"}
            accessibilityLabel={scheduled.error ? "Dismiss the failed schedule" : "Cancel the scheduled start"}
            disabled={schedules.cancel.isPending}
            onPress={() => schedules.cancel.mutate(scheduled)}
          />
        </View>
      ) : null}
      {!open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start agent"
          onPress={() => {
            setFocus(true);
            setOpen(true);
          }}
          style={{ ...box, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12 }}
        >
          <Icon name="Play" size={14} color={theme.colors.accent} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14 }}>Start an agent on this issue</Text>
        </Pressable>
      ) : (
        <View style={{ ...box, gap: 8, padding: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <GoalToggle theme={theme} goal={goal} onChange={setGoal} />
            <View style={{ flex: 1 }} />
            <IconButton
              theme={theme}
              icon={showStandard ? "ChevronDown" : "ChevronRight"}
              label="Standard text"
              accessibilityLabel={showStandard ? "Hide the standard text" : "Show the standard text"}
              onPress={() => setShowStandard(!showStandard)}
            />
            {compact ? <IconButton theme={theme} icon="Minus" size={16} accessibilityLabel="Make the agent field small" onPress={() => setOpen(false)} /> : null}
          </View>
          {showStandard ? (
            <TextInput
              accessibilityLabel="Standard text"
              value={standard}
              onChangeText={(text) => setEdited((current) => ({ ...current, [goal]: text }))}
              multiline
              style={{ ...inputStyle(theme, true), height: 150, fontSize: 13, lineHeight: 19 }}
            />
          ) : null}
          {images.images.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 6 }}>
              <ImageThumbs theme={theme} images={images} />
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Your message"
            value={message}
            onChangeText={setMessage}
            multiline
            autoFocus={focus}
            placeholder={goal === "discuss" ? "What do you want to talk about? (optional)" : "Anything to add for the agent? (optional)"}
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
            {canAttachImages ? (
              <IconButton theme={theme} icon="ImagePlus" size={16} accessibilityLabel="Add images" onPress={images.pick} />
            ) : null}
            {agent ? (
              <>
                <MenuButton theme={theme} label={agent.label} accessibilityLabel="Agent" onOpen={(button) => menu.open("agent", button)} />
                {thinking ? (
                  <MenuButton
                    theme={theme}
                    icon="Brain"
                    label={agent.thinking.find((t) => t.value === thinking)?.label ?? thinking}
                    accessibilityLabel="Thinking"
                    onOpen={(button) => menu.open("thinking", button)}
                  />
                ) : null}
              </>
            ) : (
              <AgentPicker theme={theme} picker={picker} />
            )}
            {goal === "build" ? (
              <MenuButton theme={theme} icon="Clock" label={later?.label ?? "Now"} accessibilityLabel="When" active={!!later} onOpen={(button) => menu.open("when", button)} />
            ) : null}
            <View style={{ marginLeft: "auto" }}>
              <Button
                theme={theme}
                label={pending ? "Sending…" : later ? "Schedule" : goal === "discuss" ? "Discuss" : "Start agent"}
                icon={later ? "Clock" : "ArrowUp"}
                accessibilityLabel={later ? "Schedule the agent" : "Send and start the agent"}
                primary
                disabled={!ready}
                onPress={send}
              />
            </View>
          </View>
          {later && images.images.length > 0 ? (
            <Text style={{ paddingHorizontal: 6, color: theme.colors.foregroundMuted, fontSize: 12 }}>Images aren't kept for scheduled starts.</Text>
          ) : null}
        </View>
      )}
    </View>
  );
  return {
    field,
    menu: menu.menu && choices ? (
      <Menu theme={theme} menu={menu.menu} options={choices.options} selected={[choices.selected]} onSelect={choices.onSelect} onClose={menu.close} />
    ) : null,
    typed: message.trim() !== "",
    open: () => {
      setOpen(true);
      setFocus(true);
    },
  };
}

function GoalToggle({ theme, goal, onChange }: { theme: Theme; goal: AgentGoal; onChange(goal: AgentGoal): void }) {
  return (
    <View style={{ flexDirection: "row", gap: 2, padding: 2, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
      {GOALS.map(({ id, label, icon }) => {
        const selected = id === goal;
        const color = selected ? theme.colors.foreground : theme.colors.foregroundMuted;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onChange(id)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 6,
              backgroundColor: selected ? theme.colors.surface2 : "transparent",
            }}
          >
            <Icon name={icon} size={14} color={color} />
            <Text style={{ color, fontSize: 13, fontWeight: "500" }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
