import { ago, Button } from "./ui";
import { MediaPlayer } from "./media";
import {
  type PluginScreenProps, type PluginWorkspacePanelProps,
  useRpc,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Markdown, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import {
  type Artifact,
  type ArtifactKind,
  kindOf,
  detailRpc, type ArtifactVersion,
  openArtifactRpc,
  previewArtifactRpc,
} from "../shared/artifacts";

type Theme = PluginScreenProps["theme"];
type Navigation = PluginScreenProps["navigation"];

const project = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;


export function ViewerPanel({ params, tab, ...props }: PluginWorkspacePanelProps<{ id: string }>) {
  return <Viewer key={params.id} id={params.id} theme={props.theme} navigation={props.navigation} setTitle={tab.setTitle} />;
}

function Viewer({ id, theme, navigation, setTitle }: {
  id: string; theme: Theme; navigation: Navigation; setTitle: (s: string) => void;
}) {
  const fetch = useRpc(detailRpc);
  const { data, error, isLoading } = useQuery({
    queryKey: ["artifact-detail", id], queryFn: () => fetch({ id }), refetchInterval: 5000,
  });
  useEffect(() => { if (data?.title) setTitle(data.title); }, [data?.title, setTitle]);
  if (data) return <Detail artifact={data} theme={theme} navigation={navigation} />;
  return <View style={{ padding: 16 }}>
    <Text style={{ color: theme.colors.foregroundMuted }}>{error ? String(error) : isLoading ? "Loading…" : "Asset unavailable."}</Text>
  </View>;
}

function Detail({ artifact, theme, navigation }: { artifact: Artifact; theme: Theme; navigation: Navigation }) {
  const c = theme.colors;
  const [n, setN] = useState(artifact.versions.at(-1)!.n);
  const version = artifact.versions.find((v) => v.n === n) ?? artifact.versions.at(-1)!;
  const open = useRpc(openArtifactRpc);
  const toast = useToast();
  const run = (reveal: boolean) => open({ id: artifact.id, n: version.n, reveal }).catch((e) => toast.error(String(e)));

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <View>
        <Text style={{ color: c.foreground, fontSize: 20, fontWeight: "600" }}>{artifact.title}</Text>
        <Text style={{ color: c.foregroundMuted }}>{artifact.group} · {project(artifact.cwd)}</Text>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button theme={theme} icon="ExternalLink" label="Open" onPress={() => run(false)} />
        <Button theme={theme} icon="FolderOpen" label="Show in folder" onPress={() => run(true)} />
        {artifact.workspaceId && navigation && (
          <OpenInPaseo theme={theme} workspaceId={artifact.workspaceId} path={version.path} navigation={navigation} />
        )}
        {navigation && (
          <Button theme={theme} icon="MessageSquare" label="Go to chat" onPress={() => navigation.openAgent({ agentId: version.agentId })} />
        )}
      </View>

      <Preview key={version.n} id={artifact.id} version={version} theme={theme} />
      <Text style={{ color: c.foreground, fontWeight: "600" }}>Versions</Text>
      <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
        {[...artifact.versions].reverse().map(v => (
          <Pressable key={v.n} accessibilityRole="button" accessibilityLabel={`Version ${v.n}, ${v.note}`}
            accessibilityState={{ selected: v.n === version.n }} onPress={() => setN(v.n)}
            style={{ width: 156, padding: 10, gap: 4, borderRadius: 8, borderWidth: 1,
              borderColor: v.n === version.n ? c.accent : c.border, backgroundColor: c.surface1 }}>
            <Text style={{ color: c.foreground, fontWeight: "700" }}>v{v.n}</Text>
            <Text style={{ color: c.foreground }} numberOfLines={2}>{v.note || "Saved snapshot"}</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{ago(v.createdAt)} · {formatSize(v.size)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }} selectable>Source · {version.sourcePath}</Text>
          </ScrollView>
  );
}

function OpenInPaseo({ theme, workspaceId, path, navigation }: { theme: Theme; workspaceId: string; path: string; navigation: NonNullable<Navigation> }) {
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const toast = useToast();
  return (
    <Button
      theme={theme}
      icon="PanelRight"
      label="Open in Paseo"
      onPress={() => {
        try {
          workspaceLayout.open({ panelId: "paseo/file", params: { path } });
          navigation.openWorkspace({ workspaceId });
        } catch (e) {
          toast.error(`Workspace unavailable: ${String(e)}`);
        }
      }}
    />
  );
}

function formatSize(bytes: number) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MiB` : `${Math.ceil(bytes / 1024)} KiB`;
}

function Preview({ id, version, theme }: { id: string; version: ArtifactVersion; theme: Theme }) {
  const kind = kindOf(version.path);
  if (kind === "video" || kind === "audio")
    return <MediaPlayer id={id} version={version} color={theme.colors.foregroundMuted} />;
  return <FilePreview id={id} n={version.n} kind={kind} theme={theme} />;
}

function FilePreview({ id, n, kind, theme }: { id: string; n: number; kind: ArtifactKind; theme: Theme }) {
  const preview = useRpc(previewArtifactRpc);
  const c = theme.colors;
  const { data, isLoading, error } = useQuery({
    queryKey: ["artifact-preview", id, n],
    queryFn: () => preview({ id, n }),
    staleTime: Infinity, // versions are immutable copies
  });
  if (isLoading) return <Text style={{ color: c.foregroundMuted }}>Loading preview…</Text>;
  if (error) return <Text style={{ color: c.statusDanger }}>{String(error)}</Text>;
  if (data?.dataUri) {
    return (
      <Image
        source={{ uri: data.dataUri }}
        resizeMode="contain"
        accessibilityLabel="Asset preview"
        style={{ width: "100%", height: 420, backgroundColor: c.surface1, borderRadius: 8 }}
      />
    );
  }
  if (data?.text != null) {
    if (kind === "markdown") return <Markdown>{data.text}</Markdown>;
    return (
      <ScrollView horizontal style={{ backgroundColor: c.surface1, borderRadius: 8 }} contentContainerStyle={{ padding: 12 }}>
        <Text selectable style={{ color: c.foreground, fontFamily: "monospace", fontSize: 12 }}>{data.text}</Text>
      </ScrollView>
    );
  }
  return <Text style={{ color: c.foregroundMuted }}>No inline preview for this file. Use Open.</Text>;
}

