import { openExternalUrl } from "@getpaseo/plugin/client";
import { copyText, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { type CardPatch, COLUMNS, type ColumnId, type Fields, type Option, type Schedule } from "../shared/board";
import { timeAgo } from "../shared/time";
import { Button, IconButton, inputStyle, LabelPill, ScheduleBadge, TaskProgress, type Theme } from "./controls";
import { IssueBody } from "./issue-body";
import { IssueChats, useIssueChats } from "./issue-chats";
import { PullRequests, usePulls } from "./pull-request";
import { RepoTag } from "./repo-icon";
import { type AgentGoal, useAgentComposer } from "./start-agent";
import { type BoardCard, repoName } from "./use-boards";
import { isWeb, useEscape } from "./web";

const NONE = "none";
const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

// From this width the fields get their own column beside the description.
const TWO_COLUMNS = 760;

// An issue over the board: wide on a desktop, the whole surface on a phone.
// Drawn by the plugin because Paseo's own dialog is too narrow to read in.
export function CardDetail({
  theme,
  compact,
  card,
  fields,
  board,
  boardId,
  startAgent,
  schedule,
  saving,
  onClose,
  onMove,
  onUpdate,
  onOpenLabels,
  onAgentStarted,
  onOpenAgent,
  onArchive,
}: {
  theme: Theme;
  compact: boolean;
  card: BoardCard;
  fields: Fields;
  // Name of the GitHub project behind the columns, if one is used.
  board: string | null;
  boardId: string | null;
  // Opened to start an agent: the chat field is ready to type in.
  startAgent: boolean;
  schedule?: Schedule;
  // A change is on its way to GitHub.
  saving: boolean;
  onClose(): void;
  onMove(column: ColumnId): void;
  // `onSaved` runs once GitHub has the change.
  onUpdate(patch: CardPatch, onSaved?: () => void): void;
  onOpenLabels(button: View | null): void;
  onAgentStarted(agentId: string, goal: AgentGoal): void;
  onOpenAgent(agentId: string): void;
  onArchive(): void;
}) {
  const toast = useToast();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<Draft | null>(null);
  // Asking whether an edit may be thrown away.
  const [discarding, setDiscarding] = useState(false);
  const labelsRef = useRef<View>(null);
  const wide = width >= TWO_COLUMNS;
  const padding = compact ? 16 : 32;
  const done = card.column === "done";
  const rootRef = useRef<View>(null);
  const agent = useAgentComposer({ theme, compact, card, boardId, rootRef, startOpen: startAgent, hidden: !!draft, onStarted: onAgentStarted });
  const chats = useIssueChats(card, usePulls(card).data?.pulls.map((pull) => pull.branch) ?? []);
  const [newChat, setNewChat] = useState(false);
  // Never swaps out a message you're typing.
  const showChats = chats.length > 0 && !newChat && !agent.typed;
  const changed = !!draft && (draft.title.trim() !== draft.from.title || draft.body !== plainLines(draft.from.body));
  const stopEditing = () => {
    setDraft(null);
    setDiscarding(false);
  };
  // Leaving steps back one level: out of the editor first, then out of the issue.
  const leave = () => {
    if (!draft) onClose();
    else if (changed) setDiscarding(true);
    else stopEditing();
  };
  useEscape(leave);
  const saveDraft = () => {
    if (!draft) return;
    const body = draft.body === plainLines(draft.from.body) ? draft.from.body : draft.body;
    onUpdate({ edit: { title: draft.title.trim(), body, from: draft.from } }, stopEditing);
  };
  const copyLink = () =>
    copyText(card.url).then(
      () => toast.show("Link copied."),
      () => toast.error(`Couldn't copy the link: ${card.url}`),
    );
  const text = { color: theme.colors.foreground, fontSize: 13 };

  const startNewChat = () => {
    setNewChat(true);
    agent.open();
  };
  const chatArea = showChats ? (
    draft ? null : <IssueChats theme={theme} chats={chats} onOpen={onOpenAgent} onNew={done ? undefined : startNewChat} />
  ) : done ? null : (
    agent.field
  );
  const pulls = <PullRequests theme={theme} card={card} padding={wide ? 12 : 0} />;
  const title = (
    <Text style={{ color: theme.colors.foreground, fontSize: compact ? 21 : 25, fontWeight: "700", lineHeight: compact ? 28 : 33 }} selectable>
      {card.title}
    </Text>
  );
  const body = <IssueBody theme={theme} body={card.body} disabled={saving} onToggle={(task) => onUpdate({ task })} />;
  const editor = draft ? (
    <View style={{ gap: 12 }}>
      <TextInput
        accessibilityLabel="Title"
        value={draft.title}
        onChangeText={(value) => setDraft({ ...draft, title: value })}
        editable={!saving}
        autoFocus
        style={{ ...inputStyle(theme), fontSize: 17, fontWeight: "600" }}
        placeholder="Title"
        placeholderTextColor={theme.colors.foregroundMuted}
      />
      <TextInput
        accessibilityLabel="Description"
        value={draft.body}
        onChangeText={(value) => setDraft({ ...draft, body: value })}
        editable={!saving}
        multiline
        // Fills what the header, title and buttons leave of the view.
        style={{ ...inputStyle(theme, true), height: Math.max(240, height - (compact ? 220 : 260)), lineHeight: 21 }}
        placeholder="Description (Markdown, optional)"
        placeholderTextColor={theme.colors.foregroundMuted}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {discarding ? (
          <>
            <Text style={text}>Discard your changes?</Text>
            <Button theme={theme} label="Discard" icon="Trash2" onPress={stopEditing} />
            <Button theme={theme} label="Keep editing" primary onPress={() => setDiscarding(false)} />
          </>
        ) : (
          <>
            <Button
              theme={theme}
              label={saving ? "Saving…" : "Save"}
              icon="Check"
              primary
              disabled={saving || !changed || !draft.title.trim()}
              onPress={saveDraft}
            />
            <Button theme={theme} label="Cancel" disabled={saving} onPress={leave} />
          </>
        )}
      </View>
    </View>
  ) : null;
  const details = (
    <>
      {/* Hidden while editing: these leave the issue, and the draft with it. */}
      {!draft ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {!done ? <Button theme={theme} label="Close issue" icon="CircleCheck" onPress={() => onMove("done")} /> : null}
          <Button theme={theme} label="Archive" icon="Archive" onPress={onArchive} />
        </View>
      ) : null}
      {/* Otherwise the chat field shows it. */}
      {(done || showChats) && schedule ? <ScheduleBadge theme={theme} schedule={schedule} long /> : null}

      <SettingsCard>
        <SettingsSelect
          label="Status"
          value={card.column}
          options={COLUMNS.map((column) => ({ value: column.id, label: column.title }))}
          onValueChange={(column) => column !== card.column && onMove(column)}
        />
        <OptionSelect
          label="Priority"
          options={fields.priorities}
          value={card.priority}
          disabled={saving}
          onChange={(priority) => onUpdate({ priority })}
        />
        <OptionSelect label="Type" options={fields.types} value={card.type} disabled={saving} onChange={(type) => onUpdate({ type })} />
      </SettingsCard>

      <Field theme={theme} label="Labels">
        <View ref={labelsRef} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {card.labels.map((label) => (
            <LabelPill key={label.name} theme={theme} name={label.name} color={label.color} />
          ))}
          <IconButton
            theme={theme}
            icon="Plus"
            label={card.labels.length === 0 ? "Add" : undefined}
            accessibilityLabel="Change labels"
            onPress={() => onOpenLabels(labelsRef.current)}
          />
        </View>
      </Field>
      <Field theme={theme} label="Repo">
        <View style={{ flexDirection: "row" }}>
          <RepoTag theme={theme} project={card.project} name={repoName(card)} />
        </View>
      </Field>
      {board ? (
        <Field theme={theme} label="Project">
          <Text style={text}>{board}</Text>
        </Field>
      ) : null}
      {card.assignees.length > 0 ? (
        <Field theme={theme} label="Assignees">
          <Text style={text}>{card.assignees.map((login) => `@${login}`).join(", ")}</Text>
        </Field>
      ) : null}
      <Field theme={theme} label="Updated">
        <Text style={text}>{ago(card.updatedAt)}</Text>
      </Field>
      <Field theme={theme} label="Created">
        <Text style={text}>{ago(card.createdAt)}</Text>
      </Field>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {done
          ? "Archive hides this card with the kanban:archived label; the issue stays closed as completed."
          : "Archive closes the issue as not planned and hides it. Reopen it on GitHub to bring it back."}
      </Text>
    </>
  );

  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 10, alignItems: "center", justifyContent: "center", padding: compact ? 0 : 24 }}>
      {/* A stray click doesn't throw away a message to the agent. */}
      <Pressable accessibilityLabel="Close the issue" onPress={() => !agent.typed && leave()} style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }} />
      <View
        accessibilityLabel={`Issue ${card.number}`}
        onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
        style={{
          width: "100%",
          maxWidth: 1120,
          height: "100%",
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
            paddingHorizontal: padding,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>#{card.number}</Text>
          <RepoTag theme={theme} project={card.project} name={repoName(card)} />
          <TaskProgress theme={theme} body={card.body} />
          <View style={{ flex: 1 }} />
          {!draft ? (
            <IconButton
              theme={theme}
              icon="Pencil"
              size={16}
              accessibilityLabel="Edit the title and description"
              onPress={() => setDraft({ title: card.title, body: plainLines(card.body), from: { title: card.title, body: card.body } })}
            />
          ) : null}
          <IconButton theme={theme} icon="Link" size={16} accessibilityLabel="Copy the GitHub link" onPress={copyLink} />
          <IconButton theme={theme} icon="ExternalLink" size={16} accessibilityLabel="Open on GitHub" onPress={() => void openExternalUrl(card.url)} />
          <IconButton theme={theme} icon="X" size={16} accessibilityLabel="Close" onPress={leave} />
        </View>
        {wide ? (
          <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ScrollView key={card.key} style={{ flex: 1 }} contentContainerStyle={{ gap: 20, padding, paddingBottom: 48 }}>
                {editor ?? (
                  <>
                    {title}
                    {body}
                  </>
                )}
              </ScrollView>
              {draft ? null : pulls}
              {chatArea}
            </View>
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 0, width: 320, borderLeftWidth: 1, borderLeftColor: theme.colors.border }}
              contentContainerStyle={{ gap: 16, padding: 20 }}
            >
              {details}
            </ScrollView>
          </View>
        ) : (
          // Keeps the chat field above the keyboard in the phone apps.
          <KeyboardAvoidingView enabled={!isWeb} behavior="padding" style={{ flex: 1, minHeight: 0 }}>
            <ScrollView key={card.key} style={{ flex: 1 }} contentContainerStyle={{ gap: 16, padding, paddingBottom: 48 }}>
              {editor ?? (
                <>
                  {title}
                  {pulls}
                  {details}
                  <View style={{ height: 1, backgroundColor: theme.colors.border }} />
                  {body}
                </>
              )}
            </ScrollView>
            {chatArea}
          </KeyboardAvoidingView>
        )}
      </View>
      {agent.menu}
    </View>
  );
}

