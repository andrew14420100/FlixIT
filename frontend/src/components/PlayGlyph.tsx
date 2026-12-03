// @ts-nocheck
import { useEffect } from "react";

/**
 * Single play silhouette used everywhere in FLIXIT.
 * Shape traced from the approved reference: vertical rounded left edge,
 * rounded top/bottom shoulders and a compact right-pointing tip.
 */
export const PLAY_GLYPH_PATH = "M8.18 4.55C7.35 4.06 6.3 4.66 6.3 5.63V18.37C6.3 19.34 7.35 19.94 8.18 19.45L19.45 12.79C20.29 12.29 20.29 11.71 19.45 11.21L8.18 4.55Z";

export function PlayGlyph({ size = 24, color = "currentColor", className = "", ...props }: any) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-flixit-play-glyph="true"
      {...props}
    >
      <path d={PLAY_GLYPH_PATH} fill={color} />
    </svg>
  );
}

const PLAY_TEST_IDS = new Set([
  "PlayArrowIcon",
  "PlayArrowRoundedIcon",
  "PlayCircleIcon",
  "PlayCircleOutlineIcon",
]);
const PLAY_ICON_SELECTOR = [
  'svg[data-testid="PlayArrowIcon"]',
  'svg[data-testid="PlayArrowRoundedIcon"]',
  'svg[data-testid="PlayCircleIcon"]',
  'svg[data-testid="PlayCircleOutlineIcon"]',
  'svg[data-testid^="PlayArrow"]',
  'svg[data-testid^="PlayCircle"]',
].join(',');

function looksLikePlayControl(svg: SVGSVGElement) {
  const testId = svg.getAttribute("data-testid") || "";
  if (PLAY_TEST_IDS.has(testId) || /^Play(?:Arrow|Circle)/i.test(testId)) return true;

  const button = svg.closest("button, a, [role='button']") as HTMLElement | null;
  if (!button) return false;
  const label = [
    button.getAttribute("aria-label"),
    button.getAttribute("title"),
    button.textContent,
  ].filter(Boolean).join(" ");
  return /(?:^|\s)(?:riproduci|riprendi|play)(?:\s|$)/i.test(label);
}

function normalizePlaySvg(svg: SVGSVGElement) {
  if (!looksLikePlayControl(svg)) return;
  const path = svg.querySelector("path");
  if (
    svg.getAttribute("data-flixit-play-glyph") === "true" &&
    path?.getAttribute("d") === PLAY_GLYPH_PATH
  ) return;

  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const nextPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  nextPath.setAttribute("d", PLAY_GLYPH_PATH);
  nextPath.setAttribute("fill", "currentColor");
  svg.appendChild(nextPath);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("data-flixit-play-glyph", "true");
  svg.setAttribute("aria-hidden", "true");
}

function scanPlayIcons(scope: ParentNode = document) {
  if (scope instanceof SVGSVGElement) {
    normalizePlaySvg(scope);
    return;
  }
  scope.querySelectorAll?.(PLAY_ICON_SELECTOR).forEach((node: any) => normalizePlaySvg(node));
}

/**
 * MUI play icons can be introduced by lazy routes. Watch only newly-added nodes,
 * but query specifically for known Play SVGs instead of rescanning every SVG in
 * every carousel/card subtree. Custom Dove Guardarlo PlayGlyph instances already have
 * the correct path and require no observer work.
 */
export function GlobalPlayGlyphNormalizer() {
  useEffect(() => {
    let raf = 0;
    const pending = new Set<ParentNode>();

    const flush = () => {
      raf = 0;
      const scopes = Array.from(pending);
      pending.clear();
      if (!scopes.length) scopes.push(document);
      scopes.forEach((scope) => scanPlayIcons(scope));
    };

    const schedule = (scope: ParentNode = document) => {
      pending.add(scope);
      if (!raf) raf = requestAnimationFrame(flush);
    };

    schedule(document);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node instanceof SVGSVGElement) {
            if (node.matches(PLAY_ICON_SELECTOR)) schedule(node);
            return;
          }
          if (node.matches?.('button, a, [role="button"]') || node.querySelector?.(PLAY_ICON_SELECTOR)) {
            schedule(node);
          }
        });
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      pending.clear();
    };
  }, []);

  return null;
}

export default PlayGlyph;
