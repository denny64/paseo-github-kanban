import { openExternalUrl, useAgent } from "@getpaseo/plugin/client";
import { copyText, Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type BoardColumn, type CardPatch, type ColumnId, type DraftStatus, type Fields, type Schedule } from "../shared/board";
import { timeAgo } from "../shared/time";
import { columnOf } from "../shared/columns";
import { Button, columnColor, DraftBadge, GREEN, IconButton, inputStyle, LabelPill, PriorityTag, ScheduleBadge, Skeleton, type Theme, Touch, TypeTag } from "./controls";
import { Comments } from "./comments";
import { useEscape } from "./escape";
import { MenuButton } from "./filter-bar";
import { IssueBody } from "./issue-body";
import { isWorking, IssueChat, SkeletonLines, StartingChat, TurnWatcher, useIssueChats, useShownChat } from "./issue-chats";
import { useIssueMenu } from "./issue-menu";
import { useKeyboardInset } from "./keyboard";
import { Menu, type MenuOption, useMenu } from "./menu";
import { Pager } from "./pager";
import { PullButton, PullIcon, usePullRequest, usePulls } from "./pull-request";
import { RepoIcon, RepoTag } from "./repo-icon";
import { useBuild, useChatField, useContinueBuild } from "./start-agent";
import type { PaseoProject } from "./paseo-types";
import { type BoardCard, repoName } from "./use-boards";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

// At its end, a swipe over the row doesn't go on to the next tab. Web only; the phone apps do so by themselves.
const OWN_SWIPE = { overscrollBehaviorX: "contain" } as object;

const SIDEBAR_PADDING = 20;
// From this width the fields get their own column beside the description.
const TWO_COLUMNS = 760;

// The size the window had last, so the next one doesn't start in the narrow layout.
let lastSize = { width: 0, height: 0 };
function useWindowSize() {
  const [size, setSize] = useState(lastSize);
  const set = (next: typeof lastSize) => {
    lastSize = next;
    setSize(next);
  };
  return [size, set] as const;
}

