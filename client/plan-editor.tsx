import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, useContext, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Fields, Plan, PlanInput } from "../shared/board";
import { type Every, firstRun, isWall, UNITS, wallOf } from "../shared/recurring";
import { Button, CheckBox, errorMessage, GREEN, IconButton, inputStyle, PriorityTag, TextAction, type Theme, Touch, TypeTag } from "./controls";
import { useEscape } from "./escape";
import { MenuButton } from "./filter-bar";
import { useKeyboardInset } from "./keyboard";
import { Menu, type MenuOption, useMenu } from "./menu";
import { nextLabel } from "./plans";
import { RepoIcon } from "./repo-icon";
import { AgentButtons, agentChoices, useAgentPicker } from "./start-agent";
import type { BoardRepo } from "./use-boards";
import { usePlanActions } from "./use-plans";
import { isWeb } from "./web";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

type Draft = {
  title: string;
  body: string;
  type: string | null;
  priority: string | null;
  labels: string[];
  repos: string[];
  count: string;
  unit: Every["unit"];
  // Null follows the period (a new plan) or stays as it was.
  start: string | null;
  build: boolean;
};

const EMPTY: Draft = { title: "", body: "", type: null, priority: null, labels: [], repos: [], count: "1", unit: "month", start: null, build: false };
const draftOf = (plan: Plan): Draft => ({
  title: plan.title,
  body: plan.body,
  type: plan.type,
  priority: plan.priority,
  labels: plan.labels,
  repos: plan.projects.map(({ repo }) => repo),
  count: String(plan.every.count),
  unit: plan.every.unit,
  start: null,
  build: !!plan.build,
});

// What you filled in and didn't save, by plan. On a phone, going back closes the window without asking.
const unsaved = new Map<string, Draft>();

const byName = <T extends { name: string }>(options: T[]) => [...new Map(options.map((option) => [option.name, option])).values()];

