// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Component as TermsPage } from "./TermsPage";

// Jest qui non risolve react-router-dom: Link finto ma con href vero.
jest.mock("react-router-dom", () => ({
  Link: ({ to, children }) => <a href={to}>{children}</a>,
}));

test("Termini: pagina leggibile con Premium senza rinnovo e link a Privacy", () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  try {
    act(() => {
      root.render(
<TermsPage />,
      );
    });
    expect(host.querySelector('[data-testid="terms-page"]')).not.toBeNull();
    expect(host.textContent).toContain("Termini di utilizzo");
    expect(host.textContent).toContain("non c'è rinnovo automatico");
    const privacy = [...host.querySelectorAll("a")].find((a) => a.getAttribute("href") === "/privacy");
    expect(privacy).toBeTruthy();
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
