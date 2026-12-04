// @ts-nocheck
/**
 * Informativa su privacy e cookie. Descrive soltanto ciò che il sito fa davvero: se cambia
 * un'integrazione (nuovi servizi esterni, nuovi dati salvati) va aggiornata insieme al codice.
 */
import { Link } from "react-router-dom";
import "./privacy-page.css";

export const PRIVACY_UPDATED = "3 dicembre 2026";

export function Component() {
  return (
    <main className="pv" data-testid="privacy-page">
      <article className="pv__doc">
        <p className="pv__kicker">Informativa</p>
        <h1>Privacy e cookie</h1>
        <p className="pv__lead">
          doveguardarlo ti dice dove guardare film e serie in Italia. Per farlo raccoglie pochissimi dati: qui trovi
          quali, perché e per quanto tempo.
        </p>
        <p className="pv__meta">Ultimo aggiornamento: {PRIVACY_UPDATED}</p>

        <h2>Senza account</h2>
        <p>
          Puoi usare il catalogo senza registrarti. Non usiamo cookie di profilazione né pubblicità mirata, e non
          chiediamo il consenso perché non ce n'è bisogno: il sito salva solo dati tecnici e conteggi anonimi.
        </p>
        <ul>
          <li>
            <strong>Preferenze nel browser.</strong> Le piattaforme che hai scelto, la qualità video, gli avvisi già
            letti e simili restano nella memoria del tuo browser (localStorage). Non vengono inviati a noi e li
            cancelli svuotando i dati del sito.
          </li>
          <li>
            <strong>Conteggio delle visite.</strong> Contiamo pagine viste e visite per giorno, il tipo di dispositivo
            (computer, smartphone, tablet, TV) e il sito da cui arrivi. Salviamo solo totali giornalieri, senza
            indirizzo IP né altri identificativi, e li cancelliamo dopo 400 giorni.
          </li>
          <li>
            <strong>Cloudflare.</strong> Il sito è servito da Cloudflare, che misura il traffico in forma aggregata e
            senza cookie (Cloudflare Web Analytics).
          </li>
        </ul>

        <h2>Con un account</h2>
        <ul>
          <li>
            <strong>Dati del profilo:</strong> email, nome, password (salvata solo in forma cifrata, non leggibile),
            la tua lista, le piattaforme preferite, gli avvisi di uscita e di prezzo che attivi, le notifiche e,
            se lo colleghi, il tuo account Telegram per ricevere gli avvisi. Servono a farti accedere e a
            sincronizzare le preferenze tra i dispositivi. Restano finché non elimini l'account da{" "}
            <Link to="/account">Account</Link>: l'eliminazione cancella anche tutti questi dati e le richieste di
            assistenza.
          </li>
          <li>
            <strong>Sicurezza:</strong> per proteggere l'account registriamo accessi, tentativi falliti, cambi di
            password e attivazione della verifica in due passaggi, con indirizzo IP e browser. Questi registri si
            cancellano da soli dopo 400 giorni; i tentativi di accesso falliti dopo 15 minuti.
          </li>
          <li>
            <strong>Assistenza:</strong> i messaggi e gli allegati che ci invii dalla sezione Assistenza, per
            risponderti.
          </li>
        </ul>

        <h2>Servizi esterni</h2>
        <ul>
          <li>
            <strong>The Movie Database (TMDB)</strong> fornisce locandine e immagini, che il tuo browser scarica da
            image.tmdb.org.
          </li>
          <li>
            <strong>Trailer.</strong> I video arrivano dai server delle piattaforme che li pubblicano, per esempio Apple TV,
            oppure da YouTube nella versione «senza cookie» (youtube-nocookie.com) e da Vimeo con l'opzione «non
            tracciare». Le anteprime automatiche, anche quelle di YouTube, partono a pagina caricata e non partono se
            hai attivato «Riduci movimento» o il risparmio dati. Nella sezione «Trailer e video» della scheda i video di
            YouTube e Vimeo si caricano solo quando premi play.
          </li>
          <li>
            <strong>Render</strong> (server a Francoforte) ospita il sistema che gestisce account e catalogo.
          </li>
        </ul>
        <p>I caratteri tipografici sono serviti direttamente dal sito: il tuo browser non contatta Google Fonts.</p>

        <h2>I tuoi diritti</h2>
        <p>
          Puoi chiedere di vedere, correggere, esportare o cancellare i tuoi dati, oppure opporti a un trattamento,
          scrivendoci dalla sezione Assistenza del tuo account. Puoi anche presentare reclamo al Garante per la
          protezione dei dati personali (garanteprivacy.it).
        </p>
      </article>
    </main>
  );
}
