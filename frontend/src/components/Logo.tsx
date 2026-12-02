// @ts-nocheck
import Box, { BoxProps } from "@mui/material/Box";
import { useId } from "react";
import { Link as RouterLink } from "react-router-dom";

interface Props extends BoxProps { variant?: "header" | "modal"; link?: boolean; }

export const BRAND_NAME = "doveguardarlo";

/**
 * Monogramma "dg" di doveguardarlo: la pancia della "d" è il tasto play.
 * tone "color": d rossa con play bianco e g bianca (su fondo scuro).
 * tone "white": tutto bianco con play rosso (su fondo rosso/sfumato).
 */
export function DgMark({ size = 32, tone = "color", title }: { size?: number; tone?: "color" | "white"; title?: string }) {
  const d = tone === "white" ? "#FFFFFF" : "#E50914";
  const play = tone === "white" ? "#E50914" : "#FFFFFF";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block", flex: "none" }}
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      <circle cx="20" cy="34" r="13" fill={d} />
      <rect x="27" y="10" width="6" height="37" rx="3" fill={d} />
      <path d="M16.6 28.4c-.8-.5-1.8.1-1.8 1v9.2c0 .9 1 1.5 1.8 1l7.6-4.6c.7-.5.7-1.5 0-1.9l-7.6-4.7z" fill={play} />
      <circle cx="46" cy="30" r="10" stroke="#FFFFFF" strokeWidth="5.5" />
      <path d="M56 22v19a11 11 0 0 1-19 7.5" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

/** Icona dell'app: monogramma bianco su quadrato rosso-magenta. */
export function DgAppIcon({ size = 56 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size, height: size, borderRadius: Math.round(size * 0.29), flex: "none",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        background: "linear-gradient(145deg, #FF3D4F, #E50914 55%, #A8127F)",
      }}
    >
      <DgMark size={Math.round(size * 0.68)} tone="white" />
    </span>
  );
}

const GRADIENT_TEXT = {
  background: "linear-gradient(90deg, #FF3D4F, #E50914 50%, #C2188F)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

/**
 * Icona in vetro della proposta approvata (04): monogramma con la «d» sfumata
 * rosso-magenta su una tessera di vetro chiaro.
 */
export function DgGlassIcon({ size = 96 }: { size?: number }) {
  const gid = "dgg" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <span
      className="dg-glass-icon"
      aria-hidden="true"
      style={{
        width: size, height: size, borderRadius: Math.round(size * 0.29), flex: "none",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        background: "linear-gradient(145deg, rgba(255,255,255,.16), rgba(255,255,255,.03))",
        border: "1px solid rgba(255,255,255,.18)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.25), 0 20px 60px rgba(0,0,0,.45)",
        WebkitBackdropFilter: "blur(18px) saturate(160%)", backdropFilter: "blur(18px) saturate(160%)",
      }}
    >
      <svg width={Math.round(size * 0.66)} height={Math.round(size * 0.66)} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={gid} x1="6" y1="10" x2="58" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#FF3D4F" />
            <stop offset=".55" stopColor="#E50914" />
            <stop offset="1" stopColor="#A8127F" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="34" r="13" fill={`url(#${gid})`} />
        <rect x="27" y="10" width="6" height="37" rx="3" fill={`url(#${gid})`} />
        <path d="M16.6 28.4c-.8-.5-1.8.1-1.8 1v9.2c0 .9 1 1.5 1.8 1l7.6-4.6c.7-.5.7-1.5 0-1.9l-7.6-4.7z" fill="#fff" />
        <circle cx="46" cy="30" r="10" stroke="#fff" strokeWidth="5.5" />
        <path d="M56 22v19a11 11 0 0 1-19 7.5" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** Solo la scritta del logo: «dove» bianco e «guardarlo» sfumato. */
export function WordmarkText({ size = 40 }: { size?: number }) {
  return (
    <span className="dg-wordmark__text" style={{ fontFamily: "'Sora', 'Inter', sans-serif", fontWeight: 700, fontSize: size, letterSpacing: "-0.04em", color: "#FFFFFF", lineHeight: 1, whiteSpace: "nowrap" }}>
      dove<span style={GRADIENT_TEXT}>guardarlo</span>
    </span>
  );
}

/** Logo completo: monogramma dg + scritta "dove" bianca e "guardarlo" sfumata (Sora 700). */
export function Wordmark({ height = 32, testId = "header-logo-svg" }) {
  const fontSize = Math.round(height * 0.56);
  return (
    <span
      data-testid={testId}
      role="img"
      aria-label={BRAND_NAME}
      style={{ display: "inline-flex", alignItems: "center", gap: Math.round(height * 0.26), lineHeight: 1, whiteSpace: "nowrap" }}
    >
      <DgMark size={height} />
      <span
        aria-hidden="true"
        className="dg-wordmark__text"
        style={{ fontFamily: "'Sora', 'Inter', sans-serif", fontWeight: 700, fontSize, letterSpacing: "-0.035em", color: "#FFFFFF" }}
      >
        dove<span style={GRADIENT_TEXT}>guardarlo</span>
      </span>
    </span>
  );
}

export default function Logo({ sx, variant = "header", link = true }: Props) {
  const mark = <Wordmark height={variant === "modal" ? 44 : 34} testId={variant === "modal" ? "modal-logo-svg" : "header-logo-svg"} />;
  if (!link) return <Box sx={sx}>{mark}</Box>;
  return (
    <Box sx={sx} className="flixit-logo">
      <RouterLink to="/" aria-label={`${BRAND_NAME} – Home`} style={{ textDecoration: "none", display: "flex", alignItems: "center" }} data-testid="header-logo-link">
        {mark}
      </RouterLink>
    </Box>
  );
}
