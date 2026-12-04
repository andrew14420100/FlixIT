const button = document.querySelector("#play");
const video = document.querySelector("#video");
const status = document.querySelector("#status");

if (["localhost", "127.0.0.1"].includes(window.location.hostname)) {
  button.disabled = false;
  button.addEventListener("click", async () => {
    status.textContent = "";
    video.hidden = false;
    if (!video.hasAttribute("src") || video.error) {
      video.src = "/demo/media/monoscopio.mp4";
    }
    try {
      await video.play();
    } catch {
      status.textContent = "Impossibile avviare il video. Premi Riproduci per riprovare.";
    }
  });
}
