import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { config } from "./config.js";
import { probeLocalFile } from "./media.js";

export type YtDlpFormat = {
  format_id: string; ext?: string; format?: string; format_note?: string;
  width?: number; height?: number; fps?: number; vcodec?: string; acodec?: string;
  filesize?: number; filesize_approx?: number; tbr?: number; protocol?: string; dynamic_range?: string;
};
export type YtDlpInfo = {
  id?: string; title?: string; webpage_url?: string; duration?: number; is_live?: boolean;
  was_live?: boolean; live_status?: string; thumbnail?: string; ext?: string; filesize?: number;
  formats?: YtDlpFormat[];
};
type RunResult = { stdout: string; stderr: string; code: number | null; timedOut: boolean };

function runYtDlp(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ytdlp, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "", stderr = "", timedOut = false;
    const stdoutLimit = 32 * 1024 * 1024;
    child.stdout.on("data", chunk => {
      if (stdout.length < stdoutLimit) stdout += chunk.toString();
      else child.kill("SIGKILL");
    });
    child.stderr.on("data", chunk => { if (stderr.length < 4 * 1024 * 1024) stderr += chunk.toString(); });
    const abort = () => child.kill("SIGTERM");
    if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.on("error", error => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      reject(new Error(`Could not start yt-dlp (${config.ytdlp}): ${error.message}. Install yt-dlp and configure YTDLP_PATH.`));
    });
    child.on("close", code => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(new Error("The yt-dlp operation was cancelled."));
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}

function requireSuccessfulRun(result: RunResult): string {
  if (result.code !== 0 || result.timedOut) {
    const reason = result.timedOut ? "yt-dlp reached the configured time limit." : `yt-dlp exited with code ${result.code}.`;
    throw new Error(`${reason}${result.stderr.trim() ? `\n${result.stderr.trim().slice(-6000)}` : ""}`);
  }
  return result.stdout;
}

export function isYoutubeUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com") ||
    host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
}
export function assertYoutubeUrl(raw: string): void {
  if (!isYoutubeUrl(raw)) throw new Error("yt-dlp extraction is enabled only for YouTube URLs. Use a direct media or HLS/DASH URL for other sources.");
  const url = new URL(raw);
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are not allowed.");
}
const baseArgs = ["--ignore-config", "--no-playlist", "--no-warnings", "--no-remote-components", "--js-runtimes", "node"];

export async function getYoutubeInfo(rawUrl: string, timeoutMs = 90000): Promise<YtDlpInfo> {
  assertYoutubeUrl(rawUrl);
  const result = await runYtDlp([...baseArgs, "--dump-single-json", "--skip-download", "--", rawUrl], timeoutMs);
  const stdout = requireSuccessfulRun(result);
  let info: YtDlpInfo;
  try { info = JSON.parse(stdout) as YtDlpInfo; }
  catch { throw new Error("yt-dlp returned invalid metadata. Update yt-dlp and verify YouTube JavaScript runtime setup."); }
  if (!Array.isArray(info.formats)) throw new Error("yt-dlp did not return available media formats.");
  return info;
}

export function listYoutubeVideoFormats(info: YtDlpInfo) {
  const seen = new Set<string>();
  return (info.formats || []).filter(f => f.format_id && f.vcodec && f.vcodec !== "none" && Number(f.height) > 0)
    .map(f => ({
      formatId: String(f.format_id),
      label: `${f.height! >= 4320 ? "4320p · 8K" : f.height! >= 2160 ? "2160p · 4K" : f.height! >= 1440 ? "1440p · 2K" : f.height! >= 1080 ? "1080p · Full HD" : `${f.height}p`}${f.fps ? ` · ${f.fps}fps` : ""}`,
      width: Number(f.width) || 0, height: Number(f.height), videoCodec: f.vcodec || "unknown",
      fps: Number(f.fps) || null, audio: Boolean(f.acodec && f.acodec !== "none"),
      estimatedSize: Number(f.filesize || f.filesize_approx) || null, formatNote: f.format_note || "",
      ext: f.ext || "", protocol: f.protocol || ""
    }))
    .filter(f => {
      const key = `${f.formatId}:${f.height}:${f.videoCodec}:${f.fps}`;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    })
    .sort((a, b) => a.height - b.height || (a.fps || 0) - (b.fps || 0));
}