// An issue over the board: wide on a desktop, the whole surface on a phone.
// Drawn by the plugin because Paseo's own dialog is too narrow to read in.
export function CardDetail({
  theme,
  compact,
  card,
  fields,
  board,
  boardId,
  schedule,
  draft: writing,
  saving,
  onClose,
  columns,
  onMove,
  onUpdate,
  onOpenLabels,
  onBuildStarted,
  onOpenAgent,
  onArchive,
  onDelete,
  onFollowUp,
  asking,
}: {
  theme: Theme;
  compact: boolean;
  card: BoardCard;
  fields: Fields;
  // Name of the GitHub project behind the columns, if one is used.
  board: string | null;
  boardId: string | null;
  schedule?: Schedule;
  // Set while an agent writes up this new issue, or when that failed.
  draft?: DraftStatus;
  // A change is on its way to GitHub.
  saving: boolean;
  onClose(): void;
  columns: readonly BoardColumn[];
  onMove(column: BoardColumn): void;
  // `onSaved` runs once GitHub has the change.
  onUpdate(patch: CardPatch, onSaved?: () => void): void;
  onOpenLabels(button: View | null): void;
  onBuildStarted(): void;
  onOpenAgent(agentId: string): void;
  onArchive(): void;
  onDelete(): void;
  // Write a new issue that goes on from this one.
  onFollowUp(): void;
  // Paseo's own window is open over this one, and Escape is for that.
  asking: boolean;
}) {
  const issueMenu = useIssueMenu(theme);
  const [{ width, height }, setSize] = useWindowSize();
  const [draft, setDraftState] = useState<Draft | null>(edits.get(card.key) ?? null);
  const setDraft = (next: Draft | null) => {
    if (next) edits.set(card.key, next);
    else edits.delete(card.key);
    setDraftState(next);
  };
  // The title scrolls away with the description there; then the bar above has it.
  const titleEnd = useRef(0);
  const [pastTitle, setPastTitle] = useState(false);
  // Asking whether an edit may be thrown away, and what to do then.
  const [discarding, setDiscarding] = useState<"cancel" | "close" | null>(null);
  const wide = width >= TWO_COLUMNS;
  const padding = compact ? 16 : 32;
  const done = card.column === "done";
  const column = columnOf(columns, card);
  const rootRef = useRef<View>(null);
  const moreRef = useRef<View>(null);
  const branches = usePulls(card).data?.pulls.map((pull) => pull.branch) ?? [];
  const chats = useIssueChats(card, "discuss", branches);
  const builds = useIssueChats(card, "build", branches);
  const { shown: chat, pick: pickChat } = useShownChat(chats);
  const { shown: build, pick: pickBuild } = useShownChat(builds);
  const menu = useMenu(rootRef);
  const [picked, setPicked] = useState<Tab>("details");
  const exists: Record<Tab, boolean> = { details: true, chat: !done || chat !== null, build: build !== null };
  const tabs = TABS.filter(({ id }) => exists[id]);
  const tab = exists[picked] ? picked : "details";
  // You asked for a new chat beside the one there is.
  const [another, setAnother] = useState(false);
  const setTab = (next: Tab) => {
    setAnother(false);
    setPicked(next);
  };
  const beingWritten = !!writing && !writing.error;
  const archivedChat = chat !== null && chats.some(({ id, live }) => id === chat && !live);
  const chatShown = tab === "chat" && chat !== null && !another && !archivedChat;
  const composer = useChatField({
    theme,
    compact,
    card,
    rootRef,
    // In the chat itself, Paseo's own field takes over.
    active: !draft && !done && tab !== "build" && !chatShown,
    focus: tab === "chat",
    slim: !wide,
    agentId: another || archivedChat ? null : chat,
    waiting: beingWritten && chat === null,
    onShow: () => setTab("chat"),
    onStarted: (agentId) => {
      pickChat(agentId);
      setAnother(false);
    },
  });
  const shownBuild = builds.find(({ id }) => id === build);
  const archivedBuild = !!shownBuild && !shownBuild.live;
  const buildAgent = useAgent(shownBuild?.live ?? "");
  // One that just started isn't known for a moment.
  const stopped = build !== null && (archivedBuild || (!!buildAgent && !isWorking(buildAgent)));
  const builder = useBuild({
    theme,
    card,
    boardId,
    rootRef,
    writing: beingWritten,
    built: build === null ? null : stopped ? "Continue build" : "Go to build",
    small: !wide,
    onShow: () => goToBuild(),
    onStarted: (agentId) => {
      pickBuild(agentId);
      setTab("build");
      onBuildStarted();
    },
  });
  const pullRequest = usePullRequest({ theme, card, small: !wide, onMenu: (button) => menu.open("pull", button) });
  const resume = useContinueBuild({ theme, card, boardId, rootRef, agentId: archivedBuild ? build : null, pull: pullRequest.pull?.merged ? null : pullRequest.pull, onStarted: pickBuild });
  const merged = pullRequest.state === "merged";
  const goToBuild = () => {
    setTab("build");
    // On a phone the keyboard would cover what the builder said.
    if (wide) resume.focus();
  };
  // What comes next, above the button of the pull request: on with the build, or once that is
  // merged a new issue. A phone has room for one button, so there it takes the place of a gray one.
  const canContinue = stopped && !done && !merged;
  const nextButton = (onMenu?: (button: View | null) => void) =>
    merged ? (
      <PullButton theme={theme} small={!wide} label={wide ? "Create follow-up" : "Follow-up"} icon="Plus" color={GREEN} onPress={onFollowUp} onMenu={onMenu} />
    ) : canContinue ? (
      <PullButton theme={theme} small={!wide} label={wide ? "Continue build" : "Continue"} icon="Hammer" color={GREEN} onPress={goToBuild} onMenu={onMenu} />
    ) : wide && build && !done ? (
      <PullButton theme={theme} small={false} label="Go to build" icon="ArrowRight" color={GREEN} onPress={goToBuild} />
    ) : null;
  const onPhone = tab === "build" && !merged ? null : nextButton(pullRequest.pull ? (button) => menu.open("pull", button) : undefined);
  const buildButton = done ? null : builder.button;
  const action =
    builder.open || !pullRequest.button ? (
      buildButton ?? (done || wide ? null : onPhone)
    ) : wide ? (
      <>
        {nextButton()}
        {pullRequest.button}
      </>
    ) : (
      ((merged || pullRequest.state === "draft") && onPhone) || pullRequest.button
    );
  const keyboard = useKeyboardInset(rootRef, chatShown || (tab === "build" && !archivedBuild));
  const typed = composer.typed || builder.typed || resume.typed;
  const changed = !!draft && (draft.title.trim() !== draft.from.title || draft.body !== plainLines(draft.from.body));
  const stopEditing = () => {
    setDraft(null);
    setDiscarding(null);
  };
  // Cancel goes back to the issue. Closing also leaves the issue.
  const discard = (then: "cancel" | "close") => {
    stopEditing();
    if (then === "close") onClose();
  };
  const leave = () => (changed ? setDiscarding("close") : discard("close"));
  useEscape(leave, !asking && !pullRequest.asking);
  const saveDraft = () => {
    if (!draft) return;
    const body = draft.body === plainLines(draft.from.body) ? draft.from.body : draft.body;
    onUpdate({ edit: { title: draft.title.trim(), body, from: draft.from } }, stopEditing);
  };
  const text = { color: theme.colors.foreground, fontSize: 13 };

  const title = beingWritten ? (
    <Skeleton theme={theme} width="55%" height={compact ? 22 : 26} />
  ) : (
    <Text
      style={{ color: theme.colors.foreground, fontSize: compact ? 19 : 24, fontWeight: "700", lineHeight: compact ? 26 : 32 }}
      // The chats need the room more.
      numberOfLines={tab === "details" ? undefined : 2}
      selectable
    >
      {card.title}
    </Text>
  );
  const body = beingWritten ? (
    <SkeletonLines theme={theme} widths={["92%", "78%", "85%", "40%"]} />
  ) : (
    <IssueBody theme={theme} body={card.body} disabled={saving} onToggle={(task) => onUpdate({ task })} />
  );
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
            <Button theme={theme} label="Discard" icon="Trash2" onPress={() => discard(discarding)} />
            <Button theme={theme} label="Keep editing" primary onPress={() => setDiscarding(null)} />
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
            <Button theme={theme} label="Cancel" disabled={saving} onPress={() => (changed ? setDiscarding("cancel") : discard("cancel"))} />
          </>
        )}
      </View>
    </View>
  ) : null;
  const openMenu = menu.menu && menus()[menu.menu.id];
  function menus(): Record<string, { options: MenuOption[]; selected: string[]; onSelect(value: string): void }> {
    const none = { value: "", label: "None" };
    return {
      status: {
        options: columns.map(({ id, title, role }) => ({ value: id, label: title, icon: <StatusDot theme={theme} column={role} /> })),
        selected: [column.id],
        onSelect: (value) => value !== column.id && onMove(columns.find(({ id }) => id === value)!),
      },
      priority: {
        options: [none, ...fields.priorities.map((option) => ({ value: option.name, label: option.name, icon: <PriorityTag priority={option} /> }))],
        selected: [card.priority?.name ?? ""],
        onSelect: (value) => value !== (card.priority?.name ?? "") && onUpdate({ priority: value || null }),
      },
      type: {
        options: [none, ...fields.types.map((option) => ({ value: option.name, label: option.name, icon: <TypeTag type={option} /> }))],
        selected: [card.type?.name ?? ""],
        onSelect: (value) => value !== (card.type?.name ?? "") && onUpdate({ type: value || null }),
      },
      pull: {
        options: [
          { value: "diff", label: "See diff", icon: <Icon name="FileDiff" size={14} color={theme.colors.foregroundMuted} /> },
          // Beside Merge a phone has no room for a button of its own.
          ...(!wide && canContinue && pullRequest.state !== "draft" ? [{ value: "build", label: "Continue build", icon: <Icon name="Hammer" size={14} color={theme.colors.foregroundMuted} /> }] : []),
        ],
        selected: [],
        onSelect: (value) => (value === "build" ? goToBuild() : pullRequest.pull && void openExternalUrl(`${pullRequest.pull.url}/files`)),
      },
      more: issueMenu(card, {
        onEdit: beingWritten
          ? undefined
          : () => {
              setTab("details");
              setDraft(editOf(card));
            },
        // The button is gone once there is a pull request, and beside the tabs also with a Build tab.
        onBuild: !done && (pullRequest.button || (!wide && build)) ? builder.openOptions : undefined,
        onArchive,
        onDelete,
      }),
    };
  }
  const change = (id: string) => (row: View | null) => !saving && menu.open(id, row);
  // What can't be changed here.
  const facts = (
    <>
      {card.assignees.length > 0 ? <FieldRow theme={theme} label="Assignees" value={card.assignees.map((login) => `@${login}`).join(", ")} /> : null}
      <FieldRow theme={theme} label="Project" value={repoName(card)}>
        <RepoIcon project={card.project} name={repoName(card)} />
      </FieldRow>
      {pullRequest.pulls.map(({ number, url, state }) => (
        <FieldRow key={number} theme={theme} label="PR" value={`#${number}`} link onPress={() => void openExternalUrl(url)}>
          <PullIcon theme={theme} state={state} />
        </FieldRow>
      ))}
      {board ? <FieldRow theme={theme} label="Board" value={board} /> : null}
      <FieldRow theme={theme} label="Updated" value={ago(card.updatedAt)} />
      <FieldRow theme={theme} label="Created" value={ago(card.createdAt)} />
    </>
  );
  const details = (
    <View style={{ gap: 2 }}>
      {/* Otherwise the build button shows it. */}
      {done && schedule ? <ScheduleBadge theme={theme} schedule={schedule} long /> : null}
      <FieldRow theme={theme} label="Status" value={column.title} onPress={change("status")}>
        <StatusDot theme={theme} column={card.column} />
      </FieldRow>
      {fields.priorities.length > 0 ? (
        <FieldRow theme={theme} label="Priority" value={card.priority?.name} onPress={change("priority")}>
          {card.priority ? <PriorityTag priority={card.priority} /> : null}
        </FieldRow>
      ) : null}
      {fields.types.length > 0 ? (
        <FieldRow theme={theme} label="Type" value={card.type?.name} onPress={change("type")}>
          {card.type ? <TypeTag type={card.type} /> : null}
        </FieldRow>
      ) : null}
      <FieldRow theme={theme} label="Labels" value={card.labels.map(({ name }) => name).join(", ") || undefined} onPress={onOpenLabels}>
        {card.labels.length === 0 ? null : card.labels.map((label) => (
          <LabelPill key={label.name} theme={theme} name={label.name} color={label.color} />
        ))}
      </FieldRow>
      <View style={{ height: 1, marginVertical: 8, backgroundColor: theme.colors.border }} />
      {facts}
    </View>
  );
  // The same fields as buttons, where there is no room for a sidebar.
  const fieldButtons = (
    // One line to the edge of the screen, which shows that there is more.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ flexGrow: 0, flexShrink: 0, marginHorizontal: -padding }, OWN_SWIPE]}
      contentContainerStyle={{ gap: 8, paddingHorizontal: padding }}
    >
      <MenuButton theme={theme} icon={<StatusDot theme={theme} column={card.column} />} label={column.title} accessibilityLabel="Status" onOpen={change("status")} />
      {fields.priorities.length > 0 ? (
        <MenuButton theme={theme} icon={card.priority ? <PriorityTag priority={card.priority} /> : "Flag"} label={card.priority?.name ?? "Add priority"} accessibilityLabel="Priority" onOpen={change("priority")} />
      ) : null}
      {fields.types.length > 0 ? (
        <MenuButton theme={theme} icon={card.type ? <TypeTag type={card.type} /> : "Shapes"} label={card.type?.name ?? "Add type"} accessibilityLabel="Type" onOpen={change("type")} />
      ) : null}
      <MenuButton theme={theme} icon="Tag" label={card.labels.map(({ name }) => name).join(", ") || "Add label"} accessibilityLabel="Labels" onOpen={onOpenLabels} />
    </ScrollView>
  );

  const buildPage = build ? (
    <IssueChat theme={theme} goal="build" agentId={build} chats={builds} onPick={pickBuild} onOpen={onOpenAgent} below={done || merged || builds.some(({ live }) => live) ? null : resume.field} />
  ) : null;
  const chatPage =
    chat && !another ? (
      <IssueChat
        theme={theme}
        goal="discuss"
        agentId={chat}
        chats={chats}
        onPick={pickChat}
        onOpen={onOpenAgent}
        onNew={done ? undefined : () => setAnother(true)}
        // Starts a new chat.
        below={done ? null : <View style={{ padding: 12 }}>{tab === "chat" ? composer.field : composer.folded}</View>}
      />
    ) : beingWritten ? (
      // What you typed: the issue still holds it.
      <StartingChat theme={theme} text={card.body || card.title} />
    ) : (
      <>
        {chat ? (
          <View style={{ flexDirection: "row", paddingHorizontal: 12, paddingTop: 8 }}>
            <IconButton theme={theme} icon="ArrowLeft" label="Back to the chat" accessibilityLabel="Back to the chat" onPress={() => setAnother(false)} />
          </View>
        ) : null}
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 16 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}>Talk it through</Text>
          <Text style={{ maxWidth: 400, color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19, textAlign: "center" }}>
            The agent reads the code and keeps the issue up to date with what you decide. Happy with it? Start the build.
          </Text>
        </View>
        <View style={{ padding: 12 }}>{tab === "chat" ? composer.field : composer.folded}</View>
      </>
    );
  const topLine = { borderTopWidth: 1, borderTopColor: theme.colors.border };
  // The keyboard leaves half a phone, which the conversation needs more.
  const typing = compact && keyboard.open;
  const heading = (
    <View style={{ gap: 10, paddingTop: 24 }}>
      <View style={{ paddingHorizontal: padding }}>{title}</View>
      <TabBar theme={theme} padding={padding} tabs={tabs} tab={tab} onChange={setTab} />
    </View>
  );

  // The title is part of the page here, so a long one doesn't take room from the rest for good.
  const detailsPage = (
    <>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 16, padding, paddingBottom: 48 }}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => setPastTitle(nativeEvent.contentOffset.y > titleEnd.current)}
      >
        <View onLayout={({ nativeEvent: { layout } }) => void (titleEnd.current = layout.y + layout.height)}>{title}</View>
        {fieldButtons}
        {done && schedule ? <ScheduleBadge theme={theme} schedule={schedule} long /> : null}
        {pullRequest.checks}
        {body}
        {beingWritten ? null : <Comments theme={theme} card={card} />}
        <View style={{ gap: 2, paddingTop: 12, ...topLine }}>{facts}</View>
      </ScrollView>
      {done ? null : (
        <View style={{ gap: 8, padding: 12, ...topLine }}>
          {composer.status}
          {tab === "details" ? composer.field : composer.folded}
        </View>
      )}
    </>
  );
  const titleInBar = !wide && !draft && !beingWritten && (tab !== "details" || pastTitle);

  return (
    <CardWindow
      theme={theme}
      compact={compact}
      label={`Issue ${card.number}`}
      rootRef={rootRef}
      // A stray click doesn't throw away what you typed for an agent.
      onPressOutside={() => !typed && leave()}
      onSize={setSize}
      overlay={
        openMenu && menu.menu ? <Menu theme={theme} menu={menu.menu} {...openMenu} onClose={menu.close} /> : (composer.menu ?? builder.menu ?? resume.menu)
      }
    >
      {[...chats, ...builds].map(({ id, live }) => (live ? <TurnWatcher key={id} card={card} chat={live} /> : null))}
      {pullRequest.confirm}
      {typing ? null : (
        <HeaderRow theme={theme} padding={padding} end={wide ? SIDEBAR_PADDING : padding}>
          {/* On a phone it's in Paseo's own header. */}
          {compact ? null : <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>#{card.number}</Text>}
          {titleInBar ? (
            <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
              {card.title}
            </Text>
          ) : (
            <RepoTag theme={theme} project={card.project} name={repoName(card)} />
          )}
          <CopyLink theme={theme} url={card.url} />
          {writing ? <DraftBadge theme={theme} draft={writing} /> : null}
          {titleInBar ? null : <View style={{ flex: 1 }} />}
          {/* Archiving leaves the issue, and an edit with it. */}
          {!draft ? (
            <View ref={moreRef}>
              <IconButton theme={theme} icon="Ellipsis" size={compact ? HEADER_ICON.touch : HEADER_ICON.mouse} accessibilityLabel="More" onPress={() => menu.open("more", moreRef.current)} />
            </View>
          ) : null}
          {/* On a phone, Paseo's back button does this. */}
          {compact ? null : <IconButton theme={theme} icon="X" size={HEADER_ICON.mouse} accessibilityLabel="Close" onPress={leave} />}
        </HeaderRow>
      )}
      {wide ? (
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {editor ? null : heading}
            {editor || tab === "details" ? (
              <ScrollView key={card.key} style={{ flex: 1 }} contentContainerStyle={{ gap: 20, padding, paddingTop: 20, paddingBottom: 48 }}>
                {editor ?? (
                  <>
                    {body}
                    {beingWritten ? null : <Comments theme={theme} card={card} />}
                  </>
                )}
              </ScrollView>
            ) : (
              <View style={{ flex: 1, minHeight: 0 }}>{tab === "build" ? buildPage : chatPage}</View>
            )}
            {tab === "details" && !done && !draft ? (
              <View style={{ gap: 8, padding: 12, paddingTop: 10, ...topLine }}>
                {composer.status}
                {composer.field}
              </View>
            ) : null}
          </View>
          <ScrollView style={SIDEBAR(theme)} contentContainerStyle={{ gap: 16, padding: SIDEBAR_PADDING }}>
            {draft || !(action || pullRequest.checks) ? null : (
              <View style={{ gap: 10 }}>
                {action}
                {done ? null : builder.options}
                {pullRequest.checks}
              </View>
            )}
            {details}
          </ScrollView>
        </View>
      ) : (
        // Keeps the field you type in above the keyboard.
        <View style={{ flex: 1, minHeight: 0, paddingBottom: keyboard.clear }}>
          {editor ? (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding, paddingBottom: 48 }}>
              {editor}
            </ScrollView>
          ) : (
            <>
              <TabBar theme={theme} padding={padding} tabs={tabs} tab={tab} onChange={setTab} trailing={action} />
              {done || !builder.options ? null : (
                <ScrollView
                  style={{ flexGrow: 0, flexShrink: 1, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}
                  contentContainerStyle={{ padding, paddingVertical: 12 }}
                  keyboardShouldPersistTaps="handled"
                >
                  {builder.options}
                </ScrollView>
              )}
              <Pager
                width={width}
                page={tab}
                onChange={setTab}
                pages={tabs.map(({ id }) => ({ id, content: id === "chat" ? chatPage : id === "build" ? buildPage : detailsPage }))}
              />
            </>
          )}
        </View>
      )}
    </CardWindow>
  );
}

