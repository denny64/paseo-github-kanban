import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, type RefObject, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { CheckBox, inputStyle, type Theme } from "./controls";
import { measure } from "./drag";
import { useEscape } from "./web";

export type MenuOption = { value: string; label: string; color?: string; icon?: ReactNode };
export type OpenMenu = { id: string; x: number; y: number; rootWidth: number; rootHeight: number };

const WIDTH = 260;
const MARGIN = 12;
const MAX_HEIGHT = 520;
const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
// Web only, so React Native's types don't know it; elsewhere it does nothing.
const BLUR = { backdropFilter: "blur(6px)" } as object;

// Where a menu under `button` goes, in the coordinates of the surface.
export async function anchorBelow(id: string, button: View | null, root: View | null): Promise<OpenMenu | null> {
  const [at, origin] = await Promise.all([measure(button), measure(root)]);
  if (!at || !origin) return null;
  return {
    id,
    x: Math.max(MARGIN, Math.min(at.x - origin.x, origin.width - WIDTH - MARGIN)),
    y: at.y - origin.y + at.height + 4,
    rootWidth: origin.width,
    rootHeight: origin.height,
  };
}

export function useMenu(rootRef: RefObject<View | null>) {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  return {
    menu,
    close: () => setMenu(null),
    open: (id: string, button: View | null) => void anchorBelow(id, button, rootRef.current).then(setMenu),
  };
}

// A dropdown over the surface. Render it last inside the element that owns the
// root ref, so nothing covers or clips it.
export function Menu({
  theme,
  menu,
  options,
  selected,
  multiple,
  onSelect,
  onClear,
  onClose,
}: {
  theme: Theme;
  menu: OpenMenu;
  options: readonly MenuOption[];
  selected: readonly string[];
  // Stays open so several values can be picked.
  multiple?: boolean;
  onSelect(value: string): void;
  onClear?(): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  useEscape(onClose);
  const shown = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  // Room for every option, about 33 px each, plus the search field and "Show all".
  // A button low on the screen gets its menu moved up instead of cut short.
  const wanted = Math.min(MAX_HEIGHT, options.length * 33 + (options.length > 8 ? 44 : 0) + (onClear ? 44 : 0) + 12);
  const top = Math.max(MARGIN, Math.min(menu.y, menu.rootHeight - MARGIN - wanted));
  return (
    <View style={{ ...FILL, zIndex: 20 }}>
      <Pressable accessibilityLabel="Close the menu" onPress={onClose} style={FILL} />
      <View
        style={{
          position: "absolute",
          left: menu.x,
          top,
          width: Math.min(WIDTH, menu.rootWidth - 2 * MARGIN),
          maxHeight: Math.min(MAX_HEIGHT, menu.rootHeight - top - MARGIN),
          padding: 4,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.2)",
        }}
      >
        {/* See-through, so the cards below stay partly visible while filtering. */}
        <View style={[FILL, { borderRadius: 9 }, BLUR]} />
        <View style={{ ...FILL, borderRadius: 9, backgroundColor: theme.colors.surface1, opacity: 0.75 }} />
        {options.length > 8 ? (
          // In a View, because a bare input is drawn below the see-through layer.
          <View>
            <TextInput
              accessibilityLabel="Search options"
              value={query}
              onChangeText={setQuery}
              placeholder="Search"
              placeholderTextColor={theme.colors.foregroundMuted}
              autoFocus
              style={[inputStyle(theme), { paddingVertical: 6, marginBottom: 4 }]}
            />
          </View>
        ) : null}
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
          {shown.map((option) => {
            const checked = selected.includes(option.value);
            return (
              <Pressable
                key={option.value}
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked }}
                accessibilityLabel={option.label}
                onPress={() => {
                  onSelect(option.value);
                  if (!multiple) onClose();
                }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: 8,
                  paddingVertical: 8,
                  borderRadius: 6,
                  backgroundColor: pressed || (checked && !multiple) ? theme.colors.surface2 : "transparent",
                })}
              >
                {multiple ? <CheckBox theme={theme} checked={checked} /> : null}
                {option.icon}
                {option.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: option.color }} /> : null}
                <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }} numberOfLines={1}>
                  {option.label}
                </Text>
                {checked && !multiple ? <Icon name="Check" size={14} color={theme.colors.accent} /> : null}
              </Pressable>
            );
          })}
          {shown.length === 0 ? (
            <Text style={{ padding: 8, color: theme.colors.foregroundMuted, fontSize: 13 }}>Nothing found</Text>
          ) : null}
        </ScrollView>
        {onClear && selected.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClear();
              onClose();
            }}
            style={{ marginTop: 4, padding: 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>Show all</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
