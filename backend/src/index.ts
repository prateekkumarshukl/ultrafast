import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { fpsOf, probeMedia, probeLocalFile, runFfmpeg, remuxLocalFile } from "./media.js";
import { safeFilename } from "./security.js";
import { assertYoutubeUrl, downloadYoutube, getYoutubeInfo, listYoutubeVideoFormats, safeYtDlpError } from "./ytdlp.js";
import { z } from "zod";

const app = express();
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: config.frontendOrigin, methods: ["GET", "POST"], allowedHeaders: ["Content-Type"] }));
app.use(express.json({ limit: "16kb" }));
app.use(rateLimit({ windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60000), limit: Number(process.env.RATE_LIMIT_MAX || 12), standardHeaders: "draft-7", legacyHeaders: false }));
fs.mkdirSync(config.tempDir, { recursive: true, mode: 0o700 });
let activeJobs = 0;

const urlSchema = z.object({ url: z.string().min(8).max(4096) });
const mp4VideoCodecs = new Set(["h264", "hevc", "av1", "mpeg4"]);
const mp4AudioCodecs = new Set(["aac", "mp3", "ac3", "eac3", "alac"]);
const canUseMp4 = (streams: Array<{ codec_type: string; codec_name?: string }>) => {
  const video = streams.filter(s => s.codec_type === "video");
  const audio = streams.filter(s => s.codec_type === "audio");
  return video.length > 0 && video.every(s => mp4VideoCodecs.has(s.codec_name || "")) && audio.every(s => mp4AudioCodecs.has(s.codec_name || ""));
};
const formatExt = (format?: string) => format?.split(",")[0]?.toLowerCase().includes("mp4") ? "mp4" : "mkv";
const label = (h: number) => h >= 4320 ? "4320p · 8K" : h >= 2160 ? "2160p · 4K" : h >= 1440 ? "1440p · 2K" : h >= 1080 ? "1080p · Full HD" : `${h}p`;
function cleanupJob(id: string) {
  for (const name of fs.readdirSync(config.tempDir)) {
    if (path.basename(name).startsWith(id)) {
      try { fs.rmSync(path.join(config.tempDir, name), { force: true, recursive: true }); } catch {}
    }
  }
}
async function verifyOutput(file: string, requireAudio: boolean) {
  const probe = await probeLocalFile(file);
  const hasVideo = probe.streams.some(s => s.codec_type === "video");
  const hasAudio = probe.streams.some(s => s.codec_type === "audio");
  if (!hasVideo) throw new Error("The processed file does not contain a video stream.");
  if (requireAudio && !hasAudio) throw new Error("The source provides audio, but the final output is missing its audio stream.");
  return probe;
}

app.get("/health", (_req, res) => res.json({ ok: true, activeJobs, maxConcurrentJobs: config.maxConcurrentJobs }));

app.post("/api/analyze", async (req, res) => {
  const parsed = urlSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "A valid media URL is required." }); return; }
  try {
    const rawUrl = parsed.data.url;
    if (rawUrl.length > 4096) { res.status(400).json({ error: "URL is too long." }); return; }
    if (isYoutubeRequest(rawUrl)) {
      assertYoutubeUrl(rawUrl);
      const info = await getYoutubeInfo(rawUrl);
      const resolutions = listYoutubeVideoFormats(info);
      const audioAvailable = (info.formats || []).some(f => f.acodec && f.acodec !== "none");
      res.json({
        title: info.title || "YouTube media",
        thumbnail: info.thumbnail || null,
        duration: Number(info.duration) > 0 ? Number(info.duration) : null,
        format: info.ext || "auto",
        size: Number(info.filesize) || null,
        streams: [],
        resolutions: resolutions.map(f => ({ ...f, streamIndex: null, audio: f.audio || audioAvailable })),
        hasAudio: audioAvailable,
        hasVideo: resolutions.length > 0,
        live: Boolean(info.is_live || info.live_status === "is_live"),
        sourceType: "YouTube · yt-dlp",
        extractor: "youtube",
        mediaId: info.id || null
      });
      return;
    }
    const probe = await probeMedia(rawUrl);
    const videos = probe.streams.filter(s => s.codec_type === "video" && s.height && s.width);
    const audios = probe.streams.filter(s => s.codec_type === "audio");
    const resolutions = videos.sort((a,b) => (a.height || 0) - (b.height || 0)).map(v => ({
      streamIndex: v.index, formatId: null, label: label(v.height!), width: v.width!, height: v.height!,
      videoCodec: v.codec_name || "unknown", fps: fpsOf(v), audio: audios.length > 0, estimatedSize: null
    }));
    const duration = Number(probe.format?.duration);
    const tags = probe.format?.tags || {};
    res.json({
      title: tags.title || tags.TITLE || "Authorized media source",
      thumbnail: null,
      duration: Number.isFinite(duration) && duration > 0 ? duration : null,
      format: formatExt(probe.format?.format_name),
      size: Number(probe.format?.size) || null,
      streams: probe.streams.map(s => ({ index:s.index, codec_type:s.codec_type, codec_name:s.codec_name, width:s.width, height:s.height, fps:fpsOf(s), channels:s.channels, sample_rate:s.sample_rate, bit_rate:s.bit_rate })),
      resolutions, hasAudio: audios.length > 0, hasVideo: videos.length > 0,
      live: !Number.isFinite(duration) || duration <= 0,
      sourceType: "Direct media / HLS / DASH",
      extractor: "ffmpeg"
    });
    return;
  } catch (e) {
    res.status(422).json({ error: safeYtDlpError(e) });
    return;
  }
});

