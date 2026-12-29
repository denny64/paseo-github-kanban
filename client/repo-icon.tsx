import { useProjects } from "@getpaseo/plugin/client";
import { ProjectIcon } from "@getpaseo/plugin/client/react-native";
import { Text, View } from "react-native";
import type { Theme } from "./controls";
import type { PaseoProject } from "./paseo-types";

// Muted hues that read on light and dark themes; a repo always gets the same one.
const COLORS = ["#8b5cf6", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#f59e0b", "#f97316", "#ec4899"];

function repoColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}

// The icon a repo's project has in Paseo, which draws a coloured letter for a
// project without one. Until Paseo knows the project, a letter of our own.
export function RepoIcon({ project, name, size = 16 }: { project: PaseoProject; name: string; size?: number }) {
  const ref = useProjects().find(({ id }) => id === project.projectId);
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, borderRadius: size / 4, overflow: "hidden" }}>
      {ref ? (
        <ProjectIcon project={ref} size={size} displayName={name} />
      ) : (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: repoColor(name) }}>
          <Text style={{ color: "#ffffff", fontSize: size * 0.6, lineHeight: size, fontWeight: "600" }} selectable={false}>
            {name.charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
    </View>
  );
}

// The icon with the name behind it, where there is room to spell it out.
export function RepoTag({ theme, project, name }: { theme: Theme; project: PaseoProject; name: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 1, gap: 6 }}>
      <RepoIcon project={project} name={name} />
      <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}
