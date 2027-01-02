import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { CheckBox, inputStyle, type Theme, Touch } from "./controls";
import { measure } from "./drag";
import { useEscape } from "./escape";
import { isWeb, onPressBeside, onRightClick } from "./web";

export type MenuOption = {
  value: string;
  label: string;
  color?: string;
  icon?: ReactNode;
  // What it is set to, at the end of the row.
  detail?: string;
  // Goes on to another menu in the same place.
  more?: boolean;
  // Starts a new group.
  line?: boolean;
  // In red: it can't be undone.
  danger?: boolean;
};
export type OpenMenu = { id: string; x: number; y: number; rootWidth: number; rootHeight: number };

const WIDTH = 260;
const MARGIN = 12;
const MAX_HEIGHT = 520;
const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
// Web only, so React Native's types don't know it. The phone apps have no blur.
const BLUR = { backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" } as object;
// How far a finger moves before it's a swipe and no longer a tap.
const SWIPE = 16;

const clampX = (x: number, width: number) => Math.max(MARGIN, Math.min(x, width - WIDTH - MARGIN));

// Where a menu under `button` goes, in the coordinates of the surface.
export async function anchorBelow(id: string, button: View | null, root: View | null): Promise<OpenMenu | null> {
  const [at, origin] = await Promise.all([measure(button), measure(root)]);
  if (!at || !origin) return null;
  return {
    id,
    x: clampX(at.x - origin.x, origin.width),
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
    // Another menu in the place of this one.
    go: (id: string) => setMenu((current) => current && { ...current, id }),
    open: (id: string, button: View | null) => void anchorBelow(id, button, rootRef.current).then(setMenu),
    // At a point in the window.
    openAt: (id: string, at: { x: number; y: number }) =>
      void measure(rootRef.current).then(
        (origin) => origin && setMenu({ id, x: clampX(at.x - origin.x, origin.width), y: at.y - origin.y, rootWidth: origin.width, rootHeight: origin.height }),
      ),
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
  stay,
  onSelect,
  onClear,
  back,
  onClose,
}: {
  theme: Theme;
  menu: OpenMenu;
  options: readonly MenuOption[];
  selected: readonly string[];
  // Stays open so several values can be picked.
  multiple?: boolean;
  // Stays open after a choice too, until you press beside it or Escape.
  stay?: boolean;
  onSelect(value: string): void;
  onClear?(): void;
  // To the menu this one came from.
  back?: { label: string; onPress(): void };
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  useEscape(onClose);
  // A menu that stays open holds settings, which you read rather than search.
  const searchable = options.length > 8 && !stay;
  const touch = useContext(Touch);
  const rootRef = useRef<View>(null);
  const behindRef = useRef<View>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => onPressBeside(rootRef.current, () => latest.current()), []);
  useEffect(() => onRightClick(behindRef.current, () => latest.current()), []);
  const startedAt = useRef({ x: 0, y: 0 });
  const row = touch ? 44 : 33;
  const shown = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  // Room for every option, plus the search field and "Show all".
  // A button low on the screen gets its menu moved up instead of cut short.
  const wanted = Math.min(MAX_HEIGHT, (options.length + (back ? 1 : 0)) * row + options.filter((option) => option.line).length * 9 + (searchable ? 44 : 0) + (onClear ? 44 : 0) + 12);
  const top = Math.max(MARGIN, Math.min(menu.y, menu.rootHeight - MARGIN - wanted));
  return (
    <View ref={rootRef} style={{ ...FILL, zIndex: 20 }}>
      <Pressable
        ref={behindRef}
        accessibilityLabel="Close the menu"
        onPress={onClose}
        // A browser would pass a tap on to the card below if the menu were gone by then, so
        // there it waits for the press, or for a swipe. An app can close at the first touch.
        onTouchStart={({ nativeEvent }) => {
          if (!isWeb) return onClose();
          const { pageX, pageY } = nativeEvent.touches[0];
          startedAt.current = { x: pageX, y: pageY };
        }}
        onTouchMove={({ nativeEvent }) => {
          const { pageX, pageY } = nativeEvent.touches[0];
          if (Math.hypot(pageX - startedAt.current.x, pageY - startedAt.current.y) > SWIPE) onClose();
        }}
        style={FILL}
      />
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
        {/* See-through where it can blur, so the cards below stay partly visible while filtering. */}
        <View style={[FILL, { borderRadius: 9 }, BLUR]} />
        <View style={{ ...FILL, borderRadius: 9, backgroundColor: theme.colors.surface1, opacity: isWeb ? 0.75 : 1 }} />
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Back to ${back.label}`}
            onPress={back.onPress}
            style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: row, paddingHorizontal: 8 }}
          >
            <Icon name="ChevronLeft" size={14} color={theme.colors.foregroundMuted} />
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{back.label}</Text>
          </Pressable>
        ) : null}
        {searchable ? (
          // In a View, because a bare input is drawn below the see-through layer.
          <View>
            <TextInput
              accessibilityLabel="Search options"
              value={query}
              onChangeText={setQuery}
              placeholder="Search"
              placeholderTextColor={theme.colors.foregroundMuted}
              // On a phone the keyboard would cover the options.
              autoFocus={!touch}
              style={[inputStyle(theme), { paddingVertical: 6, marginBottom: 4 }]}
            />
          </View>
        ) : null}
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
          {shown.map((option) => {
            const checked = selected.includes(option.value);
            return (
              <View key={option.value} style={option.line ? { marginTop: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: theme.colors.border } : undefined}>
                <Pressable
                  accessibilityRole={option.more ? "button" : multiple ? "checkbox" : "radio"}
                  accessibilityState={{ checked }}
                  accessibilityLabel={option.detail ? `${option.label}: ${option.detail}` : option.label}
                  onPress={() => {
                    onSelect(option.value);
                    if (!multiple && !stay && !option.more) onClose();
                  }}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    minHeight: row,
                    borderRadius: 6,
                    backgroundColor: pressed || (checked && !multiple && !option.more) ? theme.colors.surface2 : "transparent",
                  })}
                >
                  {multiple ? <CheckBox theme={theme} checked={checked} /> : null}
                  {option.icon}
                  {option.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: option.color }} /> : null}
                  <Text style={{ flex: 1, color: option.danger ? theme.colors.statusDanger : theme.colors.foreground, fontSize: 13 }} numberOfLines={1}>
                    {option.label}
                  </Text>
                  {option.detail ? (
                    <Text style={{ maxWidth: 120, color: checked ? theme.colors.accent : theme.colors.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
                      {option.detail}
                    </Text>
                  ) : null}
                  {option.more ? <Icon name="ChevronRight" size={14} color={theme.colors.foregroundMuted} /> : null}
                  {checked && !multiple && !option.more ? <Icon name="Check" size={14} color={theme.colors.accent} /> : null}
                </Pressable>
              </View>
            );
          })}
          {shown.length === 0 ? (
            <Text style={{ padding: 8, color: theme.colors.foregroundMuted, fontSize: 13 }}>Nothing found</Text>
          ) : null}
        </ScrollView>
        {onClear && selected.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={onClear}
            style={{ marginTop: 4, padding: 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>Show all</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
