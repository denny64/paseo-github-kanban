import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { Animated, Pressable, Text, View } from "react-native";
import type { Card, ColumnId, DraftStatus, Schedule } from "../shared/board";
import { taskProgress } from "../shared/tasks";
import { isWeb } from "./web";
import { runAtLabel } from "../shared/time";

export type Theme = PluginSurfaceProps["theme"];

// On a phone, where a finger needs about 44 px.
export const Touch = createContext(false);
export const TOUCH_SIZE = 44;

// Barely-there fill for column lanes and empty lists. Grey with a low alpha
// shows up the same on light and dark themes.
export const LANE_COLOR = "rgba(128, 128, 128, 0.05)";

// GitHub names the colours of types and priorities instead of giving a hex value.
const GITHUB_COLORS: Record<string, string> = {
  GRAY: "#8b949e",
  BLUE: "#3b82f6",
  GREEN: "#22a35a",
  YELLOW: "#d4a017",
  ORANGE: "#f0883e",
  RED: "#e5534b",
  PINK: "#ec4899",
  PURPLE: "#8b5cf6",
};
const githubColor = (name: string) => GITHUB_COLORS[name] ?? GITHUB_COLORS.GRAY;

// A dashed edge. CSS has no say in how long dashes are, so on the web it's a
// drawing; the phone apps use the plain border.
export function dashed(color: string, { radius = 10, opacity = 1 } = {}): object {
  if (!isWeb) return { borderRadius: radius, borderWidth: 1, borderStyle: "dashed", borderColor: color };
  // Half of the stroke falls outside, which leaves 1 px.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><rect width="100%" height="100%" rx="${radius}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="2" stroke-dasharray="6 5"/></svg>`;
  return { borderRadius: radius, backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
}

// The way to a new issue, below the ones there are.
export function NewIssueTile({ theme, slim, onPress }: { theme: Theme; slim?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Create new issue"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: slim ? 44 : 64,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        ...dashed(theme.colors.foregroundMuted, { opacity: 0.35 }),
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }} selectable={false}>
        Create new issue
      </Text>
    </Pressable>
  );
}

// GitHub's own green, whatever the theme's accent is.
export const GREEN = "#1f883d";
// GitHub's colour for what can't be undone, with white text on it.
export const RED = "#cf222e";

export function Button({
  theme,
  label,
  icon,
  primary,
  color: fill,
  disabled,
  square,
  narrow,
  accessibilityLabel,
  onPress,
}: {
  theme: Theme;
  label?: string;
  icon?: string;
  primary?: boolean;
  // Side by side in one rounded box.
  square?: boolean;
  // For an arrow beside a button.
  narrow?: boolean;
  // Its own background, with white text.
  color?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress(): void;
}) {
  const touch = useContext(Touch);
  const color = fill ? "#ffffff" : primary ? theme.colors.accentForeground : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        ...(touch ? { minWidth: narrow ? 34 : TOUCH_SIZE, minHeight: TOUCH_SIZE } : {}),
        paddingHorizontal: label ? 12 : 8,
        paddingVertical: 8,
        borderRadius: square ? 0 : 8,
        backgroundColor: fill ?? (primary ? theme.colors.accent : theme.colors.surface2),
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={touch && !label ? 18 : 14} color={color} /> : null}
      {label ? <Text style={{ color, fontSize: 13, fontWeight: "500" }}>{label}</Text> : null}
    </Pressable>
  );
}

// Only the box; the row or button around it handles the press.
export function CheckBox({ theme, checked }: { theme: Theme; checked: boolean }) {
  return (
    <View
      style={{
        width: 16,
        height: 16,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 4,
        borderWidth: 1,
        borderColor: checked ? theme.colors.accent : theme.colors.foregroundMuted,
        backgroundColor: checked ? theme.colors.accent : "transparent",
      }}
    >
      {checked ? <Icon name="Check" size={12} color={theme.colors.accentForeground} /> : null}
    </View>
  );
}

