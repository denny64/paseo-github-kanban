import { openExternalUrl, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, type ScrollView as Scroller, Text, View } from "react-native";
import { type BoardColumn, type CardPatch, type DraftStatus, type QueueItem, type Schedule } from "../shared/board";
import { compareCards, type FilterId, matches, NO_FILTERS, SORTS, type SortId } from "../shared/filters";
import { type FieldId, fieldsFor, toggleHidden } from "../shared/fields";
import { boardColumns, columnOf, mainColumn } from "../shared/columns";
import { LABELS } from "../shared/projects";
import { CardDetail, startEditing } from "./card-detail";
import {
  Button,
  ColumnHeading,
  ColumnMenuButton,
  DraftBadge,
  errorMessage,
  GitHubIcon,
  GREEN,
  IconButton,
  LabelPill,
  LANE_COLOR,
  fieldsLabel,
  NewIssueTile,
  PriorityTag,
  RecurringMark,
  ScheduleBadge,
  TaskProgress,
  type Theme,
  Touch,
  TypeTag,
} from "./controls";
import { type CardDrag, DragOverlay, Draggable, useCardDrag } from "./drag";
import { FILTER_IDS, filterMenu, filterOptions, MenuButton, ToolButton } from "./filter-bar";
import { DeleteIssue, RightClick, useIssueMenu } from "./issue-menu";
import { ListView } from "./list-view";
import { Menu, type MenuOption, useMenu } from "./menu";
import { NewIssue } from "./new-issue";
import { BoardSettingsDialog } from "./board-settings";
import { useDragBuild } from "./drag-build";
import { PlanEditor } from "./plan-editor";
import { PLANNED, PlannedColumn, PlannedList } from "./plans";
import { CardPull } from "./pull-request";
import { QuickFilter, type QuickFilters } from "./quick-filter";
import { RepoIcon } from "./repo-icon";
import { QueueBadge, RunAll, useQueue } from "./run-all";
import {
  type BoardCard,
  cardRef,
  repoName,
  useArchiveCard,
  useDrafts,
  useMoveCard,
  usePutCard,
  useSchedules,
  useUpdateCard,
} from "./use-boards";
import { useBoardData } from "./use-board-data";
import { planMatches, usePlans } from "./use-plans";
import { usePrefs } from "./use-prefs";
import { canHover, goBack, isWeb } from "./web";

// Narrower than this and a column scrolls out of view instead of squeezing its cards.
const MIN_COLUMN_WIDTH = 300;
const COLUMN_GAP = 12;
const BOARD_PADDING = 24;
const PHONE_PADDING = 16;
// What a phone shows of the next column.
const PEEK = 24;
const SNAP = { scrollSnapType: "x mandatory", scrollPaddingLeft: PHONE_PADDING } as object;
const SNAP_WIDE = { scrollSnapType: "x mandatory", scrollPaddingLeft: BOARD_PADDING } as object;
const SNAP_COLUMN = { scrollSnapAlign: "start" } as object;

// The places on the board from left to right. It opens at To do: the planned issues are a scroll to the left.
const FIRST = 1;
// The place the board was at, as a phone loses it while an issue is open over it.
let lastColumn = FIRST;
let leftForScreen = false;

// The id of the menu of one issue on the board, before its key.
const ISSUE_MENU = "issue ";
// And that of a column.
const COLUMN_MENU = "column ";

// Each screen starts fresh: on a phone an issue, and the window for a new one, open as their own.
export function BoardSurface(props: PluginScreenProps) {
  const { issue, new: creating, plan } = props.params;
  return (
    <Touch.Provider value={props.layout.compact}>
      <BoardScreen key={issue ?? creating ?? plan ?? ""} {...props} />
    </Touch.Provider>
  );
}

