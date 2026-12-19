// @ts-nocheck
/**
 * Versione del sito e note di rilascio.
 *
 * Regola (versionamento semantico) a ogni modifica:
 *  - PATCH  (1.3.0 -> 1.3.1): correzioni e ritocchi che non aggiungono funzioni;
 *  - MINOR  (1.3.0 -> 1.4.0): nuove funzioni o miglioramenti visibili;
 *  - MAJOR  (1.x.x -> 2.0.0): rifacimenti completi del sito o di una sua parte principale.
 * Aggiungere sempre la nuova voce IN CIMA a RELEASES (la prima è la versione corrente),
 * con releasedAt = data e ora esatte del rilascio: da lì la campanella calcola "x min fa".
 */

export const RELEASES = [
  { version: "2.49.6", releasedAt: "2026-12-18T23:36:00Z", title: "Nessun bordo grigio dietro hover", changes: [{ text: "Dietro la scheda hover ingrandita resta solo lo sfondo della pagina: via anche bordi e didascalia della locandina originale.", kind: "fix" }] },
  {
    version: "2.49.5",
    releasedAt: "2026-12-18T23:05:00Z",
    title: "Hover come prima, senza riquadro grigio",
    changes: [
      { text: "L'anteprima hover torna come prima: si ingrandisce dal poster, ma dietro resta lo sfondo della pagina senza riquadro grigio scuro.", kind: "fix" },
    ],
  },
  {
    version: "2.49.4",
    releasedAt: "2026-12-18T22:39:00Z",
    title: "Anteprime hover centrate e card senza oscuramento",
    changes: [
      { text: "Le anteprime hover delle locandine sono centrate sul poster e proporzionate alla card; la copertina originale si nasconde senza lasciare riquadri grigi.", kind: "fix" },
      { text: "Le altre card della fila restano luminose durante l'anteprima.", kind: "fix" },
    ],
  },
  {
    version: "2.49.3",
    releasedAt: "2026-12-17T19:10:54Z",
    title: "Logo Hero e menu download corretti davvero",
    changes: [
      { text: "Nella **Hero** il **logo ufficiale** resta visibile sopra trailer e backdrop su telefono e computer; a fine trailer la copertina titolata non crea più **doppioni** con il nome scritto.", kind: "fix" },
      { text: "Il menu **Scarica** su computer si ribalta e si adatta allo schermo: **720p, 1080p, 2K e 4K UHD MKV** restano interamente sopra Trailer, cast e altre sezioni.", kind: "fix" },
    ],
  },
  {
    version: "2.49.2",
    releasedAt: "2026-12-17T18:12:52Z",
    title: "Pulsante Scarica, qualità e logo Hero corretti",
    changes: [
      { text: "Il pulsante **Scarica** è rifatto nello stile della home e della scheda: **vetro nero e bianco con accento rosso**, stessa altezza delle altre azioni su film e serie, tessera grande sugli episodi e controllo coerente nel player.", kind: "improve" },
      { text: "La scelta qualità **720p, 1080p, 2K e 4K UHD MKV** si apre sempre sopra pagina, header e barra inferiore: sul telefono è un foglio grande e toccabile sopra la barra, su computer un pannello ancorato che non esce dallo schermo, anche nel player a schermo intero.", kind: "fix" },
      { text: "Nella **Hero** torna il **logo ufficiale del titolo** su telefono e computer, anche sopra il trailer; il nome scritto normale resta solo quando il logo non esiste, senza doppioni.", kind: "fix" },
    ],
  },
  {
    version: "2.49.1",
    releasedAt: "2026-12-17T16:05:03Z",
    title: "Download 2K reale per Unlimited",
    changes: [
      { text: "Il download **2K** ora funziona davvero per **Unlimited e admin**: il server prepara un **MP4** dalla rendition 1440p senza ricodifica e senza esporre link Bunny o HLS. Restano **720p/1080p** per Pro e **4K UHD MKV** con Unlimited Cinema.", kind: "fix" },
    ],
  },
  {
    version: "2.49.0",
    releasedAt: "2026-12-17T14:24:59Z",
    title: "Phantom/Solana Pay, download per qualità e Unlimited Cinema MKV",
    changes: [
      { text: "**Crypto Phantom**: in admin basta l'**indirizzo pubblico** Solana, link HTTPS facoltativo. Checkout con **QR Solana Pay USDC**, pulsante Phantom, copia indirizzo/importo, cambio EUR/USDC con scadenza e verifica on-chain. **Mainnet reale resta bloccata** finché non viene abilitata lato server; Devnet è solo collaudo.", kind: "major" },
      { text: "Il pulsante **Scarica** mostra le qualità reali **720p, 1080p, 2K e 4K UHD MKV**, con blocchi e upsell chiari secondo il piano. Nome file: **film + qualità**, **serie + stagione/episodio + qualità**.", kind: "major" },
      { text: "Nuova opzione **Unlimited Cinema** da **59,99 € in una sola rata annuale** (12 mesi, rinnovo manuale), acquistabile solo con **Unlimited attivo**, per il download **4K UHD MKV originale** quando disponibile. Unlimited include download fino a **2K**; admin inclusa.", kind: "major" },
    ],
  },
  {
    version: "2.48.10",
    releasedAt: "2026-12-17T03:23:45Z",
    title: "Hero del telefono a tutto spazio, niente metà vuota",
    changes: [
      { text: "Sul telefono la **Hero** è piena: copertina e trailer riempiono **tutta la card** con il logo visibile e la luce ambientale, senza più la **metà grigia vuota** sotto l'immagine.", kind: "fix" },
      { text: "Meta e pulsanti **Guarda** e **Info** stanno sopra l'immagine in basso, leggibili grazie al velo scuro solo nella parte inferiore.", kind: "improve" },
    ],
  },
  {
    version: "2.48.9",
    releasedAt: "2026-12-17T02:19:00Z",
    title: "Numeri Top 10 davvero piccoli e titolo Catalogo grande",
    changes: [
      { text: "Nella **Top 10** i numeri sono ora **davvero piccoli**, circa **metà altezza del poster**, ben visibili a sinistra senza coprire la locandina.", kind: "fix" },
      { text: "Il titolo **Catalogo** è grande e coerente anche aprendo la pagina **direttamente**, non solo arrivando dal menu.", kind: "fix" },
    ],
  },
  {
    version: "2.48.8",
    releasedAt: "2026-12-17T01:58:44Z",
    title: "Admin riordinato, sezione Criptovalute e Account nuovo",
    changes: [
      { text: "**Admin riordinato**: stesso stile, ma menu e sezioni disposti in gruppi chiari — **Home, Contenuti, Persone, Premium e pagamenti, Sistema**.", kind: "improve" },
      { text: "Via dall'admin **Pagine speciali**, **Menu del sito** e **Sezioni home**, che non gestivano nulla.", kind: "fix" },
      { text: "Nuova sezione **Criptovalute** ben visibile in admin: link di pagamento, rete, valuta, indirizzo pubblico e attivazione, con le richieste crypto in attesa. Anche **Pagamenti** è di nuovo raggiungibile.", kind: "major" },
      { text: "Sezione **Hero** dell'admin rifatta: anteprima grande come in home, scelta del titolo con locandine, personalizzazione con anteprima dal vivo e pubblicazione evidente.", kind: "major" },
      { text: "**Account** rifatto in layout e stile: testata profilo grande, sezioni ordinate e colori **rosso e bianco** come la home.", kind: "major" },
      { text: "**Catalogo** con i colori del sito: via il viola, restano **rosso, bianco e nero**.", kind: "fix" },
    ],
  },
  {
    version: "2.48.7",
    releasedAt: "2026-12-17T01:14:02Z",
    title: "Hero grande, admin evidente e pagamenti crypto",
    changes: [
      { text: "**Hero di nuovo grande** su desktop e telefono: copertina intera con logo, trailer dopo pochi secondi e luce ambientale che si muove con i colori del contenuto.", kind: "major" },
      { text: "Nella **Top 10** i numeri sono **ancora più piccoli delle card**, ben visibili a sinistra con solo una piccola parte sotto il poster.", kind: "fix" },
      { text: "**Admin e centro notifiche** davvero in stile home: glow rosso e viola, vetro luminoso, dropdown coerenti e notifiche a tutto schermo sul telefono.", kind: "major" },
      { text: "**Richiedi un titolo** arricchita ai lati con locandine ed effetti della home, restando chiarissimo che è la pagina per **richiedere un titolo**.", kind: "improve" },
      { text: "Corretto il bug **Premium**: selezionando un piano le altre card **non scompaiono più**.", kind: "fix" },
      { text: "Nuovi **pagamenti in criptovalute**: dall'admin si impostano link, rete, valuta e indirizzo pubblico, e in Premium compare l'opzione **Crypto**.", kind: "major" },
      { text: "**Catalogo** più bello e ordinato, con poster più grandi e filtri leggibili; dal menu via **Film** e **Serie TV**.", kind: "improve" },
    ],
  },
  {
    version: "2.48.6",
    releasedAt: "2026-12-16T22:26:12Z",
    title: "Admin, profilo e pagine rifatti",
    changes: [
      { text: "**Admin rifatto da zero** nello stile della home: nuova testata e navigazione di vetro, dropdown animati, barra mobile e tutte le sezioni coerenti.", kind: "major" },
      { text: "**Richiedi un titolo** è semplice e ordinata: **cerca e scegli**, poi **invia**; sotto trovi i titoli già richiesti da sostenere.", kind: "major" },
      { text: "Nella **Top 10** i numeri sono più piccoli delle card e ben visibili a sinistra, con solo una piccola parte sotto il poster; il numero **1** non è più nascosto.", kind: "fix" },
      { text: "La **Hero** ha la luce ambientale viva che si muove con i colori del contenuto e del trailer; sul telefono è come sul desktop in modalità mobile, con copertina intera e logo visibile.", kind: "major" },
      { text: "**Centro notifiche** rifatto e ordinato, con le notifiche da leggere in evidenza.", kind: "improve" },
      { text: "**Account e profilo** rifatti: alla prima registrazione scegli **nome e icona** come su Netflix, con **48 avatar** disponibili.", kind: "major" },
      { text: "Scheda serie: **dropdown stagioni** a griglia leggibile anche con **25 stagioni** e numeri episodio grandi a sinistra dell'immagine.", kind: "improve" },
      { text: "La finestra **Novità** tiene sempre visibile il pulsante **Ho capito**.", kind: "fix" },
    ],
  },
  {
    version: "2.48.5",
    releasedAt: "2026-12-16T19:09:50Z",
    title: "Richiedi un titolo, Hero mobile e card più chiare",
    changes: [
      { text: "**Richiedi un titolo** è rifatta a tutta larghezza nello stile della home: cerca e scegli il titolo, invialo e sostieni quelli **già richiesti**, senza muri di testo.", kind: "major" },
      { text: "Nel menu del telefono **Richiedi** si vede subito nella barra in basso, senza scorrere.", kind: "improve" },
      { text: "La **Hero del telefono** non è più una scatola rettangolare: copertina intera a tutta larghezza con fondo curvo, trailer dopo pochi secondi e luce ambientale.", kind: "major" },
      { text: "Sulle card la **qualità reale** come **4K UHD** è la cosa più evidente; la novità è piccola e discreta, con **Solo Unlimited** in anteprima e niente doppioni.", kind: "improve" },
      { text: "Nella **Top 10** i poster sono grandi come nelle altre sezioni e i numeri hanno la stessa altezza delle card, a filo sopra e sotto.", kind: "fix" },
      { text: "Il menu del **profilo** è più semplice: Premium, Account, La mia lista, Impostazioni ed Esci, con icone coerenti.", kind: "improve" },
    ],
  },
  {
    version: "2.48.4",
    releasedAt: "2026-12-16T08:59:20Z",
    title: "Piattaforme coerenti e Top 10 completa",
    changes: [
      { text: "La **Top 10 in Italia oggi** mostra sempre **10 titoli** con numeri da **1 a 10**: se una locandina non è pronta entra il titolo successivo in classifica, senza card mancanti né numeri saltati.", kind: "fix" },
      { text: "Nelle file **piattaforme** ogni card dichiara la piattaforma della sua fila: un titolo presente su più piattaforme non mostra più il nome di un'altra.", kind: "fix" },
      { text: "Le file contengono solo titoli del catalogo davvero disponibili in Italia su quella piattaforma, senza riempimenti: se una piattaforma ha un solo titolo, la fila ne mostra uno.", kind: "fix" },
      { text: "Corretto uno spazio mancante nella pagina **Premium**: «prime 24 ore solo per te (con Base e Pro novità dopo 24 ore)».", kind: "fix" },
    ],
  },
  {
    version: "2.48.3",
    releasedAt: "2026-12-16T02:29:19Z",
    title: "Admin come la home, download vero e Sconto Natale",
    changes: [
      { text: "**Richiedi un titolo** è più ricca: come funziona, statistiche reali e lista dei **titoli già richiesti** con stati e sostegni.", kind: "major" },
      { text: "L'**Admin** è ora davvero nello stesso stile della home: vetro scuro, rosso, dropdown, effetti e animazioni in tutte le sezioni.", kind: "major" },
      { text: "Il **download** scarica il file direttamente in Chrome: niente più link da copiare e niente link HLS.", kind: "major" },
      { text: "Player più stabile alla **massima qualità del piano**, senza cali inutili nei primi secondi.", kind: "improve" },
      { text: "File **piattaforme** con soli titoli reali di quella piattaforma, via il blocco in evidenza con «Scopri di più» e **Top 10** con numeri più grandi e poster grandi come gli altri.", kind: "improve" },
      { text: "**Sconto Natale solo sul mensile**: Base 3,99 €, Pro 6,49 €, Unlimited 9,99 €. Percentuali durate reali e **4K** scritto giusto.", kind: "major" },
      { text: "Unlimited: **Novità subito, prime 24 ore solo per te**. Base e Pro: **Novità dopo 24 ore**.", kind: "improve" },
      { text: "La **Hero** passa dalla copertina al trailer senza fotogramma nero.", kind: "fix" },
    ],
  },
  {
    version: "2.48.2",
    releasedAt: "2026-12-16T01:30:50Z",
    title: "Qualità reale senza effetto motion blur",
    changes: [
      { text: "Il player mostra la **qualità reale** del contenuto: **4K UHD** solo quando la rendition 4K esiste davvero, altrimenti **1440p** o la migliore disponibile.", kind: "improve" },
      { text: "La riproduzione parte dal **massimo consentito dal piano** anche su Safari e non resta più bloccata a **1080p** quando il piano viene riconosciuto dopo l'avvio.", kind: "improve" },
      { text: "Rimossi **blur, zoom e dissolvenze lunghe** dai video: niente più effetto **motion blur** su contenuti, trailer e anteprime.", kind: "improve" },
      { text: "Nel pannello **Admin** la sezione **Team** torna visibile a **superadmin e amministratore completo** anche durante l'aggiornamento del sito, mentre l'editor continua a vedere solo le sue sezioni.", kind: "fix" },
    ],
  },
  {
    version: "2.48.1",
    releasedAt: "2026-12-16T00:32:19Z",
    title: "Permessi admin corretti per ogni ruolo",
    changes: [
      { text: "Nel pannello **Admin** ogni ruolo vede solo le sezioni che gli spettano: l'editor non vede più **Utenti** e **Team**, mentre l'amministratore completo mantiene gli stessi poteri del superadmin.", kind: "improve" },
    ],
  },
  {
    version: "2.48.0",
    releasedAt: "2026-12-15T23:28:15Z",
    title: "Sezioni home, Hero luminosa, Premium e download",
    changes: [
      { text: "Nuova sezione **Richiedi un titolo** nel menu: cerca il film o la serie che manca, richiedilo e segui lo stato della richiesta finché non viene aggiunto.", kind: "major" },
      { text: "In home tornano **tutte le sezioni**: Appena aggiunti, Continua a guardare, I titoli del momento, **Top 10**, generi e piattaforme.", kind: "major" },
      { text: "La **Hero** mostra prima la copertina orizzontale intera in alta risoluzione con logo già incorporato, poi dopo pochi secondi parte il trailer con **luce ambientale** che si colora come i LED dietro il monitor.", kind: "major" },
      { text: "Nuovo **Premium**: Base fino a 720p, Pro fino a 1080p con download, Unlimited fino a 4K con download e **novità subito, prime 24 ore solo per te**.", kind: "major" },
      { text: "Film ed episodi si possono **scaricare** secondo il piano, e l'**Admin** è rifatto nello stesso stile del sito.", kind: "major" },
    ],
  },
  {
    version: "2.47.1",
    releasedAt: "2026-12-15T21:17:21Z",
    title: "Ricerca Catalogo leggibile",
    changes: [
      { text: "Nel **Catalogo** la lente non copre più la scritta **“Cerca un film o una serie”**, da computer e da telefono.", kind: "improve" },
    ],
  },
  {
    version: "2.47.0",
    releasedAt: "2026-12-15T20:40:00Z",
    title: "Design rifatto in tutto il sito, card telefono più grandi",
    changes: [
      { text: "Da telefono le **locandine sono molto più grandi** in home, Catalogo, Top 10 e Titoli simili: si leggono meglio e niente più tagli a destra.", kind: "major" },
      { text: "Hero più luminose e leggibili, barra inferiore che non copre più pulsanti e card, header e tab con fondo pieno e caricamenti con sagome ordinate invece di schermate nere.", kind: "major" },
      { text: "Card con **titolo, anno e piattaforma** sotto la locandina, badge più discreti, generi in italiano e sezioni con pochi titoli presentate con card larghe eleganti.", kind: "major" },
      { text: "La pagina resta **statica**, senza ingrandirsi o rimpicciolirsi da sola, e Catalogo e tutte le pagine principali sono **ben centrate**.", kind: "major" },
      { text: "Premium in nero/rosso con accento oro e neve dietro i testi, pagine piattaforma più ricche, login più pulito e nuova pagina **Termini**.", kind: "major" },
    ],
  },
  {
    version: "2.46.0",
    releasedAt: "2026-12-15T20:01:58Z",
    title: "I film con anno sbagliato nel nome entrano da soli",
    changes: [
      { text: "I contenuti caricati con **anno sbagliato nel nome file** o suffissi come **_t1** vengono riconosciuti e compaiono in catalogo da soli, senza rinominare niente.", kind: "major" },
    ],
  },
  {
    version: "2.45.0",
    releasedAt: "2026-12-15T19:53:07Z",
    title: "Salta intro stabile e scheda telefono rifatta",
    changes: [
      { text: "**Salta intro** e **Salta** non lampeggiano più: compaiono una volta, restano stabili per tutto l'intervallo e spariscono una volta sola, con un nuovo pulsante elegante in vetro scuro.", kind: "major" },
      { text: "La card del **prossimo episodio** ai titoli di coda è ridisegnata: miniatura, titolo, anello col conto alla rovescia e pulsanti **Guarda ora** e **Annulla** ben chiari.", kind: "major" },
      { text: "La **scheda da telefono** è rifatta sotto l'immagine: crediti compatti e ordinati, tab con fondo pieno che non lasciano scorrere il contenuto dietro, trailer interi e leggibili e **Titoli simili** senza vuoti neri né tagli dalla barra inferiore.", kind: "major" },
    ],
  },
  {
    version: "2.44.0",
    releasedAt: "2026-12-15T17:36:29Z",
    title: "Salta intro automatico, prossimo ai titoli di coda",
    changes: [
      { text: "**Salta intro** ora si attiva da solo: i tempi vengono rilevati automaticamente e il pulsante compare nel player senza ricaricare la pagina.", kind: "major" },
      { text: "Il **prossimo episodio** parte ai **titoli di coda**, con conto alla rovescia di 3 secondi: puoi guardare subito o annullare e restare sui crediti.", kind: "major" },
      { text: "Il rilevamento è automatico ma non infallibile: se un tempo è leggermente fuori posto, **Annulla** ferma il passaggio per quell'episodio.", kind: "improve" },
    ],
  },
  {
    version: "2.43.0",
    releasedAt: "2026-12-15T16:25:31Z",
    title: "Prossimo episodio, salta intro e recap",
    changes: [
      { text: "A fine episodio parte il **conto alla rovescia di 3 secondi** per il **prossimo episodio**, anche della stagione dopo: puoi guardare subito o annullare.", kind: "major" },
      { text: "Quando sono impostati i tempi, nel player compaiono **Salta** per il recap e **Salta intro** per andare dritto alla storia.", kind: "major" },
      { text: "Cambiando episodio il player resta a **schermo intero**, e il **titolo** in alto vicino alla freccia è più grande e leggibile.", kind: "improve" },
    ],
  },
  {
    version: "2.42.0",
    releasedAt: "2026-12-15T15:12:04Z",
    title: "Top 10 e card come nelle foto",
    changes: [
      { text: "I **numeri della Top 10** sono enormi come nelle grandi piattaforme: neri con **contorno bianco**, alti quasi quanto la locandina.", kind: "major" },
      { text: "Passando il mouse sulle **card**, il **logo del titolo** è grande a sinistra dentro l'immagine pulita, senza scritte sopra.", kind: "improve" },
      { text: "Nel player, **Passa a Premium** nel menu qualità è ora una card dorata ben visibile, con il prezzo in chiaro.", kind: "improve" },
    ],
  },
  {
    version: "2.41.0",
    releasedAt: "2026-12-15T14:15:55Z",
    title: "Qualità del tuo piano, subito al massimo",
    changes: [
      { text: "La **qualità** segue davvero l'abbonamento: **720p** col piano gratuito, **1080p** con **Base**, **4K UHD** con **Pro e Unlimited**.", kind: "major" },
      { text: "Niente più **Automatica**: il player parte già dalla **qualità massima del tuo piano** e la mostra in chiaro, senza salire piano piano.", kind: "improve" },
      { text: "Passando il mouse sulle **card**, l'immagine mostra il **logo del titolo già dentro la foto**, come sulle grandi piattaforme.", kind: "improve" },
      { text: "Anche il badge **Appena aggiunto** ora è **dentro la copertina**, come immagine unica.", kind: "improve" },
    ],
  },
  {
    version: "2.40.0",
    releasedAt: "2026-12-15T13:56:12Z",
    title: "Scheda telefono ariosa, sezioni di nuovo tutte",
    changes: [
      { text: "La **scheda da telefono** respira: immagine grande in alto, titolo e informazioni con spazio, pulsanti grandi separati e testi leggibili. Niente più tutto ammassato in una schermata.", kind: "major" },
      { text: "In **home** tornano **tutte le sezioni**, anche con pochi titoli: man mano che arrivano nuovi contenuti si riempiono da sole.", kind: "improve" },
    ],
  },
  {
    version: "2.39.0",
    releasedAt: "2026-12-15T12:40:48Z",
    title: "Niente più schermate nere",
    changes: [
      { text: "Home e schede non restano più **nere**: se un'immagine manca o tarda, vedi subito un'altra immagine del titolo o uno sfondo elegante, e il **titolo** resta sempre leggibile.", kind: "fix" },
      { text: "La **home da telefono** carica tutte le sezioni fino in fondo, senza scheletri vuoti eterni; la scelta delle **piattaforme** si apre sempre bene.", kind: "fix" },
      { text: "Via le **sezioni quasi vuote**: restano solo le file con abbastanza titoli, **Top 10** compresa.", kind: "improve" },
      { text: "La barra in alto diventa **scura e sfocata** quando scorri, così copertine e badge non si sovrappongono più.", kind: "improve" },
      { text: "Nuovo **footer** su tutte le pagine con **Piattaforme, Premium, Privacy, Contatti e Telegram**.", kind: "major" },
    ],
  },
  {
    version: "2.38.0",
    releasedAt: "2026-12-15T11:16:21Z",
    title: "Copertine grandi e Top 10 da cinema",
    changes: [
      { text: "Da **telefono** le **copertine** sono più **grandi** in home e catalogo, con le informazioni piccole agli angoli: **Appena aggiunto**, **qualità** e **logo piattaforma** senza coprire l'immagine.", kind: "improve" },
      { text: "I **numeri della Top 10** sono più **grandi e cicciottelli**, stile cinema, ben staccati dalle copertine su telefono e computer.", kind: "improve" },
      { text: "Le **freccette della Top 10** si leggono a colpo d'occhio: **verde** per chi sale, **rossa** per chi scende, neutra per chi resta e badge **Nuovo** per i nuovi ingressi.", kind: "improve" },
    ],
  },
  {
    version: "2.37.0",
    releasedAt: "2026-12-15T10:44:58Z",
    title: "Episodi eleganti e loghi puliti",
    changes: [
      { text: "Gli **episodi** da telefono sono più **compatti ed eleganti**: miniatura a sinistra, numero e titolo chiari, durata e sinossi breve, senza schede enormi.", kind: "improve" },
      { text: "Il **selettore stagioni** è più curato su telefono e computer: titolo «Scegli stagione», griglia pulita, stagione attiva evidente e chiusura chiara.", kind: "improve" },
      { text: "Da telefono sulle copertine resta **solo il logo** della tua piattaforma, senza la scritta sopra le immagini.", kind: "improve" },
    ],
  },
  {
    version: "2.36.1",
    releasedAt: "2026-12-15T01:46:45Z",
    title: "Scheda da telefono riparata",
    changes: [
      { text: "Da **telefono** la scheda si vede bene: **immagine di sfondo** visibile, contenuto in basso e **tab** raggiungibili senza coprire i crediti.", kind: "fix" },
      { text: "Gli **episodi** da telefono compaiono tutti e il **selettore stagioni** si apre in basso sopra la barra, con i testi interi.", kind: "fix" },
      { text: "La finestra **Novità** ha lo sfondo pieno e si legge senza sovrapposizioni.", kind: "fix" },
    ],
  },
  {
    version: "2.36.0",
    releasedAt: "2026-12-15T01:18:15Z",
    title: "Scheda ed episodi chiari da telefono",
    changes: [
      { text: "Anche da **telefono** la scheda di film e serie è a **tutto schermo** come sul computer: logo grande, informazioni compatte, **Riproduci** a tutta larghezza e azioni chiare.", kind: "major" },
      { text: "Gli **episodi** da telefono sono rifatti: miniatura grande, numero **E1, E2…** evidente, titolo e durata leggibili e pulsante **Guarda episodio** su ogni scheda.", kind: "major" },
    ],
  },
  {
    version: "2.35.2",
    releasedAt: "2026-12-15T00:58:06Z",
    title: "Stagioni leggibili per intero",
    changes: [
      { text: "Nel pannello delle **stagioni** i testi non sono più tagliati: **Stagione**, numero di episodi e anno si leggono per intero, anche con **25 stagioni** e da telefono.", kind: "fix" },
    ],
  },
  {
    version: "2.35.1",
    releasedAt: "2026-12-15T00:18:38Z",
    title: "Ritocchi alla scheda titolo",
    changes: [
      { text: "Il badge **qualità** nella scheda (4K UHD, 1440p) ora si legge bene e le card delle **stagioni** sono allineate.", kind: "fix" },
    ],
  },
  {
    version: "2.35.0",
    releasedAt: "2026-12-14T23:51:42Z",
    title: "Scheda titolo come al cinema",
    changes: [
      { text: "La **scheda di film e serie** è ridisegnata: immagine a **tutto schermo**, logo grande, informazioni compatte con voto, qualità e **Appena aggiunto**, pulsante **Riproduci** con l'episodio da cui parti.", kind: "major" },
      { text: "Sotto la scheda trovi le sezioni **Episodi**, **Trailer e video** e **Consigliati**.", kind: "improve" },
      { text: "Il **selettore stagioni** ora è un pannello comodo anche per serie con **20-25 stagioni**: numero, episodi disponibili e anno a colpo d'occhio.", kind: "improve" },
    ],
  },
  {
    version: "2.34.1",
    releasedAt: "2026-12-14T15:05:05Z",
    title: "Nomi file riconosciuti meglio",
    changes: [
      { text: "I film caricati con nomi tipo **Buen Camino 2025 2160p** vengono riconosciuti e compaiono automaticamente nel catalogo.", kind: "fix" },
    ],
  },
  {
    version: "2.34.0",
    releasedAt: "2026-12-14T14:15:13Z",
    title: "Premium vero: dispositivi e pubblicità",
    changes: [
      { text: "I piani **Premium** ora funzionano come scritto: **Base** 1 dispositivo e 1 pubblicità a contenuto, **Pro** 2 dispositivi senza pubblicità, **Unlimited** dispositivi illimitati senza pubblicità.", kind: "major" },
      { text: "Se provi ad accedere da un dispositivo in più rispetto al tuo piano, l'accesso viene **bloccato** con un messaggio chiaro.", kind: "major" },
      { text: "In **Account → Abbonamento** vedi i **dispositivi collegati** e puoi disconnettere quello vecchio quando cambi telefono.", kind: "improve" },
      { text: "La pubblicità del piano Base si può **saltare dopo 5 secondi**.", kind: "improve" },
      { text: "Tutti i piani **Premium** guardano alla **qualità sorgente**, fino a **4K** quando il titolo lo prevede.", kind: "improve" },
    ],
  },
  {
    version: "2.33.0",
    releasedAt: "2026-12-13T21:04:37Z",
    title: "Import su Bunny da link diretti",
    changes: [
      { text: "In **Studio** puoi importare su Bunny fino a 200 video per volta incollando **link diretti ai file** di cui hai i diritti: titoli automatici **S01E01, S01E02…** per le serie, controllo duplicati, coda e report per ogni link.", kind: "major", admin: true },
    ],
  },
  {
    version: "2.32.0",
    releasedAt: "2026-12-13T14:58:05Z",
    title: "Episodi delle serie ridisegnati",
    changes: [
      { text: "La zona **Episodi** nella scheda delle serie è stata rifatta: pillole per cambiare **stagione** con il numero di episodi, niente più menu a tendina.", kind: "major" },
      { text: "Ogni episodio ha una card con **miniatura**, pulsante Play, durata, data e trama breve; quello che stavi guardando mostra **quanto ti manca** per finirlo.", kind: "improve" },
      { text: "Se manca la miniatura di un episodio, ora compare un'elegante copertina con il suo numero invece di un rettangolo nero.", kind: "fix" },
      { text: "Da **telefono** la scheda di film e serie è stata sistemata: copertina chiara in alto, titolo e trama leggibili, pulsante **Guarda** grande a tutta larghezza.", kind: "major" },
      { text: "Sulle **locandine** da telefono le etichette non si sovrappongono più: **Appena aggiunto** in alto, qualità e piattaforma in basso agli angoli.", kind: "fix" },
      { text: "Il **player** in finestra ora è grande quanto tutto lo schermo, senza fascia nera sotto e senza tagliare l'immagine.", kind: "improve" },
    ],
  },
  {
    version: "2.31.0",
    releasedAt: "2026-12-13T13:41:22Z",
    title: "Serie visibili anche senza la prima stagione",
    changes: [
      { text: "Le serie compaiono in **home** e nel **Catalogo** anche se parti da una stagione successiva alla prima: basta un episodio disponibile.", kind: "major" },
      { text: "Il pulsante **Guarda** parte dal primo episodio presente, e l'elenco episodi mostra le stagioni effettivamente caricate.", kind: "fix" },
    ],
  },
  {
    version: "2.30.0",
    releasedAt: "2026-12-13T13:13:19Z",
    title: "Badge Appena aggiunto sulle novità",
    changes: [
      { text: "I film e le serie entrati nel catalogo da **meno di due settimane** ora hanno un banner rosso **Appena aggiunto** ben visibile sulla locandina, così riconosci subito le novità.", kind: "major" },
      { text: "Il badge compare nella sezione **Appena aggiunti**, nelle altre file della home e nel **Catalogo**, senza coprire il marchio **4K UHD**.", kind: "improve" },
    ],
  },
  {
    version: "2.29.0",
    releasedAt: "2026-12-13T12:30:00Z",
    title: "Home più pulita, Continua a guardare rifatta",
    changes: [
      { text: "Nuova sezione **Appena aggiunti** in cima alla home: i film e le serie appena caricati nel catalogo compaiono subito, dal più recente, anche se non sono tra i titoli del momento.", kind: "major" },
      { text: "La home non mostra più **sezioni vuote**: se una fila non ha titoli da mostrare, sparisce del tutto invece di lasciare titoli e grandi vuoti.", kind: "fix" },
      { text: "**Continua a guardare** è stata rifatta: card larghe con copertina in alta qualità, pulsante Play evidente, stagione ed episodio, tempo rimasto e barra di avanzamento sempre leggibili.", kind: "major" },
      { text: "Su telefono le card scorrono con aggancio preciso e su computer si illuminano al passaggio del mouse; la rimozione dalla lista è discreta ma sempre a portata di mano.", kind: "improve" },
    ],
  },
  {
    version: "2.28.0",
    releasedAt: "2026-12-13T12:11:12Z",
    title: "Premium si veste di Natale, fino a 4K",
    changes: [
      { text: "La pagina **Premium** diventa un'esperienza di **Natale a tutta pagina**: neve, luci natalizie, locandine del catalogo in movimento e sezioni larghe da bordo a bordo, su computer e telefono.", kind: "major" },
      { text: "Qualità **fino a 4K** con i piani **Pro e Unlimited**; **Base** sale fino a **1080p**.", kind: "major" },
      { text: "I grandi titoli di **Netflix, Prime Video, HBO Max** e delle altre piattaforme più amate, in un unico catalogo **vastissimo e in continua crescita**.", kind: "improve" },
      { text: "Piani, durate e totale sempre chiari prima di pagare, con **nessun rinnovo automatico**: il regalo perfetto da farsi sotto l'albero.", kind: "improve" },
    ],
  },
  {
    version: "2.27.0",
    releasedAt: "2026-12-13T11:30:00Z",
    title: "Premium rifatto e nuovi contenuti",
    changes: [
      { text: "La pagina **Premium** è stata rifatta da zero: piani **Base, Pro e Unlimited** confrontabili a colpo d'occhio, durata subito sopra i prezzi e totale sempre chiaro, su computer e telefono.", kind: "major" },
      { text: "Tutti i piani sono ora disponibili per **1, 3, 6 e 12 mesi**, con sconti crescenti sulle durate più lunghe e **nessun rinnovo automatico**.", kind: "major" },
      { text: "Corretta l'importazione dei video da **Bunny Stream**: i contenuti appena caricati e pronti ora entrano nel catalogo invece di restare invisibili.", kind: "fix" },
      { text: "Nuove sezioni informative su **Prime Visioni** e **Cinema d'Autore**, confronto completo dei piani e domande frequenti aggiornate.", kind: "improve" },
    ],
  },
  {
    version: "2.26.0",
    releasedAt: "2026-12-13T01:45:00Z",
    title: "Premium è arrivato",
    changes: [
      { text: "La pagina **Premium** è attiva: scopri vantaggi, piani **Base, Pro e Unlimited** e durate da 1 a 12 mesi, con lo stesso stile in vetro del resto del sito.", kind: "major" },
      { text: "Confronti in modo chiaro qualità, dispositivi, pubblicità e priorità prima di scegliere; il totale e l'eventuale sconto sono sempre visibili.", kind: "improve" },
      { text: "**Nessun rinnovo automatico**: paghi solo il periodo scelto e Premium si attiva appena il pagamento viene confermato.", kind: "improve" },
      { text: "Nuove **domande frequenti** su attivazione, dispositivi, account e pagamenti, con messaggi chiari se un piano non è disponibile.", kind: "improve" },
    ],
  },
  {
    version: "2.25.1",
    releasedAt: "2026-12-05T14:00:00Z",
    title: "Un sito più stabile",
    changes: [
      { text: "Il server non si ferma più per memoria esaurita: le pagine visitate dai motori di ricerca non restano in memoria e ogni cache ha un limite reale.", kind: "fix" },
      { text: "Se il video non parte per un problema temporaneo lo diciamo chiaramente e puoi **riprovare** senza uscire dal player; «Video non disponibile» compare solo quando il video davvero non c'è.", kind: "fix" },
      { text: "Dopo un riavvio del server righe, ricerca e archivio rispondono subito invece di attendere i lavori di aggiornamento.", kind: "fix" },
      { text: "Le immagini allegate ai ticket di assistenza si caricano di nuovo; il tipo e la dimensione del file vengono controllati davvero.", kind: "fix" },
      { text: "Studio: stati reali di ogni caricamento (in coda, analisi, conversione, verifica, pronto, errore con il motivo), velocità e tempo stimato, annullamento anche durante il trasferimento; sui server senza spazio permanente il caricamento è bloccato per non perdere i video.", kind: "improve", admin: true },
      { text: "Pannello: stato interno del server (memoria, cache, richieste lente, errori) per il superadmin.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.25.0",
    releasedAt: "2026-12-05T07:00:00Z",
    title: "«Guarda» con i video di YouTube",
    changes: [
      { text: "Sui titoli collegati a un video, «Guarda» apre il video nel player ufficiale di YouTube, a tutto schermo.", kind: "major" },
      { text: "Nuova sezione «Video Guarda» (solo superadmin): importazione da CSV fino a 100.000 righe per volta, ricerca, filtri, attivazione, eliminazione, verifica su YouTube ed esportazione.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.24.2",
    releasedAt: "2026-12-05T05:30:00Z",
    title: "Credenziali solo sul server",
    changes: [
      { text: "Nessuna chiave è più scritta nel codice: il backend non parte senza una JWT_SECRET robusta, le richieste a TMDB passano da un ponte del server con cache e limiti, i log nascondono chiavi e token e un controllo automatico blocca le credenziali nei commit e nelle build.", kind: "fix", admin: true },
    ],
  },
  {
    version: "2.24.1",
    releasedAt: "2026-12-04T17:55:00Z",
    title: "Home di nuovo visibile per tutti",
    changes: [
      { text: "Chi ha aperto il sito proprio durante l'aggiornamento poteva vedere «Pagina non trovata» al posto della home: il browser aveva conservato una pagina al posto di un file del sito. Ora quei file hanno nomi nuovi e un file mancante non viene più conservato.", kind: "fix" },
    ],
  },
  {
    version: "2.24.0",
    releasedAt: "2026-12-04T17:20:00Z",
    title: "Tutti i trailer in un player, e un sito più leggero",
    changes: [
      { text: "Nella scheda di film e serie un solo **player con playlist**: trailer, teaser e video extra delle fonti ufficiali, in italiano e in lingua originale.", kind: "major" },
      { text: "**Qualità automatica** o scelta a mano (fino al 4K quando la fonte lo offre), **sottotitoli** quando il video li ha, schermo intero e volume dai controlli del player.", kind: "improve" },
      { text: "I video ufficiali pubblicati solo su YouTube o Vimeo entrano nella playlist con il lettore della piattaforma, quando l'autore ne permette l'incorporamento; gli altri restano un collegamento alla fonte.", kind: "improve" },
      { text: "**Pagine più rapide**: prima arrivano immagini e testi, poi le anteprime video. Le immagini grandi hanno la misura giusta per lo schermo e il codice del sito è più leggero.", kind: "major" },
      { text: "Le **anteprime automatiche** restano e partono dopo che la pagina è pronta: si fermano quando escono dallo schermo o cambi scheda, ne suona una alla volta e dopo due passaggi torna l'immagine.", kind: "improve" },
      { text: "**Qualità adattiva** per anteprime e trailer: la risoluzione segue la dimensione reale del video, la densità dello schermo, la rete, il buffer e i fotogrammi persi, e cambia al frammento successivo senza fermare la riproduzione. A schermo intero o con il trailer avviato a mano è disponibile la risoluzione massima della fonte, 4K compreso.", kind: "major" },
      { text: "Nelle **impostazioni dell'account** scegli la qualità dei video: Automatica intelligente, Massima qualità o Risparmio dati.", kind: "improve" },
      { text: "Se il server si sta riavviando, la home mostra le ultime righe pubbliche disponibili invece di una pagina vuota.", kind: "fix" },
      { text: "Con «Riduci movimento» o il risparmio dati attivi le anteprime non partono da sole: un pulsante le avvia quando vuoi.", kind: "improve" },
      { text: "I trailer non sono più limitati a 720p per chi non ha Premium: il limite del piano vale solo per i contenuti.", kind: "fix" },
      { text: "Su iPhone, iPad e Safari i trailer usano ora il lettore video del sistema invece di quello del sito.", kind: "improve" },
      { text: "Il video della scheda si carica solo quando premi play, e se una fonte non risponde puoi riprovare o passare al successivo senza che la pagina si blocchi.", kind: "improve" },
      { text: "Aggiungendo una sorgente torrent non si scrive più la licenza: il sito la verifica da solo e accetta i torrent del catalogo a licenza aperta e quelli ufficiali di Internet Archive con licenza libera o di pubblico dominio. La fonte ufficiale diventa facoltativa.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.23.5",
    releasedAt: "2026-12-03T20:50:00Z",
    title: "Telecomando più preciso",
    changes: [
      { text: "Sulle Smart TV le frecce restano nella fila di schede: destra e sinistra non saltano più al menu in alto, e l'anteprima che sul computer si apre al passaggio non copre più le schede.", kind: "fix" },
    ],
  },
  {
    version: "2.23.4",
    releasedAt: "2026-12-03T20:25:00Z",
    title: "Ritocchi per TV e privacy",
    changes: [
      { text: "Sulle Smart TV è sparita anche l'ultima sfocatura rimasta, quella di un pulsante della copertina.", kind: "fix" },
      { text: "L'informativa privacy ora dice anche da dove arrivano i trailer.", kind: "fix" },
    ],
  },
  {
    version: "2.23.3",
    releasedAt: "2026-12-03T20:06:00Z",
    title: "Pronto per la TV",
    changes: [
      { text: "**Smart TV**: ora ci si muove con le frecce del telecomando, OK apre il titolo e «Indietro» torna alla pagina prima. Il riquadro attivo si vede bene anche da lontano, e senza le sfocature lo scorrimento è più fluido.", kind: "major" },
      { text: "Tolti dal codice della pagina gli ultimi riferimenti al marchio e al carattere tipografico di un'altra piattaforma: il sito usa solo i suoi.", kind: "improve" },
      { text: "Le classifiche basate sulle visualizzazioni non si possono più gonfiare con richieste automatiche a raffica.", kind: "fix" },
      { text: "Nel catalogo admin i titoli senza immagine mostrano di nuovo un riquadro: il servizio esterno usato prima non esiste più.", kind: "fix", admin: true },
    ],
  },
  {
    version: "2.23.2",
    releasedAt: "2026-12-03T19:43:00Z",
    title: "La mia lista funziona davvero",
    changes: [
      { text: "**La mia lista** si carica di nuovo: la pagina chiedeva i titoli a un indirizzo sbagliato e restava sempre vuota.", kind: "fix" },
      { text: "Con l'accesso fatto, la lista e i «Mi piace» sono legati al tuo account e li ritrovi su ogni dispositivo. I titoli salvati prima di accedere passano all'account da soli.", kind: "improve" },
      { text: "La lista di un account non si può più leggere o modificare da fuori conoscendone l'identificativo.", kind: "fix" },
    ],
  },
  {
    version: "2.23.1",
    releasedAt: "2026-12-03T19:35:00Z",
    title: "Privacy più semplice",
    changes: [
      { text: "Nuova pagina **Privacy e cookie**: dice in modo chiaro quali dati usa il sito, perché e per quanto tempo.", kind: "improve" },
      { text: "I caratteri del sito ora arrivano dal sito stesso: aprendo doveguardarlo il tuo browser non contatta più Google Fonts.", kind: "improve" },
      { text: "Eliminando l'account si cancellano davvero tutti i tuoi dati, compresi avvisi, collegamento Telegram e richieste di assistenza.", kind: "fix" },
      { text: "**Visite al sito** nella panoramica: visite, pagine viste, dispositivi, pagine più viste e provenienza, contate senza cookie e senza dati personali.", kind: "major", admin: true },
      { text: "Tolto lo script di PostHog: per un errore non era mai partito, e usarlo davvero avrebbe richiesto un banner di consenso per ogni visitatore.", kind: "fix", admin: true },
    ],
  },
  {
    version: "2.23.0",
    releasedAt: "2026-12-03T17:45:00Z",
    title: "Account più protetti",
    changes: [
      { text: "**Verifica in due passaggi**: in Account → Sicurezza puoi chiedere, oltre alla password, un codice dall'app di autenticazione del telefono. Ricevi anche dei codici di recupero.", kind: "major" },
      { text: "**Esci dagli altri dispositivi** con un tocco, e cambiando password tutte le altre sessioni si chiudono da sole.", kind: "improve" },
      { text: "Per cambiare password o email ora serve la password attuale, e le nuove password devono avere almeno 8 caratteri.", kind: "improve" },
      { text: "Dopo troppi tentativi di accesso sbagliati l'account si ferma per 15 minuti: protegge da chi prova le password a raffica.", kind: "improve" },
      { text: "**Inviti** al posto della creazione utenti: il link vale una volta, scade e si può revocare. Ogni utente ha anche «Link di accesso» e «Chiudi sessioni».", kind: "major", admin: true },
      { text: "**Team, ruoli e permessi**: il superadmin crea i ruoli e decide cosa può fare ogni amministratore. Gli admin di prima hanno il ruolo «Amministratore completo».", kind: "major", admin: true },
      { text: "Nuova sezione **Sicurezza**: registro di accessi ed eventi, verifica in due passaggi obbligatoria per gli admin (attivabile). Per prudenza tutte le sessioni admin aperte sono state chiuse: serve un nuovo accesso.", kind: "major", admin: true },
      { text: "Il pulsante «Pannello admin» nella pagina Account ora apre davvero il pannello.", kind: "fix", admin: true },
    ],
  },
  {
    version: "2.22.2",
    releasedAt: "2026-12-03T19:30:00Z",
    title: "Un marchio solo nostro",
    changes: [
      { text: "Dalla copertina della home è sparita la «F» rossa del vecchio nome: i titoli in evidenza non sono nostre produzioni, e il marchio del sito è uno solo.", kind: "improve" },
      { text: "La home ha un titolo di pagina vero, utile a chi naviga con un lettore di schermo e ai motori di ricerca.", kind: "fix" },
      { text: "Il pulsante di Telegram ha un blu più scuro e si legge meglio, e i segni di caricamento vengono annunciati ai lettori di schermo.", kind: "fix" },
    ],
  },
  {
    version: "2.22.1",
    releasedAt: "2026-12-03T18:30:00Z",
    title: "Correzioni dopo il controllo di qualità",
    changes: [
      { text: "Pannello admin: **Crea utente** funziona di nuovo, e anche il primo accesso degli utenti creati da te.", kind: "fix", admin: true },
      { text: "Sicurezza del pannello: non si crea più l'account admin@admin.com con password predefinita, e chi ha una password provvisoria deve cambiarla prima di usare il pannello.", kind: "fix", admin: true },
      { text: "La **ricerca** e gli elenchi mostrano solo titoli già usciti: quelli di «In arrivo!» si trovano nella loro fila finché non escono davvero.", kind: "fix" },
      { text: "Gli indirizzi sbagliati mostrano la pagina «Pagina non trovata» e non finiscono più su Google come pagine vere.", kind: "fix" },
    ],
  },
  {
    version: "2.22.0",
    releasedAt: "2026-12-03T14:45:00Z",
    title: "Le mie piattaforme, avvisi e pagine per piattaforma",
    changes: [
      { text: "**Le mie piattaforme**: scegli gli abbonamenti che hai (dal menu del profilo o dalla home). I titoli che sono lì hanno il logo sulla copertina, in ricerca compaiono per primi e con «Solo le mie» la home mostra solo quelli. Nel catalogo c'è il filtro «Le mie piattaforme».", kind: "major" },
      { text: "**Avvisami quando esce**: sui titoli di «In arrivo!» tocca la campanella e ricevi una notifica sul sito appena esce davvero. Puoi riceverla anche su **Telegram** collegando l'account.", kind: "major" },
      { text: "**Avvisi di calo prezzo**: in «Dove guardarlo», su noleggio e acquisto, tocca «Avvisami se il prezzo scende». Il sito controlla i prezzi ogni 6 ore.", kind: "major" },
      { text: "Nuove **pagine per piattaforma** (es. «Novità su Netflix»): ultime uscite, in arrivo, i più visti e i più votati. Le trovi dal catalogo.", kind: "major" },
      { text: "In «Dove guardarlo» il **prezzo più basso** tra noleggio e acquisto è evidenziato.", kind: "improve" },
      { text: "Nella **Top 10** una freccia mostra se un titolo è salito o sceso rispetto a ieri (da domani, quando c'è la classifica del giorno prima).", kind: "improve" },
      { text: "Ogni pagina ha **titolo, descrizione e anteprima** propri: su Google e nei link condivisi su WhatsApp e Telegram compaiono immagine e piattaforme. Aggiunte la mappa del sito e le regole per i motori di ricerca.", kind: "improve" },
    ],
  },
  {
    version: "2.21.1",
    releasedAt: "2026-12-03T14:00:00Z",
    title: "Top 10, etichette e filtri sistemati",
    changes: [
      { text: "La **Top 10** ora scorre bene sia sul telefono (col dito) sia sul computer (trackpad o frecce), e l'anteprima al passaggio del mouse non si confonde più mentre scorri.", kind: "fix" },
      { text: "Le etichette sulle copertine (**data di uscita** e **4K UHD**) sono state rifatte nello stile del sito, su telefono e computer.", kind: "improve" },
      { text: "I **filtri del catalogo** hanno lo stesso stile del sito: pillole in vetro, la scelta attiva in bianco.", kind: "improve" },
      { text: "La **ricerca** e i titoli simili mostrano solo film e serie già usciti su una piattaforma in Italia (più quelli di «In arrivo!», che si possono aprire).", kind: "fix" },
      { text: "Sul **telefono** le finestre come le novità non si sovrappongono più a header e menu.", kind: "fix" },
      { text: "Il banner di Telegram resta sempre visibile (tolta la X).", kind: "improve" },
    ],
  },
  {
    version: "2.21.0",
    releasedAt: "2026-12-03T13:20:00Z",
    title: "Top 10, catalogo rifatto e 4K vero",
    changes: [
      { text: "Nuova **Top 10 in Italia oggi** con i numeri grandi: unisce i titoli più cercati in Italia su JustWatch e le tendenze di TMDB. Si aggiorna ogni ora.", kind: "major" },
      { text: "**Catalogo**: nuovi filtri **Piattaforma** (20 servizi), **Come guardarlo** (abbonamento, gratis, noleggio, acquisto), **Qualità 4K**, **Durata**, **Lingua originale** e **Stato della serie**.", kind: "major" },
      { text: "Sul **telefono** i filtri del catalogo si aprono in un pannello ordinato a gruppi, con i filtri attivi sempre visibili.", kind: "improve" },
      { text: "L'etichetta **4K** sulle copertine compare solo sui titoli che in Italia sono davvero in 4K su una piattaforma ufficiale.", kind: "improve" },
      { text: "**In arrivo!**: un titolo resta nella fila finché la piattaforma non lo pubblica davvero; il sito lo controlla ogni 10 minuti e poi lo sposta in **Aggiunti di recente**.", kind: "fix" },
      { text: "Tolti dal filtro qualità i valori che non avevano senso (CAM e TS).", kind: "fix" },
    ],
  },
  {
    version: "2.20.0",
    releasedAt: "2026-12-03T12:40:00Z",
    title: "Orari di uscita e 4K",
    changes: [
      { text: "In **«In arrivo!»** c'è anche l'**orario preciso** in cui la piattaforma pubblica il titolo: Netflix, Disney+ e HBO Max alle 9:00, Prime Video all'1:00, Apple TV alle 3:00 (ora italiana).", kind: "major" },
      { text: "Appena un titolo esce sulla piattaforma **sparisce da sola** da «In arrivo!».", kind: "improve" },
      { text: "Il giorno dell'uscita leggi **«ARRIVA OGGI SU NETFLIX»**, con l'orario.", kind: "improve" },
      { text: "In **«Dove guardarlo»** ora vedi anche il **4K** negli abbonamenti (Netflix, Prime Video, Disney+, Apple TV, HBO Max, Paramount+), non solo l'HD.", kind: "fix" },
      { text: "Negli episodi delle serie TV non c'è più il pulsante play.", kind: "improve" },
    ],
  },
  {
    version: "2.19.0",
    releasedAt: "2026-12-03T12:10:00Z",
    title: "Nuova fila «In arrivo!»",
    changes: [
      { text: "In home c'è la fila **«In arrivo!»**: film e serie che usciranno a breve sulle piattaforme ufficiali, come Netflix, Prime Video e Disney+.", kind: "major" },
      { text: "Il sito cerca da solo online le date di uscita e le aggiorna ogni 6 ore: serie nuove, **nuove stagioni** e film in arrivo in digitale.", kind: "major" },
      { text: "Sulla copertina c'è il giorno di uscita con il logo della piattaforma; passandoci sopra leggi, per esempio, **«Stagione 3 su Disney+ dal 15 dicembre»**.", kind: "improve" },
      { text: "Nella **pagina del titolo** trovi la piattaforma e la data di uscita completa.", kind: "improve" },
    ],
  },
  {
    version: "2.18.0",
    releasedAt: "2026-12-03T11:45:00Z",
    title: "Siamo su Telegram!",
    special: "telegram",
    changes: [
      { text: "Nasce il **canale Telegram ufficiale**: ogni film e serie appena arrivati in Italia, con le piattaforme dove guardarli.", kind: "major" },
      { text: "C'è anche una **chat della community** per consigli e opinioni, con regole e moderazione automatica.", kind: "major" },
      { text: "In home trovi il nuovo banner con i pulsanti per **unirti al canale** ed **entrare nella chat**.", kind: "improve" },
    ],
  },
  {
    version: "2.17.4",
    releasedAt: "2026-12-03T11:00:00Z",
    title: "Telegram: benvenuto più grande e pubblicazione più chiara",
    admin: true,
    changes: [
      { text: "Le immagini del **benvenuto** e delle **regole** ora sono quadrate: stesso stile, ma in chat appaiono molto più grandi.", kind: "improve" },
      { text: "Nelle immagini c'è l'**icona ufficiale del sito**, identica a quella di doveguardarlo.eu.", kind: "improve" },
      { text: "**Pubblica anche i titoli attuali** cerca molte più uscite recenti; se Telegram rifiuta un post ora vedi l'errore vero, non più «nessun titolo nuovo».", kind: "fix" },
    ],
  },
  {
    version: "2.17.3",
    releasedAt: "2026-12-03T10:45:00Z",
    title: "Post Telegram: immagine più grande",
    admin: true,
    changes: [
      { text: "L'immagine dei post ora è **quadrata**: in chat Telegram appare più grande, sempre con la locandina intera a sinistra e le piattaforme a destra.", kind: "improve" },
    ],
  },
  {
    version: "2.17.2",
    releasedAt: "2026-12-03T10:35:00Z",
    title: "Post Telegram: locandina intera",
    admin: true,
    changes: [
      { text: "Nei post la **locandina è intera e senza bordi sfocati**: sta a sinistra, con le piattaforme in grande a destra (fino a 4).", kind: "fix" },
    ],
  },
  {
    version: "2.17.1",
    releasedAt: "2026-12-03T10:25:00Z",
    title: "Post Telegram: locandina e scritte grandi",
    admin: true,
    changes: [
      { text: "L'immagine di ogni post è la **locandina intera** del titolo, con sotto le piattaforme **scritte in grande** (logo, nome e se è incluso o a noleggio).", kind: "improve" },
      { text: "Tolte le icone accanto alle piattaforme nel testo; ogni post si apre con **«Appena uscito»**.", kind: "improve" },
    ],
  },
  {
    version: "2.17.0",
    releasedAt: "2026-12-03T10:15:00Z",
    title: "Telegram più bello: post, regole e benvenuto",
    admin: true,
    changes: [
      { text: "L'immagine di ogni post ora è **l'immagine vera del titolo**, con i **loghi ufficiali** delle piattaforme.", kind: "major" },
      { text: "Didascalia dei post riordinata: titolo, voto e genere in alto, trama da aprire, piattaforme raccolte in un **riquadro**.", kind: "improve" },
      { text: "Le **regole** della chat escono con un'immagine grafica numerata e una spiegazione chiara di come funzionano le ammonizioni.", kind: "improve" },
      { text: "**Benvenuto del canale** con immagine grafica, sezioni ordinate e pulsanti; quando lo ripubblichi sostituisce quello fissato prima.", kind: "improve" },
      { text: "Messaggi di **ammonizione e ban** più chiari, con la barra 🟥⬜⬜ delle ammonizioni. I nuovi iscritti ricevono un benvenuto con le regole in breve e il pulsante **Regole complete**.", kind: "improve" },
      { text: "Nei post non compaiono più doppioni della stessa piattaforma, e i titoli non recenti sono segnati come «Ora disponibile in Italia».", kind: "fix" },
    ],
  },
  {
    version: "2.16.3",
    releasedAt: "2026-12-03T09:20:00Z",
    title: "Benvenuto del canale più chiaro",
    admin: true,
    changes: [
      { text: "Il **messaggio di benvenuto** del canale Telegram ora spiega tutto: cosa trovi in ogni post, a cosa servono i pulsanti, quando arrivano i post e come entrare nella chat.", kind: "improve" },
      { text: "Ha i pulsanti **Apri doveguardarlo** ed **Entra nella chat** e viene **fissato in cima al canale**.", kind: "improve" },
    ],
  },
  {
    version: "2.16.2",
    releasedAt: "2026-12-03T09:15:00Z",
    title: "Post Telegram con i loghi ufficiali",
    admin: true,
    changes: [
      { text: "Ogni post ha ora un'**immagine creata apposta**: locandina, titolo, voto e **i loghi ufficiali delle piattaforme** (Netflix, Prime Video, Disney+…) con scritto se è incluso, a noleggio o da acquistare.", kind: "major" },
      { text: "Tolti i pallini colorati dal testo del post.", kind: "fix" },
    ],
  },
  {
    version: "2.16.1",
    releasedAt: "2026-12-03T09:05:00Z",
    title: "Post Telegram più chiari",
    admin: true,
    changes: [
      { text: "Post del canale **riordinati**: titolo, anno e durata (o stagioni), generi, voto, frase di lancio e trama apribile.", kind: "major" },
      { text: "**Dove guardarlo** con un'icona accanto a ogni piattaforma e la freccia ➜, spiegando se è **incluso nell'abbonamento, a noleggio o da acquistare**.", kind: "major" },
      { text: "Nuovi pulsanti sotto il post: **▶️ Trailer** e **💬 Parliamone** (porta al gruppo), oltre a **📍 Dove guardarlo**.", kind: "improve" },
    ],
  },
  {
    version: "2.16.0",
    releasedAt: "2026-12-03T08:55:00Z",
    title: "Moderazione del gruppo Telegram",
    admin: true,
    changes: [
      { text: "Nuovo **bot della community** per il gruppo: cancella i messaggi che infrangono le regole e **ammonisce**; alla **3ª ammonizione** banna in automatico.", kind: "major" },
      { text: "Controlli automatici su **pirateria, insulti, spam e link, inoltri da altri canali e flood**, attivabili uno per uno; gli amministratori hanno **/ammonisci, /perdona, /ammonizioni** e tutti **/regole**.", kind: "major" },
      { text: "**Regole della community** modificabili dall'admin, mostrate ai nuovi iscritti e pubblicabili fissate in cima al gruppo; elenco degli ammoniti con **Azzera** e **Sblocca**.", kind: "improve" },
      { text: "I **post dei titoli restano solo nel canale**: le copie che Telegram mette nel gruppo vengono tolte.", kind: "fix" },
    ],
  },
  {
    version: "2.15.1",
    releasedAt: "2026-12-03T08:45:00Z",
    title: "Admin con lo stile del sito",
    admin: true,
    changes: [
      { text: "Il pannello admin ha **lo stesso stile del sito**: logo doveguardarlo, isole di vetro, menu a pillola bianca e barra in basso uguale a quella del sito sul telefono.", kind: "major" },
      { text: "**Pulsanti** come sul sito: pillola bianca per l'azione principale, vetro per le altre. **Campi di scrittura** arrotondati con l'anello rosso quando scrivi, come nella pagina Accedi.", kind: "improve" },
      { text: "Anche la **pagina di accesso all'admin** è rifatta come la pagina Accedi del sito.", kind: "improve" },
    ],
  },
  {
    version: "2.15.0",
    releasedAt: "2026-12-03T08:35:00Z",
    title: "Pannello admin rifatto",
    admin: true,
    changes: [
      { text: "**Pannello admin completamente nuovo**, con lo stesso stile del sito e pensato anche per il **telefono**: barra delle schede in basso (Home, Hero, Utenti, Ticket, Altro).", kind: "major" },
      { text: "Nuova **Panoramica**: utenti, richieste aperte, Premium, Telegram, il titolo in hero e le azioni rapide, tutto toccabile.", kind: "major" },
      { text: "Tolte le sezioni che non servono più: **Contenuti, Studio, Artwork, Trailer, Pubblicità, Pagamenti, Impostazioni e In arrivo**.", kind: "improve" },
      { text: "Da telefono tabelle scorrevoli, campi senza zoom automatico e finestre a tutta larghezza.", kind: "improve" },
    ],
  },
  {
    version: "2.14.0",
    releasedAt: "2026-12-03T08:20:00Z",
    title: "Canale Telegram automatico",
    admin: true,
    changes: [
      { text: "Nuova pagina **Telegram** nel pannello admin: collega il canale e il gruppo per chiacchierare, con la guida passo passo.", kind: "major" },
      { text: "Ogni 30 minuti i **nuovi film e serie arrivati sul sito** vengono pubblicati da soli sul canale: locandina, generi, voto, trama breve, **piattaforme italiane** e pulsante **«Dove guardarlo»**.", kind: "major" },
      { text: "Alla prima attivazione i titoli già presenti vengono solo segnati, così il canale non si riempie di vecchi post.", kind: "improve" },
    ],
  },
  {
    version: "2.13.1",
    releasedAt: "2026-12-03T08:10:00Z",
    title: "Animazioni fluide e idee per la hero",
    changes: [
      { text: "**Menu in basso e ricerca fluidi** sul telefono: tolta la sfocatura del vetro ricalcolata a ogni fotogramma, che faceva andare le animazioni a scatti.", kind: "fix" },
      { text: "Nuovo riquadro **«Cosa mettere nella hero?»** nella pagina Hero: spiega come scegliere e propone i titoli migliori di oggi (più attesi dell'anno, di tendenza, serie del momento, più apprezzati), già usciti e disponibili in Italia, con **«Metti in hero»**.", kind: "major", admin: true },
    ],
  },
  {
    version: "2.13.0",
    releasedAt: "2026-12-03T07:55:00Z",
    title: "Nuova pagina per accedere",
    changes: [
      { text: "**Accedi** e **Crea account** ora sono una **pagina vera** (doveguardarlo.eu/accedi), non più una finestra: muro di locandine, logo e modulo grande e chiaro.", kind: "major" },
      { text: "Si passa da **Accedi** a **Crea account** con un solo tocco, e dopo l'accesso torni alla pagina dov'eri.", kind: "improve" },
      { text: "Il muro di locandine sullo sfondo si vede anche alla **prima visita**.", kind: "fix" },
      { text: "**Menu in basso più fluido**: la pillola bianca si sposta subito sulla voce toccata, senza rimbalzi né scatti.", kind: "fix" },
    ],
  },
  {
    version: "2.12.1",
    releasedAt: "2026-12-03T07:45:00Z",
    title: "Ricerca più fluida sul telefono",
    changes: [
      { text: "La **lente di ricerca si allarga in modo fluido** restando al suo posto: logo e «Accedi» si fanno da parte con una dissolvenza, senza scatti.", kind: "fix" },
    ],
  },
  {
    version: "2.12.0",
    releasedAt: "2026-12-03T07:35:00Z",
    title: "Sul telefono lo stesso menu del computer",
    changes: [
      { text: "La **barra in basso** è ora lo stesso menu di vetro del sito su computer: **Home, Film, Serie TV, Premium e Catalogo**, con la pillola bianca sulla sezione aperta.", kind: "major" },
      { text: "La **ricerca** è la stessa del computer: tocchi la lente in alto e il campo si allarga su tutta la riga, con i risultati sotto.", kind: "major" },
      { text: "Tolto il **menu a tendina in alto**: c'erano due menu, ora le sezioni sono solo nella barra in basso.", kind: "improve" },
      { text: "Tolta l'animazione che spostava tutta la pagina a ogni cambio di sezione: su iPhone poteva **bloccare il sito**.", kind: "fix" },
    ],
  },
  {
    version: "2.11.2",
    releasedAt: "2026-12-03T07:25:00Z",
    title: "Home ancora più leggera su iPhone",
    changes: [
      { text: "Le **file di titoli si caricano solo quando arrivi vicino** scorrendo la pagina, non tutte insieme all'apertura.", kind: "fix" },
      { text: "Locandine più leggere sul telefono: **niente sfocature ed effetti 3D** per ogni titolo, che su iPhone pesavano troppo.", kind: "fix" },
    ],
  },
  {
    version: "2.11.1",
    releasedAt: "2026-12-03T07:10:00Z",
    title: "Home più leggera sul telefono",
    changes: [
      { text: "Corretto il blocco della home su **iPhone** («Impossibile aprire questa pagina»): ogni fila carica prima **8 titoli** e gli altri arrivano mentre scorri.", kind: "fix" },
    ],
  },
  {
    version: "2.11.0",
    releasedAt: "2026-12-03T06:55:00Z",
    title: "Il sito sul telefono, rifatto",
    changes: [
      { text: "Nuova **copertina in evidenza** in home: locandina grande, titolo leggibile e due pulsanti chiari, **Dove guardarlo** e **Info**.", kind: "major" },
      { text: "Le **file di titoli** si scorrono col dito in modo naturale, con il nome della sezione ben visibile e **«Tutti»** per vederla intera.", kind: "major" },
      { text: "Spazi regolari tra le sezioni: niente più titoli **sovrapposti** alla copertina o tagliati ai lati.", kind: "fix" },
      { text: "**Un solo pulsante menu** in alto su tutte le pagine: prima in alcune pagine ce n'erano due sovrapposti.", kind: "fix" },
      { text: "Intestazione più pulita: logo senza riquadro e stessa posizione su ogni pagina.", kind: "improve" },
      { text: "Scheda del titolo più ordinata: generi su una riga a parte e **pulsanti a tutta larghezza**.", kind: "improve" },
      { text: "Quando si apre una finestra (novità, benvenuto, dove guardarlo) la **barra in basso si nasconde** e non copre più i pulsanti.", kind: "fix" },
      { text: "Nel menu del telefono la voce «Cinema» diventa **«Film»**.", kind: "improve" },
    ],
  },
  {
    version: "2.10.1",
    releasedAt: "2026-12-02T23:00:00Z",
    title: "Via «In arrivo» e Premium chiuso per tutti",
    changes: [
      { text: "Anche nel **pannello admin** sparisce la sezione «In arrivo» (elenco sezioni e sezioni da aggiungere).", kind: "fix", admin: true },
      { text: "La fila **«In arrivo» è sparita davvero**: prima restava visibile per chi aveva la home salvata nel browser.", kind: "fix" },
      { text: "La home **si aggiorna sempre** all'apertura: la copia salvata serve solo a mostrarla subito.", kind: "improve" },
      { text: "Tolte ovunque le liste **«Al cinema»** e **«Prossimamente»**, anche nelle sezioni per genere.", kind: "improve" },
      { text: "La pagina **Premium mostra l'avviso «non ancora disponibile» a tutti**, amministratore compreso.", kind: "fix", admin: true },
    ],
  },
  {
    version: "2.10.0",
    releasedAt: "2026-12-02T22:50:00Z",
    title: "Novità divise per tipo e Premium in arrivo",
    changes: [
      { text: "Questa finestra ora divide le novità in **Novità importanti**, **Miglioramenti** e **Correzioni**.", kind: "major" },
      { text: "La pagina **Premium non è ancora disponibile**: arriverà il prima possibile e ti avviseremo con una notifica.", kind: "major" },
      { text: "Tolto **«In arrivo»** dal menu del telefono: i titoli non ancora usciti non sono sul sito.", kind: "improve" },
      { text: "Tolta la **barra di scorrimento orizzontale** in fondo a questa finestra.", kind: "fix" },
      { text: "Nel **pannello admin** (Contenuti, Hero, Top 10, Dashboard e ricerca TMDB) spariscono i titoli non usciti o senza piattaforme italiane.", kind: "improve", admin: true },
      { text: "Le **novità che riguardano l'admin** si vedono solo dagli account amministratore; la pagina Premium resta visibile solo all'admin per prepararla.", kind: "improve", admin: true },
      { text: "Tolta la voce **«In arrivo»** dal menu admin.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.9.4",
    kinds: ["fix"],
    releasedAt: "2026-12-02T22:46:00Z",
    title: "Trailer nella hero, sistemato",
    changes: [
      "Il **trailer ufficiale ora si vede nella hero della home**: prima partiva ma restava nascosto dietro l'immagine.",
    ],
  },
  {
    version: "2.9.3",
    kinds: ["improve", "improve"],
    releasedAt: "2026-12-02T22:44:00Z",
    title: "Via anche i titoli in uscita",
    changes: [
      "La fila **«In arrivo» sparisce dalla home**: i film non ancora usciti non sono su nessuna piattaforma.",
      "Se un titolo recente **non si può verificare** in quel momento, resta nascosto finché non risulta su una piattaforma ufficiale.",
    ],
  },
  {
    version: "2.9.2",
    kinds: ["fix"],
    releasedAt: "2026-12-02T22:42:00Z",
    title: "Il trailer ora si vede",
    changes: [
      "Corretto il trailer della hero: **ora compare davvero** anche quando arriva dal video ufficiale.",
    ],
  },
  {
    version: "2.9.1",
    kinds: ["major", "major", "improve"],
    releasedAt: "2026-12-02T22:40:00Z",
    title: "Solo titoli che puoi vedere davvero",
    changes: [
      "Nel sito restano **solo i film e le serie disponibili su almeno una piattaforma ufficiale in Italia** (abbonamento, noleggio o acquisto).",
      "I titoli **solo al cinema** o non ancora usciti non compaiono più.",
      "Il sito li ricontrolla **ogni giorno**: appena arrivano su una piattaforma compaiono **da soli**.",
    ],
  },
  {
    version: "2.9.0",
    kinds: ["major", "major", "improve", "improve"],
    releasedAt: "2026-12-02T22:30:00Z",
    title: "Trailer, notifiche e novità più chiare",
    changes: [
      "**Il trailer parte nella hero** della home e nella scheda di ogni titolo: se manca un trailer diretto si usa **quello ufficiale** del film o della serie.",
      "**Notifiche rifatte**: in alto l'ultima novità del sito in una sola scheda, sotto i **messaggi per te** (assistenza e account).",
      "Il pannello delle notifiche ora **si apre e si chiude con un'animazione**, come il menu del profilo.",
      "Questa finestra delle novità è **più ordinata**: punti numerati, parti importanti in grassetto e frecce per vedere le versioni precedenti.",
    ],
  },
  {
    version: "2.8.2",
    kinds: ["major", "improve"],
    releasedAt: "2026-12-02T22:15:00Z",
    title: "Il sito è pubblico",
    changes: [
      "Nuovo popup di lancio: **il sito è online e aperto a tutti**, con il logo dg in vetro.",
      "In breve sotto: il pulsante **«Dove guardarlo»**, le pagine e cosa offre l'account.",
    ],
  },
  {
    version: "2.8.1",
    kinds: ["major", "fix"],
    releasedAt: "2026-12-02T22:05:00Z",
    title: "Il sito è online",
    changes: [
      "Nuovo **popup di benvenuto**: annuncia che il sito è online e spiega funzioni, pagine e account in quattro schede.",
      "Il popup **compare da solo a tutti**, anche a chi aveva chiuso la guida precedente.",
    ],
  },
  {
    version: "2.8.0",
    kinds: ["major", "improve", "fix", "improve"],
    releasedAt: "2026-12-02T21:55:00Z",
    title: "Guida di benvenuto e ritocchi",
    changes: [
      "Nuova **guida di benvenuto**: spiega a cosa serve il sito, il pulsante «Dove guardarlo», le pagine e l'account. Si riapre da **«Guida al sito»** nel menu del profilo.",
      "Il menu del profilo e il menu delle sezioni ora **si chiudono con un'animazione**.",
      "Il riflesso che scorre sulla barra in alto **attraversa tutto il menu** senza fermarsi a metà.",
      "Più spazio tra il logo del titolo in evidenza e le informazioni sotto; tolta la scritta in fondo alla pagina.",
    ],
  },
  {
    version: "2.7.0",
    kinds: ["major", "improve", "improve"],
    releasedAt: "2026-12-02T21:30:00Z",
    title: "Benvenuti su doveguardarlo",
    changes: [
      "**FlixIT diventa doveguardarlo**: nuovo nome, nuovo logo con il monogramma dg e il tasto play nella «d».",
      "**Nuove icone** per la scheda del browser, per la schermata Home del telefono e per il menu.",
      "Il nuovo nome compare in tutto il sito: menu, novità, account, Premium e pagamenti.",
      { text: "Nuovo nome e logo anche nel **pannello admin**.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.6.3",
    kinds: ["improve", "improve"],
    releasedAt: "2026-12-02T21:05:00Z",
    title: "Loghi dei titoli anche senza versione italiana",
    changes: [
      "Se un titolo non ha il logo in italiano, la hero e le schede mostrano **quello inglese (o originale)** invece del titolo scritto.",
      "I titoli nuovi senza logo vengono ricontrollati ogni poche ore: appena TMDB lo pubblica, compare da solo.",
    ],
  },
  {
    version: "2.6.2",
    kinds: ["major", "improve"],
    releasedAt: "2026-12-02T20:55:00Z",
    title: "La home è su doveguardarlo.eu",
    changes: [
      "Il sito si apre direttamente da **doveguardarlo.eu**, senza /browse.",
      "Logo, menu e pulsanti «Torna alla Home» portano tutti alla nuova home; i vecchi link /browse continuano a funzionare.",
      { text: "Anche i collegamenti del **pannello admin** portano alla nuova home.", kind: "improve", admin: true },
    ],
  },
  {
    version: "2.6.1",
    kinds: ["major"],
    releasedAt: "2026-12-02T20:15:00Z",
    title: "Il sito è online su doveguardarlo.eu",
    changes: [
      "Il sito è pubblicato sul dominio **doveguardarlo.eu**, con gli stessi account, profili e impostazioni di prima.",
    ],
  },
  {
    version: "2.6.0",
    admin: true,
    releasedAt: "2026-12-02T12:18:08Z",
    title: "Fonti automatiche per lo streaming P2P",
    changes: [
      "Nel pannello admin basta aggiungere una fonte (una collezione o un autore di Internet Archive): il sito trova da solo i film, controlla la licenza e collega il torrent.",
      "Ogni fonte si attiva, si disattiva o si rimuove con un clic e mostra quanti titoli ha collegato.",
    ],
  },
  {
    version: "2.5.0",
    admin: true,
    releasedAt: "2026-12-02T12:07:22Z",
    title: "Sorgenti P2P gestibili dal pannello admin",
    changes: [
      "Nel pannello admin (Impostazioni › Streaming P2P) si possono aggiungere, attivare, disattivare e rimuovere le sorgenti autorizzate, scegliendo il titolo da TMDB.",
      "Il pulsante «Guarda» compare subito sul titolo collegato, senza toccare il codice.",
    ],
  },
  {
    version: "2.4.0",
    kinds: ["major", "improve"],
    releasedAt: "2026-12-02T11:52:15Z",
    title: "Film di pubblico dominio da Internet Archive",
    changes: [
      "Il pulsante «Guarda» compare da solo sui film che Internet Archive distribuisce legalmente (pubblico dominio o licenza Creative Commons).",
      "Il sito cerca il film, controlla la licenza e avvia il torrent ufficiale nel player, senza nulla da inserire a mano.",
    ],
  },
  {
    version: "2.3.1",
    releasedAt: "2026-12-02T11:44:47Z",
    title: "Nuovo titolo in streaming P2P",
    changes: [
      "Ora puoi guardare anche Sintel (Blender Foundation, licenza Creative Commons) con il pulsante «Guarda».",
    ],
  },
  {
    version: "2.3.0",
    kinds: ["major", "improve", "improve", "improve"],
    releasedAt: "2026-12-02T11:16:04Z",
    title: "Streaming P2P con WebTorrent",
    changes: [
      "Nuovo pulsante «Guarda» per i titoli con una sorgente libera e legale: il video parte nel player del sito, direttamente dal browser.",
      "La riproduzione inizia subito, senza aspettare il download completo; puoi andare avanti, tornare indietro e mettere in pausa.",
      "Primo titolo disponibile: Big Buck Bunny (licenza Creative Commons).",
      "Nessun programma da installare e nessun video salvato sul dispositivo: i dati temporanei si cancellano alla chiusura.",
    ],
  },
  {
    version: "2.2.0",
    kinds: ["improve", "improve", "improve", "improve"],
    releasedAt: "2026-12-02T11:02:20Z",
    title: "Prezzi, qualità e link diretti in «Dove guardarlo»",
    changes: [
      "Sotto ogni piattaforma trovi la qualità disponibile (SD, HD, 4K) e, per noleggio e acquisto, il prezzo esatto.",
      "Le qualità con lo stesso prezzo sono raggruppate in un'unica etichetta.",
      "Toccando una piattaforma si apre direttamente la pagina del titolo, non più la ricerca.",
      "Nel noleggio e nell'acquisto le piattaforme sono ordinate dalla più economica.",
    ],
  },
  {
    version: "2.1.1",
    kinds: ["improve", "improve"],
    releasedAt: "2026-12-02T10:54:55Z",
    title: "Pannello «Dove guardarlo» più chiaro",
    changes: [
      "Nel noleggio e nell'acquisto, ogni piattaforma ha il collegamento per vedere prezzo e qualità sul suo sito.",
      "Pannello più pulito, senza la scritta in fondo.",
    ],
  },
  {
    version: "2.1.0",
    kinds: ["major", "improve", "improve", "improve", "improve"],
    releasedAt: "2026-12-02T10:34:32Z",
    title: "Nuovo pulsante «Dove guardarlo»",
    changes: [
      "Al posto di «Riproduci» trovi «Dove guardarlo»: nella scheda dei titoli, nella Home e nelle anteprime.",
      "Si apre un nuovo pannello in vetro con le piattaforme italiane dove si trova il titolo: Netflix, Prime Video, Disney+, NOW, RaiPlay e le altre.",
      "Le offerte sono divise in Abbonamento, Gratis, Noleggio e Acquisto, con una pillola che scivola da una scheda all'altra.",
      "Tocca una piattaforma per aprire il titolo direttamente lì.",
      "Su telefono il pannello sale dal basso e si chiude trascinandolo giù.",
    ],
  },
  {
    version: "2.0.0",
    kinds: ["major", "improve", "improve", "improve", "improve"],
    releasedAt: "2026-11-27T09:57:59Z",
    title: "Un solo stile per tutto il sito",
    changes: [
      "Tutte le pagine ora hanno lo stesso stile in vetro dell'header: stesso sfondo, stessi pannelli e stessi pulsanti.",
      "Un unico sfondo scuro con una luce soffusa in tutto il sito, al posto dei colori diversi pagina per pagina (niente più blu nella pagina Premium).",
      "Pulsanti tutti a pillola con l'effetto a molla quando li premi; campi di testo, filtri e menu arrotondati allo stesso modo.",
      "Titoli con lo stesso carattere in ogni pagina e copertine con angoli più morbidi.",
      "Nuova pagina «Pagina non trovata», coerente con il resto del sito, con i pulsanti per tornare alla Home o indietro.",
    ],
  },
  {
    version: "1.4.0",
    kinds: ["major", "improve", "improve", "improve", "improve"],
    releasedAt: "2026-11-27T09:39:32Z",
    title: "Nuovo header in vetro, con animazioni stile iOS",
    changes: [
      "Header completamente nuovo: isole di vetro sfocato con animazioni a molla, come su iPhone.",
      "Scorrendo la pagina l'header diventa più compatto, con un passaggio fluido.",
      "Nel menu delle sezioni una pillola bianca scivola sulla pagina in cui ti trovi.",
      "La ricerca si apre dalla lente con un'animazione morbida; puoi aprirla anche con Ctrl+K (⌘K su Mac) e chiuderla con Esc.",
      "Nuovo menu dell'account: profilo, Premium in evidenza, scorciatoie con icone colorate e numero di versione cliccabile.",
    ],
  },
  {
    version: "1.3.1",
    releasedAt: "2026-11-27T07:49:24Z",
    title: "Immagini più nitide e caricamento più stabile",
    changes: [
      "Il sito si apre molto più in fretta: ora viene servita la versione ottimizzata, circa 10 volte più leggera.",
      "Il logo dei titoli compare subito al suo posto, senza mostrare prima il nome scritto.",
      "Le copertine senza titolo stampato compaiono insieme al loro logo, senza cambiare dopo.",
      "Copertine e loghi più nitidi.",
      "Il voto nella scheda compare subito, senza spostare le altre informazioni.",
      "Lo sfondo della scheda si scarica nella misura giusta per il tuo schermo: la pagina si apre più in fretta.",
      "Meno lavoro per il browser mentre scorri le righe.",
      "Nelle note di versione resta solo l'aggiornamento scelto: tutti gli altri li trovi nella campanella.",
    ],
  },
  {
    version: "1.3.0",
    kinds: ["major", "improve", "improve", "improve", "improve"],
    releasedAt: "2026-11-27T07:37:19Z",
    title: "Notifiche rinnovate",
    changes: [
      "Ogni aggiornamento del sito ti arriva come notifica nella campanella.",
      "Il numero sulla campanella indica quante notifiche non hai ancora letto.",
      "Sotto ogni notifica trovi il tempo esatto trascorso dal rilascio, sempre aggiornato.",
      "Le notifiche non lette sono evidenziate.",
      "Pannello delle notifiche ridisegnato, con il filtro “Non lette” e le notifiche divise per giorno.",
    ],
  },
  {
    version: "1.2.0",
    releasedAt: "2026-11-26T15:17:02Z",
    title: "Testi, icone e playlist dei trailer",
    changes: [
      "Nuovo carattere più nitido: i testi in grassetto si leggono molto meglio in tutto il sito.",
      "Icone nuove, piene e più grandi nella scheda dei titoli, negli avvisi e nelle note di versione.",
      "Playlist dei trailer ridisegnata: alta quanto il player, numerata, con anteprime grandi, tipo e lingua di ogni video.",
      "Etichette, crediti e informazioni con più contrasto.",
      "L'immagine di sfondo della scheda ora resta ferma.",
    ],
  },
  {
    version: "1.1.0",
    kinds: ["improve", "improve", "improve", "improve", "major"],
    releasedAt: "2026-11-26T15:06:39Z",
    title: "Scheda dei titoli più curata",
    changes: [
      "L'immagine della scheda ora sfuma nello sfondo della pagina, senza bordi netti.",
      "Nuovo avviso quando un titolo non è ancora disponibile, con la possibilità di aggiungerlo subito alla tua lista.",
      "Immagini in qualità più alta: sfondi, loghi, episodi e copertine dei trailer.",
      "La descrizione mostra 4 righe: con “Mostra tutto” puoi leggerla per intero.",
      "Arrivano le note di versione: le trovi qui e nella campanella delle notifiche.",
    ],
  },
  {
    version: "1.0.0",
    kinds: ["major", "improve", "improve", "improve", "improve"],
    releasedAt: "2026-11-26T14:56:44Z",
    title: "Nuova scheda dei titoli",
    changes: [
      "Scheda completamente ridisegnata con logo, voto, durata, generi e descrizione in evidenza.",
      "Cast, regia, audio e sottotitoli accanto alla descrizione.",
      "“La mia lista” e “Mi piace” funzionano e restano salvati.",
      "Episodi delle serie in italiano con scelta della stagione.",
      "Sezione “Trailer e video” con player e playlist.",
    ],
  },
];

export const APP_VERSION = RELEASES[0].version;

/* ---------- Tipi di modifica e voci riservate all'amministratore ---------- */
export const CHANGE_KINDS = [
  { key: "major", label: "Novità importanti" },
  { key: "improve", label: "Miglioramenti" },
  { key: "fix", label: "Correzioni" },
];

/** Vero se nel browser c'è un account amministratore connesso. */
export function isAdminViewer() {
  try {
    if (!localStorage.getItem("user_token")) return false;
    const user = JSON.parse(localStorage.getItem("flixit_current_user_v1") || "null")?.user;
    return !!(user && (user.is_admin || user.role === "admin" || user.role === "superadmin"));
  } catch {
    return false;
  }
}

/** Le voci di una versione come { text, kind, admin }; senza quelle admin per gli utenti. */
export function visibleChanges(release, admin = isAdminViewer()) {
  if (!release || (release.admin && !admin)) return [];
  return (release.changes || [])
    .map((change, i) => (typeof change === "string"
      ? { text: change, kind: (release.kinds && release.kinds[i]) || "improve", admin: !!release.admin }
      : { kind: "improve", ...change, admin: !!(change.admin || release.admin) }))
    .filter((change) => admin || !change.admin);
}

/** Versioni che questo visitatore può vedere (almeno una voce per lui). */
export function visibleReleases(admin = isAdminViewer()) {
  return RELEASES.filter((release) => visibleChanges(release, admin).length > 0);
}

export function latestVisibleVersion(admin = isAdminViewer()) {
  return (visibleReleases(admin)[0] || RELEASES[0]).version;
}
export const RELEASE_LINK = "#flixit-release-notes";
export const RELEASE_OPEN_EVENT = "flixit:open-release-notes";
export const RELEASE_SEEN_EVENT = "flixit:release-seen";
const SEEN_KEY = "flixit:release-seen";
const READ_KEY = "flixit:release-read";

export function findRelease(version) {
  return RELEASES.find((release) => release.version === version) || RELEASES[0];
}

export function releaseTime(release) {
  const time = Date.parse(release?.releasedAt || "");
  return Number.isFinite(time) ? time : 0;
}

/* ---------- Popup: una sola volta per la versione corrente ---------- */
export function hasSeenRelease(version = latestVisibleVersion()) {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    if (!seen) return false;
    const seenIndex = RELEASES.findIndex((release) => release.version === seen);
    const wanted = RELEASES.findIndex((release) => release.version === version);
    // Vista una versione uguale o più recente di quella da mostrare.
    return seenIndex >= 0 && wanted >= 0 && seenIndex <= wanted;
  } catch {
    return true;
  }
}

/* ---------- Notifiche lette, una per versione ---------- */
export function readReleaseVersions() {
  const read = new Set();
  try {
    const list = JSON.parse(localStorage.getItem(READ_KEY) || "[]");
    if (Array.isArray(list)) list.forEach((version) => read.add(String(version)));
    // Chi aveva gia' chiuso il popup di una versione l'ha gia' letta.
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen) read.add(seen);
  } catch {}
  return read;
}

export function markReleasesRead(versions) {
  try {
    const read = readReleaseVersions();
    (versions || []).forEach((version) => read.add(String(version)));
    localStorage.setItem(READ_KEY, JSON.stringify(Array.from(read)));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_SEEN_EVENT));
  } catch {}
}

export function markReleaseSeen(version = APP_VERSION) {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {}
  markReleasesRead([version]);
}

export function openReleaseNotes(version = APP_VERSION) {
  try {
    window.dispatchEvent(new CustomEvent(RELEASE_OPEN_EVENT, { detail: { version } }));
  } catch {}
}

export function formatReleaseDate(iso) {
  try {
    return new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}
