// @ts-nocheck
import { styled } from "@mui/material/styles";
import Box from "@mui/material/Box";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { MouseEventHandler, ReactNode } from "react";

// Frecce delle righe: pulsante rotondo in vetro smerigliato su una sfumatura che
// fa scivolare il contenuto sotto il bordo. Compaiono al passaggio sulla riga.
const ArrowZone = styled(Box)(({ theme }) => ({
  top: 0,
  bottom: 0,
  position: "absolute",
  zIndex: 50,
  height: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  pointerEvents: "auto",
  userSelect: "none",
  WebkitTapHighlightColor: "transparent",
  opacity: 0,
  transition: "opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)",
  outline: "none",

  ".slider-row:hover &, &:focus-visible": { opacity: 1 },

  "&[data-navigation-handle='previous']": {
    background: "linear-gradient(90deg, rgba(20,20,20,0.92) 0%, rgba(20,20,20,0.55) 55%, rgba(20,20,20,0) 100%)",
  },
  "&[data-navigation-handle='next']": {
    background: "linear-gradient(270deg, rgba(20,20,20,0.92) 0%, rgba(20,20,20,0.55) 55%, rgba(20,20,20,0) 100%)",
  },

  "& .flixit-arrow-btn": {
    width: 48,
    height: 48,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#fff",
    background: "rgba(255,255,255,0.14)",
    border: "1px solid rgba(255,255,255,0.28)",
    backdropFilter: "blur(12px) saturate(140%)",
    WebkitBackdropFilter: "blur(12px) saturate(140%)",
    boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
    transform: "scale(0.92)",
    transition: "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease, color 200ms ease, border-color 200ms ease",
  },
  ".slider-row:hover & .flixit-arrow-btn": { transform: "scale(1)" },
  "& svg": { fontSize: 30 },

  "&:hover .flixit-arrow-btn, &:focus-visible .flixit-arrow-btn": {
    transform: "scale(1.12)",
    background: "rgba(255,255,255,0.96)",
    color: "#141414",
    borderColor: "transparent",
  },
  "&:active .flixit-arrow-btn": { transform: "scale(0.95)" },

  "@media (prefers-reduced-motion: reduce)": {
    transition: "none",
    "& .flixit-arrow-btn": { transition: "none" },
  },

  // Su touch le righe si scorrono col dito: niente frecce sopra i poster.
  [theme.breakpoints.down("md")]: { display: "none" },
}));

interface CustomNaviationProps {
  isEnd: boolean;
  arrowWidth: number;
  children: ReactNode;
  activeSlideIndex: number;
  onNext: MouseEventHandler<HTMLDivElement>;
  onPrevious: MouseEventHandler<HTMLDivElement>;
}

export default function CustomNavigation({
  isEnd,
  onNext,
  children,
  onPrevious,
  arrowWidth,
  activeSlideIndex,
}: CustomNaviationProps) {
  const stopMouseDown = (event: any) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const zoneWidth = { xs: arrowWidth / 2, sm: "clamp(56px, 4.6vw, " + Math.max(72, arrowWidth) + "px)" };
  const onKey = (handler: any) => (event: any) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handler?.(event);
    }
  };

  return (
    <>
      {activeSlideIndex > 0 && (
        <ArrowZone
          role="button"
          tabIndex={0}
          aria-label="Titoli precedenti"
          data-testid="carousel-previous"
          data-navigation-handle="previous"
          onMouseDown={stopMouseDown}
          onClick={onPrevious}
          onKeyDown={onKey(onPrevious)}
          sx={{ left: 0, width: zoneWidth }}
        >
          <span className="flixit-arrow-btn">
            <ChevronLeftRoundedIcon />
          </span>
        </ArrowZone>
      )}

      {children}

      {!isEnd && (
        <ArrowZone
          role="button"
          tabIndex={0}
          aria-label="Altri titoli"
          data-testid="carousel-next"
          data-navigation-handle="next"
          onMouseDown={stopMouseDown}
          onClick={onNext}
          onKeyDown={onKey(onNext)}
          sx={{ right: 0, width: zoneWidth }}
        >
          <span className="flixit-arrow-btn">
            <ChevronRightRoundedIcon />
          </span>
        </ArrowZone>
      )}
    </>
  );
}