function BoardScreen({ theme, layout, navigation, params, openScreen }: PluginScreenProps) {
  const toast = useToast();
  const { prefs, ready: prefsReady, update: updatePrefs, saveNow: savePrefs } = usePrefs();
  const { view, sort, filters, hidden } = prefs;
  const queryClient = useQueryClient();
  const shows = (field: FieldId) => !hidden.includes(field);

  const { projects, gitHubBoards, boardId, boards } = useBoardData({ prefs, ready: prefsReady }, { poll: true, focus: true });
  const projectBoards = gitHubBoards.data?.boards ?? [];
  const boardUrl = projectBoards.find((b) => b.id === boardId)?.url;
  // Save the automatic choice, or a second project would send you back to labels.
  useEffect(() => {
    if (prefsReady && boardId && prefs.board === null) updatePrefs({ board: boardId });
  }, [prefsReady, boardId, prefs.board]);

  const schedules = useSchedules();
  const columns = useMemo(() => boardColumns(prefs.columns[boardId ?? LABELS]), [prefs.columns, boardId]);
  const places = columns.length + 1;
  const placeOf = (card: BoardCard) => columnOf(columns, card).id;
  // Where new issues land.
  const landing = mainColumn(columns, "todo")?.id;
  const drafts = useDrafts(boards);
  const putCard = usePutCard(boardId ?? null);
  const move = useMoveCard(boardId ?? null, (error) => toast.error(`Couldn't move the card: ${errorMessage(error)}`));
  const archive = useArchiveCard(boardId ?? null, (error) => toast.error(`Couldn't archive the card: ${errorMessage(error)}`));
  const update = useUpdateCard(boardId ?? null, (error) => toast.error(`Couldn't save the change: ${errorMessage(error)}`));
  const moveTo = (card: BoardCard, { role, status }: BoardColumn) => move.mutate({ card, column: role, status: status ?? undefined });
  const dragBuild = useDragBuild({ theme, boardId: boardId ?? null, prefs, updatePrefs, move: moveTo });
  const drag = useCardDrag((card, id) => {
    const column = columns.find((c) => c.id === id)!;
    if (card.column === "todo" && column.role === "in-progress") void dragBuild.drop(card, column, schedules.has(card.key) || (drafts.has(card.key) && !drafts.get(card.key)!.error));
    else moveTo(card, column);
  }, placeOf);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const queue = useQueue((error) => toast.error(`Couldn't change the queue: ${errorMessage(error)}`));
  // The column to build.
  const [runningAll, setRunningAll] = useState<BoardColumn | null>(null);

  const { compact } = layout;
  // Opened as a screen of its own, so there is no board behind it.
  const alone = compact && !!(params.issue || params.new || params.plan);
  const [openCard, setOpenCard] = useState<string | null>(params.issue ?? null);
  // A screen is over the board. The browser then scrolls it back to the start, which is no place to
  // remember. It ends with a new width or, as the app keeps the width, with a touch on the board.
  const away = useRef(false);
  const openOnPhone = (params: Record<string, string>) => {
    lastColumn = inView;
    leftForScreen = true;
    away.current = true;
    openScreen({ screenId: "board", params });
  };
  const openIssue = (key: string) => (compact ? openOnPhone({ issue: key }) : setOpenCard(key));
  const close = () => {
    if (alone) return void (goBack() || openScreen({ screenId: "board" }));
    setOpenCard(null);
    setCreating(false);
    setFollowKey(null);
    setPlanOpen(null);
  };
  const [deleting, setDeleting] = useState<BoardCard | null>(null);
  // The column to clear.
  const [clearingDone, setClearingDone] = useState<BoardColumn | null>(null);
  const [creating, setCreating] = useState(!!params.new);
  // The issue a new one goes on from.
  const [followKey, setFollowKey] = useState<string | null>(params.follow ?? null);
  const followUp = (followKey && boards.cards.find((c) => c.key === followKey)) || null;
  const startCreating = boards.repos.length > 0 ? () => (compact ? openOnPhone({ new: "1" }) : setCreating(true)) : undefined;
  // The plan that is open, or "new".
  const [planOpen, setPlanOpen] = useState<string | null>(params.plan ?? null);
  const openPlan = (plan: string) => (compact ? openOnPhone({ plan }) : setPlanOpen(plan));
  const planned = usePlans();
  const plans = planned.plans.filter((plan) => planMatches(plan, filters));
  const shownPlan = planned.plans.find((plan) => plan.id === planOpen) ?? null;
  // The first column in view, by its place.
  const [inView, setInView] = useState(() => {
    // Only back from an issue it stays where it was.
    if (!alone) {
      if (!compact || (!leftForScreen && lastColumn < FIRST)) lastColumn = FIRST;
      leftForScreen = false;
    }
    return lastColumn;
  });
  const tabsRef = useRef<Scroller>(null);
  // Where the tab of To do starts: like its column it comes first, with the planned issues to its left.
  const firstTab = useRef(0);
  const showTab = (animated: boolean) => {
    if (inView >= places / 2) tabsRef.current?.scrollToEnd({ animated });
    else tabsRef.current?.scrollTo({ x: inView < FIRST ? 0 : firstTab.current, animated });
  };
  useEffect(() => showTab(true), [inView]);
  const menu = useMenu(drag.rootRef);
  const newRef = useRef<View>(null);
  const moreRef = useRef<View>(null);
  const issueMenu = useIssueMenu(theme);
  const openIssueMenu = (key: string, at: { x: number; y: number }) => menu.openAt(ISSUE_MENU + key, at);
  const menuKey = menu.menu?.id.startsWith(ISSUE_MENU) ? menu.menu.id.slice(ISSUE_MENU.length) : null;
  const [boardWidth, setBoardWidth] = useState(0);

  const cards = useMemo(() => boards.cards.filter((card) => card.onBoard), [boards.cards]);
  // Open issues you'd otherwise lose sight of: they aren't in the chosen project.
  const elsewhere = boards.cards.filter((card) => !card.onBoard && card.column !== "done").length;
  // A project often covers a few of your repos; the rest would only fill the filters.
  const repos = useMemo(
    () =>
      boardId
        ? boards.repos.filter(({ repo: { nameWithOwner } }) =>
            filters.repos.includes(nameWithOwner) || cards.some((card) => card.repo.nameWithOwner === nameWithOwner))
        : boards.repos,
    [boardId, boards.repos, cards, filters.repos],
  );
  const options = useMemo(() => filterOptions(repos, cards), [repos, cards]);
  const filterCount = FILTER_IDS.reduce((sum, id) => sum + filters[id].length, 0);
  const shown = useMemo(() => cards.filter((card) => matches(card, filters)), [cards, filters]);
  const byColumn = useMemo(() => {
    const groups = new Map<string, BoardCard[]>(columns.map((c) => [c.id, []]));
    for (const card of shown) groups.get(columnOf(columns, card).id)!.push(card);
    for (const { id, role } of columns) {
      // What was finished last matters more there than how urgent it was.
      groups.get(id)!.sort(compareCards(role === "done" && sort.by === "priority" ? { by: "updated", reverse: false } : sort));
    }
    return groups;
  }, [shown, sort, columns]);

  const styles = useMemo(
    () => ({
      screen: { flex: 1, backgroundColor: theme.colors.surface0 },
      header: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingHorizontal: layout.compact ? 16 : 24,
        paddingTop: layout.compact ? 12 : 20,
        paddingBottom: 12,
      },
      // On a phone a long board name is cut off instead of pushing the buttons down.
      titleBlock: layout.compact ? { flex: 1, minWidth: 0 } : { flexShrink: 1, gap: 2 },
      title: { color: theme.colors.foreground, fontSize: layout.compact ? 18 : 20, fontWeight: "600" as const },
      muted: { color: theme.colors.foregroundMuted, fontSize: 12 },
      spacer: { flex: 1 },
      message: { padding: layout.compact ? 16 : 24, gap: 12, alignItems: "flex-start" as const },
      messageText: { color: theme.colors.foregroundMuted, fontSize: 14 },
      notice: { color: theme.colors.foregroundMuted, fontSize: 12, paddingHorizontal: layout.compact ? 16 : 24, paddingBottom: 8 },
      columns: { gap: COLUMN_GAP, paddingHorizontal: layout.compact ? PHONE_PADDING : BOARD_PADDING, paddingBottom: 16 },
      tabs: { flexGrow: 0, flexShrink: 0, paddingHorizontal: 12 },
      tabsContent: { gap: 2, paddingBottom: 8 },
    }),
    [theme, layout.compact],
  );

  const toggleFilter = (id: FilterId, value: string) => {
    const picked = filters[id];
    updatePrefs({ filters: { ...filters, [id]: picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value] } });
  };

  const quick: QuickFilters = { filters, toggle: (id, value) => !drag.justDropped() && toggleFilter(id, value) };

  const archiveCard = (card: BoardCard) => {
    archive.mutate(card);
    toast.show(`Archived ${cardRef(card)}. ${card.column === "done" ? "Remove the kanban:archived label" : "Reopen it"} on GitHub to bring it back.`);
  };
  const archiveKey = (key: string) => {
    const target = boards.cards.find((c) => c.key === key);
    if (target) archive.mutate(target);
  };
  const clearDone = () => {
    setClearingDone(null);
    const done = byColumn.get(clearingDone!.id) ?? [];
    for (const c of done) archive.mutate(c);
    toast.show(`Archived ${done.length} done ${done.length === 1 ? "card" : "cards"}.`);
  };

  const columnWidth = compact
    ? Math.max(0, boardWidth - PHONE_PADDING - COLUMN_GAP - PEEK)
    : Math.max(MIN_COLUMN_WIDTH, Math.floor((boardWidth - 2 * BOARD_PADDING - (columns.length - 1) * COLUMN_GAP) / columns.length));
  const step = columnWidth + COLUMN_GAP;
  const snap = drag.active ? null : compact ? SNAP : SNAP_WIDE;
  const showPlace = () => {
    if (boardWidth === 0) return;
    lastColumn = Math.min(lastColumn, places - 1);
    drag.scrollerRef.current?.scrollTo({ x: lastColumn * step, animated: false });
    setInView(lastColumn);
    away.current = false;
  };

  const card = boards.cards.find((c) => c.key === openCard);
  let body: React.ReactNode;
  if (projects.isError) {
    body = <Message styles={styles} text={errorMessage(projects.error)} />;
  } else if (projects.data && projects.data.length === 0) {
    body = <Message styles={styles} text="Add a git project in Paseo to see its GitHub issues here." />;
  } else if (gitHubBoards.isError && !gitHubBoards.data) {
    body = (
      <Message styles={styles} text={`Couldn't load your boards: ${errorMessage(gitHubBoards.error)}`}>
        <Button theme={theme} label="Try again" icon="RotateCw" onPress={() => gitHubBoards.refetch()} />
      </Message>
    );
  } else if (boards.repos.length === 0 && boards.failed.length > 0 && !boards.fetching) {
    body = (
      <Message styles={styles} text={errorMessage(boards.failed[0].error)}>
        <Button theme={theme} label="Try again" icon="RotateCw" onPress={() => boards.refetch()} />
      </Message>
    );
  } else if (!boards.ready || !projects.data) {
    body = <Message styles={styles} text="Loading issues…" />;
  } else if (alone) {
    // Only when it isn't among the cards, for example after a link to an archived one.
    body = card || creating || planOpen ? null : <Message styles={styles} text="This issue isn't on the board any more." />;
  } else if (view === "list") {
    body = (
      <ListView
        theme={theme}
        compact={layout.compact}
        columns={columns}
        landing={landing}
        byColumn={byColumn}
        schedules={schedules}
        openKey={openCard ?? menuKey}
        onOpen={openIssue}
        onArchive={archiveKey}
        onMenu={openIssueMenu}
        hasMenu={(column) => columnMenu(column).length > 0}
        onColumnMenu={(column, button) => menu.open(COLUMN_MENU + column, button)}
        queue={queue.items}
        drafts={drafts}
        onCreate={compact ? undefined : startCreating}
        shows={shows}
        quick={quick}
        recurring={planned.issues}
        planned={<PlannedList theme={theme} plans={plans} targets={boards.repos} onOpen={openPlan} onCreate={() => openPlan("new")} />}
      />
    );
  } else {
    body = (
      <>
        {compact ? (
          <ScrollView ref={tabsRef} horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} contentContainerStyle={styles.tabsContent}>
            <ColumnTab theme={theme} icon="Repeat" title={PLANNED} count={plans.length} selected={inView === 0} onPress={() => drag.scrollerRef.current?.scrollTo({ x: 0, animated: true })} />
            {columns.map((column, index) => (
              <ColumnTab
                key={column.id}
                theme={theme}
                title={column.title}
                count={byColumn.get(column.id)!.length}
                selected={inView === index + FIRST}
                dropping={drag.hover === column.id && !!drag.dragging && placeOf(drag.dragging.card) !== column.id}
                dropRef={drag.target(column.id, true)}
                onPlace={index === 0 ? (x) => ((firstTab.current = x), showTab(false)) : undefined}
                onPress={() => drag.scrollerRef.current?.scrollTo({ x: (index + FIRST) * step, animated: true })}
              />
            ))}
          </ScrollView>
        ) : null}
        <View ref={drag.viewportRef} style={{ flex: 1, minWidth: 0 }} onLayout={(e) => setBoardWidth(e.nativeEvent.layout.width)}>
          <ScrollView
            ref={drag.scrollerRef}
            horizontal
            showsHorizontalScrollIndicator={!compact}
            // Touch would scroll the board away under a lifted card; a mouse can't.
            scrollEnabled={isWeb || !drag.active}
            onScroll={(e) => {
              const { x } = e.nativeEvent.contentOffset;
              drag.onScroll(x);
              if (boardWidth === 0 || away.current) return;
              lastColumn = Math.max(0, Math.min(places - 1, Math.round(x / step)));
              setInView(lastColumn);
            }}
            scrollEventThrottle={16}
            // Comes to rest at a column, but not while a dragged card moves the board.
            {...(!isWeb ? { snapToInterval: step, decelerationRate: "fast" as const } : {})}
            // Its place is only known with its width.
            style={[{ flex: 1, opacity: boardWidth === 0 ? 0 : 1 }, snap]}
            contentContainerStyle={styles.columns}
          >
            <PlannedColumn theme={theme} plans={plans} targets={boards.repos} width={columnWidth} heading={!compact} snap={SNAP_COLUMN} onOpen={openPlan} onCreate={() => openPlan("new")} />
            {columns.map((column) => (
              <Column
                key={column.id}
                theme={theme}
                column={column.id}
                dropping={drag.hover === column.id && !!drag.dragging && placeOf(drag.dragging.card) !== column.id}
                // On a phone the tabs say it.
                title={compact ? undefined : column.title}
                width={columnWidth}
                cards={byColumn.get(column.id)!}
                drafts={drafts}
                // A phone has the button at the top, and no room for both.
                onCreate={column.id === landing && !compact ? startCreating : undefined}
                shows={shows}
                quick={quick}
                recurring={planned.issues}
                schedules={schedules}
                drag={drag}
                openKey={openCard ?? menuKey}
                onOpen={openIssue}
                onArchive={archiveKey}
                onMenu={openIssueMenu}
                onMenuButton={columnMenu(column).length > 0 ? (button) => menu.open(COLUMN_MENU + column.id, button) : undefined}
                queue={queue.items}
              />
            ))}
          </ScrollView>
          {/* After the scroller, which is then there to move: just opened, another board, or another size. */}
          <WhenShown key={`${compact} ${boardWidth} ${columnWidth}`} run={showPlace} />
        </View>
      </>
    );
  }

  const cardFields = boards.repos.find((r) => r.repo.nameWithOwner === card?.repo.nameWithOwner)?.fields;
  const updateCard = (patch: CardPatch, onSaved?: () => void) =>
    card && cardFields && update.mutate({ card, fields: cardFields, patch }, { onSuccess: onSaved });
  const refresh = () => !boards.fetching && void boards.refetch();
  // What the three dots of a column offer. Without anything they aren't there.
  function columnMenu({ id, role }: BoardColumn): MenuOption[] {
    const icon = (name: string) => <Icon name={name} size={14} color={theme.colors.foregroundMuted} />;
    const count = byColumn.get(id)!.length;
    if (role === "done") return count > 0 ? [{ value: "archive", label: "Archive all", icon: icon("Archive") }] : [];
    if (role !== "todo") return [];
    return [
      ...(count > 0 ? [{ value: "run", label: "Run all", detail: String(count), icon: icon("Hammer") }] : []),
      ...(queue.waiting > 0 ? [{ value: "stop", label: "Stop the queue", detail: `${queue.waiting} waiting`, icon: icon("CircleStop") }] : []),
      ...(queue.waiting === 0 && queue.failed > 0 ? [{ value: "stop", label: "Forget failed starts", icon: icon("X") }] : []),
      ...(filterCount > 0 ? [{ value: "reset", label: "Reset filters", icon: icon("ListFilter") }] : []),
    ];
  }
  const columnAction = (column: BoardColumn, value: string) => {
    if (value === "archive") setClearingDone(column);
    else if (value === "run") setRunningAll(column);
    else if (value === "stop") queue.stop.mutate();
    else updatePrefs({ filters: NO_FILTERS });
  };
  const openOnGitHub = () => void openExternalUrl(boardUrl ?? "https://github.com/issues");
  const openMenu = menuContent();
  function menuContent(): { options: MenuOption[]; selected: string[]; multiple?: boolean; stay?: boolean; onSelect(value: string): void; onClear?(): void; back?: { label: string; onPress(): void } } | null {
    const id = menu.menu?.id;
    const filterId = FILTER_IDS.find((f) => f === id);
    const icon = (name: string) => <Icon name={name} size={14} color={theme.colors.foregroundMuted} />;
    const boardActions = [
      { value: "refresh", label: boards.fetching ? "Refreshing…" : "Refresh", icon: icon("RotateCw") },
      { value: "github", label: "Open on GitHub", icon: icon("ExternalLink") },
      { value: "settings", label: "Board settings", icon: icon("Settings") },
    ];
    const act = (value: string) => {
      if (value === "refresh") refresh();
      else if (value === "github") openOnGitHub();
      else {
        menu.close();
        setSettingsOpen(true);
      }
    };
    if (id === "more") return { options: boardActions, selected: [], onSelect: act };
    if (id === "filter") {
      return {
        options: filterMenu(filters, options),
        selected: FILTER_IDS.filter((f) => filters[f].length > 0),
        onSelect: menu.go,
        onClear: () => updatePrefs({ filters: NO_FILTERS }),
      };
    }
    if (id === "view") {
      const hiddenCount = fieldsFor(view).filter((field) => !shows(field.id)).length;
      return {
        options: [
          { value: "board", label: "Board", icon: icon("Kanban") },
          { value: "list", label: "List", icon: icon("List") },
          { value: "sort", label: "Sort by", icon: icon("ArrowUpDown"), detail: SORTS.find((s) => s.id === sort.by)!.label, more: true, line: true },
          { value: "reverse", label: "Reverse the order", icon: icon(sort.reverse ? "ArrowUpNarrowWide" : "ArrowDownWideNarrow") },
          { value: "fields", label: "Fields", icon: icon("Eye"), detail: hiddenCount > 0 ? `${hiddenCount} hidden` : undefined, more: true },
          // A desktop has a menu of its own for these.
          ...(compact
            ? [
                ...columns
                  .flatMap((column, index) =>
                    columnMenu(column).flatMap((option) =>
                      option.value === "run" && (view === "list" ? column.id === landing : index + FIRST === inView)
                        ? [{ ...option, value: `run ${column.id}`, label: `Run all in ${column.title}` }]
                        : option.value === "stop" && column.id === landing
                          ? [option]
                          : [],
                    ),
                  )
                  .map((option, index) => ({ ...option, line: index === 0 })),
                { ...boardActions[0], line: true },
                ...boardActions.slice(1),
              ]
            : []),
        ],
        selected: [view, ...(sort.reverse ? ["reverse"] : [])],
        stay: true,
        onSelect: (value) => {
          if (value === "board" || value === "list") updatePrefs({ view: value });
          else if (value === "reverse") updatePrefs({ sort: { ...sort, reverse: !sort.reverse } });
          else if (value === "stop") queue.stop.mutate();
          else if (value.startsWith("run ")) {
            menu.close();
            setRunningAll(columns.find((column) => value === `run ${column.id}`) ?? null);
          } else if (boardActions.some((action) => action.value === value)) act(value);
          else menu.go(value);
        },
      };
    }
    if (filterId) {
      return {
        back: { label: "Filter", onPress: () => menu.go("filter") },
        options: options[filterId],
        selected: filters[filterId],
        multiple: true,
        onSelect: (value) => toggleFilter(filterId, value),
        onClear: () => updatePrefs({ filters: { ...filters, [filterId]: [] } }),
      };
    }
    if (id === "sort") {
      return {
        back: { label: "View", onPress: () => menu.go("view") },
        options: SORTS.map((s) => ({ value: s.id, label: s.label })),
        selected: [sort.by],
        stay: true,
        onSelect: (value) => updatePrefs({ sort: { by: value as SortId, reverse: false } }),
      };
    }
    if (id === "new") {
      return {
        options: [{ value: "plan", label: "Plan new issue", icon: <Icon name="Repeat" size={14} color={theme.colors.foregroundMuted} /> }],
        selected: [],
        onSelect: () => openPlan("new"),
      };
    }
    const menuColumn = id?.startsWith(COLUMN_MENU) && columns.find((column) => COLUMN_MENU + column.id === id);
    if (menuColumn) return { options: columnMenu(menuColumn), selected: [], onSelect: (value) => columnAction(menuColumn, value) };
    if (id === "fields") {
      const fields = fieldsFor(view);
      return {
        back: { label: "View", onPress: () => menu.go("view") },
        options: fields.map((field) => ({ value: field.id, label: field.label })),
        selected: fields.map((field) => field.id).filter(shows),
        multiple: true,
        onSelect: (value) => updatePrefs({ hidden: toggleHidden(hidden, value) }),
      };
    }
    if (id === "board") {
      return {
        options: [
          ...projectBoards.map((b) => ({ value: b.id, label: b.owner ? `${b.title} (${b.owner})` : b.title })),
          { value: LABELS, label: "All issues, by kanban label" },
        ],
        selected: [boardId ?? LABELS],
        // Another board has other projects and labels, so filters would only hide its cards.
        onSelect: (value) => value !== (boardId ?? LABELS) && updatePrefs({ board: value, filters: NO_FILTERS }),
      };
    }
    const target = menuKey && boards.cards.find((c) => c.key === menuKey);
    if (target) {
      const draft = drafts.get(target.key);
      return issueMenu(target, {
        // While an agent writes it up, the two would undo each other.
        onEdit:
          draft && !draft.error
            ? undefined
            : () => {
                startEditing(target);
                openIssue(target.key);
              },
        onArchive: () => archiveCard(target),
        onDelete: () => setDeleting(target),
      });
    }
    if (id === "card-labels" && card && cardFields) {
      const on = card.labels.map((label) => label.name);
      return {
        options: cardFields.labels.map(({ name, color }) => ({ value: name, label: name, color: `#${color}` })),
        selected: on,
        multiple: true,
        // One change at a time, so an answer from GitHub never undoes a newer click.
        onSelect: (value) => !update.isPending && updateCard(on.includes(value) ? { removeLabel: value } : { addLabel: value }),
      };
    }
    return null;
  }
  // Some repos loaded and some didn't: say which and why, without hiding the rest.
  const skipped = boards.repos.length > 0 ? boards.failed : [];

  const canSwitch = boardId !== undefined && projectBoards.length > 0;
  const summary =
    boards.repos.length > 0 ? (
      <Text style={styles.muted}>
        {shown.length === cards.length ? shown.length : `${shown.length} of ${cards.length}`}{" "}
        {cards.length === 1 ? "issue" : "issues"} · {repos.length} {repos.length === 1 ? "project" : "projects"}
        {elsewhere > 0 ? ` · ${elsewhere} open not on this board` : ""}
      </Text>
    ) : null;

  return (
    <View ref={drag.rootRef} style={styles.screen} onTouchStart={() => void (away.current = false)}>
      {alone ? null : (
        <>
          <View style={styles.header}>
            <View style={styles.titleBlock}>
              <View accessibilityLabel="GitHub issues" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <GitHubIcon size={layout.compact ? 18 : 20} color={theme.colors.foreground} />
                {layout.compact && canSwitch ? null : (
                  <Text style={styles.title} numberOfLines={1}>
                    Issues
                  </Text>
                )}
                {canSwitch ? (
                  <View style={{ flexShrink: 1, minWidth: 0 }}>
                    <MenuButton
                      theme={theme}
                      icon={layout.compact ? undefined : "SquareKanban"}
                      label={projectBoards.find((b) => b.id === boardId)?.title ?? "All issues"}
                      accessibilityLabel="Switch board"
                      onOpen={(button) => menu.open("board", button)}
                    />
                  </View>
                ) : null}
              </View>
              {layout.compact ? null : summary}
            </View>
            {compact ? null : (
              <>
                <View style={styles.spacer} />
                <View ref={moreRef}>
                  <IconButton theme={theme} icon="Ellipsis" size={16} accessibilityLabel="More for this board" onPress={() => menu.open("more", moreRef.current)} />
                </View>
              </>
            )}
            {boards.repos.length > 0 ? (
              <>
                <ToolButton theme={theme} compact={compact} icon="ListFilter" label="Filter" count={filterCount} onOpen={(button) => menu.open("filter", button)} onClear={() => updatePrefs({ filters: NO_FILTERS })} />
                <ToolButton theme={theme} compact={compact} icon="SlidersHorizontal" label="View" onOpen={(button) => menu.open("view", button)} />
              </>
            ) : null}
            <View ref={newRef} style={{ flexDirection: "row", gap: 1, borderRadius: 8, overflow: "hidden" }}>
              <Button
                theme={theme}
                // On a phone the board's name needs the room.
                label={layout.compact ? undefined : "New issue"}
                accessibilityLabel="New issue"
                icon="Plus"
                color={GREEN}
                square
                disabled={!startCreating}
                onPress={() => startCreating?.()}
              />
              <Button theme={theme} accessibilityLabel="More ways to create an issue" icon="ChevronDown" color={GREEN} square narrow disabled={!startCreating} onPress={() => menu.open("new", newRef.current)} />
            </View>
          </View>

          {skipped.length > 0 ? (
            <Text style={styles.notice} numberOfLines={2}>
              Couldn't load {skipped.map((f) => `${f.project.projectDisplayName} (${errorMessage(f.error)})`).join(", ")}.
            </Text>
          ) : null}

        </>
      )}

      <View style={{ flex: 1, minHeight: 0 }}>{body}</View>

      {boards.repos.length > 0 ? (
        <NewIssue
          key={followUp?.key ?? ""}
          followUp={followUp}
          theme={theme}
          compact={layout.compact}
          open={creating}
          targets={boards.repos}
          boardId={boardId ?? null}
          onClose={close}
          onCreated={async (project, card) => {
            // A refresh already under way doesn't know this issue yet and would take it off the board.
            await queryClient.cancelQueries({ queryKey: ["board", project.projectRootPath] });
            putCard(project, card);
          }}
          onOpen={(key) => {
            // In this same window, which on a phone is this same screen.
            setCreating(false);
            setFollowKey(null);
            setOpenCard(key);
          }}
        />
      ) : null}

      {planOpen && boards.repos.length > 0 && (planOpen === "new" || shownPlan) ? (
        <PlanEditor key={planOpen} theme={theme} compact={layout.compact} plan={shownPlan} targets={boards.repos} boardId={boardId ?? null} onClose={close} />
      ) : null}

      {dragBuild.dialog}
      {runningAll ? (
        <RunAll
          theme={theme}
          column={runningAll.title}
          cards={byColumn.get(runningAll.id) ?? []}
          filtered={filterCount > 0}
          boardId={boardId ?? null}
          queue={queue}
          skip={(card) => schedules.has(card.key) || (drafts.has(card.key) && !drafts.get(card.key)!.error)}
          onClose={() => setRunningAll(null)}
        />
      ) : null}
      {settingsOpen ? (
        <BoardSettingsDialog
          theme={theme}
          prefs={prefs}
          board={projectBoards.find((b) => b.id === boardId) ?? null}
          onSave={(patch) => {
            setSettingsOpen(false);
            updatePrefs(patch);
            // The daemon reads the columns too, to know what each is for.
            void savePrefs().then(() => queryClient.invalidateQueries({ queryKey: ["board"] }));
          }}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      <DeleteIssue
        theme={theme}
        card={deleting}
        boardId={boardId ?? null}
        scheduled={!!deleting && schedules.has(deleting.key)}
        onClose={() => setDeleting(null)}
        onDeleted={(card) => {
          setDeleting(null);
          if (openCard === card.key) close();
          toast.show(`Deleted ${cardRef(card)}.`);
        }}
      />
      <Modal title="Archive all done cards" open={!!clearingDone} onOpenChange={(open) => !open && setClearingDone(null)}>
        <Modal.Content>
          <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }}>
            Hide the {(clearingDone && byColumn.get(clearingDone.id)?.length) ?? 0} cards shown in {clearingDone?.title}? Each issue gets the kanban:archived label and stays closed as
            completed. Remove the label on GitHub to bring a card back.
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button theme={theme} label="Archive all" icon="Archive" primary onPress={clearDone} />
            <Button theme={theme} label="Cancel" onPress={() => setClearingDone(null)} />
          </View>
        </Modal.Content>
      </Modal>

      {card && cardFields ? (
        <CardDetail
          key={card.key}
          theme={theme}
          compact={layout.compact}
          card={card}
          fields={cardFields}
          board={projectBoards.find((b) => b.id === boardId)?.title ?? null}
          schedule={schedules.get(card.key)}
          draft={drafts.get(card.key)}
          saving={update.isPending}
          onClose={close}
          columns={columns}
          onMove={(column) => moveTo(card, column)}
          onUpdate={updateCard}
          onOpenLabels={(button) => menu.open("card-labels", button)}
          boardId={boardId ?? null}
          onOpenAgent={(agentId) => {
            // On a phone, back then leads to the issue again.
            if (!alone) setOpenCard(null);
            navigation?.openAgent({ agentId });
          }}
          onBuildStarted={() => card.column !== "in-progress" && move.mutate({ card, column: "in-progress" })}
          onArchive={() => {
            close();
            archiveCard(card);
          }}
          onDelete={() => setDeleting(card)}
          onFollowUp={() => {
            if (compact) return openOnPhone({ new: "1", follow: card.key });
            setOpenCard(null);
            setFollowKey(card.key);
            setCreating(true);
          }}
          asking={!!deleting}
        />
      ) : null}

      {menu.menu && openMenu ? <Menu theme={theme} menu={menu.menu} {...openMenu} key={menu.menu.id} onClose={menu.close} /> : null}

      <DragOverlay drag={drag}>{(dragged) => <CardTile theme={theme} card={dragged} shows={shows} lifted />}</DragOverlay>
    </View>
  );
}