// The card of an issue that is still being created, so the window you typed it in
// turns into the card without a step in between.
export function PendingCard({ theme, compact, project, name, onClose }: { theme: Theme; compact: boolean; project: PaseoProject; name: string; onClose(): void }) {
  const [{ width }, setSize] = useWindowSize();
  const padding = compact ? 16 : 32;
  return (
    <CardWindow theme={theme} compact={compact} label="Creating the issue" onPressOutside={onClose} onSize={setSize}>
      <HeaderRow theme={theme} padding={padding} end={width >= TWO_COLUMNS ? SIDEBAR_PADDING : padding}>
        <RepoTag theme={theme} project={project} name={name} />
        <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 13 }}>Creating the issue…</Text>
        {compact ? null : <IconButton theme={theme} icon="X" size={HEADER_ICON.mouse} accessibilityLabel="Close" onPress={onClose} />}
      </HeaderRow>
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ gap: 10, paddingTop: width >= TWO_COLUMNS ? 24 : 0 }}>
            {width >= TWO_COLUMNS ? (
              <View style={{ paddingHorizontal: padding }}>
                <Skeleton theme={theme} width="55%" height={26} />
              </View>
            ) : null}
            <TabBar theme={theme} padding={padding} tabs={TABS.slice(0, 2)} tab="details" />
          </View>
          <View style={{ flex: 1, gap: 20, padding, paddingTop: 20 }}>
            {width >= TWO_COLUMNS ? null : <Skeleton theme={theme} width="55%" height={22} />}
            <SkeletonLines theme={theme} widths={["92%", "78%", "85%", "40%"]} />
          </View>
          <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
            <Skeleton theme={theme} width="100%" height={width >= TWO_COLUMNS ? 120 : 44} />
          </View>
        </View>
        {width >= TWO_COLUMNS ? (
          <View style={{ ...SIDEBAR(theme), gap: 20, padding: 20 }}>
            <Skeleton theme={theme} width="100%" height={44} />
            <SkeletonLines theme={theme} widths={["60%", "85%", "70%", "75%", "50%"]} />
          </View>
        ) : null}
      </View>
    </CardWindow>
  );
}

