
"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  AudioLines,
  Check,
  ChevronDown,
  Clapperboard,
  Clock3,
  Download,
  FileVideo,
  Gauge,
  HardDrive,
  LoaderCircle,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";

const API =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4100";

type MediaStream = {
  index: number;
  codec_type: string;
  codec_name?: string;
  width?: number;
  height?: number;
  fps?: number;
  channels?: number;
  sample_rate?: string;
  bit_rate?: string;
};

type Quality = {
  streamIndex?: number | null;
  formatId?: string | null;
  label: string;
  width: number;
  height: number;
  videoCodec: string;
  fps: number | null;
  audio: boolean;
  estimatedSize: number | null;
  formatNote?: string;
  ext?: string;
  protocol?: string;
};

type Analysis = {
  title: string;
  thumbnail?: string | null;
  duration: number | null;
  format: string;
  size: number | null;
  streams: MediaStream[];
  resolutions: Quality[];
  hasAudio: boolean;
  hasVideo: boolean;
  live: boolean;
  sourceType: string;
  extractor?: string;
  mediaId?: string | null;
};

type DownloadJobResponse = {
  jobId?: string;
  error?: string;
  message?: string;
};

type FileWriter = {
  write: (chunk: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};

type SaveFileHandle = {
  createWritable: () => Promise<FileWriter>;
};

type SaveFilePicker = (options: {
  suggestedName: string;
}) => Promise<SaveFileHandle>;

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: SaveFilePicker;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getErrorMessage(
  value: unknown,
  fallback: string
): string {
  if (isRecord(value)) {
    if (typeof value.error === "string" && value.error.trim()) {
      return value.error;
    }

    if (typeof value.message === "string" && value.message.trim()) {
      return value.message;
    }
  }

  return fallback;
}

function isAnalysis(value: unknown): value is Analysis {
  if (!isRecord(value)) return false;

  return (
    typeof value.title === "string" &&
    Array.isArray(value.resolutions) &&
    typeof value.hasAudio === "boolean" &&
    typeof value.hasVideo === "boolean" &&
    typeof value.sourceType === "string"
  );
}

const prettyBytes = (n?: number | null) =>
  !n
    ? "Not reported"
    : n > 1024 ** 3
      ? `${(n / 1024 ** 3).toFixed(2)} GB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;

const prettyTime = (n?: number | null) =>
  n == null
    ? "Live / unknown"
    : `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

export default function Home() {
  const [url, setUrl] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [selected, setSelected] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [light, setLight] = useState(false);
  const [controller, setController] = useState<AbortController | null>(null);

  const best = useMemo(
    () =>
      analysis?.resolutions.length
        ? analysis.resolutions.reduce((a, b) =>
            a.height >= b.height ? a : b
          )
        : null,
    [analysis]
  );

  async function analyze() {
    if (!url.trim()) return;

    setError("");
    setStatus("");
    setAnalysis(null);
    setBusy(true);
    setSelected(-1);

    try {
      const response = await fetch(`${API}/api/analyze`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ url: url.trim() }),
      });

      const data: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            data,
            "Could not analyze this media."
          )
        );
      }

      if (!isAnalysis(data)) {
        throw new Error("The analysis API returned an invalid response.");
      }

      setAnalysis(data);
      setSelected(data.resolutions.length - 1);
      setStatus("Media analysis complete.");
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Analysis failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function downloadMedia() {
    if (
      !analysis ||
      selected < 0 ||
      !analysis.resolutions[selected]
    ) {
      return;
    }

    const pickerWindow = window as WindowWithSavePicker;

    const safeTitle = (analysis.title || "ultrafast-media")
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .replace(/[. ]+$/g, "")
      .slice(0, 100) || "ultrafast-media";

    const quality = analysis.resolutions[selected];
    const qualitySuffix = quality.height
      ? `_${quality.height}p`
      : "";

    const suggestedName = `${safeTitle}${qualitySuffix}.mkv`;

    let saveHandlePromise: Promise<SaveFileHandle> | null = null;

    if (pickerWindow.showSaveFilePicker) {
      try {
        // Open the save picker synchronously from the user click.
        saveHandlePromise = pickerWindow.showSaveFilePicker({
          suggestedName,
        });
      } catch (pickerError: unknown) {
        console.warn(
          "Save picker could not be opened; using the browser download manager.",
          pickerError
        );
      }
    }

    const abort = new AbortController();

    setController(abort);
    setBusy(true);
    setError("");
    setProgress(0);
    setStatus("Preparing a direct media stream…");

    let writer: FileWriter | null = null;

    try {
      if (saveHandlePromise) {
        const handle = await saveHandlePromise;
        writer = await handle.createWritable();
      }

      const createResponse = await fetch(`${API}/api/download`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          url,
          streamIndex: quality.streamIndex ?? null,
          formatId:
            analysis.extractor === "youtube"
              ? quality.formatId ?? null
              : null,
        }),
        signal: abort.signal,
      });

      const createText = await createResponse.text();

      let created: unknown = {};

      try {
        created = createText
          ? (JSON.parse(createText) as unknown)
          : {};
      } catch {
        throw new Error(
          `Download API returned invalid JSON (HTTP ${createResponse.status}): ${
            createText.slice(0, 240) || "empty response"
          }`
        );
      }

      const jobId =
        isRecord(created) && typeof created.jobId === "string"
          ? created.jobId
          : null;

      if (!createResponse.ok || !jobId) {
        throw new Error(
          getErrorMessage(
            created,
            `Could not create the download job (HTTP ${createResponse.status}).`
          )
        );
      }

      const fileUrl =
        `${API}/api/download/${encodeURIComponent(jobId)}/file`;

      if (!writer) {
        // The browser's native download manager consumes the HTTP
        // response directly. No JavaScript Blob or full-file buffer
        // is created.
        const link = document.createElement("a");

        link.href = fileUrl;
        link.download = suggestedName;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setStatus(
          "Streaming directly to your browser's download manager. No server-side video file is created."
        );

        return;
      }

      // File System Access path: read the response incrementally
      // and write each received chunk directly to the chosen file.
      const response = await fetch(fileUrl, {
        method: "GET",
        cache: "no-store",
        signal: abort.signal,
      });

      if (!response.ok) {
        const detail: unknown = await response
          .json()
          .catch(() => null);

        throw new Error(
          getErrorMessage(
            detail,
            `Media stream failed (HTTP ${response.status}).`
          )
        );
      }

      if (!response.body) {
        throw new Error(
          "The browser did not provide a readable media stream."
        );
      }

      const reader = response.body.getReader();

      const estimatedBytes = Number(
        quality.estimatedSize || analysis.size || 0
      );

      let receivedBytes = 0;

      setStatus(
        "Receiving media stream directly from the backend…"
      );

      try {
        while (true) {
          if (abort.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }

          const { done, value } = await reader.read();

          if (done) break;
          if (!value || value.byteLength === 0) continue;

          await writer.write(value);
          receivedBytes += value.byteLength;

          if (estimatedBytes > 0) {
            setProgress(
              Math.min(
                99,
                Math.floor(
                  (receivedBytes / estimatedBytes) * 100
                )
              )
            );
          }

          setStatus(
            `Streaming directly to your device · ${prettyBytes(receivedBytes)} received`
          );
        }
      } finally {
        reader.releaseLock();
      }

      await writer.close();
      writer = null;

      setProgress(100);

      setStatus(
        `Download completed successfully · ${prettyBytes(receivedBytes)} saved directly to your device.`
      );
    } catch (e: unknown) {
      if (writer) {
        await writer.abort().catch(() => undefined);
      }

      if (e instanceof Error && e.name === "AbortError") {
        setStatus(
          "Download cancelled. The backend stream was stopped."
        );
      } else {
        setError(
          e instanceof Error ? e.message : "Download failed."
        );
      }
    } finally {
      setBusy(false);
      setController(null);
    }
  }

  const bg = light
    ? "bg-slate-50 text-slate-900"
    : "bg-ink text-white";

  const panel = light
    ? "bg-white border-slate-200"
    : "bg-panel border-line";

  return (
    <main className={`min-h-screen ${bg}`}>
      <header
        className={`border-b ${
          light ? "border-slate-200" : "border-line"
        }`}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <a
            href="#"
            className="flex items-center gap-3 font-bold tracking-tight"
          >
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-mint text-slate-950">
              <Clapperboard size={20} />
            </span>

            <span>
              ultrafast<span className="text-mint">.</span>
            </span>
          </a>

          <nav className="hidden items-center gap-7 text-sm opacity-70 md:flex">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#faq">FAQ</a>
          </nav>

          <button
            onClick={() => setLight(!light)}
            className={`rounded-xl border p-2 ${
              light ? "border-slate-300" : "border-line"
            }`}
            aria-label="Toggle theme"
          >
            {light ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>
      </header>

      <section className="relative overflow-hidden px-5 pb-16 pt-16 md:pb-24 md:pt-24">
        <div className="pointer-events-none absolute left-1/2 top-0 h-96 w-[46rem] -translate-x-1/2 rounded-full bg-emerald-400/10 blur-[120px]" />

        <div className="relative mx-auto max-w-4xl text-center">
          <div
            className={`mx-auto mb-6 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs ${
              light
                ? "border-slate-200 bg-white"
                : "border-line bg-white/[.03]"
            }`}
          >
            <Sparkles size={14} className="text-mint" />
            Original quality · No cloud library · Open source
          </div>

          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-6xl">
            Download your media.
            <br />
            <span className="text-mint">
              Your quality. Your device.
            </span>
          </h1>

          <p
            className={`mx-auto mt-6 max-w-2xl text-base leading-7 md:text-lg ${
              light ? "text-slate-600" : "text-slate-400"
            }`}
          >
            Analyze YouTube, direct media files and accessible
            HLS/DASH sources, then download available quality with
            audio combined — from HD to 8K when provided by the
            source.
          </p>

          <div
            className={`mx-auto mt-10 max-w-3xl rounded-2xl border p-3 shadow-glow ${panel}`}
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <div
                className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl px-4 ${
                  light ? "bg-slate-100" : "bg-black/20"
                }`}
              >
                <Play
                  size={18}
                  className="shrink-0 text-mint"
                />

                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !busy) {
                      void analyze();
                    }
                  }}
                  placeholder="Paste a YouTube, direct media, HLS or DASH URL…"
                  className="h-14 w-full min-w-0 bg-transparent text-sm outline-none placeholder:opacity-40"
                  aria-label="Media URL"
                />
              </div>

              <button
                disabled={busy || !url.trim()}
                onClick={() => void analyze()}
                className="flex h-14 items-center justify-center gap-2 rounded-xl bg-mint px-7 font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy && !analysis ? (
                  <LoaderCircle
                    className="animate-spin"
                    size={18}
                  />
                ) : (
                  <Activity size={18} />
                )}
                Analyze
              </button>
            </div>

            <p
              className={`px-2 pt-3 text-left text-xs ${
                light ? "text-slate-500" : "text-slate-500"
              }`}
            >
              YouTube via yt-dlp, plus direct media files and
              accessible HLS/DASH manifests. Only download content
              you are authorized to save.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mx-auto mt-5 max-w-3xl rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-left text-sm text-red-300"
            >
              <X className="mr-2 inline" size={16} />
              {error}
            </div>
          )}

          {status && !error && (
            <p className="mt-4 text-sm text-mint">{status}</p>
          )}
        </div>
      </section>

      {analysis && (
        <section className="mx-auto max-w-5xl px-5 pb-20">
          <div
            className={`overflow-hidden rounded-3xl border ${panel}`}
          >
            <div className="flex flex-col gap-5 border-b border-inherit p-6 md:flex-row md:items-center">
              <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-mint/10 text-mint">
                <FileVideo size={34} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-mint/10 px-2.5 py-1 text-mint">
                    {analysis.sourceType}
                  </span>

                  {analysis.live && (
                    <span className="rounded-full bg-red-500/10 px-2.5 py-1 text-red-400">
                      LIVE / UNKNOWN DURATION
                    </span>
                  )}
                </div>

                <h2 className="break-words text-xl font-semibold">
                  {analysis.title}
                </h2>

                <div className="mt-2 flex flex-wrap gap-4 text-xs opacity-60">
                  <span className="flex items-center gap-1">
                    <Clock3 size={13} />
                    {prettyTime(analysis.duration)}
                  </span>

                  <span className="flex items-center gap-1">
                    <HardDrive size={13} />
                    {prettyBytes(analysis.size)}
                  </span>

                  <span className="flex items-center gap-1">
                    <AudioLines size={13} />
                    {analysis.hasAudio
                      ? "Audio detected"
                      : "No audio detected"}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-7 p-6 md:grid-cols-[1fr_280px]">
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-semibold">
                    Available source quality
                  </h3>

                  <span className="text-xs opacity-50">
                    {analysis.resolutions.length} option(s)
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {analysis.resolutions.map((q, i) => (
                    <button
                      key={`${q.formatId || q.streamIndex || q.height}-${q.videoCodec}-${q.fps}-${i}`}
                      onClick={() => setSelected(i)}
                      className={`rounded-xl border p-4 text-left transition ${
                        selected === i
                          ? "border-mint bg-mint/10"
                          : light
                            ? "border-slate-200 hover:border-slate-400"
                            : "border-line hover:border-slate-500"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          {q.label}
                        </span>

                        {selected === i && (
                          <Check
                            size={17}
                            className="text-mint"
                          />
                        )}
                      </div>

                      <div className="mt-2 text-xs opacity-60">
                        {q.videoCodec} ·{" "}
                        {q.fps ? `${q.fps} fps` : "FPS n/a"}
                        {q.ext ? ` · ${q.ext.toUpperCase()}` : ""}
                      </div>

                      <div className="mt-1 text-xs opacity-60">
                        {q.audio
                          ? "Audio in selected format"
                          : analysis.hasAudio
                            ? "Separate audio will be merged"
                            : "No audio reported"}{" "}
                        · {prettyBytes(q.estimatedSize)}
                      </div>

                      {q.formatId && (
                        <div className="mt-1 text-[10px] opacity-40">
                          Format ID: {q.formatId}
                        </div>
                      )}
                    </button>
                  ))}
                </div>

                {!analysis.resolutions.length && (
                  <p className="rounded-xl bg-amber-500/10 p-4 text-sm text-amber-300">
                    No video stream was detected. Check that the
                    URL points to a supported media file or
                    manifest.
                  </p>
                )}
              </div>

              <aside
                className={`h-fit rounded-2xl p-5 ${
                  light ? "bg-slate-100" : "bg-black/20"
                }`}
              >
                <p className="text-xs uppercase tracking-wider opacity-50">
                  Selected quality
                </p>

                <p className="mt-2 text-3xl font-semibold">
                  {analysis.resolutions[selected]?.label || "—"}
                </p>

                <p className="mt-2 text-xs opacity-60">
                  {analysis.resolutions[selected]?.videoCodec ||
                    "No video"}{" "}
                  ·{" "}
                  {analysis.hasAudio
                    ? "Audio available"
                    : "Audio unavailable"}
                </p>

                <div className="my-5 h-px bg-current opacity-10" />

                <div className="space-y-3 text-xs">
                  <div className="flex justify-between">
                    <span className="opacity-60">Output</span>
                    <b>MKV stream</b>
                  </div>

                  <div className="flex justify-between">
                    <span className="opacity-60">Processing</span>
                    <b>Diskless stream copy</b>
                  </div>

                  <div className="flex justify-between">
                    <span className="opacity-60">Best available</span>
                    <b>{best?.label || "—"}</b>
                  </div>
                </div>

                <button
                  disabled={
                    busy ||
                    selected < 0 ||
                    !analysis.resolutions.length
                  }
                  onClick={() => void downloadMedia()}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-mint py-3.5 font-semibold text-slate-950 disabled:opacity-50"
                >
                  <Download size={17} />
                  {busy ? "Processing…" : "Download media"}
                </button>

                {busy && (
                  <button
                    onClick={() => controller?.abort()}
                    className="mt-3 w-full rounded-lg border border-red-400/30 py-2 text-xs text-red-300"
                  >
                    Cancel
                  </button>
                )}

                {busy && (
                  <div className="mt-4">
                    <div className="mb-2 flex justify-between text-xs opacity-60">
                      <span>Transfer</span>
                      <span>{progress}%</span>
                    </div>

                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-500/20">
                      <div
                        className="h-full bg-mint transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                )}

                <p className="mt-4 text-[11px] leading-5 opacity-50">
                  FFmpeg streams the final media directly to your
                  device. The backend does not create a completed
                  video file or temporary media copy. Interrupted
                  streams must be restarted.
                </p>
              </aside>
            </div>
          </div>
        </section>
      )}

      <section
        id="features"
        className="mx-auto max-w-6xl px-5 py-16"
      >
        <div className="mx-auto max-w-xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-mint">
            Built for quality
          </p>

          <h2 className="mt-3 text-3xl font-semibold">
            Fast by design. Honest by default.
          </h2>

          <p className="mt-4 text-sm leading-6 opacity-60">
            No artificial upscaling, no paid API dependency, and
            no permanent media library.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {[
            {
              icon: <Gauge />,
              title: "Stream copy first",
              body: "Avoid expensive re-encoding. Compatible YouTube, direct-file and manifest streams are muxed without changing the original quality.",
            },
            {
              icon: <ShieldCheck />,
              title: "Diskless processing",
              body: "The backend does not create a completed video file or temporary media copy. Only small job metadata is kept in memory.",
            },
            {
              icon: <AudioLines />,
              title: "Audio included",
              body: "Separate YouTube video/audio formats and accessible manifest tracks are muxed into one playable output where supported.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className={`rounded-2xl border p-6 ${panel}`}
            >
              <div className="mb-4 text-mint">
                {item.icon}
              </div>

              <h3 className="font-semibold">{item.title}</h3>

              <p className="mt-2 text-sm leading-6 opacity-60">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section
        id="how"
        className={`border-y ${
          light
            ? "border-slate-200 bg-slate-100"
            : "border-line bg-white/[.02]"
        }`}
      >
        <div className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-center text-3xl font-semibold">
            How it works
          </h2>

          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {[
              [
                "01",
                "Paste a URL",
                "Provide a direct media file or an authorized HLS/DASH manifest.",
              ],
              [
                "02",
                "Inspect the source",
                "FFprobe reads real stream metadata and available video dimensions.",
              ],
              [
                "03",
                "Download one file",
                "FFmpeg copies compatible audio/video streams into a suitable container.",
              ],
            ].map((step) => (
              <div key={step[0]}>
                <span className="text-sm font-semibold text-mint">
                  {step[0]}
                </span>

                <h3 className="mt-3 text-lg font-semibold">
                  {step[1]}
                </h3>

                <p className="mt-2 text-sm leading-6 opacity-60">
                  {step[2]}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="faq"
        className="mx-auto max-w-3xl px-5 py-16"
      >
        <h2 className="text-center text-3xl font-semibold">
          Frequently asked questions
        </h2>

        <div className="mt-8 space-y-3">
          {[
            [
              "Can I download from any video platform?",
              "It supports YouTube URLs through yt-dlp, plus direct media files and accessible HLS/DASH manifests. Other platforms are not guaranteed. It never bypasses DRM, authentication barriers or platform restrictions.",
            ],
            [
              "Does it support 8K?",
              "It can preserve 8K when the source exposes an 8K stream and your server, network, browser, and storage can handle it. No upscaling is performed.",
            ],
            [
              "Are video files stored on the backend?",
              "No. FFmpeg writes the final media to the HTTP response stream. The backend keeps only small in-memory job metadata and does not create a temporary or completed video file.",
            ],
            [
              "Can I record a livestream?",
              "The backend can stream accessible live HLS/DASH inputs, but recording duration, playlist behavior, encryption, and source permissions vary. Cancelling or disconnecting the browser stops the FFmpeg stream.",
            ],
          ].map(([question, answer]) => (
            <details
              key={question}
              className={`rounded-xl border p-4 ${panel}`}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium">
                {question}
                <ChevronDown size={16} />
              </summary>

              <p className="mt-3 text-sm leading-6 opacity-60">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </section>

      <footer
        className={`border-t ${
          light ? "border-slate-200" : "border-line"
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-8 text-xs opacity-50 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 UltraFast. Open-source media tooling.</span>
          <span>
            Use only content you own or are authorized to download.
          </span>
        </div>
      </footer>
    </main>
  );
}
