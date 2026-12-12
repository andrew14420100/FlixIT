import { useQuery } from "@tanstack/react-query";
import { API_URL } from "src/pages/detail/detailUtils";

async function qualities(): Promise<Record<string, number>> {
  const response = await fetch(API_URL + "/api/public/torrent/qualities");
  if (!response.ok) throw new Error("Qualità non disponibili");
  return response.json();
}

export default function useSourceHeight(type: string, id: number, watch?: any) {
  const { data } = useQuery({ queryKey: ["source-heights"], queryFn: qualities, staleTime: 60000, retry: 1 });
  const episode = type === "tv" && watch ? ":" + (watch.season || 1) + ":" + (watch.episode || 1) : "";
  return data?.[type + ":" + id + episode];
}