function WhenShown({ run }: { run(): void }) {
  useLayoutEffect(run, []);
  return null;
}

function Message({
  styles,
  text,
  children,
}: {
  styles: { message: object; messageText: object };
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.message}>
      <Text style={styles.messageText}>{text}</Text>
      {children}
    </View>
  );
}

function Column({
  theme,
  column,
  dropping,
  title,
  width,
  cards,
  schedules,
  drafts,
  drag,
  openKey,
  onOpen,
  onArchive,
  onMenu,
  onMenuButton,
  queue,
  onCreate,
  shows,
  quick,
  recurring,
}: {
  theme: Theme;
  column: string;
  // A card from another column is over it.
  dropping: boolean;
  title?: string;
  // Keys of the cards that came from a planned issue.
  recurring: ReadonlySet<string>;
  width: number;
  cards: BoardCard[];
  schedules: Map<string, Schedule>;
  drafts: Map<string, DraftStatus>;
  drag: CardDrag;
  openKey: string | null;
  onOpen(key: string): void;
  onArchive(key: string): void;
  onMenu(key: string, at: { x: number; y: number }): void;
  onMenuButton?(button: View | null): void;
  queue: ReadonlyMap<string, QueueItem>;
  // Shows a tile for a new issue below the cards.
  onCreate?(): void;
  shows(field: FieldId): boolean;
  quick: QuickFilters;
}) {
  return (
    <View
      ref={drag.target(column)}
      style={{
        width,
        ...SNAP_COLUMN,
        gap: 8,
        // Always bordered (transparent at rest) so highlighting a drop target doesn't shift the layout.
        padding: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: dropping ? theme.colors.accent : "transparent",
        backgroundColor: dropping ? theme.colors.surface1 : LANE_COLOR,
      }}
    >
      {title ? (
        <ColumnHeading
          theme={theme}
          title={title}
          count={cards.length}
          trailing={
            onMenuButton ? <ColumnMenuButton theme={theme} title={title} onOpen={onMenuButton} /> : null
          }
        />
      ) : null}
      <ScrollView
        // Only as tall as its cards, so the tile follows the last one and stays in view when they scroll.
        style={onCreate ? { flexGrow: 0, flexShrink: 1 } : { flex: 1 }}
        scrollEnabled={!drag.active}
        contentContainerStyle={{ gap: 8, paddingBottom: onCreate ? 0 : 16 }}
      >
        {/* An empty column needs no text: the lane shows it's there. */}
        {cards.map((card) => (
            <Draggable key={card.key} drag={drag} card={card}>
              <RightClick onOpen={(at) => onMenu(card.key, at)}>
                <CardTile
                  theme={theme}
                  card={card}
                  schedule={schedules.get(card.key)}
                  draft={drafts.get(card.key)}
                  queued={queue.get(card.key)}
                  shows={shows}
                  quick={quick}
                  recurring={recurring.has(card.key)}
                  open={card.key === openKey}
                  onPress={() => !drag.justDropped() && onOpen(card.key)}
                  onArchive={() => onArchive(card.key)}
                  onLongPress={drag.arm ? () => drag.arm!(card.key) : undefined}
                  onPressOut={drag.disarm}
                />
              </RightClick>
            </Draggable>
          ))}
      </ScrollView>
      {onCreate ? (
        <View style={{ flexShrink: 0 }}>
          <NewIssueTile theme={theme} onPress={onCreate} />
        </View>
      ) : null}
    </View>
  );
}

