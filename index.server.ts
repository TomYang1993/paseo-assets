/// <reference types="node" />
import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { createStore, defaultRoot } from "./server/store";
import { browse } from "./server/browse";
import { createThumbnails, mediaChunk } from "./server/previews";
import { browseRpc, detailRpc, thumbnailRpc, mediaRpc, kindOf, listArtifactsRpc, openArtifactRpc, previewArtifactRpc } from "./shared/artifacts";

const MAX_IMAGE_PREVIEW = 15 * 1024 * 1024;
const MAX_TEXT_PREVIEW = 256 * 1024;

const INSTRUCTIONS = `You have an assets library (tools save_asset, list_assets). The user browses it in the Assets tab of the workspace's right-hand panel to keep track of what was produced across long sessions.
- After you create or meaningfully revise a deliverable the user will want to look at — an image, video, audio, document, report, slide deck, data file, or a standalone script or page — call save_asset with its path. Each call snapshots the file as a new version.
- Set group to a short name for the thread of work it belongs to (e.g. "landing page hero images"). One session often has several threads; use one group per thread.
- To record a revision of something already saved, reuse its exact title and group, or pass asset_id. Use a new title only for a genuinely new asset. Call list_assets if you are unsure what exists.
- Give a one-line note saying what changed. Do not save scratch files, intermediate outputs, or routine edits to a codebase's source files.`;

export default function contribute(server: PluginServerContext) {
  const store = createStore(defaultRoot());

  const saveArtifact = defineAgentTool({
    name: "save_asset",
    description:
      "Snapshot a file into the user's assets library as a new version. Same title + group (or asset_id) adds a version to an existing asset; otherwise creates a new one.",
    input: z.object({
      path: z.string().min(1).describe("File path, absolute or relative to your working directory"),
      title: z.string().min(1).describe("Short human name, e.g. 'Hero image' or 'Q3 report'"),
      group: z.string().optional().describe("Thread of work this belongs to; defaults to the session title"),
      note: z.string().optional().describe("One line: what this version is or what changed"),
      asset_id: z.string().optional().describe("Add a version to this asset regardless of title"),
    }),
    async execute(input, { agent }) {
      const path = isAbsolute(input.path) ? input.path : resolve(agent.cwd, input.path);
      try {
        const { artifact, version, created } = await store.save({
          path,
          title: input.title,
          group: input.group?.trim() || agent.title || "Untitled",
          note: input.note ?? "",
          artifactId: input.asset_id,
          agent,
        });
        const text = created
          ? `Saved "${artifact.title}" v${version.n} in group "${artifact.group}" (asset_id ${artifact.id}).`
          : `Unchanged: "${artifact.title}" v${version.n} already has these exact bytes.`;
        return { text, structuredContent: { asset_id: artifact.id, version: version.n, created } };
      } catch (error) {
        return { text: `save_asset failed: ${(error as Error).message}`, isError: true };
      }
    },
  });

  const listArtifacts = defineAgentTool({
    name: "list_assets",
    description: "List assets saved from your working directory, with their ids, groups, titles and latest version.",
    input: z.object({}),
    async execute(_input, { agent }) {
      const rows = (await store.list())
        .filter((a) => a.cwd === agent.cwd && (!a.workspaceId || !agent.workspaceId || a.workspaceId === agent.workspaceId))
        .map((a) => {
          const v = a.versions.at(-1);
          return `${a.id} | ${a.group} | ${a.title} | v${v?.n} | ${v?.sourcePath}`;
        });
      return { text: rows.length ? `id | group | title | latest | source\n${rows.join("\n")}` : "No assets yet." };
    },
  });

  server.addHook("agent.open.before", async ({ request }) => {
    if (request.background) return undefined;
    return {
      ...request,
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), INSTRUCTIONS],
      tools: [...request.tools, saveArtifact, listArtifacts],
    };
  });

  const thumbnail = createThumbnails();
  server.handle(browseRpc, async input => browse(await store.list(), input));
  server.handle(detailRpc, async ({ id }) => (await store.list()).find(a => a.id === id) ?? null);
  server.handle(thumbnailRpc, async ({ id, n }) => thumbnail(await store.findVersion(id, n)));
  server.handle(mediaRpc, async ({ id, n, offset }) => mediaChunk(await store.findVersion(id, n), offset));

  server.handle(listArtifactsRpc, async () => ({ artifacts: await store.list() }));

  server.handle(previewArtifactRpc, async ({ id, n }) => {
    const version = await store.findVersion(id, n);
    const kind = kindOf(version.path);
    if (kind === "image" && version.size <= MAX_IMAGE_PREVIEW) {
      const ext = version.path.split(".").pop()!.toLowerCase();
      const mime = ext === "svg" ? "svg+xml" : ext === "jpg" ? "jpeg" : ext;
      return { dataUri: `data:image/${mime};base64,${(await readFile(version.path)).toString("base64")}` };
    }
    if ((kind === "markdown" || kind === "text") && version.size <= MAX_TEXT_PREVIEW) {
      return { text: await readFile(version.path, "utf8") };
    }
    return {};
  });

  server.handle(openArtifactRpc, async ({ id, n, reveal }) => {
    // Only paths from the index are opened; the client never sends a path.
    const { path } = await store.findVersion(id, n);
    const [command, args] =
      process.platform === "darwin"
        ? ["open", reveal ? ["-R", path] : [path]]
        : process.platform === "win32"
          ? ["explorer", [reveal ? `/select,${path}` : path]]
          : ["xdg-open", [reveal ? dirname(path) : path]];
    spawn(command, args, { detached: true, stdio: "ignore" }).on("error", console.error).unref();
    return {};
  });

  return () => {};
}
