import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Plan } from "../shared/board";
import { everyLabel } from "../shared/recurring";
import { dashed, PriorityTag, type Theme, TypeTag } from "./controls";
import { RepoIcon } from "./repo-icon";
import type { BoardRepo } from "./use-boards";

// More icons than this leave no room for the priority.
const MAX_ICONS = 6;

export const PLANNED = "Planned";

export function nextLabel(iso: string, now = new Date()): string {
  const at = new Date(iso);
  return at.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

// One planned issue, whatever the number of projects it is for.
export function PlanTile({ theme, plan, targets, row, onPress }: { theme: Theme; plan: Plan; targets: readonly BoardRepo[]; row?: boolean; onPress(): void }) {
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  // A colour and icon from any of its repos will do.
  const find = (pick: "types" | "priorities", name: string | null) => (name === null ? undefined : (targets.flatMap(({ fields }) => fields[pick]).find((option) => option.name === name) ?? { name, color: "GRAY" }));
  const type = find("types", plan.type);
  const priority = find("priorities", plan.priority);
  const failed = plan.results.filter((result) => result.state === "failed");
  const when = plan.busy ? "Creating…" : plan.paused ? "Paused" : nextLabel(plan.nextAt);
  const icons = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {plan.projects.slice(0, MAX_ICONS).map(({ repo }) => {
        const target = targets.find((t) => t.repo.nameWithOwner === repo);
        return target ? <RepoIcon key={repo} project={target.project} name={repo.split("/")[1]} size={20} /> : null;
      })}
      {plan.projects.length > MAX_ICONS ? <Text style={muted}>+{plan.projects.length - MAX_ICONS}</Text> : null}
    </View>
  );
  const timing = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={plan.paused ? "Pause" : "Repeat"} size={13} color={theme.colors.foregroundMuted} />
      <Text style={muted} numberOfLines={1} selectable={false}>
        {everyLabel(plan.every)} · {when}
      </Text>
      {plan.build ? (
        <View accessibilityLabel="Starts a build">
          <Icon name="Hammer" size={13} color={theme.colors.foregroundMuted} />
        </View>
      ) : null}
    </View>
  );
  const error =
    failed.length > 0 ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="TriangleAlert" size={12} color={theme.colors.statusDanger} />
        <Text style={{ flexShrink: 1, color: theme.colors.statusDanger, fontSize: 12 }} numberOfLines={row ? 1 : 2}>
          {failed.length === 1 ? `${failed[0].repo.split("/")[1]}: ${failed[0].message}` : `Failed for ${failed.length} projects`}
        </Text>
      </View>
    ) : null;
  const title = (
    <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }} numberOfLines={row ? 1 : 3} selectable={false}>
      {plan.title}
    </Text>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Planned: ${plan.title}, ${everyLabel(plan.every).toLowerCase()}, ${plan.projects.length} ${plan.projects.length === 1 ? "project" : "projects"}`}
      onPress={onPress}
      style={({ pressed }) => ({
        gap: row ? 4 : 6,
        paddingHorizontal: 12,
        paddingVertical: row ? 10 : 12,
        ...dashed(theme.colors.foregroundMuted, { opacity: 0.45 }),
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
        opacity: plan.paused ? 0.6 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 22 }}>
        {icons}
        {row ? title : null}
        <View style={{ flex: 1 }} />
        {type ? <TypeTag type={type} size={14} /> : null}
        {priority ? <PriorityTag priority={priority} /> : null}
      </View>
      {row ? null : title}
      {timing}
      {error}
    </Pressable>
  );
}

function PlanNewTile({ theme, onPress }: { theme: Theme; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, backgroundColor: pressed ? theme.colors.surface2 : "transparent" })}>
      <Icon name="Plus" size={14} color={theme.colors.foregroundMuted} />
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }} selectable={false}>
        Plan new issue
      </Text>
    </Pressable>
  );
}

const Heading = ({ theme, count }: { theme: Theme; count: number }) => (
  <>
    <Icon name="Repeat" size={13} color={theme.colors.foregroundMuted} />
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, fontWeight: "600" }}>{PLANNED}</Text>
    <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 13 }}>{count}</Text>
  </>
);

type Props = { theme: Theme; plans: readonly Plan[]; targets: readonly BoardRepo[]; onOpen(id: string): void; onCreate(): void };

// Left of To do. Has no lane behind it, as nothing can be dropped here.
export function PlannedColumn({ theme, plans, targets, onOpen, onCreate, width, heading, snap }: Props & { width: number; heading: boolean; snap: object }) {
  return (
    <View accessibilityLabel="Planned issues" style={{ width, ...snap, gap: 8, padding: 8 }}>
      {heading ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
          <Heading theme={theme} count={plans.length} />
        </View>
      ) : null}
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
        {plans.map((plan) => (
          <PlanTile key={plan.id} theme={theme} plan={plan} targets={targets} onPress={() => onOpen(plan.id)} />
        ))}
        {plans.length === 0 ? (
          <Text style={{ padding: 12, color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19, textAlign: "center" }}>
            Issues that come back, such as monthly maintenance. Created for you in each project you choose.
          </Text>
        ) : null}
      </ScrollView>
      <PlanNewTile theme={theme} onPress={onCreate} />
    </View>
  );
}

// The same above the list, folded until you want to see it.
export function PlannedList({ theme, plans, targets, onOpen, onCreate }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${open ? "Hide" : "Show"} the planned issues`}
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
        <Heading theme={theme} count={plans.length} />
      </Pressable>
      {open ? (
        <>
          {plans.map((plan) => (
            <PlanTile key={plan.id} theme={theme} plan={plan} targets={targets} row onPress={() => onOpen(plan.id)} />
          ))}
          <PlanNewTile theme={theme} onPress={onCreate} />
        </>
      ) : null}
    </View>
  );
}
