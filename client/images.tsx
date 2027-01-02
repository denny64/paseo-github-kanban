import { Icon } from "@getpaseo/plugin/client/react-native";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { errorMessage, type Theme } from "./controls";
import { isWeb, onDropFiles, onPasteFiles, pickFiles, readAsBase64, type WebFile } from "./web";

// What Paseo's agents.create takes: raw base64, no data: URL prefix.
export type AgentImage = { data: string; mimeType: string };
type TextFile = { name: string; text: string };

// GitHub takes 65,536 characters for a whole description.
const MAX_TEXT = 50_000;

const isImage = (file: WebFile) => file.type.startsWith("image/");

async function readText(file: WebFile): Promise<TextFile> {
  if (file.size > MAX_TEXT) throw new Error(`${file.name} is too big for an issue.`);
  const text = await file.text();
  // What a file that isn't text turns into.
  if (/[\u0000\uFFFD]/.test(text)) throw new Error(`${file.name} is not an image or a text file.`);
  return { name: file.name, text };
}

// ponytail: web/desktop only; plugins get no native file picker, so the
// attach button and paste are hidden on mobile.
export const canAttach = isWeb;

// Images, and with `text` also text files, from a file picker or pasted while `active`.
// With `drop` they can be dragged in too; `over` is true while they hang above the window.
export function useAttachments(active: boolean, onError: (message: string) => void, { text = false, drop = false } = {}) {
  const [images, setImages] = useState<AgentImage[]>([]);
  const [files, setFiles] = useState<TextFile[]>([]);
  const add = (added: WebFile[]) => {
    const onFail = (error: unknown) => onError(`Couldn't add the file: ${errorMessage(error)}`);
    for (const file of added) {
      if (isImage(file)) {
        readAsBase64(file).then((data) => setImages((current) => [...current, { mimeType: file.type, data }]), onFail);
      } else if (text) {
        readText(file).then((read) => setFiles((current) => [...current, read]), onFail);
      }
    }
  };

  useEffect(() => {
    if (!active) return;
    return onPasteFiles((pasted) => {
      if (!pasted.some((file) => text || isImage(file))) return false;
      add(pasted);
      return true;
    });
  }, [active]);

  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!active || !drop) return;
    const stop = onDropFiles(setOver, add);
    return () => {
      stop();
      setOver(false);
    };
  }, [active, drop]);

  const without = (index: number) => (_: unknown, i: number) => i !== index;
  return {
    images,
    files,
    over,
    pick: () => pickFiles(text ? "" : "image/*", add),
    clear: () => {
      setImages([]);
      setFiles([]);
    },
    // Puts back what was cleared, before anything added since.
    restore: (previous: { images: AgentImage[]; files: TextFile[] }) => {
      setImages((current) => [...previous.images, ...current]);
      setFiles((current) => [...previous.files, ...current]);
    },
    removeImage: (index: number) => setImages((current) => current.filter(without(index))),
    removeFile: (index: number) => setFiles((current) => current.filter(without(index))),
  };
}

export function AttachmentThumbs({ theme, attachments }: { theme: Theme; attachments: ReturnType<typeof useAttachments> }) {
  const border = { borderRadius: 6, borderWidth: 1, borderColor: theme.colors.border };
  return (
    <>
      {attachments.images.map((image, index) => (
        <View key={`image-${index}`}>
          <Image source={{ uri: `data:${image.mimeType};base64,${image.data}` }} style={{ width: 56, height: 56, ...border }} />
          <Remove theme={theme} label={`Remove image ${index + 1}`} onPress={() => attachments.removeImage(index)} />
        </View>
      ))}
      {attachments.files.map((file, index) => (
        <View key={`file-${index}`}>
          <View style={{ height: 56, maxWidth: 180, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, ...border }}>
            <Icon name="FileText" size={14} color={theme.colors.foregroundMuted} />
            <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12 }} numberOfLines={2}>
              {file.name}
            </Text>
          </View>
          <Remove theme={theme} label={`Remove ${file.name}`} onPress={() => attachments.removeFile(index)} />
        </View>
      ))}
    </>
  );
}

function Remove({ theme, label, onPress }: { theme: Theme; label: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        position: "absolute",
        top: -6,
        right: -6,
        padding: 3,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Icon name="X" size={10} color={theme.colors.foreground} />
    </Pressable>
  );
}
