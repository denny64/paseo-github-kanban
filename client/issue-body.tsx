import { Markdown } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { type BodyPart, splitBody } from "../shared/tasks";
import { CheckBox, type Theme } from "./controls";

// Paseo's Markdown puts the same gap around every block and none at the ends,
// so the space between the parts is set here: wide above a heading, tight below
// it, to show which text belongs to it.
function spaceBefore(part: BodyPart, previous: BodyPart | undefined): number {
  if (!previous) return 0;
  if (part.kind === "heading") return previous.kind === "heading" ? 12 : part.level <= 2 ? 32 : 24;
  if (previous.kind === "heading") return 8;
  if (part.kind === "task" && previous.kind === "task") return 8;
  return 16;
}

// An issue description in Paseo's own Markdown, with task lists you can tick.
export function IssueBody({
  theme,
  body,
  disabled,
  onToggle,
}: {
  theme: Theme;
  body: string;
  disabled: boolean;
  onToggle(task: { line: number; text: string; checked: boolean }): void;
}) {
  const parts = useMemo(() => splitBody(body), [body]);
  // "[name]: https://…" lines work for the whole body, so every part needs them.
  const links = useMemo(() => (body.match(/^ {0,3}\[[^\]^]+\]:\s+\S.*$/gm) ?? []).join("\n"), [body]);
  const markdown = (text: string) => <Markdown>{links ? `${text}\n\n${links}` : text}</Markdown>;

  if (parts.length === 0) return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14 }}>No description.</Text>;
  return (
    <View>
      {parts.map((part, index) => {
        const marginTop = spaceBefore(part, parts[index - 1]);
        if (part.kind === "text") {
          return (
            <View key={index} style={{ marginTop }}>
              {markdown(part.text.trim())}
            </View>
          );
        }
        if (part.kind === "heading") {
          // One level down, so headings don't compete with the issue's title.
          return (
            <View key={index} style={{ marginTop }}>
              {markdown(part.level < 6 ? `#${part.text}` : part.text)}
            </View>
          );
        }
        return (
          <View key={index} style={{ marginTop, flexDirection: "row", alignItems: "flex-start", gap: 10, paddingLeft: part.indent * 24 }}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: part.checked, disabled }}
              accessibilityLabel={part.text}
              disabled={disabled}
              hitSlop={8}
              onPress={() => onToggle({ line: part.line, text: part.text, checked: !part.checked })}
              // Centred on the first line of Paseo's 21 px high text.
              style={{ marginTop: 2.5 }}
            >
              <CheckBox theme={theme} checked={part.checked} />
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, opacity: part.checked ? 0.6 : 1 }}>{markdown(part.text)}</View>
          </View>
        );
      })}
    </View>
  );
}
