import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

type Title = {
  id: number;
  type: "movie" | "tv";
  title: string;
  episodes: Record<string, number[]>;
  /** Data di ingresso nel catalogo (ISO, a volte senza fuso = UTC). */
  added_at?: string;
  height?: number;
  /** Fine accesso anticipato Unlimited (ISO) se attivo, altrimenti null. */
  early_until?: string | null;
  /** Fine accesso anticipato per episodio: chiave "stagione:episodio". */
  early_episodes?: Record<string, string>;
};
const empty: Title[] = [];
async function load({ signal }: { signal: AbortSignal }): Promise<Title[]> {
  const response = await fetch("/api/public/torrent/catalog", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Catalogo non disponibile");
  const data = await response.json();
  if (!Array.isArray(data.items)) throw new Error("Catalogo non valido");
  return data.items;
}

export default function useHlsCatalog() {
  const {data, isPending, isError} = useQuery({
    queryKey: ["studio-hls-catalog"], queryFn: load, staleTime: 30000,
    refetchInterval: 60000, retry: 1,
  });
  return useMemo(() => {
    const items = data || empty;
    const index = new Map(items.map(item => [item.type + ":" + item.id, item]));
    const get = (type: string, id: unknown) => index.get(type + ":" + Number(id));
    const includes = (item: any) => {
      const match = get(item.media_type || item.type || "movie", item.tmdbId || item.tmdb_id || item.id);
      if (!match) return false;
      if (match.type === "movie" || (!item.season && !item.episode)) return true;
      return !!match.episodes[item.season || 1]?.includes(Number(item.episode || 1));
    };
    return { items, get, includes, isPending, isError };
  }, [data, isPending, isError]);
}