function CardTile({
  theme,
  card,
  schedule,
  draft,
  queued,
  shows,
  quick,
  recurring,
  lifted,
  open,
  onPress,
  onLongPress,
  onPressOut,
  onArchive,
}: {
  theme: Theme;
  card: BoardCard;
  schedule?: Schedule;
  draft?: DraftStatus;
  queued?: QueueItem;
  shows(field: FieldId): boolean;
  quick?: QuickFilters;
  recurring?: boolean;
  // The copy that follows the pointer while dragging.
  lifted?: boolean;
  // Its details are showing.
  open?: boolean;
  onPress?(): void;
  onLongPress?(): void;
  onPressOut?(): void;
  onArchive?(): void;
}) {
  const ref = cardRef(card);
  const [hovered, setHovered] = useState(false);
  const canArchive = !!onArchive && card.column === "done";
  // With a mouse only while you point at the card. Left of the priority, which then stays where it is.
  const showArchive = canArchive && (hovered || !canHover);
  const showPriority = !!card.priority && shows("priority");
  return (
    // Not Pressable's own hover: that ends over the button inside it.
    <View {...(canArchive && canHover ? ({ onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) } as object) : {})}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${ref}: ${card.title}${fieldsLabel(card)}`}
        accessibilityHint="Opens the card. Drag it to another column to move it."
        onPress={onPress}
        onLongPress={onLongPress}
        onPressOut={onPressOut}
        delayLongPress={250}
        style={({ pressed }) => ({
          gap: 6,
          padding: 12,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: lifted || open ? theme.colors.accent : theme.colors.border,
          backgroundColor: pressed || lifted ? theme.colors.surface2 : theme.colors.surface1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {shows("project") ? (
            <QuickFilter quick={quick} id="repos" value={card.repo.nameWithOwner} name={repoName(card)}>
              <RepoIcon project={card.project} name={repoName(card)} size={20} />
            </QuickFilter>
          ) : null}
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }} numberOfLines={1} selectable={false}>
            {shows("number") ? `#${card.number}` : ""}
          </Text>
          <View style={{ flex: 1 }} />
          {schedule ? <ScheduleBadge theme={theme} schedule={schedule} /> : null}
          {queued ? <QueueBadge theme={theme} item={queued} /> : null}
          {/* As tall as the button, so the card doesn't move. */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 22 }}>
            {showArchive ? (
              <View style={showPriority ? null : { marginRight: -4 }}>
                <IconButton theme={theme} icon="Archive" accessibilityLabel={`Archive ${ref}`} onPress={onArchive!} />
              </View>
            ) : null}
            {showPriority ? (
              <QuickFilter quick={quick} id="priorities" value={card.priority!.name} name={`${card.priority!.name} priority`}>
                <PriorityTag priority={card.priority!} />
              </QuickFilter>
            ) : null}
          </View>
        </View>
        <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }} numberOfLines={3} selectable={false}>
          {card.title}
        </Text>
        {draft ? <DraftBadge theme={theme} draft={draft} /> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 6 }}>
          {card.type && shows("type") ? (
            <QuickFilter quick={quick} id="types" value={card.type.name} name={card.type.name}>
              <TypeTag type={card.type} size={14} />
            </QuickFilter>
          ) : null}
          {recurring ? <RecurringMark theme={theme} /> : null}
          {shows("pull") ? <CardPull theme={theme} card={card} /> : null}
          {shows("tasks") ? <TaskProgress theme={theme} body={card.body} column={card.column} /> : null}
          {(shows("labels") ? card.labels : []).map((label) => (
            <QuickFilter key={label.name} quick={quick} id="labels" value={label.name} name={label.name} round>
              <LabelPill theme={theme} name={label.name} color={label.color} />
            </QuickFilter>
          ))}
          {(shows("assignees") ? card.assignees : []).map((login) => (
            <Text key={login} style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              @{login}
            </Text>
          ))}
        </View>
      </Pressable>
    </View>
  );
}

function ColumnTab({
  theme,
  icon,
  title,
  count,
  selected,
  dropping,
  dropRef,
  onPlace,
  onPress,
}: {
  theme: Theme;
  icon?: string;
  title: string;
  count: number;
  selected: boolean;
  dropping?: boolean;
  dropRef?(view: View | null): void;
  onPlace?(x: number): void;
  onPress(): void;
}) {
  return (
    <Pressable
      ref={dropRef}
      onLayout={onPlace && (({ nativeEvent }) => onPlace(nativeEvent.layout.x))}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      aria-selected={selected}
      accessibilityLabel={`${title}, ${count} cards`}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 40,
        paddingHorizontal: 9,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: dropping ? theme.colors.accent : "transparent",
        backgroundColor: selected || dropping ? theme.colors.surface2 : "transparent",
      }}
    >
      {icon ? <Icon name={icon} size={12} color={theme.colors.foregroundMuted} /> : null}
      <Text style={{ color: selected ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 13 }}>
        {title} {count}
      </Text>
    </Pressable>
  );
}
