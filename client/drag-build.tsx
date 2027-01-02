import { usePaseo } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/react-native";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GOAL_KEY, ISSUE_KEY } from "../shared/chats";
import type { BoardColumn } from "../shared/columns";
import type { AgentConfig } from "../shared/start-agent";
import { Button, CheckBox, errorMessage, GREEN, type Theme } from "./controls";
import { Dialog } from "./dialog";
import { useMenu } from "./menu";
import { AgentButtons, agentChoices, savedAgent, useAgentPicker, useStartBuild } from "./start-agent";
import { type BoardCard, cardRef } from "./use-boards";
import type { Prefs } from "./use-prefs";

// Dragging an issue from To do to In progress says that work on it starts, so that can
// start a builder too. Asks the first time, or every time, as you like.
export function useDragBuild({ theme, boardId, prefs, updatePrefs, move }: {
  theme: Theme;
  boardId: string | null;
  prefs: Prefs;
  updatePrefs(patch: Partial<Prefs>): void;
  move(card: BoardCard, to: BoardColumn): void;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const startBuild = useStartBuild(boardId);
  const [asking, setAsking] = useState<{ card: BoardCard; to: BoardColumn } | null>(null);
  const isBuilding = async (card: BoardCard) => {
    const { entries } = await paseo.agents.list({ page: { limit: 200 } });
    return entries.some(({ agent }) => agent.metadata?.[ISSUE_KEY] === card.url && agent.metadata[GOAL_KEY] === "build");
  };

  const start = async (card: BoardCard, to: BoardColumn, config: () => Promise<AgentConfig> | AgentConfig) => {
    move(card, to);
    try {
      await startBuild(card, await config());
      toast.show(`Started the build for ${cardRef(card)}.`);
    } catch (error) {
      toast.error(`Moved ${cardRef(card)}, but couldn't start the build: ${errorMessage(error)}`);
    }
  };

  return {
    // `busy`: it is still being written up, or has a start of its own planned.
    async drop(card: BoardCard, to: BoardColumn, busy: boolean) {
      if (prefs.dragBuild === "never" || busy || (await isBuilding(card).catch(() => false))) return move(card, to);
      if (prefs.dragBuild === "ask") return setAsking({ card, to });
      void start(card, to, () => savedAgent(paseo, card.project.projectRootPath, prefs));
    },
    dialog: asking ? (
      <AskBuild
        key={asking.card.key}
        theme={theme}
        card={asking.card}
        to={asking.to.title}
        // The card never left To do.
        onClose={() => setAsking(null)}
        onChoose={(config, remember) => {
          setAsking(null);
          if (remember) updatePrefs({ dragBuild: config ? "always" : "never" });
          if (config) void start(asking.card, asking.to, () => config);
          else move(asking.card, asking.to);
        }}
      />
    ) : null,
  };
}

function AskBuild({ theme, card, to, onClose, onChoose }: { theme: Theme; card: BoardCard; to: string; onClose(): void; onChoose(config: AgentConfig | null, remember: boolean): void }) {
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const picker = useAgentPicker(card.project.projectRootPath);
  const [remember, setRemember] = useState(true);
  return (
    <Dialog
      theme={theme}
      title="Start the build too?"
      rootRef={rootRef}
      menu={menu}
      menus={agentChoices(picker)}
      onClose={onClose}
      footer={
        <>
          <Button theme={theme} label="Only move" onPress={() => onChoose(null, remember)} />
          <Button
            theme={theme}
            label="Start build"
            icon="Hammer"
            color={GREEN}
            disabled={!picker.config}
            onPress={() => {
              picker.remember();
              onChoose(picker.config!, remember);
            }}
          />
        </>
      }
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }}>
        <Text style={{ fontWeight: "600" }}>{card.title}</Text> moves to {to}. An agent can start on it right away.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <AgentButtons theme={theme} picker={picker} onOpen={menu.open} />
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: remember }}
        aria-checked={remember}
        accessibilityLabel="Remember my choice"
        onPress={() => setRemember(!remember)}
        style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 }}
      >
        <View style={{ paddingTop: 1 }}>
          <CheckBox theme={theme} checked={remember} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 18 }}>Remember my choice</Text>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>You can change it in the board settings.</Text>
        </View>
      </Pressable>
    </Dialog>
  );
}
