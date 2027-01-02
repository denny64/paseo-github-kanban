import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, type View } from "react-native";
import type { FilterId, Filters } from "../shared/filters";
import { canHover, setTooltip } from "./web";

export type QuickFilters = { filters: Filters; toggle(id: FilterId, value: string): void };

// What a card shows, as a way to filter on it: press once to add the filter, again to take it off.
// It only looks like a button while you point at it. On a touch screen it is no button at all,
// as you'd hit it when you want to open the card.
export function QuickFilter({ quick, id, value, name, round, children }: { quick?: QuickFilters; id: FilterId; value: string; name: string; round?: boolean; children: ReactNode }) {
  const ref = useRef<View>(null);
  const [hovered, setHovered] = useState(false);
  const active = canHover && !!quick;
  const label = quick?.filters[id].includes(value) ? `Remove the filter on ${name}` : `Filter on ${name}`;
  useEffect(() => {
    if (active) setTooltip(ref.current, label);
  }, [active, label]);
  if (!active) return <>{children}</>;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      // The Filter menu does the same, so the keyboard needn't stop at every icon.
      tabIndex={-1}
      onPress={() => quick.toggle(id, value)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      // The margin takes back the padding, so nothing moves.
      style={{ flexShrink: 1, padding: 3, margin: -3, borderRadius: round ? 999 : 6, backgroundColor: hovered ? "rgba(128, 128, 128, 0.25)" : "transparent" }}
    >
      {children}
    </Pressable>
  );
}