const SIDEBAR = (theme: Theme) => ({ flexGrow: 0, flexShrink: 0, width: 320, borderLeftWidth: 1, borderLeftColor: theme.colors.border });

// The window itself, over a dimmed board.
function CardWindow({
  theme,
  compact,
  label,
  rootRef,
  overlay,
  children,
  onPressOutside,
  onSize,
}: {
  theme: Theme;
  compact: boolean;
  label: string;
  rootRef?: RefObject<View | null>;
  // Menus, drawn over everything.
  overlay?: ReactNode;
  children: ReactNode;
  onPressOutside(): void;
  onSize(size: { width: number; height: number }): void;
}) {
  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 10, alignItems: "center", justifyContent: "center", padding: compact ? 0 : 24 }}>
      <Pressable accessibilityLabel="Close the issue" onPress={onPressOutside} style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }} />
      <View
        accessibilityLabel={label}
        onLayout={({ nativeEvent: { layout } }) => onSize({ width: layout.width, height: layout.height })}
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
        {children}
      </View>
      {overlay}
    </View>
  );
}

// The two buttons at its end are a bit bigger than elsewhere, and their signs line up with what is below.
const HEADER_ICON = { mouse: 20, touch: 24 };
function HeaderRow({ theme, padding, end, children }: { theme: Theme; padding: number; end: number; children: ReactNode }) {
  const touch = useContext(Touch);
  // The room a button has around its sign: its own, and what Lucide leaves free.
  const inset = touch ? 13 : 9;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: touch ? 8 : 10,
        paddingLeft: padding,
        paddingRight: end - inset,
        // The buttons are taller there.
        paddingVertical: touch ? 2 : 12,
        minHeight: touch ? 48 : undefined,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      }}
    >
      {children}
    </View>
  );
}

