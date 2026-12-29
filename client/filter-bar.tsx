import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { useRef } from "react";
import { Pressable, Text, View } from "react-native";
import type { Card } from "../shared/board";
import { type FilterId, type Filters, NONE, type Sort, SORTS } from "../shared/filters";
import { IconButton, PriorityTag, TextAction, type Theme, TypeTag } from "./controls";
import type { MenuOption } from "./menu";
import { RepoIcon } from "./repo-icon";
import type { BoardRepo } from "./use-boards";

const TITLES: Record<FilterId, string> = { repos: "Repo", types: "Type", priorities: "Priority", labels: "Label" };
export const FILTER_IDS = Object.keys(TITLES) as FilterId[];

const shortRepo = (nameWithOwner: string) => nameWithOwner.split("/")[1] ?? nameWithOwner;

// Keeps "No type" lined up with the options that have an icon.
const NO_ICON = <View style={{ width: 16 }} />;

// What each filter offers: everything the repos define, once per name.
export function filterOptions(repos: readonly BoardRepo[], cards: readonly Card[]): Record<FilterId, MenuOption[]> {
  const unique = <T extends { name: string; color: string }>(options: T[], look: (option: T) => Partial<MenuOption>): MenuOption[] =>
    [...new Map(options.map((o) => [o.name, { value: o.name, label: o.name, ...look(o) }])).values()];
  const used = new Set(cards.flatMap((card) => card.labels.map((label) => label.name)));
  return {
    repos: repos
      .map(({ repo, project }) => {
        const name = shortRepo(repo.nameWithOwner);
        return { value: repo.nameWithOwner, label: name, icon: <RepoIcon project={project} name={name} /> };
      })
      .sort((a, b) => a.label.localeCompare(b.label)),
    types: [
      ...unique(repos.flatMap((r) => r.fields.types), (type) => ({ icon: <TypeTag type={type} /> })),
      { value: NONE, label: "No type", icon: NO_ICON },
    ],
    priorities: [
      ...unique(repos.flatMap((r) => r.fields.priorities), (priority) => ({ icon: <PriorityTag priority={priority} /> })),
      { value: NONE, label: "No priority", icon: NO_ICON },
    ],
    // GitHub gives every repo a set of default labels; only offer the ones on a card.
    labels: unique(repos.flatMap((r) => r.fields.labels).filter((l) => used.has(l.name)), ({ color }) => ({ color: `#${color}` })).sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  };
}

export function FilterBar({
  theme,
  compact,
  filters,
  sort,
  options,
  board,
  onOpen,
  onReverse,
  onReset,
}: {
  theme: Theme;
  compact: boolean;
  filters: Filters;
  sort: Sort;
  options: Record<FilterId, MenuOption[]>;
  // Name of the GitHub project behind the columns; null when there is none to choose from.
  board: string | null;
  onOpen(id: string, button: View | null): void;
  onReverse(): void;
  onReset(): void;
}) {
  const filtering = FILTER_IDS.some((id) => filters[id].length > 0);
  const items = (
    <>
      {FILTER_IDS.map((id) => {
        const picked = filters[id];
        const only = picked.length === 1 ? options[id].find((o) => o.value === picked[0])?.label ?? picked[0] : null;
        return (
          <MenuButton
            key={id}
            theme={theme}
            label={only ?? (picked.length > 0 ? `${TITLES[id]} (${picked.length})` : TITLES[id])}
            accessibilityLabel={`Filter by ${TITLES[id].toLowerCase()}`}
            active={picked.length > 0}
            onOpen={(button) => onOpen(id, button)}
          />
        );
      })}
      {filtering ? <TextAction theme={theme} label="Clear filters" accessibilityLabel="Clear all filters" onPress={onReset} /> : null}
      {compact ? null : <View style={{ flex: 1 }} />}
      {board ? (
        <MenuButton
          theme={theme}
          icon="SquareKanban"
          label={board}
          accessibilityLabel="Choose the GitHub project behind the columns"
          onOpen={(button) => onOpen("board", button)}
        />
      ) : null}
      <MenuButton
        theme={theme}
        label={`Sort: ${SORTS.find((s) => s.id === sort.by)!.label}`}
        accessibilityLabel="Sort issues"
        onOpen={(button) => onOpen("sort", button)}
      />
      <IconButton
        theme={theme}
        icon={sort.reverse ? "ArrowUpNarrowWide" : "ArrowDownWideNarrow"}
        accessibilityLabel="Reverse the order"
        onPress={onReverse}
      />
    </>
  );
  return compact ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ alignItems: "center", gap: 6, paddingHorizontal: 16, paddingBottom: 10 }}
    >
      {items}
    </ScrollView>
  ) : (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: 24, paddingBottom: 12 }}>
      {items}
    </View>
  );
}

export function MenuButton({
  theme,
  icon,
  label,
  accessibilityLabel,
  active,
  onOpen,
}: {
  theme: Theme;
  icon?: string;
  label: string;
  accessibilityLabel: string;
  active?: boolean;
  onOpen(button: View | null): void;
}) {
  const ref = useRef<View>(null);
  const color = active ? theme.colors.foreground : theme.colors.foregroundMuted;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={`${accessibilityLabel}: ${label}`}
      onPress={() => onOpen(ref.current)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        maxWidth: 220,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: pressed || active ? theme.colors.surface2 : "transparent",
      })}
    >
      {icon ? <Icon name={icon} size={13} color={color} /> : null}
      <Text style={{ flexShrink: 1, color, fontSize: 12, fontWeight: "500" }} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="ChevronDown" size={12} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}
