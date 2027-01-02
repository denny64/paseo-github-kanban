import { Icon } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, useContext, useEffect, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import type { Card } from "../shared/board";
import { type FilterId, type Filters, NONE } from "../shared/filters";
import { PriorityTag, type Theme, Touch, TOUCH_SIZE, TypeTag } from "./controls";
import type { MenuOption } from "./menu";
import { RepoIcon } from "./repo-icon";
import type { BoardRepo } from "./use-boards";
import { setTooltip } from "./web";

const TITLES: Record<FilterId, string> = { repos: "Project", types: "Type", priorities: "Priority", labels: "Label" };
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

// What the Filter menu starts with: each filter, and what is picked in it.
export const filterMenu = (filters: Filters, options: Record<FilterId, MenuOption[]>): MenuOption[] =>
  FILTER_IDS.map((id) => ({
    value: id,
    label: TITLES[id],
    detail: filters[id].map((value) => nameOf(options[id], value)).join(", ") || undefined,
    more: true,
  }));

const nameOf = (options: readonly MenuOption[], value: string) => options.find((option) => option.value === value)?.label ?? value;

// Opens a menu, from the top of the board. On a phone only the icon fits. With a count
// there is a cross beside it that takes everything off.
export function ToolButton({ theme, compact, icon, label, count = 0, onOpen, onClear }: { theme: Theme; compact: boolean; icon: string; label: string; count?: number; onOpen(button: View | null): void; onClear?(): void }) {
  const ref = useRef<View>(null);
  const clearRef = useRef<View>(null);
  const on = count > 0;
  const clearLabel = `Clear ${count === 1 ? "the filter" : `all ${count} filters`}`;
  useEffect(() => setTooltip(clearRef.current, clearLabel), [clearLabel, on]);
  const box = (pressed: boolean) => ({
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingVertical: 8,
    backgroundColor: theme.colors.surface2,
    opacity: pressed ? 0.8 : 1,
  });
  return (
    <View ref={ref} style={{ flexDirection: "row", borderRadius: 8, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={on ? `${label}: ${count}` : label}
        onPress={() => onOpen(ref.current)}
        style={({ pressed }) => ({ ...box(pressed), gap: 6, ...(compact ? { minWidth: TOUCH_SIZE, minHeight: TOUCH_SIZE } : {}), paddingHorizontal: compact ? 8 : 12, ...(on && onClear ? { paddingRight: 6 } : {}) })}
      >
        <Icon name={icon} size={compact ? 18 : 14} color={on ? theme.colors.accent : theme.colors.foreground} />
        {compact ? null : <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "500" }}>{label}</Text>}
        {on ? <Text style={{ color: theme.colors.accent, fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count}</Text> : null}
      </Pressable>
      {on && onClear ? (
        <Pressable ref={clearRef} accessibilityRole="button" accessibilityLabel={clearLabel} onPress={onClear} style={({ pressed }) => ({ ...box(pressed), ...(compact ? { minWidth: 36 } : {}), paddingLeft: 4, paddingRight: 10 })}>
          <Icon name="X" size={compact ? 16 : 13} color={theme.colors.foregroundMuted} />
        </Pressable>
      ) : null}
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
  icon?: string | ReactNode;
  label: string;
  accessibilityLabel: string;
  active?: boolean;
  onOpen(button: View | null): void;
}) {
  const ref = useRef<View>(null);
  const touch = useContext(Touch);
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
        minHeight: touch ? 40 : undefined,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: pressed || active ? theme.colors.surface2 : "transparent",
      })}
    >
      {typeof icon === "string" ? <Icon name={icon} size={13} color={color} /> : icon}
      <Text style={{ flexShrink: 1, color, fontSize: touch ? 13 : 12, fontWeight: "500" }} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="ChevronDown" size={12} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}
