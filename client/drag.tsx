import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Animated,
  type GestureResponderEvent,
  type PanResponderGestureState,
  PanResponder,
  type ScrollView,
  View,
} from "react-native";
import type { BoardCard } from "./use-boards";
import { holdScroll, isTouchWeb, isWeb } from "./web";

export type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
// A column, or its tab: that one stays put when the board scrolls sideways.
type Target = { column: string; tab: boolean };
type Session = {
  card: BoardCard;
  pointer: Point;
  hover: string | null;
  targets: (Target & { rect: Rect })[];
  // Window position of the overlay's origin plus where on the card it was grabbed.
  offset: Point | null;
  // The visible part of a board that scrolls sideways.
  viewport: Rect | null;
};

// Dragging this close to a side of the board scrolls it.
const EDGE = 56;
const SCROLL_STEP = 14;
// Touch scrolls on drag, so there a long press lifts the card first.
const LONG_PRESS = !isWeb || isTouchWeb;

export function measure(view: View | null | undefined): Promise<Rect | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });
}

const pointOf = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
const inside = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

export type CardDrag = ReturnType<typeof useCardDrag>;

// Drag a card onto another column (or column tab). There is no reordering:
// GitHub issues have no manual order, so a drop target is a column, not a slot.
export function useCardDrag(onDrop: (card: BoardCard, column: string) => void, columnOf: (card: BoardCard) => string) {
  const rootRef = useRef<View>(null);
  const targets = useRef(new Map<string, Target & { view: View }>()).current;
  const position = useRef(new Animated.ValueXY()).current;
  const session = useRef<Session | null>(null);
  const viewportRef = useRef<View>(null);
  const scrollerRef = useRef<ScrollView>(null);
  const scroll = useRef<{ x: number; direction: number; timer?: ReturnType<typeof setInterval> }>({ x: 0, direction: 0 }).current;
  const endedAt = useRef(0);
  const [dragging, setDragging] = useState<{ card: BoardCard; width: number } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  // Lifted by a long press, and waiting for the finger to move.
  const [armed, setArmed] = useState<string | null>(null);
  const latest = useRef({ onDrop, columnOf, armed });
  latest.current = { onDrop, columnOf, armed };

  const autoScroll = (direction: number) => {
    if (direction === scroll.direction) return;
    scroll.direction = direction;
    clearInterval(scroll.timer);
    if (direction === 0) return;
    scroll.timer = setInterval(
      () => scrollerRef.current?.scrollTo({ x: Math.max(0, scroll.x + direction * SCROLL_STEP), animated: false }),
      16,
    );
  };
  useEffect(() => () => clearInterval(scroll.timer), [scroll]);
  const active = !!armed || !!dragging;
  useEffect(() => (active ? holdScroll() : undefined), [active]);

  const follow = (s: Session) => {
    if (!s.offset) return;
    position.setValue({ x: s.pointer.x - s.offset.x, y: s.pointer.y - s.offset.y });
    autoScroll(!s.viewport || s.pointer.y < s.viewport.y ? 0 : s.pointer.x > s.viewport.x + s.viewport.width - EDGE ? 1 : s.pointer.x < s.viewport.x + EDGE ? -1 : 0);
    // A column that is scrolled out of view can't be dropped on.
    const visible = !s.viewport || inside(s.pointer, s.viewport);
    const next = s.targets.find(({ tab, rect }) => (tab || visible) && inside(s.pointer, rect))?.column ?? null;
    if (next !== s.hover) {
      s.hover = next;
      setHover(next);
    }
  };

  return {
    rootRef,
    viewportRef,
    scrollerRef,
    // The columns moved under a card that is being dragged.
    onScroll(x: number) {
      const moved = x - scroll.x;
      scroll.x = x;
      const s = session.current;
      if (!s || moved === 0) return;
      for (const { tab, rect } of s.targets) if (!tab) rect.x -= moved;
      follow(s);
    },
    position,
    dragging,
    hover,
    active,
    target: (column: string, tab = false) => (view: View | null) => {
      const key = `${column}${tab}`;
      if (view) targets.set(key, { column, tab, view });
      else targets.delete(key);
    },
    arm: LONG_PRESS ? (key: string) => setArmed(key) : undefined,
    disarm: () => setArmed(null),
    // Browsers can fire a click on the source card when a drag is released over it.
    justDropped: () => Date.now() - endedAt.current < 300,
    shouldStart(card: BoardCard, gesture: PanResponderGestureState) {
      if (session.current) return false;
      return LONG_PRESS ? latest.current.armed === card.key : Math.hypot(gesture.dx, gesture.dy) > 6;
    },
    async start(card: BoardCard, tile: View | null, e: GestureResponderEvent) {
      const s: Session = { card, pointer: pointOf(e), hover: null, targets: [], offset: null, viewport: null };
      const grabbedAt = s.pointer;
      session.current = s;
      const [root, viewport, rect, ...rects] = await Promise.all([
        measure(rootRef.current),
        measure(viewportRef.current),
        measure(tile),
        ...[...targets.values()].map(async ({ view, ...target }) => ({ ...target, rect: await measure(view) })),
      ]);
      if (session.current !== s || !root || !rect) return;
      s.targets = rects.flatMap(({ rect, ...target }) => (rect ? [{ ...target, rect }] : []));
      s.viewport = viewport;
      s.offset = { x: root.x + grabbedAt.x - rect.x, y: root.y + grabbedAt.y - rect.y };
      follow(s);
      setDragging({ card, width: rect.width });
    },
    move(e: GestureResponderEvent) {
      const s = session.current;
      if (!s) return;
      s.pointer = pointOf(e);
      follow(s);
    },
    end(commit: boolean) {
      const s = session.current;
      session.current = null;
      autoScroll(0);
      if (s) endedAt.current = Date.now();
      if (commit && s?.hover && s.hover !== latest.current.columnOf(s.card)) latest.current.onDrop(s.card, s.hover);
      setDragging(null);
      setHover(null);
      setArmed(null);
    },
  };
}

// Wraps a card tile. Taps still reach the tile's Pressable; the wrapper only
// captures the gesture once it becomes a drag.
export function Draggable({ drag, card, children }: { drag: CardDrag; card: BoardCard; children: ReactNode }) {
  const ref = useRef<View>(null);
  const latest = useRef({ drag, card });
  latest.current = { drag, card };
  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, gesture) => latest.current.drag.shouldStart(latest.current.card, gesture),
      onPanResponderGrant: (e) => void latest.current.drag.start(latest.current.card, ref.current, e),
      onPanResponderMove: (e) => latest.current.drag.move(e),
      onPanResponderRelease: () => latest.current.drag.end(true),
      onPanResponderTerminate: () => latest.current.drag.end(false),
      onPanResponderTerminationRequest: () => false,
    }),
  ).current;
  const lifted = drag.dragging?.card.key === card.key;
  return (
    <View ref={ref} {...responder.panHandlers} style={{ opacity: lifted ? 0.35 : 1 }}>
      {children}
    </View>
  );
}

// The card under the pointer. Render it last inside the element that owns rootRef.
export function DragOverlay({ drag, children }: { drag: CardDrag; children(card: BoardCard): ReactNode }) {
  if (!drag.dragging) return null;
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: drag.dragging.width,
        pointerEvents: "none",
        transform: [...drag.position.getTranslateTransform(), { rotate: "2deg" }],
      }}
    >
      {children(drag.dragging.card)}
    </Animated.View>
  );
}
