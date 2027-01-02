import { openExternalUrl } from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/react-native";
import { Modal } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { Button, errorMessage, RED, type Theme } from "./controls";
import type { MenuOption } from "./menu";
import { type BoardCard, cardRef, useDeleteCard } from "./use-boards";
import { onRightClick } from "./web";

// What you can do with an issue, under the three dots of its card and the right mouse button
// on the board. Without `onEdit` or `onBuild`, that option isn't there.
export function useIssueMenu(theme: Theme) {
  const toast = useToast();
  return (card: BoardCard, actions: { onEdit?(): void; onBuild?(): void; onArchive(): void; onDelete(): void }) => {
    const option = (value: string, label: string, icon: string, more: Partial<MenuOption> = {}): MenuOption => ({
      value,
      label,
      icon: <Icon name={icon} size={14} color={more.danger ? theme.colors.statusDanger : theme.colors.foregroundMuted} />,
      ...more,
    });
    const run: Record<string, (() => void) | undefined> = {
      edit: actions.onEdit,
      github: () => void openExternalUrl(card.url),
      copy: () =>
        void copyText(card.url).then(
          () => toast.show("Link copied."),
          () => toast.error(`Couldn't copy the link: ${card.url}`),
        ),
      build: actions.onBuild,
      archive: actions.onArchive,
      delete: actions.onDelete,
    };
    return {
      options: [
        ...(actions.onEdit ? [option("edit", "Edit", "Pencil")] : []),
        option("github", "Open on GitHub", "ExternalLink"),
        option("copy", "Copy link", "Link"),
        ...(actions.onBuild ? [option("build", "Start another build", "Hammer")] : []),
        option("archive", card.column === "done" ? "Archive" : "Archive as not planned", "Archive"),
        ...(card.canDelete ? [option("delete", "Delete issue", "Trash2", { danger: true, line: true })] : []),
      ],
      selected: [],
      onSelect: (value: string) => run[value]?.(),
    };
  };
}

// Calls back with where you clicked, in the window.
export function RightClick({ onOpen, children }: { onOpen(at: { x: number; y: number }): void; children: ReactNode }) {
  const ref = useRef<View>(null);
  const latest = useRef(onOpen);
  latest.current = onOpen;
  useEffect(() => onRightClick(ref.current, (at) => latest.current(at)), []);
  return <View ref={ref}>{children}</View>;
}

// Asks first: GitHub has no way to bring a deleted issue back.
export function DeleteIssue({
  theme,
  card,
  boardId,
  scheduled,
  onClose,
  onDeleted,
}: {
  theme: Theme;
  // The issue to delete; null while not asking.
  card: BoardCard | null;
  boardId: string | null;
  scheduled: boolean;
  onClose(): void;
  onDeleted(card: BoardCard): void;
}) {
  const toast = useToast();
  const remove = useDeleteCard(boardId, (error) => toast.error(`Couldn't delete the issue: ${errorMessage(error)}`));
  // Still there while the window fades out.
  const last = useRef(card);
  if (card) last.current = card;
  const shown = last.current;
  const close = () => !remove.isPending && onClose();
  return (
    <Modal title={shown ? `Delete ${cardRef(shown)}?` : "Delete issue?"} open={!!card} onOpenChange={(open) => !open && close()}>
      <Modal.Content>
        <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }} numberOfLines={3}>
          {shown?.title}
        </Text>
        <Text style={{ color: theme.colors.foreground, fontSize: 14, lineHeight: 20 }}>
          This deletes the issue and its comments from GitHub for everyone. You can't undo it.{scheduled ? " Its scheduled build is cancelled." : ""} Chats, branches
          and pull requests stay.
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            theme={theme}
            label={remove.isPending ? "Deleting…" : "Delete issue"}
            accessibilityLabel="Delete the issue for good"
            icon="Trash2"
            color={RED}
            disabled={remove.isPending}
            onPress={() => card && remove.mutate(card, { onSuccess: () => onDeleted(card) })}
          />
          <Button theme={theme} label="Cancel" accessibilityLabel="Keep the issue" disabled={remove.isPending} onPress={close} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
