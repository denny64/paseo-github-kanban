import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BoardSurface } from "./client/board";
import { BoardSettings, BoardSidebarItem } from "./client/home";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "board", title: "Kanban", Component: BoardSurface });
  client.addSidebarHeaderItem({ id: "board", title: "Kanban", Component: BoardSidebarItem });
  client.addSettingsScreen({ id: "board", title: "Kanban", icon: "SquareKanban", Component: BoardSettings });
  return () => {};
}
