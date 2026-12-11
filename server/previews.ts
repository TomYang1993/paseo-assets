/// <reference types="node" />
import { execFile } from "node:child_process";
import { open, readFile, rename, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { type ArtifactVersion, kindOf, MEDIA_CHUNK, MEDIA_LIMIT } from "../shared/artifacts.ts";

const exec = promisify(execFile);
async function readSlice(path: string, offset: number, length: number) {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

export async function mediaChunk(v: ArtifactVersion, offset: number) {
  if (!["video", "audio"].includes(kindOf(v.path)) || v.size > MEDIA_LIMIT || offset >= v.size)
    throw new Error("This media file cannot be played inline.");
  const bytes = await readSlice(v.path, offset, Math.min(MEDIA_CHUNK, v.size - offset));
  if (!bytes.length) throw new Error("The saved file ended unexpectedly.");
  const next = offset + bytes.length;
  return { bytes: bytes.toString("base64"), next, done: next === v.size };
}

async function makeThumbnail(v: ArtifactVersion) {
  const target = v.path + ".thumb.jpg";
  const uri = (bytes: Buffer) => ({ dataUri: "data:image/jpeg;base64," + bytes.toString("base64") });
  try { return uri(await readFile(target)); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const tmp = target + "." + randomUUID() + ".jpg";
  try {
    if (kindOf(v.path) === "image" && process.platform === "darwin") {
      await exec("/usr/bin/sips", ["-Z", "384", "-s", "format", "jpeg", v.path, "--out", tmp], { timeout: 15000 });
    } else {
      const formats = "mov,matroska,webm,avi,image2,png_pipe,jpeg_pipe,gif,bmp_pipe,webp_pipe";
      await exec("ffmpeg", ["-nostdin", "-loglevel", "error", "-protocol_whitelist", "file", "-format_whitelist", formats,
        "-i", v.path, "-an", "-frames:v", "1", "-vf", "scale=384:256:force_original_aspect_ratio=decrease",
        "-threads", "1", "-q:v", "4", tmp], { timeout: 20000 });
    }
    await rename(tmp, target);
    return uri(await readFile(target));
  } catch {
    return {};
  } finally { await rm(tmp, { force: true }); }
}

// Only two decoders run at once, even when multiple clients open the same grid.
export function createThumbnails() {
  const pending = new Map<string, Promise<{ dataUri?: string }>>();
  const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
  let lane = 0;
  return async (v: ArtifactVersion) => {
    const kind = kindOf(v.path);
    if (kind === "text" || kind === "markdown") return { text: (await readSlice(v.path, 0, 600)).toString("utf8") };
    if (kind !== "image" && kind !== "video") return {};
    const existing = pending.get(v.path);
    if (existing) return existing;
    const work = lanes[lane].then(() => makeThumbnail(v)).finally(() => pending.delete(v.path));
    lanes[lane] = work.catch(() => {});
    lane = 1 - lane;
    pending.set(v.path, work);
    return work;
  };
}
