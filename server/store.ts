/// <reference types="node" />
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import type { Artifact, ArtifactVersion } from "../shared/artifacts";

export function defaultRoot(): string {
  return join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "plugin-data", "assets");
}

export interface SaveInput {
  /** Absolute path of the file to snapshot. */
  path: string;
  title: string;
  group: string;
  note: string;
  artifactId?: string;
  agent: { id: string; title: string | null; cwd: string; workspaceId: string | null };
}

export interface SaveResult {
  artifact: Artifact;
  version: ArtifactVersion;
  /** false when the file matched the latest version byte for byte. */
  created: boolean;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

export function createStore(root: string) {
  const indexPath = join(root, "index.json");
  // One daemon subprocess owns the index; chaining saves keeps concurrent agents from losing writes.
  let queue: Promise<unknown> = Promise.resolve();

  let cached: { stamp: number; inode: number; artifacts: Artifact[] } | undefined;
  async function list(): Promise<Artifact[]> {
    try {
      const info = await stat(indexPath);
      if (cached && cached.stamp === info.mtimeMs && cached.inode === info.ino) return cached.artifacts;
      const artifacts: Artifact[] = JSON.parse(await readFile(indexPath, "utf8")).artifacts;
      cached = { stamp: info.mtimeMs, inode: info.ino, artifacts };
      return artifacts;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async function writeIndex(artifacts: Artifact[]) {
    const tmp = `${indexPath}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ artifacts }, null, 1));
    await rename(tmp, indexPath);
  }

  async function saveNow(input: SaveInput): Promise<SaveResult> {
    const info = await stat(input.path);
    if (!info.isFile()) throw new Error(`${input.path} is not a file`);
    const artifacts = [...await list()];
    const now = new Date().toISOString();

    let artifact = input.artifactId
      ? artifacts.find((a) => a.id === input.artifactId)
      : artifacts.find(
          (a) => a.cwd === input.agent.cwd && (!a.workspaceId || !input.agent.workspaceId || a.workspaceId === input.agent.workspaceId) && sameName(a.group, input.group) && sameName(a.title, input.title),
        );
    if (input.artifactId && !artifact) throw new Error(`No asset with id ${input.artifactId}`);

    const hash = await sha256(input.path);
    const latest = artifact?.versions.at(-1);
    if (artifact && latest?.sha256 === hash) return { artifact, version: latest, created: false };

    if (artifact) {
      const i = artifacts.indexOf(artifact);
      artifact = { ...artifact, versions: [...artifact.versions] };
      artifacts[i] = artifact;
    } else {
      artifact = {
        id: randomUUID(),
        title: input.title.trim(),
        group: input.group.trim(),
        cwd: input.agent.cwd,
        workspaceId: input.agent.workspaceId,
        createdAt: now,
        updatedAt: now,
        versions: [],
      };
      artifacts.push(artifact);
    }

    const n = (latest?.n ?? 0) + 1;
    const dir = join(root, "files", artifact.id);
    const stored = join(dir, `v${n}${extname(input.path)}`);
    await mkdir(dir, { recursive: true });
    await copyFile(input.path, stored);

    const version: ArtifactVersion = {
      n,
      path: stored,
      sourcePath: input.path,
      sha256: hash,
      size: info.size,
      note: input.note,
      createdAt: now,
      agentId: input.agent.id,
      agentTitle: input.agent.title,
    };
    artifact.versions.push(version);
    artifact.updatedAt = now;
    artifact.workspaceId ??= input.agent.workspaceId;
    await writeIndex(artifacts);
    return { artifact, version, created: true };
  }

  function save(input: SaveInput): Promise<SaveResult> {
    const run = queue.then(() => saveNow(input));
    queue = run.catch(() => {});
    return run;
  }

  async function findVersion(id: string, n: number): Promise<ArtifactVersion> {
    const version = (await list()).find((a) => a.id === id)?.versions.find((v) => v.n === n);
    if (!version) throw new Error(`Unknown artifact version ${id} v${n}`);
    return version;
  }

  return { root, list, save, findVersion };
}
