import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "react-native";
import type { ArtifactKind } from "../shared/artifacts";
type Theme = PluginScreenProps["theme"];

export const kindIcon: Record<ArtifactKind, string> = {
  image: "Image",
  video: "Film",
  audio: "AudioLines",
  markdown: "FileText",
  text: "FileCode",
  other: "File",
};

export function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function Button({ theme, icon, label, onPress }: { theme: Theme; icon: string; label: string; onPress: () => void }) {
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: c.surface2 }}
    >
      <Icon name={icon} size={14} color={c.foreground} />
      <Text style={{ color: c.foreground }}>{label}</Text>
    </Pressable>
  );
}
