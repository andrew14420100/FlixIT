function MainLoadingScreen() {
  // Mentre il chunk della rotta arriva si mostra il placeholder brand (stesso
  // gradiente degli hero), mai un viewport nero pieno ne' uno spinner centrale.
  return (
    <div
      aria-hidden="true"
      data-testid="route-loading-surface"
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 0,
        background:
          "radial-gradient(90% 80% at 82% 18%, rgba(229,9,20,.30) 0%, rgba(229,9,20,0) 58%)," +
          "radial-gradient(70% 90% at 12% 88%, rgba(64,24,96,.45) 0%, rgba(64,24,96,0) 62%)," +
          "linear-gradient(135deg, #2a1218 0%, #17131f 46%, #0c0c12 100%)",
      }}
    />
  );
}

export default MainLoadingScreen;
