// @ts-nocheck
/**
 * Gestione Hero rifatta (v2.48.8): stessa API di sempre
 * (getContents / getHero / getHeroSuggestions / updateHero, ricerca TMDB),
 * cambia solo layout e chiarezza:
 *  1. anteprima grande a tutta larghezza, come si vede in home
 *     (backdrop, logo, etichetta, descrizione, pulsanti);
 *  2. «Scegli il titolo»: catalogo con ricerca e poster, oppure ricerca
 *     TMDB, oppure le idee consigliate di oggi;
 *  3. «Personalizza»: titolo/descrizione/etichetta/backdrop opzionali;
 *  4. barra di salvataggio sempre visibile con stato onesto
 *     («In home ora» / «Modifiche non salvate») e feedback dopo il salvataggio.
 * Testid storici mantenuti: hero-page, hero-ideas, hero-content-select
 * (ora il contenitore della griglia catalogo), hero-custom-title,
 * hero-custom-description, hero-season-label, hero-save-btn.
 * Nuovi: hero-preview, hero-catalog-search, hero-content-option-<tmdbId>,
 * hero-custom-backdrop, hero-save-bar, hero-dirty-chip.
 */
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import Chip from '@mui/material/Chip';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import InputAdornment from '@mui/material/InputAdornment';
import Fade from '@mui/material/Fade';
import SaveIcon from '@mui/icons-material/Save';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import SearchIcon from '@mui/icons-material/Search';
import MovieIcon from '@mui/icons-material/Movie';
import TvIcon from '@mui/icons-material/Tv';
import StarIcon from '@mui/icons-material/Star';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { adminAPI } from '../services/api';
import { tmdbService, type TMDBImages } from '../services/tmdb';
import type { Content, HeroSettings, TMDBSearchResult } from '../types';

interface ContentOption extends Content {
  tmdbData?: TMDBSearchResult | null;
  images?: TMDBImages | null;
}

type SelectMode = 'catalog' | 'search';

const panelSx = {
  p: { xs: 2, md: 3 },
  borderRadius: 3,
  border: '1px solid rgba(255,255,255,0.08)',
  background: 'linear-gradient(160deg, rgba(255,255,255,.05), transparent 48%), rgba(20,20,24,.88)',
};

function StepTitle({ step, title, hint }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
      <Box aria-hidden="true" sx={{
        flex: 'none', width: 34, height: 34, borderRadius: '50%', display: 'grid', placeItems: 'center',
        fontWeight: 800, fontSize: 15, color: '#fff',
        background: 'linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)',
        boxShadow: '0 8px 24px rgba(229,9,20,.45)',
      }}>{step}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: '#fff', lineHeight: 1.15 }}>{title}</Typography>
        {hint ? <Typography sx={{ color: 'grey.500', fontSize: 13 }}>{hint}</Typography> : null}
      </Box>
    </Box>
  );
}

