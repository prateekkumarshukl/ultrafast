import { spawn } from "node:child_process";
import { config } from "./config.js";
import { assertPublicHost, parseMediaUrl } from "./security.js";

export type ProbeStream = { index: number; codec_type: string; codec_name?: string; width?: number; height?: number; r_frame_rate?: string; avg_frame_rate?: string; channels?: number; sample_rate?: string; bit_rate?: string };
export type Probe = { streams: ProbeStream[]; format?: { format_name?: string; duration?: string; size?: string; bit_rate?: string; tags?: Record<string, string> } };
function run(command: string, args: string[], timeoutMs: number, signal?: AbortSignal): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "", stderr = ""; const max = 8 * 1024 * 1024;
    child.stdout.on("data", d => { if (stdout.length < max) stdout += d.toString(); });
    child.stderr.on("data", d => { if (stderr.length < max) stderr += d.toString(); });
    const abort = () => child.kill("SIGTERM");
    if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Media processing timed out.")); }, timeoutMs);
    child.on("error", e => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(e); });
    child.on("close", code => { clearTimeout(timer); signal?.removeEventListener("abort", abort); if (signal?.aborted) reject(new Error("Media processing was cancelled.")); else if (code === 0) resolve({ stdout, stderr }); else reject(new Error(stderr.slice(-1200) || `Media tool exited with code ${code}.`)); });
  });
}
export async function probeLocalFile(filePath: string): Promise<Probe> {
  const { stdout } = await run(config.ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", filePath], 30000);
  const parsed = JSON.parse(stdout) as Probe;
  if (!Array.isArray(parsed.streams)) throw new Error("The output file did not contain recognizable media streams.");
  return parsed;
}
export async function remuxLocalFile(input: string, output: string, timeoutMs: number, signal?: AbortSignal): Promise<void> {
  await run(config.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-map", "0", "-c", "copy", "-movflags", "+faststart", "-f", "mp4", output], timeoutMs, signal);
}
export async function probeMedia(rawUrl: string): Promise<Probe> {
  const url = parseMediaUrl(rawUrl); await assertPublicHost(url);
  const { stdout } = await run(config.ffprobe, ["-v", "error", "-rw_timeout", "15000000", "-protocol_whitelist", "http,https,tcp,tls,crypto", "-show_streams", "-show_format", "-of", "json", url.toString()], 30000);
  const parsed = JSON.parse(stdout) as Probe;
  if (!Array.isArray(parsed.streams)) throw new Error("The URL did not return recognizable media streams.");
  return parsed;
}
export function fpsOf(stream: ProbeStream): number | null {
  const raw = stream.avg_frame_rate && stream.avg_frame_rate !== "0/0" ? stream.avg_frame_rate : stream.r_frame_rate;
  if (!raw) return null; const [a,b] = raw.split("/").map(Number); return b ? Math.round(a / b * 100) / 100 : null;
}
export async function runFfmpeg(inputUrl: string, output: string, videoStreamIndex: number | null, muxer: "mp4" | "matroska", timeoutMs: number, signal?: AbortSignal): Promise<void> {
  const url = parseMediaUrl(inputUrl); await assertPublicHost(url);
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-rw_timeout", "15000000", "-protocol_whitelist", "http,https,tcp,tls,crypto", "-i", url.toString()];
  // Map only the selected native video stream and include available audio tracks.
  if (videoStreamIndex !== null) args.push("-map", `0:${videoStreamIndex}`);
  else args.push("-map", "0:v?");
  args.push("-map", "0:a?", "-c", "copy", "-max_muxing_queue_size", "4096");
  if (muxer === "mp4") args.push("-movflags", "+faststart");
  args.push("-f", muxer, output);
  // No shell is used; every argument is passed directly to FFmpeg.
  await run(config.ffmpeg, args, timeoutMs, signal);
}
