import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Card, createCardRpc } from "../shared/board";
import { Button, CheckBox, dashed, errorMessage, GREEN, IconButton, inputStyle, PriorityTag, type Theme, TypeTag } from "./controls";
import { PendingCard } from "./card-detail";
import { useEscape } from "./escape";
import { useKeyboardInset } from "./keyboard";
import { MenuButton } from "./filter-bar";
import { AttachmentThumbs, canAttach, useAttachments } from "./images";
import { Menu, type MenuOption, useMenu } from "./menu";
import type { PaseoProject } from "./paseo-types";
import { RepoIcon } from "./repo-icon";
import { unsent, useAgentPicker, useUnsent } from "./start-agent";
import { type BoardCard, boardCard, type BoardRepo, cardRef, useAddDraft } from "./use-boards";
import { isWeb } from "./web";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const UNSENT = "new issue";

// A chat for new issues: type and send. Your message becomes an issue right away and
// this window turns into its card, where you see what an agent makes of it.
// You pick the project first, each time it opens: a wrong guess would go unnoticed.
// What you typed is still there when you return.
export function NewIssue({
  theme,
  compact,
  open,
  targets,
  boardId,
  onClose: close,
  onCreated,
  onOpen,
  followUp,
}: {
  theme: Theme;
  compact: boolean;
  open: boolean;
  // Repos the issue can go to.
  targets: BoardRepo[];
  boardId: string | null;
  onClose(): void;
  onCreated(project: PaseoProject, card: Card): Promise<unknown>;
  onOpen(key: string): void;
  // The issue this goes on from. Another one is another window (`key`).
  followUp: BoardCard | null;
}) {
  const toast = useToast();
  const addDraft = useAddDraft();
  const createCard = useRpc(createCardRpc);
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const keyboard = useKeyboardInset(rootRef);
  const draftKey = followUp ? `follow-up ${followUp.key}` : UNSENT;
  const [text, setText] = useUnsent(draftKey);
  const [unlinked, setUnlinked] = useState(false);
  // The projects it goes to; each gets an issue of its own.
  const [picked, setPicked] = useState<string[]>([]);
  // How far it is, when it goes to several.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pickedLabels, setLabels] = useState<string[]>([]);
  const [pickedType, setType] = useState<string | null>(null);
  const [pickedPriority, setPriority] = useState<string | null>(null);
  // The message on its way to GitHub, while you wait for it. Closing the window stops the waiting only.
  const [sending, setSending] = useState(false);
  const waitingFor = useRef<object | null>(null);
  // On a phone you can go back while it is being created.
  useEffect(() => () => void (waitingFor.current = null), []);
  const attachments = useAttachments(open, toast.error, { text: true, drop: true });
  const chosen = targets.filter((t) => (picked.length > 0 || !followUp ? picked.includes(t.project.projectId) : t.repo.nameWithOwner === followUp.repo.nameWithOwner));
  // Hooks need a project before there is a choice; nothing can be sent until then.
  const { project, repo, fields: ownFields } = chosen[0] ?? targets[0];
  const several = chosen.length > 1;
  // For several projects, only what all of them have.
  const shared = <T extends { name: string }>(own: T[], of: (target: BoardRepo) => { name: string }[]) => own.filter(({ name }) => chosen.every((t) => of(t).some((option) => option.name === name)));
  const fields = {
    types: shared(ownFields.types, (t) => t.fields.types),
    priorities: shared(ownFields.priorities, (t) => t.fields.priorities),
    labels: shared(ownFields.labels, (t) => t.fields.labels),
  };
  const linked = followUp && !unlinked && !several && followUp.repo.nameWithOwner === repo.nameWithOwner ? followUp : null;
  // A choice made for one repo may not exist in the next.
  const has = (options: { name: string }[], name: string | null) => (options.some((o) => o.name === name) ? name : null);
  const type = has(fields.types, pickedType);
  const priority = has(fields.priorities, pickedPriority);
  const labels = pickedLabels.filter((name) => fields.labels.some((label) => label.name === name));
  const picker = useAgentPicker(project.projectRootPath);
  // Sending before the agents are known would leave the issue as you typed it.
  const waiting = !picker.config && !picker.query.isError && (picker.query.isPending || !!picker.query.data?.loading);
  const ready = chosen.length > 0 && text.trim() !== "" && !waiting && !progress;
  const agentName = picker.config?.provider.startsWith("claude") ? "Claude" : "the agent";
  const onClose = () => {
    setPicked([]);
    setSending(false);
    waitingFor.current = null;
    close();
  };
  useEscape(onClose, open);

  const inputFor = ({ repo, project, fields }: BoardRepo) => ({
    repo: repo.nameWithOwner,
    boardId,
    text,
    files: attachments.files,
    images: attachments.images,
    type,
    priority,
    labels,
    followUp: linked?.number,
    fields,
    project: { projectId: project.projectId, projectRootPath: project.projectRootPath },
    config: picker.config ? { ...picker.config } : null,
  });

  // One at a time, as GitHub refuses a burst. What you typed stays until every project has its
  // issue: should one fail, only that one is still selected, and Create tries it again.
  const sendToAll = async () => {
    const mine = {};
    waitingFor.current = mine;
    const jobs = chosen.map((target) => ({ target, input: inputFor(target) }));
    const failed: BoardRepo[] = [];
    const offBoard: string[] = [];
    let problem = "";
    for (const [done, { target, input }] of jobs.entries()) {
      setProgress({ done, total: jobs.length });
      try {
        const card = boardCard(await createCard(input), target.repo, target.project);
        if (input.config) addDraft(card);
        if (!card.onBoard) offBoard.push(cardRef(card));
        await onCreated(target.project, card);
      } catch (error) {
        failed.push(target);
        problem = errorMessage(error);
      }
    }
    setProgress(null);
    const here = waitingFor.current === mine;
    const created = jobs.length - failed.length;
    if (created > 0) toast.show(`Created ${created} ${created === 1 ? "issue" : "issues"}.`);
    if (offBoard.length > 0) toast.error(`Couldn't add ${offBoard.join(", ")} to this board.`);
    if (failed.length > 0) {
      toast.error(`Couldn't create the issue in ${failed.map((t) => t.project.projectDisplayName).join(", ")}: ${problem}`);
      if (here) setPicked(failed.map((t) => t.project.projectId));
      return;
    }
    // You may have closed it and typed the next idea already.
    if (unsent.get(draftKey) === text) {
      setText("");
      setLabels([]);
      setType(null);
      setPriority(null);
      attachments.clear();
    }
    if (here) onClose();
  };

  const send = async () => {
    if (!ready) return;
    if (several) return sendToAll();
    const mine = {};
    waitingFor.current = mine;
    setSending(true);
    const input = inputFor(chosen[0]);
    // Should you close it, the window is ready for the next idea.
    setText("");
    setLabels([]);
    setType(null);
    setPriority(null);
    attachments.clear();
    try {
      const card = boardCard(await createCard(input), repo, project);
      if (input.config) addDraft(card);
      await onCreated(project, card);
      if (waitingFor.current === mine) {
        setPicked([]);
        setSending(false);
        waitingFor.current = null;
        onOpen(card.key);
      } else toast.show(`Created ${cardRef(card)}.`);
      if (!card.onBoard) toast.error(`Created ${cardRef(card)}, but couldn't add it to this board.`);
    } catch (error) {
      if (waitingFor.current === mine) setSending(false);
      toast.error(`Couldn't create the issue: ${errorMessage(error)}`);
      // Back in the field, unless you're already typing the next one.
      setText(unsent.get(draftKey) || input.text);
      setLabels((current) => (current.length > 0 ? current : input.labels));
      setType((current) => current ?? input.type);
      setPriority((current) => current ?? input.priority);
      attachments.restore({ images: input.images, files: input.files });
    }
  };

  if (!open) return null;
  if (sending) return <PendingCard theme={theme} compact={compact} project={project} name={repo.nameWithOwner.split("/")[1]} onClose={onClose} />;

  const muted = { color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  const projects = [...targets].sort((a, b) => a.project.projectDisplayName.localeCompare(b.project.projectDisplayName));
  const auto = { value: "", label: picker.config ? `Let ${agentName} decide` : "None", icon: <Icon name="Sparkles" size={16} color={theme.colors.foregroundMuted} /> };
  const menus: Record<string, { options: MenuOption[]; selected: string[]; multiple?: boolean; onSelect(value: string): void }> = {
    project: {
      options: projects.map(({ project }) => ({
        value: project.projectId,
        label: project.projectDisplayName,
        icon: <RepoIcon project={project} name={project.projectDisplayName} />,
      })),
      selected: chosen.map((t) => t.project.projectId),
      multiple: several,
      onSelect: (id) => {
        if (!several) setPicked([id]);
        // The last one stays: an issue has to go somewhere.
        else setPicked(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);
      },
    },
    type: {
      options: [auto, ...fields.types.map((t) => ({ value: t.name, label: t.name, icon: <TypeTag type={t} /> }))],
      selected: [type ?? ""],
      onSelect: (value) => setType(value || null),
    },
    priority: {
      options: [auto, ...fields.priorities.map((p) => ({ value: p.name, label: p.name, icon: <PriorityTag priority={p} /> }))],
      selected: [priority ?? ""],
      onSelect: (value) => setPriority(value || null),
    },
    labels: {
      options: fields.labels.map(({ name, color }) => ({ value: name, label: name, color: `#${color}` })),
      selected: labels,
      multiple: true,
      onSelect: (value) => setLabels(labels.includes(value) ? labels.filter((name) => name !== value) : [...labels, value]),
    },
  };
  // What is left open, and so up to the agent.
  const left = [fields.types.length > 0 && !type && "type", fields.priorities.length > 0 && !priority && "priority", fields.labels.length > 0 && labels.length === 0 && "labels"].filter((part) => part !== false);
  const openMenu = menu.menu ? menus[menu.menu.id] : undefined;

  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 10, alignItems: "center", justifyContent: "center", padding: compact ? 0 : 24 }}>
      <Pressable accessibilityLabel="Close the new issue" onPress={onClose} style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }} />
      <View
        accessibilityLabel="New issue"
        style={{
          width: "100%",
          maxWidth: 720,
          height: "100%",
          maxHeight: compact ? undefined : 600,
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
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>New issue</Text>
          {compact ? null : <IconButton theme={theme} icon="X" size={16} accessibilityLabel="Close" onPress={onClose} />}
        </View>
        {chosen.length === 0 ? (
          <ProjectTiles theme={theme} compact={compact} targets={projects} onPick={setPicked} />
        ) : (
          <View style={{ flex: 1, minHeight: 0, paddingBottom: keyboard.clear }}>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ flexGrow: 1, gap: 16, padding: 16 }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 16 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}>{linked ? "What should happen next?" : several ? `One idea for ${chosen.length} projects` : "What's on your mind?"}</Text>
                <Text style={{ ...muted, maxWidth: 400, textAlign: "center" }}>
                  {several
                    ? `Each project gets its own issue.${picker.config || waiting ? ` Then ${agentName} reads the code of each, and writes an issue that fits it.` : ""}`
                    : picker.config || waiting
                      ? `Your message is saved as an issue right away. Then ${agentName} reads the code, writes the title and description, and asks what it needs to know.`
                      : "No agent is ready on this host, so the issue is saved as you type it."}
                </Text>
              </View>
            </ScrollView>
            <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
              <View style={{ gap: 8, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
                {linked ? (
                  <View accessibilityLabel={`Follow-up to #${linked.number}`} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 6 }}>
                    <Icon name="CornerDownRight" size={14} color={theme.colors.foregroundMuted} />
                    <Text style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 13 }} numberOfLines={1}>
                      Follow-up to #{linked.number} {linked.title}
                    </Text>
                    <IconButton theme={theme} icon="X" size={14} accessibilityLabel="Don't link to that issue" onPress={() => setUnlinked(true)} />
                  </View>
                ) : null}
                {attachments.images.length + attachments.files.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 6 }}>
                    <AttachmentThumbs theme={theme} attachments={attachments} />
                  </View>
                ) : null}
                <TextInput
                  accessibilityLabel="Your issue"
                  value={text}
                  onChangeText={setText}
                  multiline
                  autoFocus
                  placeholder="Describe your idea or what's wrong"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  onKeyPress={(event) => {
                    // Enter sends, as in a chat; Shift+Enter, and Enter on a phone, starts a new line.
                    const { key, shiftKey, isComposing } = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
                    if (!isWeb || compact || key !== "Enter" || shiftKey || isComposing) return;
                    event.preventDefault();
                    void send();
                  }}
                  style={[
                    { height: Math.min(180, Math.max(48, 12 + 21 * text.split("\n").length)), padding: 6, color: theme.colors.foreground, fontSize: 15, lineHeight: 21, textAlignVertical: "top" },
                    isWeb ? ({ outlineStyle: "none" } as object) : null,
                  ]}
                />
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  {canAttach ? (
                    <IconButton theme={theme} icon="Paperclip" size={16} accessibilityLabel="Add images or text files" onPress={attachments.pick} />
                  ) : null}
                  <MenuButton theme={theme} icon={several ? "Layers" : <RepoIcon project={project} name={project.projectDisplayName} size={14} />} label={several ? `${chosen.length} projects` : project.projectDisplayName} accessibilityLabel="Project" onOpen={(button) => menu.open("project", button)} />
                  {fields.types.length > 0 ? (
                    <MenuButton theme={theme} icon="Shapes" label={type ?? "Add type"} accessibilityLabel="Type (optional)" active={!!type} onOpen={(button) => menu.open("type", button)} />
                  ) : null}
                  {fields.priorities.length > 0 ? (
                    <MenuButton theme={theme} icon="Flag" label={priority ?? "Add priority"} accessibilityLabel="Priority (optional)" active={!!priority} onOpen={(button) => menu.open("priority", button)} />
                  ) : null}
                  {fields.labels.length > 0 ? (
                    <MenuButton
                      theme={theme}
                      icon="Tag"
                      label={labels.length > 0 ? labels.join(", ") : "Add label"}
                      accessibilityLabel="Labels (optional)"
                      active={labels.length > 0}
                      onOpen={(button) => menu.open("labels", button)}
                    />
                  ) : null}
                  <View style={{ marginLeft: "auto" }}>
                    <Button theme={theme} label={progress ? `Creating ${progress.done + 1} of ${progress.total}…` : several ? `Create ${chosen.length}` : "Create"} icon="ArrowUp" accessibilityLabel={several ? "Create the issues" : "Create the issue"} color={GREEN} disabled={!ready} onPress={() => void send()} />
                  </View>
                </View>
              </View>
              {picker.config && left.length > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingTop: 8 }}>
                  <Icon name="Sparkles" size={12} color={theme.colors.foregroundMuted} />
                  <Text style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 12 }}>
                    Not filled in? {agentName === "Claude" ? "Claude" : "The agent"} picks the {left.join(", ").replace(/, ([^,]*)$/, " and $1")}.
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        )}
        {attachments.over ? (
          <View style={{ ...FILL, pointerEvents: "none", padding: 12, backgroundColor: theme.colors.surface0, opacity: 0.95 }}>
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10, ...dashed(theme.colors.accent, { radius: 12 }) }}>
              <Icon name="Paperclip" size={24} color={theme.colors.accent} />
              <Text style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>Drop images or text files here</Text>
            </View>
          </View>
        ) : null}
      </View>
      {menu.menu && openMenu ? <Menu theme={theme} menu={menu.menu} {...openMenu} onClose={menu.close} /> : null}
    </View>
  );
}

