import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { Pressable, Text, View } from "react-native";
import { COLUMNS, type ColumnId, type Schedule } from "../shared/board";
import { timeAgo } from "../shared/time";
import {
  ColumnHeading,
  IconButton,
  LabelPill,
  LANE_COLOR,
  PriorityTag,
  RepoTag,
  ScheduleBadge,
  TaskProgress,
  TextAction,
  type Theme,
  TypeTag,
} from "./controls";
import { type BoardCard, cardRef, repoName } from "./use-boards";

// Every card on one scrolling page, grouped by column in board order.
export function ListView({
  theme,
  compact,
  byColumn,
  schedules,
  openKey,
  onOpen,
  onStartAgent,
  onArchive,
  onClearDone,
}: {
  theme: Theme;
  compact: boolean;
  byColumn: Map<ColumnId, BoardCard[]>;
  schedules: Map<string, Schedule>;
  openKey: string | null;
  onOpen(key: string): void;
  onStartAgent(key: string): void;
  onArchive(key: string): void;
  onClearDone(): void;
}) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ gap: 20, paddingHorizontal: compact ? 16 : 24, paddingBottom: 24 }}
    >
      {COLUMNS.map((column) => {
        const cards = byColumn.get(column.id)!;
        return (
          <View key={column.id} style={{ gap: 6 }}>
            <ColumnHeading
              theme={theme}
              column={column.id}
              title={column.title}
              count={cards.length}
              trailing={
                column.id === "done" && cards.length > 0 ? (
                  <TextAction theme={theme} label="Clear" accessibilityLabel="Archive all done cards" onPress={onClearDone} />
                ) : null
              }
            />
            {cards.length === 0 ? (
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
                  <ListRow
                    key={card.key}
                    theme={theme}
                    card={card}
                    compact={compact}
                    schedule={schedules.get(card.key)}
                    first={index === 0}
                    open={card.key === openKey}
                    onPress={() => onOpen(card.key)}
                    onStartAgent={() => onStartAgent(card.key)}
                    onArchive={() => onArchive(card.key)}
                  />
                ))}
              </View>
            )}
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
  first,
  open,
  onPress,
  onStartAgent,
  onArchive,
}: {
  theme: Theme;
  card: BoardCard;
  compact: boolean;
  schedule?: Schedule;
  first: boolean;
  open: boolean;
  onPress(): void;
  onStartAgent(): void;
  onArchive(): void;
}) {
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const title = { color: theme.colors.foreground, fontSize: 14, lineHeight: 20 };
  const age = timeAgo(card.updatedAt);
  const ref = cardRef(card);
  const detail = [card.priority && `${card.priority.name} priority`, card.type?.name].filter(Boolean).map((part) => `, ${part}`).join("");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ref}: ${card.title}${detail}, updated ${age === "now" ? "just now" : `${age} ago`}`}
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
        <View style={{ width: 15 }}>{card.priority ? <PriorityTag theme={theme} priority={card.priority} iconOnly /> : null}</View>
        <View style={{ width: 15 }}>{card.type ? <TypeTag theme={theme} type={card.type} iconOnly /> : null}</View>
      </View>
      {compact ? (
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={title} numberOfLines={2}>
            {card.title}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[muted, { flexShrink: 1 }]} numberOfLines={1}>
              {age} · {ref}
            </Text>
            <TaskProgress theme={theme} body={card.body} />
            {schedule ? <ScheduleBadge theme={theme} schedule={schedule} /> : null}
          </View>
        </View>
      ) : (
        <>
          <Text style={[muted, { width: 40, fontVariant: ["tabular-nums"] }]} numberOfLines={1}>
            #{card.number}
          </Text>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[title, { flexShrink: 1 }]} numberOfLines={1}>
              {card.title}
            </Text>
            {card.labels.slice(0, 2).map((label) => (
              <LabelPill key={label.name} theme={theme} name={label.name} color={label.color} />
            ))}
            {card.labels.length > 2 ? <Text style={muted}>+{card.labels.length - 2}</Text> : null}
          </View>
          {schedule ? <ScheduleBadge theme={theme} schedule={schedule} /> : null}
          {card.assignees.length > 0 ? (
            <Text style={muted} numberOfLines={1}>
              @{card.assignees[0]}
              {card.assignees.length > 1 ? ` +${card.assignees.length - 1}` : ""}
            </Text>
          ) : null}
          <View style={{ width: 56 }}>
            <TaskProgress theme={theme} body={card.body} />
          </View>
          <View style={{ width: 160, flexDirection: "row" }}>
            <RepoTag theme={theme} name={repoName(card)} />
          </View>
          <Text style={[muted, { width: 48, textAlign: "right", fontVariant: ["tabular-nums"] }]} numberOfLines={1}>
            {age}
          </Text>
        </>
      )}
      {/* Same slot either way so rows line up: start open cards, archive done ones. */}
      {card.column !== "done" ? (
        <IconButton theme={theme} icon="Play" accessibilityLabel={`Start an agent on ${ref}`} onPress={onStartAgent} />
      ) : (
        <IconButton theme={theme} icon="Archive" accessibilityLabel={`Archive ${ref}`} onPress={onArchive} />
      )}
    </Pressable>
  );
}
