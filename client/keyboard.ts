import { type RefObject, useEffect, useState } from "react";
import { Keyboard, Platform, type View } from "react-native";
import { measure } from "./drag";
import { isWeb, onWebKeyboard } from "./web";

// How much of the bottom of `ref` the on-screen keyboard covers, and so what to keep clear.
// Measured on the screen, because Paseo's own header is above the plugin.
export function useKeyboardInset(ref: RefObject<View | null>, paseoChat = false): { clear: number; open: boolean } {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    let latest = 0;
    const update = async (top: number | null) => {
      const mine = ++latest;
      const rect = top === null ? null : await measure(ref.current);
      if (mine === latest) setCovered(rect && top !== null ? Math.max(0, Math.round(rect.y + rect.height - top)) : 0);
    };
    if (isWeb) return onWebKeyboard((top) => void update(top));
    const ios = Platform.OS === "ios";
    const shown = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (event) => void update(event.endCoordinates.screenY));
    const hidden = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => void update(null));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  // In the phone apps, Paseo's chat already moves its own field up.
  return { clear: paseoChat && !isWeb ? 0 : covered, open: covered > 0 };
}