// Copies the link to the issue on GitHub, and says so for a moment.
function CopyLink({ theme, url }: { theme: Theme; url: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), 1_500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      theme={theme}
      icon="Link"
      size={16}
      label={copied ? "Copied" : undefined}
      accessibilityLabel="Copy the link to the issue"
      onPress={() =>
        void copyText(url).then(
          () => setCopied((times) => times + 1),
          () => toast.error(`Couldn't copy the link: ${url}`),
        )
      }
    />
  );
}

const TABS = [
  { id: "details", label: "Details" },
  { id: "chat", label: "Chat" },
  { id: "build", label: "Build" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function TabBar({ theme, padding, tabs, tab, onChange, trailing }: { theme: Theme; padding: number; tabs: readonly (typeof TABS)[number][]; tab: Tab; onChange?(tab: Tab): void; trailing?: ReactNode }) {
  const touch = useContext(Touch);
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", alignItems: "center", gap: 20, paddingHorizontal: padding, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      {tabs.map(({ id, label }) => (
        <Pressable
          key={id}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityState={{ selected: tab === id }}
          aria-selected={tab === id}
          onPress={() => onChange?.(id)}
          style={{ paddingVertical: touch ? 13 : 10, borderBottomWidth: 2, borderBottomColor: tab === id ? theme.colors.accent : "transparent" }}
        >
          <Text style={{ color: tab === id ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 14, fontWeight: "500" }}>{label}</Text>
        </Pressable>
      ))}
      {trailing ? <View style={{ marginLeft: "auto" }}>{trailing}</View> : null}
    </View>
  );
}

