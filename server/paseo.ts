import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export type PaseoApi = PluginHandlerContext["paseo"];

// Plugins only get the Paseo API inside RPCs and hooks, so keep the latest one
// for the timer. After a daemon restart, agents that are due wait until the board loads or
// an agent event arrives, then start late.
let latest: PaseoApi | null = null;
export const rememberPaseo = (context: { paseo: PaseoApi }) => void (latest = context.paseo);
export const lastPaseo = () => latest;
