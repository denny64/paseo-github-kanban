import type { PluginServerContext } from "@getpaseo/plugin/server";
import { boardSettings } from "../shared/board";
import type { CustomColumn } from "../shared/columns";

let settings: ReturnType<typeof register> | null = null;
const register = (server: PluginServerContext) => server.registerSettings(boardSettings);
export const addSettings = (server: PluginServerContext) => void (settings = register(server));

// Your own columns for this GitHub project. Empty for the standard four.
export async function customColumns(boardId: string | null): Promise<readonly CustomColumn[]> {
  const state = boardId ? await settings?.read() : undefined;
  return (state?.status === "ready" && state.values.columns[boardId!]) || [];
}
