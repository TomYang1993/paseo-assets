import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const versionSchema = z.object({
  n: z.number(),
  /** The frozen copy in the plugin store. Later edits to the source never change it. */
  path: z.string(),
  sourcePath: z.string(),
  sha256: z.string(),
  size: z.number(),
  note: z.string(),
  createdAt: z.string(),
  agentId: z.string(),
  agentTitle: z.string().nullable(),
});

export const artifactSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** The thread of work, e.g. "landing page hero images". */
  group: z.string(),
  cwd: z.string(),
  workspaceId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  versions: z.array(versionSchema),
});

export type Artifact = z.infer<typeof artifactSchema>;
export type ArtifactVersion = z.infer<typeof versionSchema>;

const versionRef = z.object({ id: z.string(), n: z.number() });

export const listArtifactsRpc = defineRpc({
  name: "artifacts.list",
  input: z.object({}),
  output: z.object({ artifacts: z.array(artifactSchema) }),
});

export const previewArtifactRpc = defineRpc({
  name: "artifacts.preview",
  input: versionRef,
  output: z.object({ dataUri: z.string().optional(), text: z.string().optional() }),
});

export const openArtifactRpc = defineRpc({
  name: "artifacts.open",
  input: versionRef.extend({ reveal: z.boolean() }),
  output: z.object({}),
});

export type ArtifactKind = "image" | "video" | "audio" | "markdown" | "text" | "other";

const kindByExt: Record<string, ArtifactKind> = {};
for (const [kind, exts] of Object.entries({
  image: "png jpg jpeg gif webp bmp avif svg",
  video: "mp4 mov webm m4v mkv avi",
  audio: "mp3 wav m4a aac flac ogg opus",
  markdown: "md markdown",
  text: "txt csv tsv json jsonl yaml yml toml xml html htm css js jsx ts tsx py rb go rs java kt swift c h cpp hpp cs php sh zsh sql lua r dart vue svelte",
})) {
  for (const ext of exts.split(" ")) kindByExt[ext] = kind as ArtifactKind;
}

export function kindOf(path: string): ArtifactKind {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return kindByExt[ext] ?? "other";
}

export const scopeSchema = z.object({
  workspaces: z.array(z.string()),
  directories: z.array(z.string()),
});
export const filterSchema = z.enum(["All", "Images", "Videos", "Docs", "Other"]);
export type Filter = z.infer<typeof filterSchema>;
export const cardSchema = artifactSchema.pick({
  id: true, title: true, group: true, cwd: true, workspaceId: true, updatedAt: true,
}).extend({ latest: versionSchema.pick({ n: true, sourcePath: true }) });
export type ArtifactCard = z.infer<typeof cardSchema>;

export const browseRpc = defineRpc({
  name: "artifacts.browse",
  input: z.object({
    scope: scopeSchema.optional(), query: z.string(), filter: filterSchema,
    page: z.number().int().nonnegative(),
  }),
  output: z.object({
    cards: z.array(cardSchema), total: z.number(),
    page: z.number(), pages: z.number(), counts: z.record(filterSchema, z.number()),
  }),
});
export const detailRpc = defineRpc({
  name: "artifacts.detail", input: z.object({ id: z.string() }), output: artifactSchema.nullable(),
});
export const thumbnailRpc = defineRpc({
  name: "artifacts.thumbnail", input: versionRef, output: previewArtifactRpc.output,
});
export const MEDIA_CHUNK = 512 * 1024;
export const MEDIA_LIMIT = 96 * 1024 * 1024;
export const mediaRpc = defineRpc({
  name: "artifacts.media",
  input: versionRef.extend({ offset: z.number().int().nonnegative() }),
  output: z.object({ bytes: z.string(), next: z.number(), done: z.boolean() }),
});