// The form for an issue that comes back. Filled in by hand, and the same for every project.
export function PlanEditor({ theme, compact, plan, targets, boardId, onClose }: {
  theme: Theme;
  compact: boolean;
  // Null for a new one.
  plan: Plan | null;
  targets: BoardRepo[];
  boardId: string | null;
  onClose(): void;
}) {
  const toast = useToast();
  const touch = useContext(Touch);
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const keyboard = useKeyboardInset(rootRef);
  const key = plan?.id ?? "";
  const [draft, setDraftState] = useState<Draft>(() => unsaved.get(key) ?? (plan ? draftOf(plan) : EMPTY));
  const [asking, setAsking] = useState<"discard" | "delete" | null>(null);
  const actions = usePlanActions((error) => toast.error(errorMessage(error)));
  const set = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    unsaved.set(key, next);
    setDraftState(next);
  };
  const forget = () => void unsaved.delete(key);

  const chosen = targets.filter(({ repo }) => draft.repos.includes(repo.nameWithOwner));
  // In the plan, but not on the board: its project left Paseo, or didn't load.
  const missing = (plan?.projects ?? []).filter(({ repo }) => !targets.some((t) => t.repo.nameWithOwner === repo));
  const picker = useAgentPicker((chosen[0] ?? targets[0]).project.projectRootPath, plan?.build ?? undefined);

  const count = /^\d{1,3}$/.test(draft.count.trim()) ? Number(draft.count) : 0;
  const every: Every = { count: Math.max(1, count), unit: draft.unit };
  const start = draft.start ?? (plan ? wallOf(new Date(plan.nextAt)) : firstRun(every, new Date()));
  const setEvery = (patch: Pick<Partial<Draft>, "count" | "unit">) => {
    // A plan that goes on with another period starts counting again.
    const next = { count: Math.max(1, Number(patch.count ?? draft.count) || 1), unit: patch.unit ?? draft.unit };
    set({ ...patch, ...(plan ? { start: firstRun(next, new Date(), start.slice(11)) } : {}) });
  };

  const changed = !!plan && JSON.stringify(draft) !== JSON.stringify(draftOf(plan));
  const problem =
    draft.title.trim() === "" ? "Add a title"
    : draft.repos.length === 0 ? "Choose a project"
    : count < 1 ? "Fill in how often"
    : !isWall(start) ? "Fill in a date and time"
    : draft.build && !picker.config ? "No agent is ready"
    : null;
  const busy = actions.save.isPending || actions.remove.isPending;
  const close = () => {
    if (changed && !compact) return setAsking("discard");
    onClose();
  };
  useEscape(close);

  const save = () => {
    if (problem || busy) return;
    const input: PlanInput & { id?: string } = {
      ...(plan ? { id: plan.id } : {}),
      title: draft.title.trim(),
      body: draft.body.trim(),
      type: draft.type,
      priority: draft.priority,
      labels: draft.labels,
      projects: [
        ...chosen.map(({ repo, project }) => ({ repo: repo.nameWithOwner, projectId: project.projectId, projectRootPath: project.projectRootPath })),
        ...missing.filter(({ repo }) => draft.repos.includes(repo)),
      ],
      every,
      // Untouched, it keeps counting from its first time, so the 31st stays the 31st.
      ...(plan && draft.start === null ? { start: plan.start, zone: plan.zone } : { start, zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
      build: draft.build && picker.config ? { config: { ...picker.config }, agent: picker.agent!.value, thinking: picker.thinking ?? null } : null,
      // Where its issues go. Another board you happen to look at doesn't move them.
      boardId: plan ? plan.boardId : boardId,
    };
    actions.save.mutate(input, {
      onSuccess: (saved) => {
        forget();
        toast.show(plan ? "Saved." : `Planned. The first time is ${nextLabel(saved.nextAt)}.`);
        onClose();
      },
    });
  };

  // Choices from all projects it is for. One that lacks a value leaves it out.
  const offered = chosen.length > 0 ? chosen : targets;
  const types = byName(offered.flatMap(({ fields }) => fields.types));
  const priorities = byName(offered.flatMap(({ fields }) => fields.priorities));
  const labels = byName(offered.flatMap(({ fields }) => fields.labels));
  const lacks = ({ fields }: { fields: Fields }) =>
    (draft.type !== null && !fields.types.some(({ name }) => name === draft.type)) ||
    (draft.priority !== null && !fields.priorities.some(({ name }) => name === draft.priority)) ||
    draft.labels.some((label) => !fields.labels.some(({ name }) => name === label));
  const incomplete = chosen.filter(lacks).map(({ project }) => project.projectDisplayName);

  const agents = agentChoices(picker);
  const menus: Record<string, { options: MenuOption[]; selected: string[]; multiple?: boolean; onSelect(value: string): void }> = {
    unit: { options: UNITS.map((unit) => ({ value: unit, label: unitLabel(unit, count) })), selected: [draft.unit], onSelect: (value) => setEvery({ unit: value as Every["unit"] }) },
    type: {
      options: [{ value: "", label: "None" }, ...types.map((type) => ({ value: type.name, label: type.name, icon: <TypeTag type={type} /> }))],
      selected: [draft.type ?? ""],
      onSelect: (value) => set({ type: value || null }),
    },
    priority: {
      options: [{ value: "", label: "None" }, ...priorities.map((priority) => ({ value: priority.name, label: priority.name, icon: <PriorityTag priority={priority} /> }))],
      selected: [draft.priority ?? ""],
      onSelect: (value) => set({ priority: value || null }),
    },
    labels: {
      options: labels.map(({ name, color }) => ({ value: name, label: name, color: `#${color}` })),
      selected: draft.labels,
      multiple: true,
      onSelect: (value) => set({ labels: toggle(draft.labels, value) }),
    },
    agent: { ...agents.agent, selected: [agents.agent.selected] },
    thinking: { ...agents.thinking, selected: [agents.thinking.selected] },
  };
  const openMenu = menu.menu ? menus[menu.menu.id] : undefined;
  const text = { color: theme.colors.foreground, fontSize: 13 };
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };
  const all = targets.every(({ repo }) => draft.repos.includes(repo.nameWithOwner));
  const row = touch ? 44 : 34;

  const projectRow = (repo: string, name: string, icon: ReactNode) => {
    const checked = draft.repos.includes(repo);
    return (
      <Pressable
        key={repo}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        aria-checked={checked}
        accessibilityLabel={name}
        onPress={() => set({ repos: toggle(draft.repos, repo) })}
        style={({ pressed }) => ({
          flexBasis: compact ? "100%" : "47%",
          flexGrow: 1,
          maxWidth: compact ? "100%" : "49.2%",
          minHeight: row,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: checked ? theme.colors.accent : theme.colors.border,
          backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
        })}
      >
        <CheckBox theme={theme} checked={checked} />
        {icon}
        <Text style={{ ...text, flexShrink: 1 }} numberOfLines={1}>
          {name}
        </Text>
      </Pressable>
    );
  };

  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 10, alignItems: "center", justifyContent: "center", padding: compact ? 0 : 24 }}>
      <Pressable accessibilityLabel="Close the planned issue" onPress={close} style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }} />
      <View
        accessibilityLabel={plan ? "Planned issue" : "Plan new issue"}
        style={{
          width: "100%",
          maxWidth: 720,
          height: compact ? "100%" : undefined,
          maxHeight: "100%",
          overflow: "hidden",
          paddingBottom: keyboard.clear,
          borderRadius: compact ? 0 : 14,
          borderWidth: compact ? 0 : 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 20, paddingRight: 12, paddingVertical: compact ? 2 : 12, minHeight: compact ? 48 : undefined, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
          <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 15, fontWeight: "600" }} numberOfLines={1}>
            {plan ? "Planned issue" : "Plan new issue"}
          </Text>
          {plan ? (
            <>
              <IconButton theme={theme} icon={plan.paused ? "Play" : "Pause"} size={16} accessibilityLabel={plan.paused ? "Resume this plan" : "Pause this plan"} onPress={() => !actions.pause.isPending && actions.pause.mutate(plan)} />
              <IconButton theme={theme} icon="Trash2" size={16} accessibilityLabel="Delete this plan" onPress={() => setAsking("delete")} />
            </>
          ) : null}
          {compact ? null : <IconButton theme={theme} icon="X" size={20} accessibilityLabel="Close" onPress={close} />}
        </View>
        <ScrollView style={{ flexGrow: 0, flexShrink: 1, ...(compact ? { flexGrow: 1 } : {}) }} contentContainerStyle={{ gap: 18, padding: compact ? 16 : 20 }} keyboardShouldPersistTaps="handled">
          {plan ? <Status theme={theme} plan={plan} running={plan.busy || actions.run.isPending} onRun={() => actions.run.mutate(plan)} /> : null}
          <View style={{ gap: 10 }}>
            <TextInput accessibilityLabel="Title" value={draft.title} onChangeText={(title) => set({ title })} maxLength={256} autoFocus={!plan && !compact} placeholder="Title" placeholderTextColor={theme.colors.foregroundMuted} style={{ ...inputStyle(theme), fontSize: 16, fontWeight: "600" }} />
            <TextInput
              accessibilityLabel="Description"
              value={draft.body}
              onChangeText={(body) => set({ body })}
              multiline
              placeholder="Description, in Markdown. Use - [ ] for tasks."
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ ...inputStyle(theme, true), height: Math.min(260, Math.max(120, 24 + 20 * draft.body.split("\n").length)), lineHeight: 20 }}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {types.length > 0 ? <MenuButton theme={theme} icon="Shapes" label={draft.type ?? "Add type"} accessibilityLabel="Type" active={draft.type !== null} onOpen={(button) => menu.open("type", button)} /> : null}
              {priorities.length > 0 ? <MenuButton theme={theme} icon="Flag" label={draft.priority ?? "Add priority"} accessibilityLabel="Priority" active={draft.priority !== null} onOpen={(button) => menu.open("priority", button)} /> : null}
              {labels.length > 0 ? <MenuButton theme={theme} icon="Tag" label={draft.labels.join(", ") || "Add label"} accessibilityLabel="Labels" active={draft.labels.length > 0} onOpen={(button) => menu.open("labels", button)} /> : null}
            </View>
            {incomplete.length > 0 ? <Text style={muted}>Not every project has these. Left out for {incomplete.join(", ")}.</Text> : null}
          </View>

          <Section theme={theme} title="Projects" trailing={targets.length > 1 ? <TextAction theme={theme} label={all ? "Select none" : "Select all"} accessibilityLabel={all ? "Select no projects" : "Select all projects"} onPress={() => set({ repos: all ? [] : [...new Set([...draft.repos, ...targets.map(({ repo }) => repo.nameWithOwner)])] })} /> : null}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {[...targets]
                .sort((a, b) => a.project.projectDisplayName.localeCompare(b.project.projectDisplayName))
                .map(({ project, repo }) => projectRow(repo.nameWithOwner, project.projectDisplayName, <RepoIcon project={project} name={project.projectDisplayName} />))}
              {missing.map(({ repo }) => projectRow(repo, `${repo.split("/")[1]} (not in Paseo)`, null))}
            </View>
          </Section>

          <Section theme={theme} title="Repeat">
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <Text style={text}>Every</Text>
              <TextInput accessibilityLabel="How many" value={draft.count} onChangeText={(count) => setEvery({ count: count.replace(/\D/g, "").slice(0, 3) })} keyboardType="number-pad" selectTextOnFocus style={{ ...inputStyle(theme), width: 56, paddingVertical: 6, textAlign: "center" }} />
              <MenuButton theme={theme} label={unitLabel(draft.unit, count)} accessibilityLabel="Period" onOpen={(button) => menu.open("unit", button)} />
              <Text style={{ ...text, marginLeft: compact ? 0 : 12 }}>{plan ? "Next time" : "First time"}</Text>
              <DateField theme={theme} value={start} label={plan ? "Next time" : "First time"} onChange={(start) => set({ start })} />
            </View>
            <Text style={muted}>A project whose last issue is still open is skipped, so they don't pile up.</Text>
          </Section>

          <Section theme={theme} title="When it's time">
            <Choice theme={theme} selected={!draft.build} label="Only create the issue" onPress={() => set({ build: false })} />
            <Choice theme={theme} selected={draft.build} label="Create it and start the build" onPress={() => set({ build: true })} />
            {draft.build ? (
              <View style={{ gap: 8, paddingLeft: 26 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />
                </View>
                <Text style={muted}>One project at a time: the next build starts when the one before stops.</Text>
              </View>
            ) : null}
          </Section>
        </ScrollView>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: compact ? 16 : 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
          {asking === "discard" ? (
            <>
              <Text style={{ ...text, flex: 1 }}>Discard your changes?</Text>
              <Button theme={theme} label="Keep editing" onPress={() => setAsking(null)} />
              <Button theme={theme} label="Discard" icon="Trash2" primary onPress={() => (forget(), onClose())} />
            </>
          ) : asking === "delete" ? (
            <>
              <Text style={{ ...text, flex: 1 }}>Delete this plan? Its issues stay.</Text>
              <Button theme={theme} label="Keep it" onPress={() => setAsking(null)} />
              <Button
                theme={theme}
                label="Delete plan"
                icon="Trash2"
                primary
                disabled={busy}
                onPress={() => plan && actions.remove.mutate(plan, { onSuccess: () => (forget(), toast.show("Deleted the plan."), onClose()) })}
              />
            </>
          ) : (
            <>
              <Text style={{ ...muted, flex: 1 }} numberOfLines={1}>
                {problem ?? (changed ? "Unsaved changes" : "")}
              </Text>
              <Button theme={theme} label="Cancel" disabled={busy} onPress={() => (forget(), onClose())} />
              <Button theme={theme} label={actions.save.isPending ? "Saving…" : plan ? "Save" : "Plan issue"} icon={plan ? "Check" : "Repeat"} color={GREEN} disabled={!!problem || busy || (!!plan && !changed && !picksAgent(plan, picker))} onPress={save} />
            </>
          )}
        </View>
      </View>
      {menu.menu && openMenu ? <Menu theme={theme} menu={menu.menu} {...openMenu} key={menu.menu.id} onClose={menu.close} /> : null}
    </View>
  );
}

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
const unitLabel = (unit: Every["unit"], count: number) => (count === 1 ? unit : `${unit}s`);
// Another agent for a plan that builds: kept by the picker, not in the draft.
const picksAgent = (plan: Plan, { agent, thinking }: ReturnType<typeof useAgentPicker>) => !!plan.build && !!agent && (agent.value !== plan.build.agent || (thinking ?? null) !== plan.build.thinking);

