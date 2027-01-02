import { type PluginSidebarItemProps, type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { SettingsCard, SettingsSection, SettingsSwitch, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { boardSettings } from "../shared/board";
import { useBoardData } from "./use-board-data";
import { usePrefs } from "./use-prefs";
import { openedAtHome } from "./web";

// The sidebar row, which also opens the board when Paseo starts if that is
// switched on: only a mounted item can open a screen. Shows how many issues wait
// for your review, whatever the board is filtered on.
export function BoardSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const settings = useSettings(boardSettings);
  const ready = settings.status === "ready";
  const home = ready && settings.values.home;
  const open = () => openScreen({ screenId: "board" });
  useEffect(() => {
    if (ready) void openedAtHome().then((atHome) => atHome && home && open());
  }, [ready]);
  const active = currentScreen?.screenId === "board";
  // While the board is open it does the polling.
  const { boards } = useBoardData(usePrefs(), { poll: !active, focus: false });
  const count = boards.cards.filter((card) => card.onBoard && card.column === "in-review").length;
  return (
    <SidebarRow
      icon="SquareKanban"
      active={active}
      onPress={open}
      trailing={
        count > 0 ? (
          <View
            accessibilityLabel={`${count} in review`}
            style={{ minWidth: 20, alignItems: "center", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: theme.colors.accent }}
          >
            <Text style={{ color: theme.colors.accentForeground, fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count}</Text>
          </View>
        ) : null
      }
    />
  );
}

export function BoardSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(boardSettings);
  const ready = settings.status === "ready";
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding: 24 }}>
      <SettingsSection title="Start page">
        <SettingsCard>
          <SettingsSwitch
            label="Open Kanban when Paseo starts"
            hint="A link to a chat still opens that chat. On a phone, returning to the app leaves you where you were."
            value={ready && settings.values.home}
            disabled={!ready}
            onValueChange={(home) => ready && void settings.save({ ...settings.values, home }, settings.revision)}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
