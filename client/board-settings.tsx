import { useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/react-native";
import { useQuery } from "@tanstack/react-query";
import { useContext, useRef, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { listStatusesRpc } from "../shared/board";
import { COLUMNS, type ColumnId, columnForStatus, columnsProblem, type CustomColumn } from "../shared/columns";
import { LABELS } from "../shared/projects";
import { Button, CheckBox, errorMessage, GREEN, inputStyle, TextAction, type Theme, Touch } from "./controls";
import { Choice, Dialog, Section } from "./dialog";
import { MenuButton } from "./filter-bar";
import { useMenu } from "./menu";
import type { Prefs } from "./use-prefs";

const DRAG_BUILD: { value: Prefs["dragBuild"]; label: string }[] = [
  { value: "ask", label: "Ask me" },
  { value: "always", label: "Start the build, with the agent I used last" },
  { value: "never", label: "Only move it" },
];

// What each role means for the issues in such a column.
const ROLE_DETAILS: Record<ColumnId, string> = { todo: "new issues", "in-progress": "being built", "in-review": "pull request open", done: "closes the issue" };

type Row = CustomColumn & { shown: boolean };

// One row for each status on GitHub, in its order there, with what you chose for it before.
function rowsFrom(statuses: readonly string[], saved: readonly CustomColumn[] | undefined): Row[] {
  return statuses.map((status) => {
    const own = saved?.find((column) => column.status === status);
    return own ? { ...own, shown: true } : { status, name: status, role: columnForStatus(status), shown: !saved };
  });
}

export function BoardSettingsDialog({ theme, prefs, board, onSave, onClose }: {
  theme: Theme;
  prefs: Prefs;
  // The GitHub project behind the board; null when labels decide the columns.
  board: { id: string; title: string; url: string } | null;
  onSave(patch: Partial<Prefs>): void;
  onClose(): void;
}) {
  const touch = useContext(Touch);
  const rootRef = useRef<View>(null);
  const menu = useMenu(rootRef);
  const key = board?.id ?? LABELS;
  const saved = prefs.columns[key]?.length ? prefs.columns[key] : undefined;
  const listStatuses = useRpc(listStatusesRpc);
  const statuses = useQuery({ queryKey: ["statuses", key], queryFn: () => listStatuses({ boardId: key }), enabled: !!board, staleTime: 0 });
  const [dragBuild, setDragBuild] = useState(prefs.dragBuild);
  const [own, setOwn] = useState(!!saved);
  const [edited, setEdited] = useState<Row[] | null>(null);
  // Without a GitHub project there are always these four; only their names can change.
  const rows = edited ?? (board ? rowsFrom(statuses.data?.statuses ?? [], saved) : COLUMNS.map(({ id, title }) => ({ status: null, role: id, name: saved?.find(({ role }) => role === id)?.name ?? title, shown: true })));
  const change = (row: Row, patch: Partial<Row>) => setEdited(rows.map((other) => (other === row ? { ...row, ...patch } : other)));
  const columns = rows.filter((row) => row.shown).map(({ status, name, role }) => ({ status, name: name.trim(), role }));
  const loading = own && !!board && !statuses.data;
  const problem = own && !loading ? columnsProblem(columns) : null;
  const save = () => {
    const { [key]: _old, ...others } = prefs.columns;
    onSave({ dragBuild, columns: own ? { ...others, [key]: columns } : others });
  };
  const open = menu.menu && rows.find((row) => row.status === menu.menu!.id);
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };
  return (
    <Dialog
      theme={theme}
      title="Board settings"
      width={540}
      rootRef={rootRef}
      menu={menu}
      menus={
        open
          ? { [open.status!]: { options: COLUMNS.map(({ id, title }) => ({ value: id, label: title, detail: ROLE_DETAILS[id] })), selected: open.role, onSelect: (role) => change(open, { role: role as ColumnId }) } }
          : {}
      }
      onClose={onClose}
      footer={
        <>
          <Text style={{ ...muted, flex: 1, alignSelf: "center" }}>{problem}</Text>
          <Button theme={theme} label="Cancel" onPress={onClose} />
          <Button theme={theme} label="Save" icon="Check" color={GREEN} disabled={!!problem || loading} onPress={save} />
        </>
      }
    >
      <Section theme={theme} title={board ? `Columns of ${board.title}` : "Columns"}>
        <View>
          <Choice theme={theme} selected={!own} label="To do, In progress, In review and Done" onPress={() => setOwn(false)} />
          <Choice theme={theme} selected={own} label={board ? "My own, from the statuses on GitHub" : "My own names"} onPress={() => setOwn(true)} />
        </View>
        {own && statuses.isError ? <Text style={{ ...muted, color: theme.colors.statusDanger }}>Couldn't load the statuses: {errorMessage(statuses.error)}</Text> : null}
        {loading && !statuses.isError ? <Text style={muted}>Loading the statuses…</Text> : null}
        {own && !loading ? (
          <View style={{ gap: 8 }}>
            {rows.map((row) => {
              const title = row.status ?? COLUMNS.find(({ id }) => id === row.role)!.title;
              return (
                <View key={title} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  {board ? (
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: row.shown }} aria-checked={row.shown} accessibilityLabel={`Show ${title}`} hitSlop={8} onPress={() => change(row, { shown: !row.shown })}>
                      <CheckBox theme={theme} checked={row.shown} />
                    </Pressable>
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0, gap: 2, opacity: row.shown ? 1 : 0.5 }}>
                    <TextInput
                      accessibilityLabel={`Name for ${title}`}
                      value={row.name}
                      onChangeText={(name) => change(row, { name })}
                      editable={row.shown}
                      maxLength={40}
                      placeholder={title}
                      placeholderTextColor={theme.colors.foregroundMuted}
                      style={{ ...inputStyle(theme), paddingVertical: touch ? 9 : 6 }}
                    />
                    {row.name.trim() !== title ? <Text style={muted}>{board ? `${title} on GitHub` : title}</Text> : null}
                  </View>
                  {board ? <View style={{ width: 118, alignItems: "flex-start" }}>{row.shown ? <MenuButton theme={theme} label={COLUMNS.find(({ id }) => id === row.role)!.title} accessibilityLabel={`${title} is for`} onOpen={(button) => menu.open(row.status!, button)} /> : null}</View> : null}
                </View>
              );
            })}
            {board ? (
              <>
                <Text style={muted}>The choice on the right says what a column is for: new issues, work in progress, an open pull request, or closing the issue. A status you leave out goes with the first column of its kind.</Text>
                <View style={{ flexDirection: "row", marginLeft: -6 }}>
                  <TextAction theme={theme} label="Add, rename or reorder statuses on GitHub" accessibilityLabel="Open the settings of this project on GitHub" onPress={() => void Linking.openURL(`${board.url}/settings`)} />
                </View>
              </>
            ) : null}
          </View>
        ) : null}
      </Section>
      <Section theme={theme} title="When I drag an issue to a column where it is built">
        <View>
          {DRAG_BUILD.map(({ value, label }) => (
            <Choice key={value} theme={theme} selected={dragBuild === value} label={label} onPress={() => setDragBuild(value)} />
          ))}
        </View>
      </Section>
    </Dialog>
  );
}
