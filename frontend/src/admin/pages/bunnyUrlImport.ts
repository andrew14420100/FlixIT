// @ts-nocheck
const VIDEO_EXTENSIONS = [".mp4", ".mkv", ".mov", ".webm", ".m4v", ".avi"];

function urlError(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return "URL non valido";
  }
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
    return "serve un URL http o https valido";
  }
  if (parsed.username || parsed.password) return "l'URL non deve contenere credenziali";
  const host = parsed.hostname.toLowerCase();
  if (host === "altapremium.tv" || host.endsWith(".altapremium.tv")) {
    return "questa sorgente non è accettata";
  }
  if (!VIDEO_EXTENSIONS.some((ext) => decodeURIComponent(parsed.pathname).toLowerCase().endsWith(ext))) {
    return "serve il link diretto al file, non la pagina/player";
  }
  return "";
}

/**
 * Parsing delle righe incollate nello Studio.
 * Ogni riga: `Titolo | https://.../file.mp4` oppure solo URL.
 * Con titolo base + stagione, gli URL senza titolo diventano SxxExx in sequenza.
 */
export function parseBunnyUrlImport(text, { baseTitle = "", season = "", startEpisode = 1 } = {}) {
  const base = String(baseTitle || "").trim().replace(/\s+/g, " ");
  const seasonText = String(season ?? "").trim();
  const seasonNumber = seasonText === "" ? null : Number(seasonText);
  const start = Number(startEpisode) || 1;
  const errors = [];
  if (seasonNumber !== null && (!Number.isInteger(seasonNumber) || seasonNumber < 1 || seasonNumber > 99)) {
    errors.push({ line: 0, message: "La stagione deve essere un numero da 1 a 99." });
  }
  if (!Number.isInteger(start) || start < 1 || start > 9999) {
    errors.push({ line: 0, message: "L'episodio iniziale deve essere un numero da 1 a 9999." });
  }
  if (base.length > 190) {
    errors.push({ line: 0, message: "Il titolo base è troppo lungo." });
  }

  const rows = String(text || "")
    .split(/\r?\n/)
    .map((raw, index) => ({ raw: raw.trim(), line: index + 1 }))
    .filter((row) => row.raw);
  const items = [];
  let episode = start;

  rows.forEach(({ raw, line }) => {
    let title = "";
    let url = raw;
    const separator = raw.indexOf("|");
    if (separator >= 0) {
      title = raw.slice(0, separator).trim().replace(/\s+/g, " ");
      url = raw.slice(separator + 1).trim();
    }
    if (!url) {
      errors.push({ line, message: `Riga ${line}: manca l'URL del file.` });
      return;
    }
    const problem = urlError(url);
    if (problem) {
      errors.push({ line, message: `Riga ${line}: ${problem}.` });
      return;
    }
    if (!title) {
      if (base && seasonNumber !== null && Number.isInteger(seasonNumber)) {
        if (episode > 9999) {
          errors.push({ line, message: `Riga ${line}: numero episodio troppo alto.` });
          return;
        }
        title = `${base} S${String(seasonNumber).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
        episode += 1;
      } else if (base && rows.length === 1) {
        title = base;
      } else if (base) {
        errors.push({ line, message: `Riga ${line}: indica la stagione oppure un titolo per ogni riga.` });
        return;
      } else {
        errors.push({ line, message: `Riga ${line}: manca il titolo (usa "Titolo | URL" o il titolo base).` });
        return;
      }
    }
    if (title.length > 200) {
      errors.push({ line, message: `Riga ${line}: titolo troppo lungo (massimo 200 caratteri).` });
      return;
    }
    items.push({ title, url, line });
  });

  if (items.length > 200) {
    errors.push({ line: 0, message: "Massimo 200 link per invio." });
  }
  return { items, errors, totalLines: rows.length };
}