function Section({ theme, title, trailing, children }: { theme: Theme; title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 20 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

function Choice({ theme, selected, label, onPress }: { theme: Theme; selected: boolean; label: string; onPress(): void }) {
  const touch = useContext(Touch);
  const color = selected ? theme.colors.accent : theme.colors.foregroundMuted;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected} accessibilityLabel={label} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: touch ? 40 : 26 }}>
      <View style={{ width: 16, height: 16, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: color }}>
        {selected ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} /> : null}
      </View>
      <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

// For the browser's own icon in the field.
const isDark = (hex: string) => /^#[0-7]/.test(hex);

// The browser's own date and time picker. Plugins get none in the phone apps, so there you type it.
function DateField({ theme, value, label, onChange }: { theme: Theme; value: string; label: string; onChange(wall: string): void }) {
  const style = { ...inputStyle(theme), paddingVertical: 6, paddingHorizontal: 10 };
  const [typed, setTyped] = useState<string | null>(null);
  if (isWeb) {
    return (
      <input
        type="datetime-local"
        aria-label={label}
        value={value}
        onChange={(event) => onChange((event.target as unknown as { value: string }).value)}
        style={{ color: theme.colors.foreground, backgroundColor: theme.colors.surface1, border: `1px solid ${theme.colors.border}`, borderRadius: 8, padding: "6px 10px", fontSize: 14, fontFamily: "inherit", colorScheme: isDark(theme.colors.surface0) ? "dark" : "light" }}
      />
    );
  }
  return (
    <TextInput
      accessibilityLabel={label}
      value={typed ?? value.replace("T", " ")}
      onChangeText={(text) => {
        setTyped(text);
        onChange(text.trim().replace(" ", "T"));
      }}
      onBlur={() => setTyped(null)}
      placeholder="2027-02-28 09:00"
      placeholderTextColor={theme.colors.foregroundMuted}
      style={{ ...style, minWidth: 160 }}
    />
  );
}

