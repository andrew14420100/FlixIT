function MainLoadingScreen({ inline = false }: { inline?: boolean } = {}) {
  // Placeholder strutturale (hero + locandine), mai viewport nero, spinner
  // centrale o un «Caricamento» isolato mentre arriva il chunk della rotta.
  return (
    <div className={"dg-route-skeleton" + (inline ? " dg-route-skeleton--inline" : "")} role="status" aria-label="Caricamento della pagina" data-testid="route-loading-surface">
      <div className="dg-route-skeleton__hero" aria-hidden="true">
        <span className="dg-route-skeleton__line dg-route-skeleton__line--title" />
        <span className="dg-route-skeleton__line dg-route-skeleton__line--meta" />
        <span className="dg-route-skeleton__line dg-route-skeleton__line--copy" />
        <span className="dg-route-skeleton__actions"><i /><i /></span>
      </div>
      <div className="dg-route-skeleton__row" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, index) => (
          <span className="dg-route-skeleton__card" key={index} />
        ))}
      </div>
    </div>
  );
}

export default MainLoadingScreen;