// An edit you walked away from, per issue, so going back on a phone doesn't lose it.
const edits = new Map<string, Draft>();
type Draft = { title: string; body: string; from: { title: string; body: string } };

const editOf = (card: BoardCard): Draft => ({ title: card.title, body: plainLines(card.body), from: { title: card.title, body: card.body } });
// Has the card open in its editor, with an edit you left there earlier if there is one.
export function startEditing(card: BoardCard) {
  if (!edits.has(card.key)) edits.set(card.key, editOf(card));
}

// GitHub's web editor saves Windows line endings; a text field turns them into plain ones.
const plainLines = (body: string) => body.replaceAll("\r\n", "\n");

function ago(iso: string): string {
  const age = timeAgo(iso);
  if (age === "now") return "Just now";
  // Older dates come back as a date, not an age.
  return /^\d+[mhd]$/.test(age) ? `${age} ago` : age;
}

function StatusDot({ theme, column }: { theme: Theme; column: ColumnId }) {
  return <View style={{ width: 8, height: 8, marginHorizontal: 4, borderRadius: 4, backgroundColor: columnColor(theme, column) }} />;
}

// One field: its name, and its value with an icon or labels in front. Pressing it opens a menu, if it can change.
function FieldRow({ theme, label, value, children, link, onPress }: { theme: Theme; label: string; value?: string; children?: ReactNode; link?: boolean; onPress?(row: View | null): void }) {
  const ref = useRef<View>(null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole={link ? "link" : onPress ? "button" : undefined}
      accessibilityLabel={onPress ? `${label}: ${value ?? "None"}` : undefined}
      disabled={!onPress}
      onPress={() => onPress?.(ref.current)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 34,
        // The values line up with what is around the rows, the highlight sticks out.
        marginHorizontal: -8,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: onPress && (pressed || hovered) ? theme.colors.surface2 : "transparent",
      })}
    >
      <Text style={{ width: 76, color: theme.colors.foregroundMuted, fontSize: 13 }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {children}
        {label !== "Labels" || !value ? (
          <Text style={{ flexShrink: 1, color: value ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 13 }} numberOfLines={1}>
            {value ?? "None"}
          </Text>
        ) : null}
      </View>
      {onPress ? <Icon name={link ? "ExternalLink" : "ChevronDown"} size={12} color={theme.colors.foregroundMuted} /> : null}
    </Pressable>
  );
}
