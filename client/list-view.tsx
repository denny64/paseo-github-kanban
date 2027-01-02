import { ScrollView } from "@getpaseo/plugin/client/react-native";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { type BoardColumn, type DraftStatus, type QueueItem, type Schedule } from "../shared/board";
import type { FieldId } from "../shared/fields";
import { timeAgo } from "../shared/time";
import {
  ColumnHeading,
  ColumnMenuButton,
  DraftBadge,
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
  TypeTag,
} from "./controls";
import { RightClick } from "./issue-menu";
import { CardPull } from "./pull-request";
import { QuickFilter, type QuickFilters } from "./quick-filter";
import { RepoTag } from "./repo-icon";
import { QueueBadge } from "./run-all";
import { type BoardCard, cardRef, repoName } from "./use-boards";

// Every card on one scrolling page, grouped by column in board order.
export function ListView({
  theme,
  compact,
  columns,
  landing,
  byColumn,
  schedules,
  drafts,
  openKey,
  onOpen,
  onArchive,
  onMenu,
  hasMenu,
  onColumnMenu,
  queue,
  onCreate,
  shows,
  quick,
  planned,
  recurring,
}: {
  theme: Theme;
  compact: boolean;
  columns: readonly BoardColumn[];
  // The one where new issues land.
  landing?: string;
  byColumn: Map<string, BoardCard[]>;
  schedules: Map<string, Schedule>;
  drafts: Map<string, DraftStatus>;
  openKey: string | null;
  onOpen(key: string): void;
  onArchive(key: string): void;
  onMenu(key: string, at: { x: number; y: number }): void;
  // Whether a column has anything to choose from.
  hasMenu(column: BoardColumn): boolean;
  onColumnMenu(column: string, button: View | null): void;
  queue: ReadonlyMap<string, QueueItem>;
  onCreate?(): void;
  shows(field: FieldId): boolean;
  quick: QuickFilters;
  // The planned issues, above the rest.
  planned: ReactNode;
  // Keys of the cards that came from one.
  recurring: ReadonlySet<string>;
}) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ gap: 20, paddingHorizontal: compact ? 16 : 24, paddingBottom: 24 }}
    >
      {planned}
      {columns.map((column) => {
        const cards = byColumn.get(column.id)!;
        return (
          <View key={column.id} style={{ gap: 6 }}>
            <ColumnHeading
              theme={theme}
              title={column.title}
              count={cards.length}
              trailing={
                hasMenu(column) ? <ColumnMenuButton theme={theme} title={column.title} onOpen={(button) => onColumnMenu(column.id, button)} /> : null
              }
            />
            {cards.length === 0 ? column.id === landing && onCreate ? null : (
              <View style={{ height: 40, borderRadius: 10, backgroundColor: LANE_COLOR }} />
            ) : (
              <View
                style={{
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: 10,
                  backgroundColor: theme.colors.surface1,
                  overflow: "hidden",
                }}
              >
                {cards.map((card, index) => (
                  <RightClick key={card.key} onOpen={(at) => onMenu(card.key, at)}>
                    <ListRow
                      theme={theme}
                      card={card}
                      compact={compact}
                      schedule={schedules.get(card.key)}
                      draft={drafts.get(card.key)}
                      queued={queue.get(card.key)}
                      shows={shows}
                      quick={quick}
                      recurring={recurring.has(card.key)}
                      first={index === 0}
                      open={card.key === openKey}
                      onPress={() => onOpen(card.key)}
                      onArchive={() => onArchive(card.key)}
                    />
                  </RightClick>
                ))}
              </View>
            )}
            {column.id === landing && onCreate ? <NewIssueTile theme={theme} slim onPress={onCreate} /> : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

function ListRow({
  theme,
  card,
  compact,
  schedule,
  draft,
  queued,
  shows,
  quick,
  recurring,
  first,
  open,
  onPress,
  onArchive,
}: {
  theme: Theme;
  card: BoardCard;
  compact: boolean;
  schedule?: Schedule;
  draft?: DraftStatus;
  queued?: QueueItem;
  shows(field: FieldId): boolean;
  quick: QuickFilters;
  recurring: boolean;
  first: boolean;
  open: boolean;
  onPress(): void;
  onArchive(): void;
}) {
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const title = { color: theme.colors.foreground, fontSize: 14, lineHeight: 20 };
  const age = timeAgo(card.updatedAt);
  const ref = cardRef(card);
  const number = shows("number") ? `#${card.number}` : "";
  const place = shows("project") ? `${repoName(card)}${number}` : number;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ref}: ${card.title}${fieldsLabel(card)}, updated ${age === "now" ? "just now" : `${age} ago`}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: theme.colors.border,
        backgroundColor: pressed || open ? theme.colors.surface2 : "transparent",
      })}
    >
      {/* Fixed slots, also when empty, so every row lines up. */}
      <View style={{ flexDirection: "row", gap: 6 }}>
        {shows("priority") ? <View style={{ width: 16 }}>{card.priority ? <QuickFilter quick={quick} id="priorities" value={card.priority.name} name={`${card.priority.name} priority`}><PriorityTag priority={card.priority} /></QuickFilter> : null}</View> : null}
        {shows("type") ? <View style={{ width: 16 }}>{card.type ? <QuickFilter quick={quick} id="types" value={card.type.name} name={card.type.name}><TypeTag type={card.type} /></QuickFilter> : null}</View> : null}
      </View>
      {compact ? (
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={title} numberOfLines={2}>
            {card.title}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[muted, { flexShrink: 1 }]} numberOfLines={1}>
              {[shows("updated") && age, place].filter(Boolean).join(" · ")}
            </Text>
            {recurring ? <RecurringMark theme={theme} /> : null}
            {shows("pull") ? <CardPull theme={theme} card={card} /> : null}
            {shows("tasks") ? <TaskProgress theme={theme} body={card.body} column={card.column} /> : null}
            {schedule ? <ScheduleBadge theme={theme} schedule={schedule} /> : null}{queued ? <QueueBadge theme={theme} item={queued} /> : null}
            {draft ? <DraftBadge theme={theme} draft={draft} /> : null}
          </View>
        </View>
      ) : (
        <>
          {shows("number") ? (
            <Text style={[muted, { width: 40, fontVariant: ["tabular-nums"] }]} numberOfLines={1}>
              #{card.number}
            </Text>
          ) : null}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[title, { flexShrink: 1 }]} numberOfLines={1}>
              {card.title}
            </Text>
            {recurring ? <RecurringMark theme={theme} /> : null}
            {(shows("labels") ? card.labels : []).slice(0, 2).map((label) => (
              <QuickFilter key={label.name} quick={quick} id="labels" value={label.name} name={label.name} round>
                <LabelPill theme={theme} name={label.name} color={label.color} />
              </QuickFilter>
            ))}
            {shows("labels") && card.labels.length > 2 ? <Text style={muted}>+{card.labels.length - 2}</Text> : null}
          </View>
          {draft ? <DraftBadge theme={theme} draft={draft} /> : null}
          {schedule ? <ScheduleBadge theme={theme} schedule={schedule} /> : null}{queued ? <QueueBadge theme={theme} item={queued} /> : null}
          {shows("assignees") && card.assignees.length > 0 ? (
            <Text style={muted} numberOfLines={1}>
              @{card.assignees[0]}
              {card.assignees.length > 1 ? ` +${card.assignees.length - 1}` : ""}
            </Text>
          ) : null}
          {shows("pull") ? (
            <View style={{ width: 16 }}>
              <CardPull theme={theme} card={card} />
            </View>
          ) : null}
          {shows("tasks") ? (
            <View style={{ width: 56 }}>
              <TaskProgress theme={theme} body={card.body} column={card.column} />
            </View>
          ) : null}
          {shows("project") ? (
            <View style={{ width: 160, flexDirection: "row" }}>
              <QuickFilter quick={quick} id="repos" value={card.repo.nameWithOwner} name={repoName(card)}>
                <RepoTag theme={theme} project={card.project} name={repoName(card)} />
              </QuickFilter>
            </View>
          ) : null}
          {shows("updated") ? (
            <Text style={[muted, { width: 48, textAlign: "right", fontVariant: ["tabular-nums"] }]} numberOfLines={1}>
              {age}
            </Text>
          ) : null}
        </>
      )}
      {/* Only on done cards; a desktop keeps the space, so the columns line up. */}
      {card.column === "done" ? (
        <IconButton theme={theme} icon="Archive" accessibilityLabel={`Archive ${ref}`} onPress={onArchive} />
      ) : compact ? null : (
        <View style={{ width: 22 }} />
      )}
    </Pressable>
  );
}