type Draft = { title: string; body: string; from: { title: string; body: string } };

// GitHub's web editor saves Windows line endings; a text field turns them into plain ones.
const plainLines = (body: string) => body.replaceAll("\r\n", "\n");

function ago(iso: string): string {
  const age = timeAgo(iso);
  if (age === "now") return "Just now";
  // Older dates come back as a date, not an age.
  return /^\d+[mhd]$/.test(age) ? `${age} ago` : age;
}

function Field({ theme, label, children }: { theme: Theme; label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <Text style={{ width: 72, paddingVertical: 2, color: theme.colors.foregroundMuted, fontSize: 13 }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 2 }}>{children}</View>
    </View>
  );
}

// A type or priority. Hidden when the repo has none to choose from.
export function OptionSelect({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly Option[];
  value: { name: string } | null;
  disabled?: boolean;
  onChange(name: string | null): void;
}) {
  if (options.length === 0) return null;
  return (
    <SettingsSelect
      label={label}
      value={value?.name ?? NONE}
      options={[{ value: NONE, label: "None" }, ...options.map(({ name }) => ({ value: name, label: name }))]}
      disabled={disabled}
      onValueChange={(name) => name !== (value?.name ?? NONE) && onChange(name === NONE ? null : name)}
    />
  );
}
