import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, type RefObject, useContext } from "react";
import { Pressable, Text, View } from "react-native";
import { IconButton, type Theme, Touch } from "./controls";
import { useEscape } from "./escape";
import { Menu, type MenuOption, type useMenu } from "./menu";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

// A small window over the board. Paseo's own Modal has no room for our menus, which it would cover.
export function Dialog({ theme, title, width = 460, rootRef, menu, menus = {}, footer, onClose, children }: {
  theme: Theme;
  title: string;
  width?: number;
  // For the menus inside it, by id.
  rootRef?: RefObject<View | null>;
  menu?: ReturnType<typeof useMenu>;
  menus?: Record<string, { options: readonly MenuOption[]; selected: string; onSelect(value: string): void }>;
  footer?: ReactNode;
  onClose(): void;
  children: ReactNode;
}) {
  const touch = useContext(Touch);
  useEscape(onClose);
  const open = menu?.menu ? menus[menu.menu.id] : undefined;
  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 10, alignItems: "center", justifyContent: "center", padding: touch ? 16 : 24 }}>
      <Pressable accessibilityLabel="Close the window" onPress={onClose} style={{ ...FILL, backgroundColor: "rgba(0, 0, 0, 0.45)" }} />
      <View
        accessibilityLabel={title}
        style={{ width: "100%", maxWidth: width, maxHeight: "100%", overflow: "hidden", borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface0 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 20, paddingRight: 12, paddingTop: 12, paddingBottom: 4 }}>
          <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }} numberOfLines={2}>
            {title}
          </Text>
          <IconButton theme={theme} icon="X" size={18} accessibilityLabel="Close" onPress={onClose} />
        </View>
        <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 16, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>{footer}</View>
        ) : null}
      </View>
      {menu?.menu && open ? <Menu theme={theme} menu={menu.menu} options={open.options} selected={[open.selected]} onSelect={open.onSelect} onClose={menu.close} key={menu.menu.id} /> : null}
    </View>
  );
}

export function Section({ theme, title, trailing, children }: { theme: Theme; title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 20 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function Choice({ theme, selected, label, onPress }: { theme: Theme; selected: boolean; label: string; onPress(): void }) {
  const touch = useContext(Touch);
  const color = selected ? theme.colors.accent : theme.colors.foregroundMuted;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected} accessibilityLabel={label} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: touch ? 40 : 26 }}>
      <View style={{ width: 16, height: 16, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: color }}>
        {selected ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} /> : null}
      </View>
      <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
