// @ts-nocheck
import { useQuery } from "@tanstack/react-query";
import "./useLocalAvailability.css";

/* Titoli che hanno un video in Dove Guardarlo Studio. Finche' la lista non e' arrivata
   (o se la richiesta fallisce) non si blocca nulla: resta "Riproduci". */
async function fetchAvailable() {
  const response = await fetch("/api/public/local-video/available", { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("availability " + response.status);
  return response.json();
}

export default function useLocalAvailability() {
  const { data } = useQuery({
    queryKey: ["local-video-available"],
    queryFn: fetchAvailable,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  return (type, id) => {
    if (!data) return true;
    const list = String(type) === "tv" ? data.tv : data.movie;
    return Array.isArray(list) && list.includes(Number(id));
  };
}

export function PlayGate({ type, id, children }) {
  const isAvailable = useLocalAvailability();
  return children(isAvailable(type, id));
}

export function SoonIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
