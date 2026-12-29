import type { PaseoProject } from "./paseo-types";
import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Modal, TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { SettingsCard, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { type Card, createCardRpc } from "../shared/board";
import { startAgent } from "../shared/start-agent";
import { AgentPicker, agentPrompt, useAgentPicker } from "./start-agent";
import { Button, errorMessage, inputStyle, type Theme } from "./controls";
import { ImageAttachments, useImages } from "./images";
import { OptionSelect } from "./card-detail";
import { type BoardCard, boardCard, type BoardRepo } from "./use-boards";

export function NewCardModal({
  theme,
  open,
  targets,
  boardId,
  defaultProjectId,
  onOpenChange,
  onCreated,
  onAgentStarted,
}: {
  theme: Theme;
  open: boolean;
  // Repos the new issue can go to: one on a project board, all of them on "All projects".
  targets: BoardRepo[];
  boardId: string | null;
  defaultProjectId?: string;
  onOpenChange(open: boolean): void;
  onCreated(project: PaseoProject, card: Card): void;
  onAgentStarted(card: BoardCard, agentId: string): void;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const createCard = useRpc(createCardRpc);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [priority, setPriority] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const target =
    targets.find((t) => t.project.projectId === (picked ?? defaultProjectId)) ?? targets[0];
  const repo = target.repo.nameWithOwner;
  // A choice made for one repo may not exist in the next.
  const has = (options: { name: string }[], name: string | null) => (options.some((o) => o.name === name) ? name : null);
  const fields = { type: has(target.fields.types, type), priority: has(target.fields.priorities, priority) };
  const picker = useAgentPicker(target.project.projectRootPath);
  const images = useImages(open, toast.error);
  const create = useMutation({
    mutationFn: async (withAgent: boolean) => {
      const card = boardCard(await createCard({ repo, boardId, title, body, ...fields }), target.repo, target.project);
      onCreated(target.project, card);
      if (!card.onBoard) toast.error(`Created #${card.number}, but couldn't add it to this GitHub project.`);
      setTitle("");
      setBody("");
      if (withAgent && picker.config) {
        // The issue exists either way, so a failed start only costs the agent.
        try {
          const agentId = await startAgent(paseo, {
            card,
            project: card.project,
            config: picker.config,
            prompt: agentPrompt(card, repo),
            images: images.images,
          });
          picker.remember();
          onAgentStarted(card, agentId);
        } catch (error) {
          toast.error(`Created #${card.number}, but couldn't start the agent: ${errorMessage(error)}`);
        }
      }
      images.clear();
      onOpenChange(false);
    },
    onError: (error) => toast.error(`Couldn't create the issue: ${errorMessage(error)}`),
  });
  const submit = (withAgent: boolean) => title.trim() && !create.isPending && create.mutate(withAgent);

  return (
    <Modal title="New issue" open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        {targets.length > 1 || target.fields.types.length > 0 || target.fields.priorities.length > 0 ? (
          <SettingsCard>
            {targets.length > 1 ? (
              <SettingsSelect
                label="Project"
                value={target.project.projectId}
                options={targets.map((t) => ({ label: t.project.projectDisplayName, value: t.project.projectId }))}
                onValueChange={setPicked}
              />
            ) : null}
            <OptionSelect
              label="Type"
              options={target.fields.types}
              value={fields.type ? { name: fields.type } : null}
              onChange={setType}
            />
            <OptionSelect
              label="Priority"
              options={target.fields.priorities}
              value={fields.priority ? { name: fields.priority } : null}
              onChange={setPriority}
            />
          </SettingsCard>
        ) : null}
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>In {repo}</Text>
        <TextInput
          accessibilityLabel="Title"
          value={title}
          onChangeText={setTitle}
          onSubmitEditing={() => submit(false)}
          placeholder="Title"
          placeholderTextColor={theme.colors.foregroundMuted}
          autoFocus
          style={inputStyle(theme)}
        />
        <TextInput
          accessibilityLabel="Description"
          value={body}
          onChangeText={setBody}
          placeholder="Description (Markdown, optional)"
          placeholderTextColor={theme.colors.foregroundMuted}
          multiline
          style={inputStyle(theme, true)}
        />
        <AgentPicker theme={theme} picker={picker} />
        <ImageAttachments theme={theme} images={images} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button
            theme={theme}
            label={create.isPending && !create.variables ? "Creating…" : "Create issue"}
            icon="Plus"
            primary
            disabled={!title.trim() || create.isPending}
            onPress={() => submit(false)}
          />
          <Button
            theme={theme}
            label={create.isPending && create.variables ? "Starting…" : "Create and start agent"}
            icon="Play"
            disabled={!title.trim() || !picker.config || create.isPending}
            onPress={() => submit(true)}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
