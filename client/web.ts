import { Linking, Platform } from "react-native";

// The only DOM this plugin touches. The bundle also runs on iOS and Android,
// so tsconfig leaves out the DOM lib and every export is a no-op off the web.
export interface WebFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  text(): Promise<string>;
}
type PasteEvent = { clipboardData: { files: Iterable<WebFile> } | null; preventDefault(): void };
declare const document: {
  createElement(tag: "input"): {
    type: string;
    accept: string;
    multiple: boolean;
    files: Iterable<WebFile> | null;
    onchange: (() => void) | null;
    click(): void;
  };
  addEventListener(type: "paste", listener: (event: PasteEvent) => void): void;
  removeEventListener(type: "paste", listener: (event: PasteEvent) => void): void;
  addEventListener(type: "dragenter" | "dragover" | "dragleave" | "drop", listener: (event: DragEvent) => void, capture: true): void;
  removeEventListener(type: "dragenter" | "dragover" | "dragleave" | "drop", listener: (event: DragEvent) => void, capture: true): void;
};
declare const FileReader: new () => {
  result: unknown;
  error: unknown;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  readAsDataURL(file: WebFile): void;
};

export const isWeb = Platform.OS === "web";

export function readAsBase64(file: WebFile): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error(`Couldn't read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function pickFiles(accept: string, onPick: (files: WebFile[]) => void) {
  if (!isWeb) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => onPick([...(input.files ?? [])]);
  input.click();
}

// Files pasted anywhere in the window; the handler returns true to take over the paste.
export function onPasteFiles(handler: (files: WebFile[]) => boolean): () => void {
  if (!isWeb) return () => {};
  const listener = (event: PasteEvent) => {
    if (handler([...(event.clipboardData?.files ?? [])])) event.preventDefault();
  };
  document.addEventListener("paste", listener);
  return () => document.removeEventListener("paste", listener);
}

type DragEvent = {
  dataTransfer: { types: Iterable<string>; files: Iterable<WebFile>; dropEffect: string } | null;
  // What the pointer goes to; null when it leaves the window.
  relatedTarget: unknown;
  preventDefault(): void;
  stopPropagation(): void;
};

// Files dragged over the window. Takes every drop, because a browser opens a
// file that lands beside the target, and Paseo's own composer would take it too.
export function onDropFiles(onOver: (over: boolean) => void, onDrop: (files: WebFile[]) => void): () => void {
  if (!isWeb) return () => {};
  const handler = (run: (event: DragEvent) => void) => (event: DragEvent) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    run(event);
  };
  const listeners = {
    dragenter: handler(() => onOver(true)),
    dragover: handler((event) => {
      event.dataTransfer!.dropEffect = "copy";
      onOver(true);
    }),
    dragleave: handler((event) => event.relatedTarget === null && onOver(false)),
    drop: handler((event) => {
      onOver(false);
      onDrop([...event.dataTransfer!.files]);
    }),
  };
  const all = Object.entries(listeners) as [keyof typeof listeners, (event: DragEvent) => void][];
  for (const [type, listener] of all) document.addEventListener(type, listener, true);
  return () => {
    for (const [type, listener] of all) document.removeEventListener(type, listener, true);
  };
}

type Viewport = { height: number; offsetTop: number; addEventListener(type: "resize" | "scroll", listener: () => void): void; removeEventListener(type: "resize" | "scroll", listener: () => void): void };
const page = globalThis as unknown as {
  innerHeight: number;
  visualViewport?: Viewport;
  scrollTo(x: number, y: number): void;
  matchMedia?(query: string): { matches: boolean };
  history: { length: number; back(): void };
  document: {
    addEventListener(type: "touchmove", listener: (event: TouchMove) => void, options: { passive: false }): void;
    removeEventListener(type: "touchmove", listener: (event: TouchMove) => void): void;
    addEventListener(type: "pointerdown", listener: (event: { target: unknown }) => void, capture: true): void;
    removeEventListener(type: "pointerdown", listener: (event: { target: unknown }) => void, capture: true): void;
  };
};
type TouchMove = { cancelable: boolean; preventDefault(): void };

// Calls back with the top edge of the on-screen keyboard, or null without one. A phone's
// browser lays the keyboard over the page instead of making the page smaller.
export function onWebKeyboard(onChange: (top: number | null) => void): () => void {
  const viewport = isWeb ? page.visualViewport : undefined;
  if (!viewport) return () => {};
  // Anything less is the browser's own bar coming and going.
  const open = () => page.innerHeight - viewport.height > 120;
  const tell = () => onChange(open() ? viewport.offsetTop + viewport.height : null);
  const resized = () => {
    // Safari pushes the page up to show the field. We make room instead, so the top stays in view.
    if (open()) page.scrollTo(0, 0);
    tell();
  };
  viewport.addEventListener("resize", resized);
  viewport.addEventListener("scroll", tell);
  return () => {
    viewport.removeEventListener("resize", resized);
    viewport.removeEventListener("scroll", tell);
  };
}

// Calls back when you press next to `view`, which is a DOM element here: Paseo's own
// header and sidebar are out of reach for anything the plugin draws.
export function onPressBeside(view: unknown, onPress: () => void): () => void {
  if (!isWeb) return () => {};
  const listener = (event: { target: unknown }) => !(view as { contains(target: unknown): boolean } | null)?.contains(event.target) && onPress();
  page.document.addEventListener("pointerdown", listener, true);
  return () => page.document.removeEventListener("pointerdown", listener, true);
}

type RightClick = { clientX: number; clientY: number; pointerType?: string; preventDefault(): void };
type RightClickTarget = { addEventListener(type: "contextmenu", listener: (event: RightClick) => void, capture: true): void; removeEventListener(type: "contextmenu", listener: (event: RightClick) => void, capture: true): void };

// Calls back instead of showing the browser's own menu. A long press on a touch screen counts as
// a right click too, but there it lifts a card.
export function onRightClick(view: unknown, onClick: (at: { x: number; y: number }) => void): () => void {
  if (!isWeb || isTouchWeb || !view) return () => {};
  const element = view as RightClickTarget;
  const listener = (event: RightClick) => {
    if (event.pointerType === "touch") return;
    event.preventDefault();
    onClick({ x: event.clientX, y: event.clientY });
  };
  element.addEventListener("contextmenu", listener, true);
  return () => element.removeEventListener("contextmenu", listener, true);
}

// A phone's or tablet's browser: there a finger that moves scrolls.
export const isTouchWeb = isWeb && !!page.matchMedia?.("(pointer: coarse)").matches;

// Something that only shows while you point at it is out of reach elsewhere.
export const canHover = isWeb && !isTouchWeb;

// The browser's own tooltip. React Native has none, and leaves the attribute out.
export function setTooltip(view: unknown, text: string) {
  if (isWeb && view) (view as { title: string }).title = text;
}

// Keeps the browser from scrolling along with a card you drag.
export function holdScroll(): () => void {
  if (!isTouchWeb) return () => {};
  const hold = (event: TouchMove) => event.cancelable && event.preventDefault();
  page.document.addEventListener("touchmove", hold, { passive: false });
  return () => page.document.removeEventListener("touchmove", hold);
}

// Paseo gives a plugin no way back, but the browser has one. False where there is none.
export function goBack(): boolean {
  if (!isWeb || page.history.length < 2) return false;
  page.history.back();
  return true;
}

declare const performance: { now(): number; getEntriesByType(type: "navigation"): { name: string }[] };
declare const URL: new (url: string) => { pathname: string };

// Whether Paseo was just opened at its start page, rather than at a link to a
// chat. True once per page load, or per start of a phone app: a plugin update runs
// this code again, and must not take you away from what you're doing.
const loadedAt = Date.now();
export async function openedAtHome(): Promise<boolean> {
  const page = globalThis as { kanbanStarted?: boolean };
  if (page.kanbanStarted) return false;
  page.kanbanStarted = true;
  // The app goes to your last chat by itself, so only a link says you wanted one.
  if (!isWeb) return Date.now() - loadedAt < 20_000 && !(await Linking.getInitialURL().catch(() => null));
  const opened = performance.getEntriesByType("navigation")[0];
  return !!opened && new URL(opened.name).pathname === "/" && performance.now() < 20_000;
}
