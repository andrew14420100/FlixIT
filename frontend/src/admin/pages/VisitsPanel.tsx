// @ts-nocheck
/**
 * Visite del sito negli ultimi giorni: contatori aggregati raccolti dal sito stesso, senza cookie
 * né dati personali (backend/services/site_stats.py). Per questo non distingue le persone: una
 * "visita" è una sessione di navigazione, non un visitatore unico.
 */
import { useEffect, useMemo, useState } from 'react';
import { adminAPI } from '../services/api';

const RANGES = [7, 30, 90];
const DEVICE_LABEL = { desktop: 'Computer', mobile: 'Smartphone', tablet: 'Tablet', tv: 'Smart TV' };
const nf = new Intl.NumberFormat('it-IT');

async function loadVisits(days) {
  const token = adminAPI.getToken();
  const res = await fetch(`/api/admin/visits?days=${days}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || 'Statistiche non disponibili');
  return data;
}

const dayLabel = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });

// Compatibilità con backend di produzione e nuovo: se una risposta è parziale (campi
// mancanti durante un aggiornamento), i totali devono comunque comparire invece di
// far sparire il pannello.
function normalizeVisits(raw) {
  const totals = raw?.totals || {};
  const visits = Number(totals.visits) || 0;
  const views = Number(totals.views) || 0;
  const days = Array.isArray(raw?.days) && raw.days.length
    ? raw.days.map((d) => ({ day: d?.day || new Date().toISOString().slice(0, 10), visits: Number(d?.visits) || 0, views: Number(d?.views) || 0 }))
    : [{ day: new Date().toISOString().slice(0, 10), visits, views }];
  return {
    days,
    totals: { visits, views },
    devices: raw?.devices || {},
    pages: Array.isArray(raw?.pages) ? raw.pages : [],
    referrers: Array.isArray(raw?.referrers) ? raw.referrers : [],
  };
}

export default function VisitsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    loadVisits(days).then((d) => alive && setData(normalizeVisits(d))).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [days]);

  const peak = useMemo(() => Math.max(1, ...(data?.days || []).map((d) => d.visits)), [data]);
  const deviceTotal = useMemo(() => Object.values(data?.devices || {}).reduce((a, b) => a + b, 0), [data]);

  return (
    <section className="dg-dash-card dg-visits" data-testid="visits-panel" aria-labelledby="dg-visits-title">
      <header className="dg-visits__head">
        <div>
          <h2 id="dg-visits-title">Visite al sito</h2>
          <p className="dg-dash-muted">Conteggio anonimo, senza cookie: ogni visita è una sessione di navigazione.</p>
        </div>
        <div className="dg-visits__range" role="group" aria-label="Periodo">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={days === r} onClick={() => setDays(r)}>{r} giorni</button>
          ))}
        </div>
      </header>

      {error ? <p className="dg-dash-muted">{error}</p> : !data ? <p className="dg-dash-muted">Caricamento…</p> : (
        <>
          <dl className="dg-visits__totals" data-testid="visits-totals">
            <div><dt>Visite</dt><dd data-testid="visits-total">{nf.format(data.totals.visits)}</dd></div>
            <div><dt>Pagine viste</dt><dd>{nf.format(data.totals.views)}</dd></div>
            <div><dt>Pagine per visita</dt><dd>{data.totals.visits ? (data.totals.views / data.totals.visits).toLocaleString('it-IT', { maximumFractionDigits: 1 }) : '–'}</dd></div>
          </dl>

          {data.totals.views === 0 ? (
            <p className="dg-dash-muted">Nessuna visita registrata in questo periodo. Il conteggio è attivo dalla versione 2.23.1.</p>
          ) : (
            <>
              <div className="dg-visits__chart" role="img" aria-label={`Visite al giorno dal ${dayLabel(data.days[0].day)} a oggi`}>
                {data.days.map((d) => (
                  <span key={d.day} style={{ height: `${Math.max(2, (d.visits / peak) * 100)}%` }} title={`${dayLabel(d.day)}: ${d.visits} visite, ${d.views} pagine`} />
                ))}
              </div>
              <div className="dg-visits__axis"><span>{dayLabel(data.days[0].day)}</span><span>oggi</span></div>

              <div className="dg-visits__cols">
                <div>
                  <h3>Dispositivi</h3>
                  <ul className="dg-visits__list">
                    {Object.entries(DEVICE_LABEL).map(([key, label]) => {
                      const n = data.devices[key] || 0;
                      const pct = deviceTotal ? Math.round((n / deviceTotal) * 100) : 0;
                      return <li key={key}><span>{label}</span><i style={{ width: `${pct}%` }} /><b>{pct}%</b></li>;
                    })}
                  </ul>
                </div>
                <div>
                  <h3>Pagine più viste</h3>
                  <ol className="dg-visits__rank">
                    {data.pages.slice(0, 8).map((p) => <li key={p.path}><code>{p.path}</code><b>{nf.format(p.views)}</b></li>)}
                  </ol>
                </div>
                <div>
                  <h3>Da dove arrivano</h3>
                  {data.referrers.length ? (
                    <ol className="dg-visits__rank">
                      {data.referrers.slice(0, 8).map((r) => <li key={r.host}><span>{r.host}</span><b>{nf.format(r.visits)}</b></li>)}
                    </ol>
                  ) : <p className="dg-dash-muted">Quasi tutte le visite sono dirette (indirizzo digitato, app o segnalibro).</p>}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
