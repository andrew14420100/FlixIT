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
      { text: 