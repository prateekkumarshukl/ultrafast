# UltraFast 8K Video & Livestream Downloader

UltraFast is a self-hosted downloader for YouTube URLs via yt-dlp, authorized direct media files, and accessible HLS/DASH manifests. It uses Next.js, Express, yt-dlp, FFmpeg and FFprobe.

> **Authorized use only.** Download only media you own or are explicitly permitted to save. This project does not bypass DRM, authentication barriers, paywalls, or platform access controls.

## One-time install and run (Windows 10/11)

**No global installs or manual PATH configuration are required.** The included installer downloads and stores the required runtimes and media tools inside this project folder:

- Node.js 22 runtime and npm
- FFmpeg and FFprobe
- A private Python 3.12 environment
- yt-dlp plus its recommended dependencies, including yt-dlp-ejs
- All frontend and backend npm packages

### Start here

1. Extract the ZIP to a normal writable folder (for example `D:\\Apps\\UltraFast`).
2. Double-click **`INSTALL.bat`** and wait for it to finish. An internet connection is required for the first install.
3. Double-click **`START.bat`**.
4. Open **http://localhost:3000**.

Keep the START window open while using the website. Press `Ctrl+C` in that window to stop the app.

All downloaded tools are kept in `.tools/` inside the project. The installer writes the correct absolute executable paths into the project's `.env` file. It is safe to run `INSTALL.bat` again to repair/update the local setup. You do not need to install Node, Python, FFmpeg, or yt-dlp globally, and you do not need to edit environment variables or add anything to Windows PATH.

### What the installer downloads

| Component | Project-local location |
|---|---|
| Node.js + npm | `.tools/node/` |
| FFmpeg + FFprobe | `.tools/ffmpeg/` |
| uv + managed Python | `.tools/uv/`, `.tools/python/` |
| Python virtual environment + yt-dlp | `.tools/python-venv/` |
| npm packages | `node_modules/` and workspace package folders |
| Generated configuration | `.env` |

The first install can take several minutes and uses several hundred MB of disk space. The installer is designed for Windows x64. For Linux/macOS, use the Docker instructions below or install the platform's Node.js 22+, FFmpeg/FFprobe, Python 3.11+, and `yt-dlp[default]` before starting the npm workspaces.

## Features

- Responsive Next.js interface with dark/light theme.
- YouTube metadata and available video formats via yt-dlp.
- Lists formats actually returned by the source, including format ID, resolution, FPS, codec, container and estimated size when reported.
- Combines separate video-only and audio-only formats where audio is available.
- Direct media files and accessible HLS/DASH manifests remain supported through FFprobe/FFmpeg.
- Stream-copy processing; no intentional re-encoding or artificial upscaling.
- MP4 output when compatible for smaller files; otherwise MKV. Large files remain in their valid source/merge container to avoid a second full-size remux.
- Temporary local output files, job timeout, concurrency limit, rate limiting and cleanup.
- URL validation, YouTube hostname allowlist, safe filenames and no shell interpolation.
- Browser download opens the File System Access save picker directly from the Download button click (before network work begins), then streams to disk where supported; browsers without the API use a Blob-download fallback.

## Technology

- Frontend: Next.js 15, React 19, TypeScript, Tailwind CSS.
- Backend: Express, TypeScript, Zod, Helmet, express-rate-limit.
- YouTube extraction: yt-dlp + yt-dlp-ejs.
- Media processing: FFmpeg and FFprobe.
- Tests: Vitest.

## Development commands

After `INSTALL.bat` completes, the project-local npm can be used from a terminal:

```powershell
# Start frontend + backend
.\.tools\node\npm.cmd run dev

# Checks
.\.tools\node\npm.cmd run typecheck
.\.tools\node\npm.cmd test
.\.tools\node\npm.cmd run build
```

Or use `START.bat` to launch the app.

## YouTube analysis and downloads

1. Only YouTube hostnames (`youtube.com`, its subdomains, `youtu.be`, and `youtube-nocookie.com`) are routed to yt-dlp.
2. yt-dlp runs with `--ignore-config`, `--no-playlist`, `--no-remote-components`, and the Node.js JavaScript runtime.
3. Metadata and actual available formats are loaded before the UI displays quality choices.
4. The selected format ID is revalidated before download.
5. If the chosen video format has no audio, yt-dlp selects the best available audio stream and merges it.
6. The result is probed and remuxed to MP4 when codecs are compatible; otherwise MKV is retained.
7. The final file is streamed to the browser and temporary server files are cleaned up.

Format IDs may change; analyze again if a previously selected format is no longer available.

### YouTube livestreams

