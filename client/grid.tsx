import { type PluginHostProps, type PluginWorkspacePanelProps, useRpc, useWorkspace, useWorkspaceLayout, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { type ArtifactCard, type Filter, browseRpc, filterSchema, kindOf, thumbnailRpc } from "../shared/artifacts";
import { ago, Button, kindIcon } from "./ui";

type Theme = PluginHostProps["theme"];
type Scope = { workspaces: string[]; directories: string[] };
type ScopeName = "Workspace" | "Project" | "Everything";

export function WorkspaceGrid({ workspaceId, host, theme }: PluginWorkspacePanelProps) {
  const layout = useWorkspaceLayout(workspaceId);
  const selected = useWorkspaceLayout(workspaceId, state => {
    const tab = state.tabs.find(t => t.id === state.focusedTabId);
    return tab?.panelId.endsWith("/viewer") ? String(tab.params.id) : null;
  });
  const directory = useWorkspace(workspaceId, w => w.directory);
  const projectId = useWorkspace(workspaceId, w => w.projectId);
  const projectDirs = useWorkspaces({
    hosts: [host.id], where: w => w.projectId === projectId, groupBy: w => w.directory,
  });
  const [scopeName, setScope] = useState<ScopeName>("Workspace");
  const toast = useToast();
  const scope = scopeName === "Workspace" ? { workspaces: [workspaceId], directories: directory ? [directory] : [] }
    : scopeName === "Project" ? { workspaces: projectDirs.flatMap(dir => dir.items.map(w => w.id)), directories: projectDirs.map(dir => dir.key) }
    : undefined;
  return <Grid theme={theme} selected={selected} scope={scope} scopeName={scopeName} onScope={setScope}
    onOpen={id => {
      try { layout.open({ panelId: "viewer", params: { id } }); }
      catch (e) { toast.error(String(e)); }
    }} />;
}

function Choice({ title, count, active, onPress, theme }: { title: string; count?: number; active: boolean; onPress(): void; theme: Theme }) {
  const c = theme.colors;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
    style={{ paddingHorizontal: 9, paddingVertical: 5, borderRadius: 6, backgroundColor: active ? c.surface2 : undefined }}>
    <Text style={{ fontSize: 12, fontWeight: active ? "700" : "400", color: active ? c.foreground : c.foregroundMuted }}>{title}{count != null &&
      <Text style={{ fontWeight: "400", opacity: 0.6 }}> {count}</Text>}</Text>
  </Pressable>;
}

function Card({ card, theme, active, width, onPress }: { card: ArtifactCard; theme: Theme; active: boolean; width: number; onPress(): void }) {
  const fetch = useRpc(thumbnailRpc);
  const v = card.latest;
  const kind = kindOf(v.sourcePath);
  const { data } = useQuery({ queryKey: ["artifact-thumb", card.id, v.n], queryFn: () => fetch({ id: card.id, n: v.n }),
    enabled: ["image", "video", "text", "markdown"].includes(kind), staleTime: Infinity, retry: false });
  const c = theme.colors;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }}
    accessibilityLabel={`${card.title}, version ${v.n}`} style={{ width, paddingTop: 4 }}>
    {v.n > 1 && <View style={{ position: "absolute", top: 0, left: 4, right: 4, height: 18,
      borderRadius: 7, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }} />}
    <View style={{ overflow: "hidden", backgroundColor: c.surface1, borderRadius: 8,
      borderWidth: 1, borderColor: active ? c.accent : c.border }}>
      <View style={{ height: 96, justifyContent: "center", alignItems: "center", backgroundColor: c.surface2 }}>
        {data?.dataUri ? <Image source={{ uri: data.dataUri }} resizeMode="cover" style={{ width: "100%", height: "100%" }} /> :
          data?.text ? <Text numberOfLines={5} style={{ alignSelf: "stretch", marginHorizontal: 9, fontSize: 11, lineHeight: 15,
            fontFamily: kind === "text" ? "monospace" : undefined, color: c.foreground }}>{data.text.trim()}</Text> :
          <Icon name={kindIcon[kind]} size={25} color={c.foregroundMuted} />}
        {kind === "video" && <View style={{ position: "absolute", bottom: 5, left: 5, borderRadius: 4, padding: 3, backgroundColor: c.surface0 }}>
          <Icon name="Play" size={12} color={c.foreground} /></View>}
      </View>
      <View style={{ minHeight: 40, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Text numberOfLines={2} style={{ flex: 1, color: c.foreground, fontSize: 12, fontWeight: "600" }}>{card.title}</Text>
        <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>v{v.n}</Text>
      </View>
      <Text numberOfLines={1} style={{ marginTop: -6, paddingHorizontal: 8, paddingBottom: 7, color: c.foregroundMuted, fontSize: 11 }}>
        {(v.sourcePath.split(".").pop() ?? kind).toUpperCase()} · {ago(card.updatedAt)}</Text>
    </View>
  </Pressable>;
}

function Grid({ theme, selected, scope, scopeName, onScope, onOpen }: {
  theme: Theme; selected: string | null; scope?: Scope; scopeName: ScopeName;
  onScope: (scope: ScopeName) => void; onOpen: (id: string) => void;
}) {
  const c = theme.colors;
  const fetch = useRpc(browseRpc);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [page, setPage] = useState(0);
  const [width, setWidth] = useState(360);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => { setTerm(query); setPage(0); }, 160);
    return () => clearTimeout(timer);
  }, [query]);
  const input = { scope, query: term, filter, page };
  const { data, error, isLoading } = useQuery({ queryKey: ["artifact-grid", input], queryFn: () => fetch(input), refetchInterval: 5000 });
  const groups = new Map<string, ArtifactCard[]>();
  for (const card of data?.cards ?? []) {
    const key = JSON.stringify([card.workspaceId ?? card.cwd, card.group.toLowerCase()]);
    const group = groups.get(key);
    if (group) group.push(card);
    else groups.set(key, [card]);
  }
  const columns = Math.max(1, Math.min(8, Math.floor((width - 16) / 147)));
  const cardWidth = Math.floor((width - 24 - (columns - 1) * 8) / columns);
  const scopeLabel = scopeName === "Everything" ? "Everything" : "This " + scopeName.toLowerCase();
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, minHeight: 0, backgroundColor: c.surface0 }}>
    <View style={{ padding: 12, gap: 9, borderBottomWidth: 1, borderColor: c.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change asset scope" onPress={() => setMenu(!menu)}
          style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Text style={{ color: c.foreground, fontWeight: "700" }}>{scopeLabel}</Text>
          <Icon name="ChevronDown" size={14} color={c.foregroundMuted} /></Pressable>
      </View>
      {menu && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 3 }}>
        {(["Workspace", "Project", "Everything"] as const).map(s => <Choice key={s} title={s} active={s === scopeName}
          theme={theme} onPress={() => { onScope(s); setPage(0); setMenu(false); }} />)}
      </View>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 6 }}>
        <Icon name="Search" size={14} color={c.foregroundMuted} /><TextInput value={query} onChangeText={setQuery}
          placeholder="Search assets, threads, notes" accessibilityLabel="Search assets" placeholderTextColor={c.foregroundMuted}
          style={{ flex: 1, paddingVertical: 7, color: c.foreground, fontSize: 12 }} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{filterSchema.options.map(f => <Choice key={f} title={f} count={data?.counts[f]}
        active={filter === f} theme={theme} onPress={() => { setFilter(f); setPage(0); }} />)}</View>
    </View>
    <ScrollView key={JSON.stringify([term, filter, scopeName, page])} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 16 }}>
      {error && <Text style={{ color: c.statusDanger }}>{String(error)}</Text>}
      {isLoading && <Text style={{ color: c.foregroundMuted }}>Loading assets…</Text>}
      {data && !data.total && <Text style={{ color: c.foregroundMuted }}>{term || filter !== "All" ? "No matching assets." : "No saved assets in this scope."}</Text>}
      {[...groups.entries()].map(([key, cards]) => <View key={key} style={{ gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontSize: 13, fontWeight: "700" }}>{cards[0].group} <Text style={{ color: c.foregroundMuted, fontWeight: "400" }}>{cards.length}</Text></Text>
          <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{ago(cards[0].updatedAt)}</Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{cards.map(card =>
          <Card key={card.id} card={card} width={cardWidth} active={card.id === selected} theme={theme} onPress={() => onOpen(card.id)} />)}</View>
      </View>)}
    </ScrollView>
    {data && data.pages > 1 && <View style={{ padding: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      {data.page > 0 ? <Button icon="ChevronLeft" label="Previous" theme={theme} onPress={() => setPage(data.page - 1)} /> : <View />}
      <Text style={{ color: c.foregroundMuted }}>{data.page + 1} / {data.pages}</Text>
      {data.page + 1 < data.pages ? <Button icon="ChevronRight" label="Next" theme={theme} onPress={() => setPage(data.page + 1)} /> : <View />}
    </View>}
  </View>;
}
