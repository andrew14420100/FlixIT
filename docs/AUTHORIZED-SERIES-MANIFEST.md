# Anteprima importazione serie da manifest autorizzato

Prima fase, senza modifiche alla libreria Bunny. Non serve un'API del fornitore:
è sufficiente un file JSON fornito da un titolare dei diritti o da una sorgente
autorizzata. Questa versione riceve il contenuto JSON, non recupera una pagina
web né un URL remoto. Non estrae stream, token o credenziali.

Configurazione Render: `APPROVED_SERIES_MANIFEST_HOSTS` è una lista separata
da virgole di host esatti, approvati dopo verifica dei diritti. È vuota per
impostazione predefinita. Esempio esclusivamente illustrativo:
`media.example.org`.

Endpoint: `POST /api/admin/authorized-series/preview`, riservato al superadmin
con i controlli di sicurezza esistenti. Corpo JSON:

```json
{
  "tmdb_id": 123,
  "title": "Serie dimostrativa",
  "rights_reference": "Riferimento alla licenza di distribuzione",
  "episodes": [
    {
      "season": 1,
      "episode": 1,
      "title": "Primo episodio",
      "url": "https://media.example.org/1.mp4"
    }
  ]
}
```

La risposta contiene il piano ordinato, il numero degli episodi e
`uploads_started: 0`. La licenza non viene verificata automaticamente:
`rights_verified: false`. Si rifiutano URL con token o credenziali, origini
non approvate e duplicati interni allo stesso manifest. Nessun URL viene
contattato. Nessun contenuto viene pubblicato.

Collaudo unitario: da `backend/` eseguire
`python -m unittest discover -s tests -p test_authorized_series_manifest.py`.

Ancora da implementare: interfaccia Studio, acquisizione sicura di un manifest
statico da un'origine approvata, riconciliazione con TMDB e Bunny, verifica
umana della licenza, coda persistente, importazione effettiva, limiti di costo,
webhook verificati e pubblicazione. Non attivare trasferimenti prima di questi
controlli.
