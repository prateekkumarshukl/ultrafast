import path from "node:path";
import dotenv from "dotenv";
// Backend workspace runs from /backend; load the generated project-root .env.
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
export const config = {
  // BACKEND_PORT is separate from Render's public PORT used by Next.js.
  port: Number(process.env.BACKEND_PORT || process.env.PORT || 4100),
  host: process.env.BACKEND_HOST || process.env.HOST || "0.0.0.0",
  frontendOrigin: process.env.FRONTEND_ORIGIN || "http://localhost:3000",
  ffmpeg: process.env.FFMPEG_PATH || "ffmpeg",
  ffprobe: process.env.FFPROBE_PATH || "ffprobe",
  ytdlp: process.env.YTDLP_PATH || "yt-dlp",
  tempDir: path.resolve(process.env.TEMP_DIR || "./tmp"),
  maxFileSize: Number(process.env.MAX_FILE_SIZE_BYTES || 100 * 1024 ** 3),
  maxJobSeconds: Number(process.env.MAX_JOB_SECONDS || 43200),
  maxConcurrentJobs: Number(process.env.MAX_CONCURRENT_JOBS || 2)
};
