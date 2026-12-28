import type { PaseoAgentConfig, PaseoApi } from "./paseo-types";
import { usePaseo, useSettings } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { boardSettings, type Card } from "../shared/board";
import { type AgentConfig, startAgent } from "../shared/start-agent";
import { runAtLabel, schedulePresets } from "../shared/time";
import { Button, errorMessage, IconButton, inputStyle, RepoTag, ScheduleBadge, type Theme } from "./controls";
import { MenuButton } from "./filter-bar";
import { canAttachImages, ImageThumbs, useImages } from "./images";
import { Menu, useMenu } from "./menu";
import { type BoardCard, cardRef, repoName, useScheduleActions, useSchedules } from "./use-boards";
import { isWeb, useEscape } from "./web";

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
  const readyIds = new Set(ready.map((entry) => entry.provider));
  const models = new Map<string, { entry: (typeof ready)[number]; model: Model }>(
    ready.flatMap((entry) => (entry.models ?? []).map((model) => [`${entry.provider}/${model.id}`, { entry, model }])),
  );
  const profiles = (config.agentProfiles ?? [])
    .filter((profile) => readyIds.has(profile.provider))
    .map((profile) => {
      const key = profile.model ? `${profile.provider}/${profile.model}` : profile.provider;
      const { thinking, defaultThinking } = thinkingOf(models.get(key)?.model);
      return {
        key,
        value: `profile:${profile.id}`,
        label: profile.name,
        config: {
          provider: key,
          modeId: profile.modeId,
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
      config: { provider: key },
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

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

// Starts or schedules an agent on a card. Laid out as the first message of a
// chat; sending it opens the real conversation in Paseo.
export function StartAgentModal({
  theme,
  compact,
  card,
  boardId,
  onClose,
  onStarted,
}: {
  theme: Theme;
  compact: boolean;
  card: BoardCard;
  boardId: string | null;
  onClose(): void;
  onStarted(agentId: string, goal: AgentGoal): void;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(card.project.projectRootPath);
  const [goal, setGoal] = useState<AgentGoal>("build");
  // The standard message of each goal. Switching back and forth loses no edits.
  const [prompts, setPrompts] = useState<Record<AgentGoal, string>>(() => ({
    build: agentPrompt(card, card.repo.nameWithOwner, "build"),
    discuss: agentPrompt(card, card.repo.nameWithOwner, "discuss"),
  }));
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const prompt = [prompts[goal].trim(), message.trim()].filter(Boolean).join("\n\n");
  const images = useImages(true, toast.error);
  const scheduled = useSchedules().get(card.key);
  const schedules = useScheduleActions((error) => toast.error(`Couldn't update the schedule: ${errorMessage(error)}`));
  // Fixed when the view opens, so "In 1 hour" doesn't drift while you type.
  const [presets] = useState(() => schedulePresets());
  const [when, setWhen] = useState(NOW);
  // A conversation needs you there, so only building can be scheduled.
  const later = goal === "build" ? presets.find((p) => p.at === when) : undefined;
  useEscape(onClose);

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
          onClose();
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
  const open = menu.menu ? menus[menu.menu.id] : undefined;
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };

  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 15, alignItems: "center", justifyContent: compact ? "flex-start" : "center", padding: compact ? 0 : 24 }}>
      {/* A stray click doesn't throw away what you typed. */}
      <Pressable
        accessibilityLabel="Close the agent chat"
        onPress={() => !message.trim() && onClose()}
        style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }}
      />
      <View
        style={{
          width: "100%",
          maxWidth: 720,
          maxHeight: "100%",
          overflow: "hidden",
          borderRadius: compact ? 0 : 14,
          borderWidth: compact ? 0 : 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          <GoalToggle theme={theme} goal={goal} onChange={setGoal} />
          <View style={{ flex: 1 }} />
          <Text style={muted}>#{card.number}</Text>
          <RepoTag theme={theme} name={repoName(card)} />
          <IconButton theme={theme} icon="X" size={16} accessibilityLabel="Close" onPress={onClose} />
        </View>

        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, padding: 16 }} keyboardShouldPersistTaps="handled">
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
          {/* Your side of the chat, as Paseo shows it once the agent runs. */}
          <View style={{ alignSelf: "flex-end", width: editing ? "100%" : undefined, maxWidth: editing ? "100%" : "88%", gap: 4 }}>
            {editing ? (
              <TextInput
                accessibilityLabel="Standard message"
                value={prompts[goal]}
                onChangeText={(text) => setPrompts((current) => ({ ...current, [goal]: text }))}
                multiline
                autoFocus
                style={{ ...inputStyle(theme, true), minHeight: 200, lineHeight: 20 }}
              />
            ) : (
              <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderTopRightRadius: 4, backgroundColor: theme.colors.surface2 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }} selectable>
                  {prompts[goal].trim() || "No standard message."}
                </Text>
              </View>
            )}
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <IconButton
                theme={theme}
                icon={editing ? "Check" : "Pencil"}
                label={editing ? "Done" : "Edit"}
                accessibilityLabel={editing ? "Stop editing the standard message" : "Edit the standard message"}
                onPress={() => setEditing(!editing)}
              />
            </View>
          </View>
        </ScrollView>

        <View style={{ padding: 12, paddingTop: 0 }}>
          <View style={{ gap: 8, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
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
              autoFocus={!compact}
              placeholder={goal === "discuss" ? "What do you want to talk about? (optional)" : "Anything to add? (optional)"}
              placeholderTextColor={theme.colors.foregroundMuted}
              onKeyPress={(event) => {
                // Enter sends, as in a chat; Shift+Enter, and Enter on a phone, starts a new line.
                const { key, shiftKey, isComposing } = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
                if (!isWeb || compact || key !== "Enter" || shiftKey || isComposing) return;
                event.preventDefault();
                if (message.trim()) send();
              }}
              style={[
                { minHeight: 72, padding: 6, color: theme.colors.foreground, fontSize: 15, lineHeight: 21, textAlignVertical: "top" },
                // The composer around it already shows where you type.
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
                  label={pending ? "Sending…" : later ? "Schedule" : "Send"}
                  icon={later ? "Clock" : "ArrowUp"}
                  accessibilityLabel={later ? "Schedule the agent" : "Send and start the agent"}
                  primary
                  disabled={!ready}
                  onPress={send}
                />
              </View>
            </View>
          </View>
          {later && images.images.length > 0 ? (
            <Text style={{ ...muted, padding: 6, paddingBottom: 0 }}>Images aren't kept for scheduled starts.</Text>
          ) : null}
        </View>
      </View>
      {menu.menu && open ? <Menu theme={theme} menu={menu.menu} options={open.options} selected={[open.selected]} onSelect={open.onSelect} onClose={menu.close} /> : null}
    </View>
  );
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
