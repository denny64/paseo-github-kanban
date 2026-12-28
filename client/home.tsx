import { type PluginSidebarItemProps, type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { SettingsCard, SettingsSection, SettingsSwitch, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { boardSettings } from "../shared/board";
import { openedAtHome } from "./web";

// The sidebar row, which also opens the board when Paseo starts if that is
// switched on: only a mounted item can open a screen.
export function BoardSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const settings = useSettings(boardSettings);
  const ready = settings.status === "ready";
  const home = ready && settings.values.home;
  const open = () => openScreen({ screenId: "board" });
  useEffect(() => {
    if (ready && openedAtHome() && home) open();
  }, [ready]);
  return <SidebarRow icon="SquareKanban" active={currentScreen?.screenId === "board"} onPress={open} />;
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
            hint="In the browser and the desktop app. A link to a chat still opens that chat."
            value={ready && settings.values.home}
            disabled={!ready}
            onValueChange={(home) => ready && void settings.save({ ...settings.values, home }, settings.revision)}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
