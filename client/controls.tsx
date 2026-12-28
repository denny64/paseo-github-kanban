import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { type ReactNode, useMemo } from "react";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { Pressable, Text, View } from "react-native";
import type { Card, ColumnId, Schedule } from "../shared/board";
import { taskProgress } from "../shared/tasks";
import { runAtLabel } from "../shared/time";

export type Theme = PluginSurfaceProps["theme"];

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
export const githubColor = (name: string) => GITHUB_COLORS[name] ?? GITHUB_COLORS.GRAY;

export function Button({
  theme,
  label,
  icon,
  primary,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  theme: Theme;
  label?: string;
  icon?: string;
  primary?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress(): void;
}) {
  const color = primary ? theme.colors.accentForeground : theme.colors.foreground;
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
        gap: 6,
        paddingHorizontal: label ? 12 : 8,
        paddingVertical: 8,
        borderRadius: 8,
        backgroundColor: primary ? theme.colors.accent : theme.colors.surface2,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={14} color={color} /> : null}
      {label ? <Text style={{ color, fontSize: 13, fontWeight: "500" }}>{label}</Text> : null}
    </Pressable>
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
const TYPE_ICONS: Record<string, string> = { bug: "Bug", feature: "Sparkles", task: "ClipboardList" };

// `iconOnly` leaves the name to screen readers, for rows where the column says enough.
function IconTag({ theme, icon, name, color, iconOnly }: { theme: Theme; icon: string; name: string; color: string; iconOnly?: boolean }) {
  if (iconOnly) {
    return (
      <View accessibilityLabel={name}>
        <Icon name={icon} size={15} color={githubColor(color)} />
      </View>
    );
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name={icon} size={13} color={githubColor(color)} />
      <Text style={{ color: theme.colors.foreground, fontSize: 12 }} selectable={false}>
        {name}
      </Text>
    </View>
  );
}

export function PriorityTag({ theme, priority, iconOnly }: { theme: Theme; priority: NonNullable<Card["priority"]>; iconOnly?: boolean }) {
  return <IconTag theme={theme} iconOnly={iconOnly} icon={PRIORITY_ICONS[priority.name.toLowerCase()] ?? "Flag"} {...priority} />;
}

export function TypeTag({ theme, type, iconOnly }: { theme: Theme; type: NonNullable<Card["type"]>; iconOnly?: boolean }) {
  return <IconTag theme={theme} iconOnly={iconOnly} icon={TYPE_ICONS[type.name.toLowerCase()] ?? "CircleDot"} {...type} />;
}

// How far along the issue's task list is ("2/5"). Nothing without a task list.
export function TaskProgress({ theme, body }: { theme: Theme; body: string }) {
  const { done, total } = useMemo(() => taskProgress(body), [body]);
  if (total === 0) return null;
  return (
    <View accessibilityLabel={`${done} of ${total} tasks done`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="ListChecks" size={13} color={theme.colors.foregroundMuted} />
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }} selectable={false}>
        {done}/{total}
      </Text>
    </View>
  );
}

// Muted hues that read on light and dark themes; a repo always gets the same one.
const REPO_COLORS = ["#8b5cf6", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#f59e0b", "#f97316", "#ec4899"];

export function repoColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return REPO_COLORS[Math.abs(hash) % REPO_COLORS.length];
}

// A card's repo: squarer than a label pill so the two read apart.
export function RepoTag({ theme, name }: { theme: Theme; name: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 1,
        gap: 5,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: repoColor(name) }} />
      <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 11, fontWeight: "500" }} numberOfLines={1}>
        {name}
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
  onPress,
}: {
  theme: Theme;
  icon: string;
  label?: string;
  accessibilityLabel: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        padding: 4,
        borderRadius: 6,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <Icon name={icon} size={14} color={theme.colors.foregroundMuted} />
      {label ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{label}</Text> : null}
    </Pressable>
  );
}

// Small text action for column headings ("Clear").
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
