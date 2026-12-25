import { describe, expect, it } from "vitest";
import { fpsOf } from "./media.js";
describe("media metadata helpers", () => {
  it("calculates a frame rate", () => expect(fpsOf({ index: 0, codec_type: "video", avg_frame_rate: "30000/1001" })).toBe(29.97));
  it("handles unknown frame rates", () => expect(fpsOf({ index: 0, codec_type: "video", avg_frame_rate: "0/0" })).toBeNull());
});
