import { describe, expect, it } from "vitest";
import { isYoutubeUrl, listYoutubeVideoFormats } from "./ytdlp.js";

describe("YouTube URL detection", () => {
  it("recognizes youtube.com and youtu.be", () => {
    expect(isYoutubeUrl("https://www.youtube.com/watch?v=abc123")).toBe(true);
    expect(isYoutubeUrl("https://youtu.be/abc123")).toBe(true);
    expect(isYoutubeUrl("https://m.youtube.com/shorts/abc123")).toBe(true);
  });
  it("does not mistake lookalike domains for YouTube", () => {
    expect(isYoutubeUrl("https://youtube.com.evil.example/watch?v=x")).toBe(false);
    expect(isYoutubeUrl("https://notyoutube.com/video")).toBe(false);
    expect(isYoutubeUrl("file:///tmp/video.mp4")).toBe(false);
  });
});

describe("yt-dlp format normalization", () => {
  it("lists video formats and preserves separate-audio status", () => {
    const formats = listYoutubeVideoFormats({
      formats: [
        { format_id: "140", vcodec: "none", acodec: "mp4a.40.2", ext: "m4a" },
        { format_id: "137", vcodec: "avc1.640028", acodec: "none", width: 1920, height: 1080, fps: 30, ext: "mp4", filesize: 1000 },
        { format_id: "22", vcodec: "avc1.42001E", acodec: "mp4a.40.2", width: 1280, height: 720, fps: 30, ext: "mp4" }
      ]
    });
    expect(formats).toHaveLength(2);
    expect(formats[0].formatId).toBe("22");
    expect(formats[0].audio).toBe(true);
    expect(formats[1].formatId).toBe("137");
    expect(formats[1].audio).toBe(false);
  });
});