// How the last time went, and a way to not wait for the next.
function Status({ theme, plan, running, onRun }: { theme: Theme; plan: Plan; running: boolean; onRun(): void }) {
  return (
    <View style={{ gap: 6, padding: 12, borderRadius: 10, backgroundColor: theme.colors.surface1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }}>{plan.paused ? "Paused: nothing is created until you resume it." : plan.results.length > 0 ? "Last time" : "Nothing created yet."}</Text>
        <Button theme={theme} label={running ? "Creating…" : "Create now"} icon="Play" disabled={running} onPress={onRun} />
      </View>
      {plan.results.map(({ repo, state, number, message }) => (
        <View key={repo} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={state === "created" ? "CircleCheck" : state === "skipped" ? "CircleSlash" : "TriangleAlert"} size={13} color={state === "failed" ? theme.colors.statusDanger : state === "created" ? theme.colors.statusSuccess : theme.colors.foregroundMuted} />
          <Text style={{ flex: 1, color: state === "failed" ? theme.colors.statusDanger : theme.colors.foregroundMuted, fontSize: 12 }} numberOfLines={3}>
            {repo.split("/")[1]}: {state === "created" ? `created #${number}` : state === "skipped" ? `skipped, #${number} is still open` : message}
          </Text>
        </View>
      ))}
    </View>
  );
}
