import type Hls from "hls.js";

// hls.js pesa circa 160 kB compressi: si scarica solo quando un video deve davvero partire,
// una volta sola per sessione.
let hlsModule: Promise<typeof Hls> | null = null;

export default function loadHls(): Promise<typeof Hls> {
  if (!hlsModule) {
    hlsModule = import(/* webpackChunkName: "hls" */ "hls.js")
      .then((m) => m.default)
      .catch((error) => {
        hlsModule = null; // un errore di rete non deve bloccare i tentativi successivi
        throw error;
      });
  }
  return hlsModule;
}
