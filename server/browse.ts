import type { RpcInput } from "@getpaseo/plugin";
import { type Artifact, type ArtifactKind, type Filter, browseRpc, kindOf } from "../shared/artifacts.ts";

const categories: Record<ArtifactKind, Filter> = {
  image: "Images", video: "Videos", markdown: "Docs", text: "Docs", audio: "Other", other: "Other",
};

export function browse(artifacts: Artifact[], { scope, query, filter, page }: RpcInput<typeof browseRpc>) {
  const ids = new Set(scope?.workspaces);
  const directories = new Set(scope?.directories);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, Artifact[]>();
  const counts: Record<Filter, number> = { All: 0, Images: 0, Videos: 0, Docs: 0, Other: 0 };
  for (const artifact of artifacts) {
    const latest = artifact.versions.at(-1);
    if (!latest || (scope && !(artifact.workspaceId ? ids.has(artifact.workspaceId) : directories.has(artifact.cwd)))) continue;
    if (words.length) {
      const haystack = [artifact.title, artifact.group, artifact.cwd,
        ...artifact.versions.map(v => v.note + " " + v.sourcePath)].join(" ").toLowerCase();
      if (!words.every(word => haystack.includes(word))) continue;
    }
    // Chip counts follow scope and search but not the selected chip.
    const category = categories[kindOf(latest.sourcePath)];
    counts.All++; counts[category]++;
    if (filter !== "All" && filter !== category) continue;
    const key = JSON.stringify([artifact.workspaceId ?? artifact.cwd, artifact.group.toLowerCase()]);
    const group = groups.get(key);
    if (group) group.push(artifact);
    else groups.set(key, [artifact]);
  }
  const newest = (a: Artifact, b: Artifact) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
  const ordered = [...groups.values()].map(group => group.sort(newest)).sort((a, b) => newest(a[0], b[0])).flat();
  const pageSize = 24;
  const pages = Math.ceil(ordered.length / pageSize);
  page = Math.min(page, Math.max(0, pages - 1));
  const cards = ordered.slice(page * pageSize, (page + 1) * pageSize).map(a => {
    const { n, sourcePath } = a.versions.at(-1)!;
    return { id: a.id, title: a.title, group: a.group, cwd: a.cwd, workspaceId: a.workspaceId,
      updatedAt: a.updatedAt, latest: { n, sourcePath } };
  });
  return { cards, total: ordered.length, page, pages, counts };
}