An accessible livestream can be recorded while the source remains available. The recording is bounded by `MAX_JOB_SECONDS` (default 12 hours), server resources, and source availability. After yt-dlp exits, the backend searches for the job's actual media file and validates it with FFprobe instead of relying only on yt-dlp's printed output path. A complete, probeable recording can be retained if yt-dlp exits after writing it. The app cannot recover content that the source did not make available. DRM/encrypted streams and access-control bypasses are not supported.

## Direct media and HLS/DASH

For non-YouTube URLs, the backend validates HTTP(S), rejects embedded credentials and private/local destinations, and probes media with FFprobe. FFmpeg maps the selected video stream and available audio streams using stream copy. HLS/DASH manifests must be accessible to the server and expose streams supported by FFmpeg.

## Docker (Linux/macOS or server deployment)

Docker installs FFmpeg, Python, yt-dlp[default], and Node.js 22 inside the container:

```bash
docker compose build
docker compose up -d
docker compose logs -f
```

- Website: http://localhost:3000
- API health: http://localhost:4100/health

For public deployment, set `FRONTEND_ORIGIN` and `NEXT_PUBLIC_API_BASE_URL` in `.env` before building, terminate HTTPS at a reverse proxy, and use resource quotas. Do not expose a public multi-tenant downloader without isolated workers, outbound network controls, and storage quotas.

## Environment variables

The Windows installer generates `.env` automatically. Defaults include:

| Variable | Default | Description |
|---|---:|---|
| `PORT` | `4100` | API port |
| `HOST` | `127.0.0.1` | Local API bind address |
| `FRONTEND_ORIGIN` | `http://localhost:3000` | Allowed browser origin |
| `FFMPEG_PATH` | project `.tools` path | FFmpeg executable |
| `FFPROBE_PATH` | project `.tools` path | FFprobe executable |
| `YTDLP_PATH` | project `.tools` path | yt-dlp executable |
| `TEMP_DIR` | `./tmp` | Temporary media files |
| `MAX_FILE_SIZE_BYTES` | `107374182400` | Maximum output size (100 GiB) |
| `MAX_JOB_SECONDS` | `43200` | Maximum processing duration (12 hours) |
| `MAX_CONCURRENT_JOBS` | `2` | Concurrent jobs |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:4100` | Browser API URL |

## Security and limitations

- YouTube extraction is restricted to YouTube hostnames.
- yt-dlp and FFmpeg are spawned with argument arrays; no shell interpolation is used.
- Direct URL inputs are restricted to public HTTP(S) destinations. Application-level URL checks are not a replacement for network-level egress controls in public deployments.
- The output-size limit is checked after processing; default maximum is 100 GiB and can be lowered with `MAX_FILE_SIZE_BYTES`. Ensure the temp drive has enough free space for the recording. Large outputs are not duplicated for an MP4 conversion.
- Large downloads consume server disk, bandwidth and browser memory. Desktop browsers are recommended for large or 8K media.
- Available resolutions depend entirely on the source. The app does not upscale media or create unavailable 8K formats.

## Testing

```powershell
.\.tools\node\npm.cmd test
.\.tools\node\npm.cmd run typecheck
.\.tools\node\npm.cmd run build
```

Tests do not make external YouTube requests or guarantee that every live platform URL will work. A synthetic H.264/AAC fixture is included at `tests/fixtures/sample-av.mkv`.

## Troubleshooting

- **Windows says scripts are blocked:** `INSTALL.bat` invokes PowerShell with a process-scoped execution-policy bypass; no permanent policy change is made.
- **Install fails while downloading:** check the internet connection, proxy/firewall rules, and run `INSTALL.bat` again. The Node installer resolves the latest Node.js 22 Windows x64 archive from the official `latest-v22.x` checksum manifest.
- **YouTube challenge or no formats:** rerun `INSTALL.bat` to update yt-dlp and confirm the bundled Node runtime is present in `.tools/node/`.
- **Livestream says no output file:** the backend now searches for the job-specific media file and checks it with FFprobe; incomplete `.part` fragments are not served. Increase `MAX_JOB_SECONDS` if the recording needs longer.
- **Large 4K/8K downloads fail during conversion:** the forced MKV remux has been removed. yt-dlp merges separate audio/video into MKV only when needed, and the backend avoids making a second full-size MP4 copy for files above 2 GiB. Check free disk space if merging still fails.
- **Port already in use:** close the other application using port 3000 or 4100, then run `START.bat` again.
- **App does not start:** keep the START console open and copy the complete error text for diagnosis.

## License

MIT. See [LICENSE](./LICENSE).
