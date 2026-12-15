// @ts-nocheck
import { useState, useEffect, useCallback } from "react";

export default function useOffSetTop(top: number) {
  // Valore iniziale dalla posizione reale: con lo scorrimento ripristinato dal
  // browser l'header nasce già solido, senza un primo disegno trasparente.
  const [offsetTop, setOffSetTop] = useState(
    () => typeof window !== "undefined" && window.pageYOffset > top
  );
  const onScroll = useCallback(() => {
    setOffSetTop(window.pageYOffset > top);
  }, [top]);

  useEffect(() => {
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [onScroll]);

  return offsetTop;
}
