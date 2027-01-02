import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BoardSurface } from "./client/board";
import { addEscape } from "./client/escape";
import { BoardSettings, BoardSidebarItem } from "./client/home";

export default function contribute(client: PluginClientContext) {
  // On a phone an issue is a screen of its own, so Paseo's back button goes to the board.
  client.addScreen({ id: "board", title: ({ issue, new: creating, plan }) => issue?.split("/").pop()?.replace("#", " #") ?? (creating ? "New issue" : plan ? "Planned issue" : "Kanban"), Component: BoardSurface });
  client.addSidebarHeaderItem({ id: "board", title: "Kanban", Component: BoardSidebarItem });
  client.addSettingsScreen({ id: "board", title: "Kanban", icon: "SquareKanban", Component: BoardSettings });
  addEscape(client);
  return () => {};
}