const downloadSchema = urlSchema.extend({
  streamIndex: z.number().int().nonnegative().nullable().optional(),
  formatId: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/).nullable().optional()
});
app.post("/api/download", async (req, res) => {
  const parsed = downloadSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid download request." }); return; }
  if (activeJobs >= config.maxConcurrentJobs) { res.status(429).json({ error: "The server is busy. Try again shortly." }); return; }

  activeJobs++;
  const id = randomUUID();
  const abortController = new AbortController();
  let output = path.join(config.tempDir, `${id}.mkv`);
  let outputExt: "mp4" | "mkv" = "mkv";
  let title = "ultrafast_media";
  let qualitySuffix = "";
  let completed = false;
  const onClose = () => {
    if (!res.writableEnded) abortController.abort();
    if (!completed) cleanupJob(id);
  };
  res.on("close", onClose);

  try {
    const rawUrl = parsed.data.url;
    let requireAudio = false;
    if (isYoutubeRequest(rawUrl)) {
      assertYoutubeUrl(rawUrl);
      if (!parsed.data.formatId) throw new Error("Select an available YouTube quality before downloading.");
      const info = await getYoutubeInfo(rawUrl);
      title = info.title || title;
      const selectedFormat = (info.formats || []).find(f => f.format_id === parsed.data.formatId);
      if (selectedFormat?.height) qualitySuffix = `${selectedFormat.height}p`;
      requireAudio = (info.formats || []).some(f => f.acodec && f.acodec !== "none");
      output = await downloadYoutube(rawUrl, parsed.data.formatId, id, abortController.signal, info);
      const initialProbe = await probeLocalFile(output);
      if (!initialProbe.streams.some(s => s.codec_type === "video")) throw new Error("yt-dlp output does not contain a video stream.");
      const extension = path.extname(output).toLowerCase();
      const sourceStat = await fs.promises.stat(output);
      // A second full-size remux doubles temporary disk usage. Keep large
      // recordings in their already-valid MKV container instead.
      const mp4RemuxThreshold = 2 * 1024 ** 3;
      if (extension !== ".mp4" && sourceStat.size <= mp4RemuxThreshold && canUseMp4(initialProbe.streams)) {
        const mp4Output = path.join(config.tempDir, `${id}-compatible.mp4`);
        try {
          await remuxLocalFile(output, mp4Output, config.maxJobSeconds * 1000, abortController.signal);
          await verifyOutput(mp4Output, requireAudio);
          fs.rmSync(output, { force: true });
          output = mp4Output;
        } catch {
          fs.rmSync(mp4Output, { force: true });
        }
      }
    } else {
      const inputProbe = await probeMedia(rawUrl);
      const videoStreams = inputProbe.streams.filter(s => s.codec_type === "video");
      const requestedIndex = parsed.data.streamIndex ?? null;
      if (requestedIndex !== null && !videoStreams.some(s => s.index === requestedIndex)) throw new Error("The selected video stream is no longer available.");
      const chosenStreams = inputProbe.streams.filter(s => requestedIndex === null || s.codec_type !== "video" || s.index === requestedIndex);
      const selectedVideo = videoStreams.find(s => requestedIndex === null || s.index === requestedIndex);
      if (selectedVideo?.height) qualitySuffix = `${selectedVideo.height}p`;
      requireAudio = inputProbe.streams.some(s => s.codec_type === "audio");
      const muxer = canUseMp4(chosenStreams) ? "mp4" : "matroska";
      outputExt = muxer === "mp4" ? "mp4" : "mkv";
      output = path.join(config.tempDir, `${id}.${outputExt}`);
      await runFfmpeg(rawUrl, output, requestedIndex, muxer, config.maxJobSeconds * 1000, abortController.signal);
    }

    const finalProbe = await verifyOutput(output, requireAudio);
    const ext = path.extname(output).toLowerCase();
    outputExt = ext === ".mp4" ? "mp4" : "mkv";
    const stat = await fs.promises.stat(output);
    if (!stat.size || stat.size > config.maxFileSize) throw new Error("Output is empty or exceeds the configured maximum file size.");
    const filename = safeFilename(qualitySuffix ? `${title}_${qualitySuffix}` : title, outputExt);
    completed = true;
    res.setHeader("Content-Type", outputExt === "mp4" ? "video/mp4" : "video/x-matroska");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Media-Has-Audio", String(finalProbe.streams.some(s => s.codec_type === "audio")));
    const stream = fs.createReadStream(output);
    stream.on("error", () => { if (!res.headersSent) res.status(500); res.destroy(); });
    stream.on("close", () => cleanupJob(id));
    stream.pipe(res);
  } catch (e) {
    cleanupJob(id);
    if (!res.headersSent && !res.destroyed) res.status(422).json({ error: safeYtDlpError(e) });
  } finally {
    activeJobs--;
  }
});

function isYoutubeRequest(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    return host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com") ||
      host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
  } catch { return false; }
}

const server = app.listen(config.port, config.host, () => console.log(`Media API listening on ${config.host}:${config.port}`));
const cleanupOld = () => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const name of fs.readdirSync(config.tempDir)) {
    const file = path.join(config.tempDir, name);
    try { if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { recursive: true, force: true }); } catch {}
  }
};
const janitor = setInterval(cleanupOld, 5 * 60 * 1000); janitor.unref();
process.on("SIGTERM", () => { clearInterval(janitor); server.close(() => process.exit(0)); });
