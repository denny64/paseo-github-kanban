import { type PluginClientContext, useActionHandler, useActionScope } from "@getpaseo/plugin/client";

// Escape as one of Paseo's own shortcuts, valid while a window or menu of the
// board is open. A key listener isn't enough: Paseo sees the key first, and in a
// chat Escape would also stop the agent.
const CLOSE = "window.close";
const SCOPE = "window";

export function addEscape(client: PluginClientContext) {
  client.addAction({ id: CLOSE, title: "Close the window or menu", context: "global" });
  client.addKeybinding({ action: CLOSE, combo: "Escape", when: { scope: SCOPE } });
}

// Closes the newest only: a menu before the card behind it.
export function useEscape(handler: () => void, active = true) {
  const scope = useActionScope(SCOPE, { active });
  useActionHandler(CLOSE, () => handler(), { scope });
}