// The first step: every project as a tile with its icon. Typing narrows them down and Enter takes the first.
// A tap on a tile goes on with that project. The circle in its corner selects it instead, so you can
// pick more; from then on the whole tile does that.
function ProjectTiles({ theme, compact, targets, onPick }: { theme: Theme; compact: boolean; targets: BoardRepo[]; onPick(projectIds: string[]): void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);
  const press = (id: string) => (selected.length > 0 ? toggle(id) : onPick([id]));
  const wanted = query.trim().toLowerCase();
  const shown = targets.filter(({ project, repo }) => `${project.projectDisplayName} ${repo.nameWithOwner}`.toLowerCase().includes(wanted));
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ gap: 14, paddingHorizontal: compact ? 16 : 20, paddingTop: compact ? 16 : 20 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 18, fontWeight: "600" }}>Select project</Text>
        <TextInput
          accessibilityLabel="Search projects"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => {
            if (!wanted || shown.length === 0) return;
            press(shown[0].project.projectId);
            setQuery("");
          }}
          placeholder="Search projects"
          placeholderTextColor={theme.colors.foregroundMuted}
          // On a phone the keyboard would cover the tiles.
          autoFocus={!compact}
          style={inputStyle(theme)}
        />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 14, padding: compact ? 16 : 20, paddingTop: 14 }} keyboardShouldPersistTaps="handled">
        {shown.length === 0 ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>No project found</Text> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {shown.map(({ project, repo }) => {
            const checked = selected.includes(project.projectId);
            return (
              // A last row with room to spare doesn't stretch its tiles.
              // The circle is beside the tile, not in it: a button in a button doesn't work on the web.
              <View key={project.projectId} style={{ flexBasis: compact ? "46%" : "30%", flexGrow: 1, maxWidth: compact ? "48.5%" : "32.3%", minWidth: 0 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${project.projectDisplayName}`}
                  onPress={() => press(project.projectId)}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 18,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: hovered || checked ? theme.colors.accent : theme.colors.border,
                    backgroundColor: pressed || hovered ? theme.colors.surface2 : theme.colors.surface1,
                  })}
                >
                  <RepoIcon project={project} name={project.projectDisplayName} size={36} />
                  <View style={{ maxWidth: "100%", alignItems: "center", gap: 2 }}>
                    <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "500" }} numberOfLines={1}>
                      {project.projectDisplayName}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }} numberOfLines={1}>
                      {repo.nameWithOwner}
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  aria-checked={checked}
                  accessibilityLabel={`Also for ${project.projectDisplayName}`}
                  onPress={() => toggle(project.projectId)}
                  style={{ position: "absolute", top: 0, right: 0, padding: compact ? 12 : 10 }}
                >
                  <CheckBox theme={theme} checked={checked} round />
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
      {selected.length > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
          <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 13 }}>{selected.length} selected</Text>
          <Button theme={theme} label="Clear" onPress={() => setSelected([])} />
          <Button theme={theme} label="Continue" icon="ArrowRight" color={GREEN} onPress={() => onPick(selected)} />
        </View>
      ) : null}
    </View>
  );
}
