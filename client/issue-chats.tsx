import { type AgentRef, useAgent, useAgents, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { Text, View } from "react-native";
import { ISSUE_KEY, isIssueWorkspace } from "../shared/chats";
import { timeAgo } from "../shared/time";
import { Button, type Theme } from "./controls";
import type { BoardCard } from "./use-boards";

// Chats in Paseo that are already about this issue, the latest first.
export function useIssueChats(card: BoardCard, branches: readonly string[]): readonly AgentRef[] {
  const issue = { number: card.number, projectId: card.project.projectId, branches };
  const workspaces = useWorkspaces({ where: (workspace) => !workspace.archivingAt && isIssueWorkspace(workspace, issue) });
  return useAgents({
    where: (agent) =>
      !agent.background && !agent.parentAgentId && (agent.metadata[ISSUE_KEY] === card.url || workspaces.some((workspace) => workspace.key === agent.workspace.key)),
    orderBy: ["lastActivityAt", "desc"],
  });
}

// Takes the place of the chat field: go on in the chat there is, or start another.
export function IssueChats({
  theme,
  chats,
  onOpen,
  onNew,
}: {
  theme: Theme;
  chats: readonly AgentRef[];
  onOpen(agentId: string): void;
  // Missing on a closed issue.
  onNew?(): void;
}) {
  return (
    <View style={{ gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <View style={{ gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {chats.length === 1 ? "There is already a chat about this issue" : `There are already ${chats.length} chats about this issue`}
        </Text>
        {chats.slice(0, 3).map((chat, index) => (
          <Chat key={chat.key} theme={theme} chat={chat} primary={index === 0} onOpen={onOpen} />
        ))}
        {onNew ? (
          <View style={{ flexDirection: "row" }}>
            <Button theme={theme} label="Start a new chat" icon="Plus" onPress={onNew} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Chat({ theme, chat, primary, onOpen }: { theme: Theme; chat: AgentRef; primary: boolean; onOpen(agentId: string): void }) {
  const agent = useAgent(chat);
  if (!agent) return null;
  const working = agent.status === "running" || agent.status === "initializing";
  const [status, color] =
    agent.attentionReason === "permission"
      ? ["Needs your permission", theme.colors.statusWarning]
      : agent.status === "error"
        ? ["Stopped with an error", theme.colors.statusDanger]
        : working
          ? ["Working", theme.colors.statusSuccess]
          : ["Waiting for you", theme.colors.foregroundMuted];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Icon name="MessageCircle" size={16} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "500" }} numberOfLines={1}>
          {agent.title ?? "Untitled chat"}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
          {status} · {timeAgo(agent.lastActivityAt)}
        </Text>
      </View>
      <Button theme={theme} label="Go to chat" icon="ArrowRight" primary={primary} onPress={() => onOpen(agent.id)} />
    </View>
  );
}
