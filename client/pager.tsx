import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ScrollView as Scroller, View } from "react-native";
import { isWeb } from "./web";

// Web only; the phone apps have `pagingEnabled`, which a browser does with these.
const SNAP = { scrollSnapType: "x mandatory", overscrollBehaviorX: "contain" } as object;
const SNAP_PAGE = { scrollSnapAlign: "start", scrollSnapStop: "always" } as object;

// Pages side by side that you swipe between. A page is drawn once it comes into view and then stays.
export function Pager<Id extends string>({ width, pages, page, onChange }: { width: number; pages: readonly { id: Id; content: ReactNode }[]; page: Id; onChange(page: Id): void }) {
  const ref = useRef<Scroller>(null);
  const index = Math.max(0, pages.findIndex(({ id }) => id === page));
  const [drawn, setDrawn] = useState<readonly Id[]>([page]);
  const draw = (ids: Id[]) => setDrawn((now) => (ids.every((id) => now.includes(id)) ? now : [...new Set([...now, ...ids])]));
  // The page the scroller shows.
  const at = useRef(0);
  // On the way to a page you tapped: the ones in between don't count.
  const going = useRef<number | null>(null);
  const size = useRef(0);
  useEffect(() => {
    if (width === 0) return void (size.current = 0);
    draw([page]);
    const resized = size.current !== width;
    size.current = width;
    if (!resized && at.current === index) return;
    at.current = index;
    going.current = index;
    ref.current?.scrollTo({ x: index * width, animated: !resized });
  }, [index, page, width]);
  return (
    <ScrollView
      ref={ref}
      horizontal
      pagingEnabled={!isWeb}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onTouchStart={() => void (going.current = null)}
      onScroll={({ nativeEvent }) => {
        // Hidden behind another screen, a browser puts it back at the start.
        if (width === 0 || nativeEvent.layoutMeasurement.width === 0) return;
        const x = nativeEvent.contentOffset.x / width;
        draw([pages[Math.floor(x)], pages[Math.ceil(x)]].flatMap((shown) => (shown ? [shown.id] : [])));
        const next = Math.max(0, Math.min(pages.length - 1, Math.round(x)));
        if (going.current !== null) {
          if (Math.abs(x - going.current) < 0.02) going.current = null;
          return;
        }
        if (next === at.current) return;
        at.current = next;
        onChange(pages[next].id);
      }}
      style={[{ flex: 1 }, isWeb ? SNAP : null]}
    >
      {pages.map(({ id, content }) => (
        <View key={id} style={[{ width }, isWeb ? SNAP_PAGE : null]}>
          {id === page || drawn.includes(id) ? content : null}
        </View>
      ))}
    </ScrollView>
  );
}
