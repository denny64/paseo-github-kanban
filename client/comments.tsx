import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { listCommentsRpc } from "../shared/board";
import { type Comment, visibleText } from "../shared/comments";
import { timeAgo } from "../shared/time";
import { errorMessage, type Theme } from "./controls";
import type { BoardCard } from "./use-boards";

// What people wrote below the issue on GitHub. Nothing when nobody did.
export function Comments({ theme, card }: { theme: Theme; card: BoardCard }) {
  const listComments = useRpc(listCommentsRpc);
  const query = useQuery({
    queryKey: ["comments", card.key],
    queryFn: () => listComments({ repo: card.repo.nameWithOwner, number: card.number }),
    refetchInterval: 60_000,
  });
  const comments = query.data?.comments ?? [];
  if (query.isError && !query.data) {
    return <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>Couldn't load the comments on GitHub: {errorMessage(query.error)}</Text>;
  }
  if (comments.length === 0) return null;
  return (
    <View accessibilityLabel="Comments on GitHub" style={{ gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>
        Comments on GitHub <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>{comments.length}</Text>
      </Text>
      {comments.map((comment) => (
        <CommentCard key={comment.id} theme={theme} comment={comment} />
      ))}
    </View>
  );
}

function CommentCard({ theme, comment }: { theme: Theme; comment: Comment }) {
  const age = timeAgo(comment.createdAt);
  return (
    <View accessibilityLabel={`Comment by ${comment.author}`} style={{ gap: 6, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Open the comment by ${comment.author} on GitHub`}
        hitSlop={8}
        onPress={() => void openExternalUrl(comment.url)}
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>@{comment.author}</Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{age}</Text>
        {comment.trusted ? null : <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>No access to this project, so agents don't see it</Text>}
      </Pressable>
      <Markdown>{visibleText(comment.body)}</Markdown>
    </View>
  );
}
