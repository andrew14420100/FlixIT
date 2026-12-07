// Remote Playback API is optional. Do not send blob URLs, external provider URLs
// or HLS/MSE sessions to a receiver that cannot enforce the existing quality policy.
export function canUseNativeRemotePlayback(src: string, type: string, origin: string): boolean {
  if (!src || !["mp4", "video"].includes(type)) return false;
  try {
    const url = new URL(src, origin);
    return url.origin === origin && /^\/api\/local-video\/media\/(?:movie\/[1-9]\d{0,11}|tv\/[1-9]\d{0,11}\/[1-9]\d{0,11}\/[1-9]\d{0,11})\.mp4$/.test(url.pathname)
      && !url.username && !url.password;
  } catch {
    return false;
  }
}
