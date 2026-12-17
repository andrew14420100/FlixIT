// @ts-nocheck
/**
 * Termini di utilizzo. Descrivono soltanto ciò che il sito fa davvero
 * (account, Premium a pagamento una tantum, catalogo): se cambia il
 * funzionamento, vanno aggiornati insieme al codice, come la Privacy.
 */
import { Link } from "react-router-dom";
import "./privacy-page.css";

export const TERMS_UPDATED = "15 dicembre 2026";

export function Component() {
  return (
    <main className="pv" data-testid="terms-page">
      <article className="pv__doc">
        <p className="pv__kicker">Termini</p>
        <h1>Termini di utilizzo</h1>
        <p className="pv__lead">
          doveguardarlo ti dice dove guardare film e serie in Italia e ti fa guardare il suo catalogo.
          Usando il sito accetti queste regole semplici.
        </p>
        <p className="pv__meta">Ultimo aggiornamento: {TERMS_UPDATED}</p>

        <h2>Il servizio</h2>
        <p>
          Il catalogo, le schede dei titoli e le pagine delle piattaforme servono a scoprire dove un film o una
          serie è disponibile in Italia. La disponibilità dei singoli titoli sulle piattaforme può cambiare nel
          tempo: i marchi citati (Netflix, Prime Video, HBO Max e gli altri) appartengono ai rispettivi
          proprietari e non implicano un rapporto con loro.
        </p>

        <h2>Account</h2>
        <ul>
          <li>L'account è personale: usa un'email tua e una password che non usi altrove.</li>
          <li>Sei responsabile dell'attività svolta con il tuo account; se sospetti un accesso non tuo, cambia subito la password da <Link to="/account">Account</Link> e avvisaci dall'Assistenza.</li>
          <li>Puoi eliminare l'account in qualsiasi momento da <Link to="/account">Account</Link>: l'eliminazione cancella anche i tuoi dati, come descritto nell'<Link to="/privacy">informativa privacy</Link>.</li>
        </ul>

        <h2>Premium</h2>
        <ul>
          <li><strong>Pagamento una tantum.</strong> Paghi una sola volta il periodo scelto (1, 3, 6 o 12 mesi): non c'è rinnovo automatico e alla scadenza Premium termina da solo.</li>
          <li><strong>Attivazione.</strong> Premium si attiva appena il pagamento viene confermato; se sei già Premium, il nuovo periodo si aggiunge a quello rimasto.</li>
          <li><strong>Piani.</strong> Con lo Sconto Natale il piano da 1 mese costa Base 3,99 € invece di 4,99 €, Pro 6,49 € invece di 7,99 € e Unlimited 9,99 € invece di 11,99 €; le durate da 3, 6 e 12 mesi restano invariate. Base guarda fino a 720p su 1 dispositivo con 1 pubblicità a contenuto, senza download e novità dopo 24 ore; Pro fino a 1080p su 2 dispositivi, senza pubblicità, con download fino a 1080p e novità dopo 24 ore; Unlimited fino a 4K su dispositivi illimitati, senza pubblicità, con download fino a 2K e novità subito, prime 24 ore solo per te. Unlimited Cinema è un’opzione separata da 59,99 € in una sola rata annuale (12 mesi), acquistabile solo con Unlimited attivo, per il download 4K UHD MKV originale quando disponibile; rinnovo manuale annuale, nessun addebito automatico. Il piano gratuito ha novità dopo 24 ore. La qualità effettiva dipende anche dal titolo e dalla connessione.</li>
          <li><strong>Pagamenti.</strong> Carta sulle pagine protette di Stripe, oppure PayPal quando è attivo: i dati della carta non passano dai nostri server.</li>
          <li><strong>Problemi con un pagamento.</strong> Se hai pagato e Premium non si è attivato, scrivici dall'Assistenza del tuo account indicando data e importo: verifichiamo e sistemiamo.</li>
        </ul>

        <h2>Uso corretto</h2>
        <ul>
          <li>Non usare il sito per attività illegali, non tentare di accedere ad account altrui e non interferire con il funzionamento del servizio.</li>
          <li>Non condividere l'account oltre i limiti di dispositivi del tuo piano.</li>
          <li>Possiamo sospendere account che violano queste regole in modo evidente o ripetuto.</li>
        </ul>

        <h2>Contenuti e disponibilità</h2>
        <p>
          Locandine, immagini e informazioni sui titoli arrivano da The Movie Database (TMDB) e dalle piattaforme
          che li pubblicano. Facciamo il possibile per tenere tutto aggiornato, ma titoli, date e disponibilità
          possono cambiare senza preavviso e il servizio può essere temporaneamente non disponibile per
          manutenzione o guasti.
        </p>

        <h2>Privacy</h2>
        <p>
          Quali dati raccogliamo e perché è spiegato nell'<Link to="/privacy">informativa privacy e cookie</Link>,
          che fa parte di questi termini.
        </p>

        <h2>Modifiche e contatti</h2>
        <p>
          Se cambiamo questi termini in modo importante, aggiorniamo la data in alto e lo segnaliamo sul sito.
          Per qualsiasi domanda usa l'Assistenza dal tuo <Link to="/account">account</Link>.
        </p>
      </article>
    </main>
  );
}

export default Component;
