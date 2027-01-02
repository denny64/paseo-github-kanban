import { View } from "react-native";
import type { Theme } from "./controls";
import { Choice, Dialog, Section } from "./dialog";
import type { Prefs } from "./use-prefs";

const DRAG_BUILD: { value: Prefs["dragBuild"]; label: string }[] = [
  { value: "ask", label: "Ask me" },
  { value: "always", label: "Start the build, with the agent I used last" },
  { value: "never", label: "Only move it" },
];

export function BoardSettingsDialog({ theme, prefs, updatePrefs, onClose }: { theme: Theme; prefs: Prefs; updatePrefs(patch: Partial<Prefs>): void; onClose(): void }) {
  return (
    <Dialog theme={theme} title="Board settings" onClose={onClose}>
      <Section theme={theme} title="When I drag an issue from To do to In progress">
        <View>
          {DRAG_BUILD.map(({ value, label }) => (
            <Choice key={value} theme={theme} selected={prefs.dragBuild === value} label={label} onPress={() => updatePrefs({ dragBuild: value })} />
          ))}
        </View>
      </Section>
    </Dialog>
  );
}