export function inputStyle(theme: Theme, multiline = false) {
  return {
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    ...(multiline ? { minHeight: 120, textAlignVertical: "top" as const } : {}),
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function columnColor(theme: Theme, column: ColumnId): string {
  if (column === "in-progress") return theme.colors.statusWarning;
  if (column === "in-review") return theme.colors.accent;
  if (column === "done") return theme.colors.statusSuccess;
  return theme.colors.foregroundMuted;
}

export function LabelPill({ theme, name, color }: { theme: Theme; name: string; color: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
      }}
    >
      {/* The dot is GitHub's label colour; the text stays on theme colours. */}
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: `#${color}` }} />
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{name}</Text>
    </View>
  );
}

const PRIORITY_ICONS: Record<string, string> = { urgent: "CircleAlert", high: "ChevronsUp", medium: "Equal", low: "ChevronDown" };
// Low is blue, as in Jira; the others keep GitHub's colour.
const priorityColor = (priority: { name: string; color: string }) =>
  priority.name.toLowerCase() === "low" ? "#2684ff" : githubColor(priority.color);

// Types look like they do in Jira: a blue tick box for a task, a green bookmark
// for a feature and red for a bug. Other types keep GitHub's colour.
const TYPE_COLORS: Record<string, string> = { task: "#4bade8", feature: "#63ba3c", bug: "#e5493a" };
const tile = (color: string, shape: string) => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="2.5" fill="${color}"/>${shape}</svg>`,
});
const TYPE_TILES: Record<string, { svg: string }> = {
  task: tile(TYPE_COLORS.task, '<path d="M4.2 8.3l2.6 2.6 5-5.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  feature: tile(TYPE_COLORS.feature, '<path d="M5 3.5h6a.5.5 0 0 1 .5.5v8.5L8 9.6l-3.5 2.9V4a.5.5 0 0 1 .5-.5z" fill="#ffffff"/>'),
};
const typeColor = (type: { name: string; color: string }) => TYPE_COLORS[type.name.toLowerCase()] ?? githubColor(type.color);

// Came from a planned issue.
export function RecurringMark({ theme }: { theme: Theme }) {
  return (
    <View accessibilityLabel="Created by a plan">
      <Icon name="Repeat" size={13} color={theme.colors.foregroundMuted} />
    </View>
  );
}

// Priority and type are only icons, so rows and cards add this to their own label.
const PULL_LABELS = { open: "pull request open", merged: "pull request merged", blocked: "pull request can't be merged", draft: "draft pull request" };
export const fieldsLabel = (card: Card) =>
  [card.priority && `${card.priority.name} priority`, card.type?.name, card.pull && PULL_LABELS[card.pull.state]].filter(Boolean).map((part) => `, ${part}`).join("");

export function PriorityTag({ priority }: { priority: { name: string; color: string } }) {
  return (
    <View accessibilityLabel={`${priority.name} priority`}>
      <Icon name={PRIORITY_ICONS[priority.name.toLowerCase()] ?? "Flag"} size={16} color={priorityColor(priority)} />
    </View>
  );
}

export function TypeTag({ type, size = 16 }: { type: { name: string; color: string }; size?: number }) {
  const name = type.name.toLowerCase();
  const tileIcon = TYPE_TILES[name];
  return (
    <View accessibilityLabel={type.name}>
      {tileIcon ? <Icon icon={tileIcon} size={size} color={typeColor(type)} /> : <Icon name={name === "bug" ? "Bug" : "CircleDot"} size={size} color={typeColor(type)} />}
    </View>
  );
}

// How far along the issue's task list is ("2/5"). Nothing without a task list.
// In review everything should be ticked, so what is still open stands out there.
export function TaskProgress({ theme, body, column }: { theme: Theme; body: string; column: ColumnId }) {
  const { done, total } = useMemo(() => taskProgress(body), [body]);
  if (total === 0) return null;
  const color = column === "in-review" && done < total ? GITHUB_COLORS.ORANGE : theme.colors.foregroundMuted;
  return (
    <View accessibilityLabel={`${done} of ${total} tasks done`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="ListChecks" size={13} color={color} />
      <Text style={{ color, fontSize: 12, fontVariant: ["tabular-nums"] }} selectable={false}>
        {done}/{total}
      </Text>
    </View>
  );
}

// A card's scheduled start, or why it failed. `long` spells it out for the card view.
export function ScheduleBadge({ theme, schedule, long }: { theme: Theme; schedule: Schedule; long?: boolean }) {
  const color = schedule.error ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  const text = schedule.error
    ? long ? `Scheduled start failed: ${schedule.error}` : "Start failed"
    : long ? `Starts at ${runAtLabel(schedule.runAt)}` : runAtLabel(schedule.runAt);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
      <Icon name={schedule.error ? "TriangleAlert" : "Clock"} size={12} color={color} />
      <Text style={{ flexShrink: 1, color, fontSize: 12 }} numberOfLines={long ? 3 : 1}>
        {text}
      </Text>
    </View>
  );
}

// A new issue an agent is still writing up, or why that failed.
// A pulsing bar where text is on its way.
export function Skeleton({ theme, width, height }: { theme: Theme; width: `${number}%` | number; height: number }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const step = (toValue: number) => Animated.timing(opacity, { toValue, duration: 750, useNativeDriver: !isWeb });
    const pulse = Animated.loop(Animated.sequence([step(0.4), step(1)]));
    pulse.start();
    return () => pulse.stop();
  }, []);
  return <Animated.View style={{ width, height, borderRadius: 6, backgroundColor: theme.colors.surface2, opacity }} />;
}

export function DraftBadge({ theme, draft, long }: { theme: Theme; draft: DraftStatus; long?: boolean }) {
  const color = draft.error ? theme.colors.statusDanger : theme.colors.accent;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
      <Icon name={draft.error ? "TriangleAlert" : "Sparkles"} size={12} color={color} />
      <Text style={{ flexShrink: 1, color, fontSize: 12 }} numberOfLines={long ? 3 : 1}>
        {draft.error ? (long ? `Saved as you typed it. Writing it up failed: ${draft.error}` : "Write-up failed") : "Being written up…"}
      </Text>
    </View>
  );
}

export function ColumnHeading({
  theme,
  column,
  title,
  count,
  trailing,
}: {
  theme: Theme;
  column: ColumnId;
  title: string;
  count: number;
  trailing?: ReactNode;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: columnColor(theme, column) }} />
      <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{title}</Text>
      <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 13 }}>{count}</Text>
      {trailing}
    </View>
  );
}

// Compact icon action for card tiles and list rows.
export function IconButton({
  theme,
  icon,
  label,
  accessibilityLabel,
  size = 14,
  onPress,
}: {
  theme: Theme;
  icon: string;
  size?: number;
  label?: string;
  accessibilityLabel: string;
  onPress(): void;
}) {
  // The small ones sit inside a card, which a big button would stretch.
  const big = useContext(Touch) && size >= 16;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={big ? 0 : 8}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        padding: 4,
        ...(big ? { minWidth: TOUCH_SIZE, minHeight: TOUCH_SIZE } : {}),
        borderRadius: 6,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <Icon name={icon} size={big ? Math.max(20, size) : size} color={theme.colors.foregroundMuted} />
      {label ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{label}</Text> : null}
    </Pressable>
  );
}

// The three dots in a column's heading.
export function ColumnMenuButton({ theme, title, onOpen }: { theme: Theme; title: string; onOpen(button: View | null): void }) {
  const ref = useRef<View>(null);
  return (
    // Taller than the heading's text, which would push this column down.
    <View ref={ref} style={{ marginVertical: -4 }}>
      <IconButton theme={theme} icon="Ellipsis" size={16} accessibilityLabel={`More for ${title}`} onPress={() => onOpen(ref.current)} />
    </View>
  );
}

// Small text action ("Clear filters").
export function TextAction({ theme, label, accessibilityLabel, onPress }: { theme: Theme; label: string; accessibilityLabel: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: pressed ? theme.colors.surface2 : "transparent" })}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

// GitHub's own mark (Octicons, MIT); Lucide dropped its brand icons.
const GITHUB_MARK = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>',
};

export function GitHubIcon({ size, color }: { size: number; color: string }) {
  return <Icon icon={GITHUB_MARK} size={size} color={color} />;
}
