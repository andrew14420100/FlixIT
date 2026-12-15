// @ts-nocheck
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { useCallback, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { APP_BAR_HEIGHT } from "src/constant";
import ArchiveFilters, { FILTER_KEYS } from "src/components/archive/ArchiveFilters";
import ArchiveGrid from "src/components/archive/ArchiveGrid";
import { useUserFeatures } from "src/store/userFeatures";

const fetchJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

export function Component() {
  const studio = useHlsCatalog();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || null])), [params]);
  const sort = params.get("sort") || "popularity";

  const { data: baseOptions } = useQuery({ queryKey: ["archive-options"], queryFn: () => fetchJson("/api/public/archive/options"), staleTime: Infinity });
  const { platforms, catalog, load } = useUserFeatures();
  useEffect(() => { load(); }, [load]);
  const mineIds = useMemo(() => (catalog || []).filter((p) => platforms.includes(p.name)).map((p) => p.id).join("|"), [catalog, platforms]);
  const options = useMemo(() => (baseOptions ? { ...baseOptions, mine: !!mineIds } : baseOptions), [baseOptions, mineIds]);

  const queryString = useCallback((page) => {
    const qs = new URLSearchParams({hls_only:"true"});
    FILTER_KEYS.forEach((k) => filters[k] && qs.set(k, k === "provider" && filters[k] === "mine" ? mineIds : filters[k]));
    qs.set("sort", sort);
    qs.set("page", String(page));
    return qs.toString();
  }, [filters, sort, mineIds]);

  const { data, isPending, isFetching, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ["archive-hls", studio.items.map(item => item.type + item.id), filters, sort, filters.provider === "mine" ? mineIds : ""],
    queryFn: ({ pageParam = 1 }) => fetchJson(`/api/public/archive?${queryString(pageParam)}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last?.hasMore ? (last.page || 1) + 1 : undefined),
    staleTime: 5 * 60 * 1000,
  });

  const update = useCallback((patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === undefined || v === "" ? next.delete(k) : next.set(k, String(v))));
    setParams(next, { replace: true });
  }, [params, setParams]);

  const onMore = useCallback(() => { if (hasNextPage && !isFetching) fetchNextPage(); }, [hasNextPage, isFetching, fetchNextPage]);

  return (
    <Box data-testid="archive-page" sx={{ minHeight: "100vh", bgcolor: "#09090c", pt: { xs: `${APP_BAR_HEIGHT + 12}px`, md: `${APP_BAR_HEIGHT + 28}px` }, pb: 8, px: { xs: "18px", sm: "var(--dg-page-gutter)" }, width: "100%", maxWidth: "100%", boxSizing: "border-box", overflowX: "clip" }}>
      <Box sx={{ mb: 3 }}>
        <Typography component="h1" data-testid="archive-title" sx={{ fontFamily: "var(--flixit-font)", fontWeight: 700, fontSize: { xs: 26, md: 32 }, color: "#fff", letterSpacing: "-0.02em", lineHeight: 1.1 }}>
          Catalogo
        </Typography>
        <Typography sx={{ color: "#9a9aa2", fontSize: 15, mt: 1 }}>Film e serie disponibili in Italia. Filtra per piattaforma, qualità, anno e molto altro.</Typography>
        <Box component={Link} to="/piattaforme" sx={{ display: "inline-flex", alignItems: "center", gap: 1, mt: 1.5, height: 38, px: 2, borderRadius: "999px", color: "#fff", textDecoration: "none",
          fontSize: 14, fontWeight: 700, border: "1px solid rgba(255,255,255,0.14)", bgcolor: "rgba(255,255,255,0.07)", "&:hover": { bgcolor: "rgba(255,255,255,0.14)" } }}>
          Novità per piattaforma <span aria-hidden="true">›</span>
        </Box>
      </Box>

      <ArchiveFilters options={options} filters={filters} onChange={(k, v) => update({ [k]: v })} onReset={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))} />

      <ArchiveGrid
        pages={data?.pages.map(page => ({...page, items:page.items.filter(studio.includes)}))}
        total={data?.pages?.[0]?.total_estimate || 0}
        sort={sort}
        sorts={options?.sorts || [{ key: "popularity", label: "Popolarità" }]}
        onSort={(v) => update({ sort: v })}
        isFetching={isFetching}
        isPending={isPending}
        hasMore={Boolean(hasNextPage)}
        onMore={onMore}
      />
    </Box>
  );
}