const HeroPage: React.FC = () => {
  const [contents, setContents] = useState<ContentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState('');

  const [selectMode, setSelectMode] = useState<SelectMode>('catalog');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogType, setCatalogType] = useState<'all' | 'movie' | 'tv'>('all');
  const [tmdbSearchQuery, setTmdbSearchQuery] = useState('');
  const [tmdbSearchType, setTmdbSearchType] = useState<'movie' | 'tv'>('movie');
  const [tmdbResults, setTmdbResults] = useState<TMDBSearchResult[]>([]);
  const [tmdbSearching, setTmdbSearching] = useState(false);

  const [selectedContentId, setSelectedContentId] = useState<string>('');
  const [selectedType, setSelectedType] = useState<'movie' | 'tv'>('movie');
  const [customTitle, setCustomTitle] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customBackdrop, setCustomBackdrop] = useState('');
  const [seasonLabel, setSeasonLabel] = useState('');

  const [previewData, setPreviewData] = useState<TMDBSearchResult | null>(null);
  const [ideas, setIdeas] = useState<any>(null);
  const [ideasTab, setIdeasTab] = useState(0);
  const [ideasLoading, setIdeasLoading] = useState(true);
  const [previewImages, setPreviewImages] = useState<TMDBImages | null>(null);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>(
    { open: false, message: '', severity: 'success' },
  );

  const snapshotOf = (v) => JSON.stringify([
    v.contentId || '', v.mediaType || '', v.customTitle || '',
    v.customDescription || '', v.customBackdrop || '', v.seasonLabel || '',
  ]);
  const currentSnapshot = snapshotOf({
    contentId: selectedContentId, mediaType: selectedType, customTitle,
    customDescription, customBackdrop, seasonLabel,
  });
  const isDirty = Boolean(selectedContentId) && currentSnapshot !== savedSnapshot;

  const showSnackbar = (message: string, severity: 'success' | 'error'): void => {
    setSnackbar({ open: true, message, severity });
  };

  const loadData = useCallback(async () => {
    try {
      const contentsData = await adminAPI.getContents({ available: true, limit: 100 });
      const contentsWithTMDB = await Promise.all(
        contentsData.items.map(async (content: Content) => {
          const [tmdbData, images] = await Promise.all([
            tmdbService.getDetails(content.tmdbId, content.type),
            tmdbService.getImages(content.tmdbId, content.type),
          ]);
          return { ...content, tmdbData, images };
        }),
      );
      setContents(contentsWithTMDB);

      const heroData = await adminAPI.getHero();
      if (heroData && heroData.contentId) {
        const existingContent = contentsWithTMDB.find((c) => String(c.tmdbId) === heroData.contentId);
        const mediaType = existingContent ? existingContent.type : ((heroData as any).mediaType || 'tv');
        setSelectedContentId(heroData.contentId);
        setSelectedType(mediaType);
        setCustomTitle(heroData.customTitle || '');
        setCustomDescription(heroData.customDescription || '');
        setCustomBackdrop(heroData.customBackdrop || '');
        setSeasonLabel(heroData.seasonLabel || '');
        setSelectMode(existingContent ? 'catalog' : 'search');
        setSavedSnapshot(snapshotOf({
          contentId: heroData.contentId, mediaType,
          customTitle: heroData.customTitle || '',
          customDescription: heroData.customDescription || '',
          customBackdrop: heroData.customBackdrop || '',
          seasonLabel: heroData.seasonLabel || '',
        }));
      } else {
        setSavedSnapshot(snapshotOf({}));
      }
    } catch (error) {
      console.error('Errore caricamento dati:', error);
      showSnackbar('Errore nel caricamento', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    const loadPreview = async () => {
      if (!selectedContentId) {
        setPreviewData(null);
        setPreviewImages(null);
        return;
      }
      const content = contents.find((c) => String(c.tmdbId) === selectedContentId);
      if (content?.tmdbData) {
        setPreviewData(content.tmdbData);
        setPreviewImages(content.images || null);
      } else {
        const [details, images] = await Promise.all([
          tmdbService.getDetails(parseInt(selectedContentId, 10), selectedType),
          tmdbService.getImages(parseInt(selectedContentId, 10), selectedType),
        ]);
        setPreviewData(details);
        setPreviewImages(images);
      }
    };
    loadPreview();
  }, [selectedContentId, selectedType, contents]);

  useEffect(() => {
    let alive = true;
    adminAPI.getHeroSuggestions()
      .then((data) => { if (alive) setIdeas(data); })
      .catch(() => { if (alive) setIdeas(null); })
      .finally(() => { if (alive) setIdeasLoading(false); });
    return () => { alive = false; };
  }, []);

  const handleTmdbSearch = async (): Promise<void> => {
    if (!tmdbSearchQuery.trim()) return;
    setTmdbSearching(true);
    try {
      setTmdbResults(await tmdbService.search(tmdbSearchQuery, tmdbSearchType));
    } catch (error) {
      showSnackbar('Errore nella ricerca', 'error');
    } finally {
      setTmdbSearching(false);
    }
  };

  const choose = (contentId: string, type: 'movie' | 'tv', title?: string) => {
    setSelectedContentId(contentId);
    setSelectedType(type);
    if (title) showSnackbar(`«${title}» scelto: controlla l'anteprima e premi Pubblica.`, 'success');
  };

  const chooseIdea = (item: any): void => {
    setSelectMode('search');
    choose(String(item.tmdbId), item.type === 'tv' ? 'tv' : 'movie', item.title);
  };

  const handleSave = async (): Promise<void> => {
    if (!selectedContentId) {
      showSnackbar('Seleziona un contenuto', 'error');
      return;
    }
    setSaving(true);
    try {
      await adminAPI.updateHero({
        contentId: selectedContentId,
        mediaType: selectedType,
        customTitle: customTitle || null,
        customDescription: customDescription || null,
        customBackdrop: customBackdrop || null,
        seasonLabel: seasonLabel || null,
      });
      setSavedSnapshot(currentSnapshot);
      showSnackbar('Hero aggiornata! È già visibile in home.', 'success');
    } catch (error) {
      showSnackbar(error instanceof Error ? error.message : 'Errore nel salvataggio', 'error');
    } finally {
      setSaving(false);
    }
  };

  const resetCustom = () => {
    setCustomTitle('');
    setCustomDescription('');
    setCustomBackdrop('');
    setSeasonLabel('');
  };

  const filteredContents = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return contents.filter((c) => {
      if (catalogType !== 'all' && c.type !== catalogType) return false;
      if (!q) return true;
      const title = (c.tmdbData?.title || c.tmdbData?.name || '').toLowerCase();
      return title.includes(q);
    });
  }, [contents, catalogQuery, catalogType]);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, py: 10 }} data-testid="hero-loading">
        <CircularProgress sx={{ color: '#e50914' }} />
        <Typography sx={{ color: 'grey.500' }}>Carico la hero attuale…</Typography>
      </Box>
    );
  }

  const displayTitle = customTitle || previewData?.title || previewData?.name || '';
  const displayDescription = customDescription || previewData?.overview || '';
  const displayBackdrop = customBackdrop || tmdbService.getBackdropUrl(previewData?.backdrop_path);
  const displayLogo = previewImages?.logos?.[0]?.file_path
    ? tmdbService.getLogoUrl(previewImages.logos[0].file_path, 'w500')
    : null;
  const displayYear = String(previewData?.release_date || previewData?.first_air_date || '').slice(0, 4);
  const hasCustom = Boolean(customTitle || customDescription || customBackdrop || seasonLabel);

  const posterCard = ({ key, testId, poster, title, meta, selected, onClick }) => (
    <Box
      key={key}
      component="button"
      type="button"
      onClick={onClick}
      data-testid={testId}
      aria-pressed={selected}
      title={title}
      sx={{
        p: 0, textAlign: 'left', cursor: 'pointer', borderRadius: 2.5, overflow: 'hidden',
        bgcolor: 'rgba(255,255,255,0.04)', color: '#fff', font: 'inherit', position: 'relative',
        border: selected ? '2px solid #e50914' : '1px solid rgba(255,255,255,0.1)',
        boxShadow: selected ? '0 10px 30px rgba(229,9,20,.4)' : 'none',
        transition: 'transform .2s ease, border-color .2s ease',
        '&:hover': { transform: 'translateY(-3px)', borderColor: 'rgba(255,255,255,0.35)' },
      }}
    >
      {poster ? (
        <Box component="img" src={poster} alt="" loading="lazy"
          sx={{ width: '100%', aspectRatio: '2/3', objectFit: 'cover', display: 'block' }} />
      ) : (
        <Box sx={{ width: '100%', aspectRatio: '2/3', display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,.06)' }}>
          <MovieIcon sx={{ color: 'grey.600', fontSize: 36 }} />
        </Box>
      )}
      {selected ? (
        <CheckCircleIcon sx={{
          position: 'absolute', top: 6, right: 6, color: '#fff', fontSize: 24,
          filter: 'drop-shadow(0 2px 8px rgba(0,0,0,.8))',
        }} />
      ) : null}
      <Box sx={{ p: 1.1 }}>
        <Typography noWrap sx={{ fontWeight: 700, fontSize: 13 }}>{title}</Typography>
        <Typography noWrap sx={{ color: 'grey.500', fontSize: 11.5 }}>{meta}</Typography>
      </Box>
    </Box>
  );

  return (
    <Box data-testid="hero-page">
      {/* 1 · Anteprima grande: esattamente il titolo che va in home. */}
      <Paper elevation={0} data-testid="hero-preview" sx={{ ...panelSx, p: 0, overflow: 'hidden', mb: 3 }}>
        <Box sx={{
          display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
          px: { xs: 2, md: 3 }, py: 2, borderBottom: '1px solid rgba(255,255,255,0.07)',
        }}>
          <Typography variant="h6" sx={{ fontWeight: 700, color: '#fff' }}>Anteprima in home</Typography>
          {selectedContentId ? (
            <Chip
              size="small"
              data-testid="hero-dirty-chip"
              icon={isDirty ? undefined : <CheckCircleIcon sx={{ fontSize: 15 }} />}
              label={isDirty ? 'Modifiche non salvate' : 'In home ora'}
              sx={{
                fontWeight: 750,
                bgcolor: isDirty ? 'rgba(251,191,36,.18)' : 'rgba(74,222,128,.18)',
                color: isDirty ? '#fbbf24' : '#4ade80',
                '& .MuiChip-icon, & .DgChip-icon': { color: 'inherit' },
              }}
            />
          ) : null}
          <Typography sx={{ color: 'grey.500', fontSize: 13, ml: { md: 'auto' } }}>
            La prima cosa che si vede aprendo il sito
          </Typography>
        </Box>

        {selectedContentId && previewData ? (
          <Fade in timeout={400}>
            <Box sx={{ position: 'relative', width: '100%', aspectRatio: { xs: '4/5', sm: '16/10', lg: '21/9' }, maxHeight: 560, overflow: 'hidden' }}>
              <Box component="img" src={displayBackdrop} alt=""
                sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              <Box sx={{
                position: 'absolute', inset: 0,
                background: 'linear-gradient(to right, rgba(0,0,0,.92) 0%, rgba(0,0,0,.55) 45%, transparent 75%), linear-gradient(to top, rgba(0,0,0,.95) 0%, transparent 55%)',
              }} />
              <Box sx={{ position: 'absolute', left: 0, right: 0, bottom: 0, p: { xs: 2.5, md: 4 }, maxWidth: 720 }}>
                {displayLogo && !customTitle ? (
                  <Box component="img" src={displayLogo} alt={displayTitle}
                    sx={{ maxWidth: { xs: 240, md: 380 }, maxHeight: { xs: 90, md: 140 }, mb: 1.5, filter: 'drop-shadow(0 4px 20px rgba(0,0,0,.6))' }} />
                ) : (
                  <Typography sx={{
                    fontWeight: 800, color: '#fff', mb: 1.5, lineHeight: 1.05,
                    textShadow: '0 4px 20px rgba(0,0,0,.6)', fontSize: { xs: 32, md: 48 },
                  }}>{displayTitle}</Typography>
                )}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', mb: 1.5 }}>
                  {seasonLabel ? (
                    <Chip size="small" label={seasonLabel}
                      sx={{ bgcolor: 'rgba(229,9,20,.92)', color: '#fff', fontWeight: 700 }} />
                  ) : null}
                  <Typography sx={{ color: 'grey.300', fontSize: 13.5, fontWeight: 650 }}>
                    {[selectedType === 'tv' ? 'Serie TV' : 'Film', displayYear].filter(Boolean).join(' · ')}
                  </Typography>
                  {previewData.vote_average > 0 ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
                      <StarIcon sx={{ fontSize: 15, color: '#fbbf24' }} />
                      <Typography sx={{ fontSize: 13.5, color: 'grey.300', fontWeight: 650 }}>
                        {Number(previewData.vote_average).toFixed(1)}
                      </Typography>
                    </Box>
                  ) : null}
                </Box>
                {displayDescription ? (
                  <Typography sx={{
                    color: 'grey.300', maxWidth: 560, lineHeight: 1.6, fontSize: 14.5, mb: 2.5,
                    overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box',
                    WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', textShadow: '0 2px 10px rgba(0,0,0,.6)',
                  }}>{displayDescription}</Typography>
                ) : null}
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }} aria-hidden="true">
                  <Button variant="contained" startIcon={<PlayArrowIcon />} tabIndex={-1}
                    sx={{ bgcolor: '#fff', color: '#000', fontWeight: 750, px: 3, borderRadius: 999, pointerEvents: 'none' }}>
                    Riproduci
                  </Button>
                  <Button variant="contained" startIcon={<InfoOutlinedIcon />} tabIndex={-1}
                    sx={{ bgcolor: 'rgba(109,109,110,.7)', color: '#fff', fontWeight: 650, px: 3, borderRadius: 999, pointerEvents: 'none' }}>
                    Altre info
                  </Button>
                </Box>
              </Box>
            </Box>
          </Fade>
        ) : (
          <Box sx={{ py: 8, px: 3, textAlign: 'center' }}>
            <MovieIcon sx={{ fontSize: 56, color: 'grey.700', mb: 1.5 }} />
            <Typography sx={{ color: 'grey.400' }}>
              Nessun titolo scelto: scegline uno qui sotto e l'anteprima compare subito.
            </Typography>
          </Box>
        )}
      </Paper>

      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,7fr) minmax(0,5fr)' }, alignItems: 'start' }}>
        {/* 2 · Scelta del titolo */}
        <Paper elevation={0} sx={panelSx}>
          <StepTitle step="1" title="Scegli il titolo" hint="Dal catalogo del sito, da TMDB o tra le idee di oggi" />
          <Tabs
            value={selectMode}
            onChange={(_, v) => setSelectMode(v)}
            sx={{ mb: 2.5, '& .MuiTab-root, & .DgTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 44 } }}
          >
            <Tab value="catalog" label={`Dal catalogo (${contents.length})`} />
            <Tab value="search" label="Cerca su TMDB" />
          </Tabs>

          {selectMode === 'catalog' ? (
            <>
              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
                <TextField
                  size="small"
                  placeholder="Cerca nel catalogo…"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  inputProps={{ 'data-testid': 'hero-catalog-search' }}
                  InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon sx={{ color: 'grey.500' }} /></InputAdornment>) }}
                  sx={{ flex: '1 1 220px' }}
                />
                {[['all', 'Tutti'], ['movie', 'Film'], ['tv', 'Serie TV']].map(([value, label]) => (
                  <Chip key={value} label={label} onClick={() => setCatalogType(value)}
                    sx={{
                      fontWeight: 700, alignSelf: 'center',
                      bgcolor: catalogType === value ? '#e50914' : 'rgba(255,255,255,0.07)',
                      color: catalogType === value ? '#fff' : 'grey.400',
                    }} />
                ))}
              </Box>
              {filteredContents.length === 0 ? (
                <Typography sx={{ color: 'grey.500', textAlign: 'center', py: 4 }} data-testid="hero-catalog-empty">
                  Nessun titolo del catalogo con questa ricerca.
                </Typography>
              ) : (
                <Box
                  data-testid="hero-content-select"
                  sx={{
                    display: 'grid', gap: 1.5, maxHeight: 520, overflowY: 'auto', pr: 0.5,
                    gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                  }}
                >
                  {filteredContents.map((content) => {
                    const title = content.tmdbData?.title || content.tmdbData?.name || `Titolo ${content.tmdbId}`;
                    const year = String(content.tmdbData?.release_date || content.tmdbData?.first_air_date || '').slice(0, 4);
                    return posterCard({
                      key: content.tmdbId,
                      testId: `hero-content-option-${content.tmdbId}`,
                      poster: content.tmdbData?.poster_path
                        ? tmdbService.getImageUrl(content.tmdbData.poster_path, 'w342') : null,
                      title,
                      meta: [content.type === 'tv' ? 'Serie TV' : 'Film', year].filter(Boolean).join(' · '),
                      selected: selectedContentId === String(content.tmdbId),
                      onClick: () => choose(String(content.tmdbId), content.type),
                    });
                  })}
                </Box>
              )}
            </>
          ) : (
            <>
              <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
                <Chip icon={<MovieIcon sx={{ fontSize: 16 }} />} label="Film"
                  onClick={() => setTmdbSearchType('movie')}
                  sx={{ fontWeight: 700, bgcolor: tmdbSearchType === 'movie' ? '#e50914' : 'rgba(255,255,255,0.07)', color: tmdbSearchType === 'movie' ? '#fff' : 'grey.400', '& .MuiChip-icon, & .DgChip-icon': { color: 'inherit' } }} />
                <Chip icon={<TvIcon sx={{ fontSize: 16 }} />} label="Serie TV"
                  onClick={() => setTmdbSearchType('tv')}
                  sx={{ fontWeight: 700, bgcolor: tmdbSearchType === 'tv' ? '#e50914' : 'rgba(255,255,255,0.07)', color: tmdbSearchType === 'tv' ? '#fff' : 'grey.400', '& .MuiChip-icon, & .DgChip-icon': { color: 'inherit' } }} />
              </Box>
              <TextField
                fullWidth size="small"
                placeholder={`Cerca ${tmdbSearchType === 'movie' ? 'un film' : 'una serie TV'} su TMDB…`}
                value={tmdbSearchQuery}
                onChange={(e) => setTmdbSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTmdbSearch()}
                inputProps={{ 'data-testid': 'hero-tmdb-search' }}
                InputProps={{
                  startAdornment: (<InputAdornment position="start"><SearchIcon sx={{ color: 'grey.500' }} /></InputAdornment>),
                  endAdornment: (
                    <InputAdornment position="end">
                      <Button size="small" onClick={handleTmdbSearch} disabled={tmdbSearching}
                        data-testid="hero-tmdb-search-btn" sx={{ color: '#ff5a63', fontWeight: 700, textTransform: 'none' }}>
                        {tmdbSearching ? <CircularProgress size={16} /> : 'Cerca'}
                      </Button>
                    </InputAdornment>
                  ),
                }}
              />
              {tmdbResults.length > 0 ? (
                <Box sx={{
                  display: 'grid', gap: 1.5, mt: 2,
                  gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                }} data-testid="hero-tmdb-results">
                  {tmdbResults.slice(0, 12).map((result) => {
                    const title = result.title || result.name || '';
                    const year = String(result.release_date || result.first_air_date || '').slice(0, 4);
                    return posterCard({
                      key: result.id,
                      testId: `hero-tmdb-option-${result.id}`,
                      poster: result.poster_path ? tmdbService.getImageUrl(result.poster_path, 'w342') : null,
                      title,
                      meta: [year, result.vote_average > 0 ? `★ ${Number(result.vote_average).toFixed(1)}` : ''].filter(Boolean).join(' · '),
                      selected: selectedContentId === String(result.id),
                      onClick: () => choose(String(result.id), tmdbSearchType),
                    });
                  })}
                </Box>
              ) : (
                <Typography sx={{ color: 'grey.500', fontSize: 13.5, mt: 2 }}>
                  Cerca un titolo anche se non è ancora nel catalogo: in home compaiono backdrop, logo e descrizione.
                </Typography>
              )}
            </>
          )}

          {/* Idee di oggi: già uscite e guardabili in Italia. */}
          <Box data-testid="hero-ideas" sx={{
            mt: 3, p: 2, borderRadius: 2.5,
            border: '1px solid rgba(229,9,20,0.28)',
            background: 'linear-gradient(135deg, rgba(229,9,20,0.12), rgba(168,18,127,0.06) 55%, rgba(0,0,0,0.25))',
          }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
              <AutoAwesomeIcon sx={{ color: '#ff5a63', fontSize: 20 }} />
              <Typography sx={{ fontWeight: 750, color: '#fff' }}>Idee per oggi</Typography>
            </Box>
            <Typography sx={{ color: 'grey.400', fontSize: 13, lineHeight: 1.55, mb: 2 }}>
              Il titolo più atteso o più visto del momento, già uscito e disponibile in Italia.
              Cambialo quando esce qualcosa di più importante (in media ogni 1-2 settimane).
            </Typography>
            {ideasLoading ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'grey.400', py: 1 }}>
                <CircularProgress size={18} sx={{ color: '#e50914' }} /> Sto cercando i titoli migliori…
              </Box>
            ) : !ideas?.groups?.length ? (
              <Typography sx={{ color: 'grey.500', fontSize: 13.5 }}>Suggerimenti non disponibili in questo momento.</Typography>
            ) : (
              <>
                {ideas.recommended ? (
                  <Box sx={{
                    display: 'flex', alignItems: 'center', gap: 2, p: 1.5, mb: 2, borderRadius: 2.5,
                    bgcolor: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.1)', flexWrap: 'wrap',
                  }}>
                    <Box component="img" src={`https://image.tmdb.org/t/p/w300${ideas.recommended.backdrop_path}`} alt=""
                      sx={{ width: 140, aspectRatio: '16/9', objectFit: 'cover', borderRadius: 1.5 }} />
                    <Box sx={{ flex: 1, minWidth: 170 }}>
                      <Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: '#ff6b78', textTransform: 'uppercase' }}>
                        Consigliato oggi
                      </Typography>
                      <Typography sx={{ color: '#fff', fontWeight: 750, fontSize: 17 }}>{ideas.recommended.title}</Typography>
                      <Typography sx={{ color: 'grey.400', fontSize: 13 }}>
                        {ideas.recommended.reason} · {ideas.recommended.type === 'tv' ? 'Serie TV' : 'Film'} · {String(ideas.recommended.release_date || '').slice(0, 4)} · voto {ideas.recommended.vote_average}
                      </Typography>
                    </Box>
                    <Button variant="contained" onClick={() => chooseIdea(ideas.recommended)}
                      data-testid="hero-idea-recommended"
                      sx={{ bgcolor: '#fff', color: '#000', fontWeight: 750, borderRadius: 999, textTransform: 'none' }}>
                      Metti in hero
                    </Button>
                  </Box>
                ) : null}
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                  {ideas.groups.map((group: any, index: number) => (
                    <Button key={group.key} size="small" onClick={() => setIdeasTab(index)}
                      sx={{
                        borderRadius: 999, px: 1.75, textTransform: 'none', fontWeight: 700,
                        color: ideasTab === index ? '#000' : '#fff',
                        bgcolor: ideasTab === index ? '#fff' : 'rgba(255,255,255,0.08)',
                        '&:hover': { bgcolor: ideasTab === index ? '#e6e6e6' : 'rgba(255,255,255,0.14)' },
                      }}>
                      {group.label} ({group.items.length})
                    </Button>
                  ))}
                </Box>
                <Typography sx={{ color: 'grey.500', fontSize: 13, mb: 1.5 }}>{ideas.groups[ideasTab]?.hint}</Typography>
                <Box sx={{ display: 'flex', gap: 1.5, overflowX: 'auto', pb: 1 }}>
                  {(ideas.groups[ideasTab]?.items || []).map((item: any) => (
                    <Box key={`${item.type}-${item.tmdbId}`} component="button" type="button"
                      onClick={() => chooseIdea(item)} title={`Metti «${item.title}» in hero`}
                      data-testid={`hero-idea-${item.tmdbId}`}
                      sx={{
                        flex: '0 0 200px', p: 0, textAlign: 'left', cursor: 'pointer', borderRadius: 2,
                        overflow: 'hidden', bgcolor: 'rgba(255,255,255,0.04)', color: '#fff', font: 'inherit',
                        border: String(item.tmdbId) === selectedContentId ? '2px solid #e50914' : '1px solid rgba(255,255,255,0.1)',
                        transition: 'transform .2s ease, border-color .2s ease',
                        '&:hover': { transform: 'translateY(-2px)', borderColor: 'rgba(255,255,255,0.35)' },
                      }}>
                      <Box component="img" src={`https://image.tmdb.org/t/p/w300${item.backdrop_path}`} alt="" loading="lazy"
                        sx={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', display: 'block' }} />
                      <Box sx={{ p: 1.25 }}>
                        <Typography noWrap sx={{ fontWeight: 700, fontSize: 14 }}>{item.title}</Typography>
                        <Typography sx={{ color: 'grey.500', fontSize: 12 }}>
                          {item.type === 'tv' ? 'Serie TV' : 'Film'} · {String(item.release_date || '').slice(0, 4)} · voto {item.vote_average} · popolarità {item.popularity}
                        </Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
              </>
            )}
          </Box>
        </Paper>

        {/* 3 · Personalizzazioni opzionali */}
        <Paper elevation={0} sx={panelSx}>
          <StepTitle step="2" title="Personalizza (facoltativo)" hint="Vuoto = titolo, descrizione e immagine originali" />
          <TextField fullWidth size="small" label="Titolo personalizzato"
            value={customTitle} onChange={(e) => setCustomTitle(e.target.value)}
            placeholder={previewData?.title || previewData?.name || ''}
            helperText="Se lo scrivi, in anteprima sostituisce il logo"
            sx={{ mb: 2 }} inputProps={{ 'data-testid': 'hero-custom-title' }} />
          <TextField fullWidth size="small" multiline rows={4} label="Descrizione personalizzata"
            value={customDescription} onChange={(e) => setCustomDescription(e.target.value)}
            placeholder="Lascia vuoto per la descrizione originale"
            sx={{ mb: 2 }} inputProps={{ 'data-testid': 'hero-custom-description' }} />
          <TextField fullWidth size="small" label="Etichetta (es. Stagione 3 disponibile)"
            value={seasonLabel} onChange={(e) => setSeasonLabel(e.target.value)}
            placeholder="Mostrata sotto il titolo, in rosso"
            sx={{ mb: 2 }} inputProps={{ 'data-testid': 'hero-season-label' }} />
          <TextField fullWidth size="small" label="Immagine di sfondo personalizzata (URL)"
            value={customBackdrop} onChange={(e) => setCustomBackdrop(e.target.value)}
            placeholder="https://… (vuoto = backdrop TMDB)"
            helperText="L'anteprima si aggiorna subito mentre scrivi"
            sx={{ mb: 1 }} inputProps={{ 'data-testid': 'hero-custom-backdrop' }} />
          {hasCustom ? (
            <Button size="small" startIcon={<RestartAltIcon />} onClick={resetCustom}
              data-testid="hero-reset-custom"
              sx={{ color: 'grey.400', textTransform: 'none', fontWeight: 650 }}>
              Torna ai testi originali
            </Button>
          ) : null}
          <Alert severity="info" sx={{ mt: 2.5 }}>
            Trailer e rotazione non si impostano qui: in home il trailer parte da solo dopo pochi
            secondi e la hero resta il titolo che pubblichi finché non lo cambi.
          </Alert>
        </Paper>
      </Box>

      {/* Barra salvataggio sempre visibile (sopra la barra telefono admin). */}
      <Box data-testid="hero-save-bar" sx={{
        position: 'sticky', bottom: { xs: 96, lg: 16 }, zIndex: 20, mt: 3,
        display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap',
        p: { xs: 1.75, md: 2 }, borderRadius: 999,
        border: '1px solid rgba(255,120,130,.4)',
        background: 'linear-gradient(160deg, rgba(255,255,255,.13), rgba(255,255,255,.04)), rgba(18,18,24,.94)',
        backdropFilter: 'blur(24px) saturate(180%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.3), 0 26px 60px rgba(0,0,0,.62), 0 14px 44px rgba(229,9,20,.4)',
      }}>
        <Box sx={{ flex: 1, minWidth: 180, pl: 1.5 }}>
          <Typography sx={{ color: '#fff', fontWeight: 750, fontSize: 15 }} noWrap>
            {displayTitle || 'Nessun titolo scelto'}
          </Typography>
          <Typography sx={{ color: isDirty ? '#fbbf24' : 'grey.500', fontSize: 12.5, fontWeight: 650 }}>
            {!selectedContentId
              ? 'Scegli un titolo per pubblicarlo in home'
              : isDirty
                ? 'Modifiche non salvate: in home c’è ancora la versione precedente'
                : 'È il titolo in home ora'}
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={saving ? <CircularProgress size={20} sx={{ color: '#fff' }} /> : <SaveIcon />}
          onClick={handleSave}
          disabled={saving || !selectedContentId || !isDirty}
          data-testid="hero-save-btn"
          sx={{
            py: 1.4, px: 3.5, borderRadius: 999, fontWeight: 800, textTransform: 'none', fontSize: 15,
            bgcolor: '#e50914', color: '#fff',
            boxShadow: '0 12px 32px rgba(229,9,20,.5)',
            '&:hover': { bgcolor: '#f6121d' },
            '&.Mui-disabled': { bgcolor: 'rgba(229,9,20,.35)', color: 'rgba(255,255,255,.75)' },
          }}
        >
          {saving ? 'Pubblico…' : isDirty ? 'Pubblica sul sito' : 'Già pubblicato'}
        </Button>
      </Box>

      <Snackbar open={snackbar.open} autoHideDuration={4500}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        <Alert severity={snackbar.severity} variant="filled" sx={{ borderRadius: 2 }} data-testid="hero-snackbar">
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default HeroPage;