async function findJobOutput(jobId: string, stdout: string, requireAudio: boolean): Promise<string | null> {
  const root = path.resolve(config.tempDir);
  const prefix = `${jobId}.`;
  const validExt = new Set([".mp4", ".mkv", ".webm", ".mov", ".m4v", ".ts", ".flv", ".avi"]);
  const reported = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean).reverse();
  const candidates: string[] = [];
  for (const value of reported) {
    const resolved = path.resolve(value);
    if (resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith(prefix)) candidates.push(resolved);
  }
  try {
    const discovered = await fs.promises.readdir(root, { withFileTypes: true });
    for (const entry of discovered) {
      if (!entry.isFile() || !entry.name.startsWith(prefix)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (validExt.has(ext) && !entry.name.endsWith(".part")) candidates.push(path.join(root, entry.name));
    }
  } catch { return null; }
  const unique = [...new Set(candidates)];
  const withStats: Array<{ file: string; mtime: number; size: number }> = [];
  for (const file of unique) {
    try {
      const stat = await fs.promises.stat(file);
      if (stat.isFile() && stat.size > 0) withStats.push({ file, mtime: stat.mtimeMs, size: stat.size });
    } catch {}
  }
  withStats.sort((a, b) => b.mtime - a.mtime || b.size - a.size);
  for (const item of withStats) {
    try {
      const probe = await probeLocalFile(item.file);
      const hasVideo = probe.streams.some(stream => stream.codec_type === "video");
      const hasAudio = probe.streams.some(stream => stream.codec_type === "audio");
      if (hasVideo && (!requireAudio || hasAudio)) return item.file;
    } catch { /* Ignore unfinished or invalid intermediate files. */ }
  }
  return null;
}

export async function downloadYoutube(
  rawUrl: string, formatId: string, jobId: string, signal: AbortSignal, existingInfo?: YtDlpInfo
): Promise<string> {
  assertYoutubeUrl(rawUrl);
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(formatId)) throw new Error("Invalid YouTube format selection.");
  const info = existingInfo || await getYoutubeInfo(rawUrl);
  const selected = (info.formats || []).find(f => f.format_id === formatId && f.vcodec && f.vcodec !== "none");
  if (!selected) throw new Error("The selected YouTube format is no longer available. Analyze the URL again.");
  const audioAvailable = (info.formats || []).some(f => f.acodec && f.acodec !== "none");
  const selector = selected.acodec && selected.acodec !== "none"
    ? formatId : audioAvailable ? `${formatId}+bestaudio/${formatId}` : formatId;
  const outputTemplate = path.join(config.tempDir, `${jobId}.%(ext)s`);
  const ffmpegArgs = path.isAbsolute(config.ffmpeg) || config.ffmpeg.includes(path.sep) ? ["--ffmpeg-location", config.ffmpeg] : [];
  const args = [
    ...baseArgs, ...ffmpegArgs,
    "--format", selector,
    // Select MKV as the merge container. Unlike --remux-video, this does not
    // force a second FFmpeg remux when yt-dlp has already produced a usable file.
    "--merge-output-format", "mkv",
    "--max-filesize", `${Math.max(1, Math.floor(config.maxFileSize / (1024 ** 3)))}G`,
    "--output", outputTemplate,
    "--no-progress", "--no-simulate", "--newline",
    "--print", "after_move:filepath",
    "--no-continue", "--", rawUrl
  ];
  const result = await runYtDlp(args, config.maxJobSeconds * 1000, signal);
  if (signal.aborted) throw new Error("The yt-dlp operation was cancelled.");
  const output = await findJobOutput(jobId, result.stdout, audioAvailable);
  if (output) {
    if (result.code !== 0 || result.timedOut) {
      // Keep a complete, probeable recording if the stream ended or yt-dlp
      // returned an error after flushing a valid media file.
      return output;
    }
    return output;
  }
  const reason = result.timedOut ? "yt-dlp reached the configured time limit." :
    result.code !== 0 ? `yt-dlp exited with code ${result.code}.` : "yt-dlp completed without a discoverable output file.";
  throw new Error(`${reason}${result.stderr.trim() ? `\n${result.stderr.trim().slice(-6000)}` : ""}`);
}

export function safeYtDlpError(error: unknown): string {
  const raw = error instanceof Error ? error.message : "yt-dlp operation failed.";
  return raw.replace(/https?:\/\/\S+/g, "[source URL]").slice(0, 6500);
}
