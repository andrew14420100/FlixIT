// @ts-nocheck
import { CustomGenre } from "src/types/Genre";

// Le richieste a TMDB passano dal backend del sito, che aggiunge la chiave: il browser non la vede mai.
export const API_ENDPOINT_URL = "/api/tmdb";

export const MAIN_PATH = {
  root: "",
  browse: "browse",
  genreExplore: "genre",
  watch: "watch",
  detail: "detail",
};

export const ARROW_MAX_WIDTH = 40;
export const COMMON_TITLES: CustomGenre[] = [
  { name: "Film Popolari", apiString: "popular" },
  { name: "Film Più Votati", apiString: "top_rated" },
];

export const TV_TITLES: CustomGenre[] = [
  { name: "Serie TV Popolari", apiString: "popular" },
  { name: "Serie TV Più Votate", apiString: "top_rated" },
  { name: "In Onda Oggi", apiString: "airing_today" },
  { name: "In Onda Questa Settimana", apiString: "on_the_air" },
];

export const YOUTUBE_URL = "https://www.youtube.com/watch?v=";
export const APP_BAR_HEIGHT = 80;

export const INITIAL_DETAIL_STATE = {
  id: undefined,
  mediaType: undefined,
  mediaDetail: undefined,
};
