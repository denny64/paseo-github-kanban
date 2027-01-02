import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { boardSettings } from "../shared/board";
import { NO_FILTERS } from "../shared/filters";

type Saved = Extract<ReturnType<typeof useSettings<(typeof boardSettings)["schema"]>>, { status: "ready" }>["values"];
export type Prefs = Pick<Saved, "view" | "sort" | "filters" | "board" | "hidden" | "dragBuild" | "columns"> & Readonly<Pick<Saved, "agent" | "thinking">>;

const SAVE_DELAY = 600;

// How the board looks. Changes show at once and are saved a moment later, so
// ticking several filters makes one save instead of a race between revisions.
export function usePrefs(): { prefs: Prefs; ready: boolean; update(patch: Partial<Prefs>): void; saveNow(): Promise<void> } {
  const settings = useSettings(boardSettings);
  const [changed, setChanged] = useState<Partial<Prefs>>({});
  const latest = useRef(settings);
  latest.current = settings;
  const unsaved = useRef<Partial<Prefs>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = useRef(async () => {
    clearTimeout(timer.current);
    const current = latest.current;
    if (current.status !== "ready" || Object.keys(unsaved.current).length === 0) return;
    const values = { ...current.values, ...unsaved.current };
    unsaved.current = {};
    // Losing a view preference isn't worth an error message.
    await Promise.resolve(current.save(values, current.revision)).catch(() => {});
  }).current;
  useEffect(() => () => void save(), [save]);

  const saved = settings.status === "ready" ? settings.values : null;
  return {
    ready: settings.status !== "loading",
    prefs: {
      view: changed.view ?? saved?.view ?? "board",
      sort: changed.sort ?? saved?.sort ?? { by: "priority", reverse: false },
      filters: changed.filters ?? saved?.filters ?? NO_FILTERS,
      board: changed.board !== undefined ? changed.board : (saved?.board ?? null),
      hidden: changed.hidden ?? saved?.hidden ?? [],
      dragBuild: changed.dragBuild ?? saved?.dragBuild ?? "ask",
      columns: changed.columns ?? saved?.columns ?? {},
      // Set by whatever starts an agent, not here.
      agent: saved?.agent ?? null,
      thinking: saved?.thinking ?? null,
    },
    saveNow: save,
    update(patch) {
      setChanged((current) => ({ ...current, ...patch }));
      unsaved.current = { ...unsaved.current, ...patch };
      clearTimeout(timer.current);
      timer.current = setTimeout(save, SAVE_DELAY);
    },
  };
}
