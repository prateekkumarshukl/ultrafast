import { describe, expect, it } from "vitest";
import { parseMediaUrl, safeFilename } from "./security.js";
describe("URL and filename validation", () => {
  it("accepts an absolute HTTPS URL", () => expect(parseMediaUrl("https://example.com/movie.mp4").hostname).toBe("example.com"));
  it("rejects unsupported protocols", () => expect(() => parseMediaUrl("file:///etc/passwd")).toThrow());
  it("rejects embedded credentials", () => expect(() => parseMediaUrl("https://user:pass@example.com/a.mp4")).toThrow());
  it("rejects local hostnames", () => expect(() => parseMediaUrl("http://localhost/a.mp4")).toThrow());
  it("sanitizes output filenames", () => expect(safeFilename("../../My video", "MKV")).toBe("My_video.mkv"));
});
