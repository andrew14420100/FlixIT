import { canUseNativeRemotePlayback } from "./remotePlayback";
const origin = "https://example.test";
test("allows only same-origin local MP4 routes", () => {
  expect(canUseNativeRemotePlayback("/api/local-video/media/movie/123.mp4", "video", origin)).toBe(true);
  expect(canUseNativeRemotePlayback(origin + "/api/local-video/media/tv/123/1/2.mp4", "mp4", origin)).toBe(true);
});
test("rejects foreign, P2P, HLS, malformed and unrelated sources", () => {
  for (const src of ["https://other.test/api/local-video/media/movie/123.mp4", "blob:https://example.test/a", "/api/local-video/media/movie/0.mp4", "/api/local-video/media/movie/123.m3u8", "/other.mp4", "http://["]) {
    expect(canUseNativeRemotePlayback(src, "mp4", origin)).toBe(false);
  }
  expect(canUseNativeRemotePlayback("/api/local-video/media/movie/123.mp4", "hls", origin)).toBe(false);
});
