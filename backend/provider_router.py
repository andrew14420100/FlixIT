from fastapi import APIRouter, HTTPException, Query
import httpx

router = APIRouter(prefix="/api/provider", tags=["Provider"])

DEBRID_API_KEY = "IL_TUO_TOKEN_DEBRID_QUI"

@router.get("/play")
async def resolve_and_play(q: str = Query(..., description="Titolo del film o serie")):
    try:
        # 1. Ricerca sulla sorgente (es. TorrentGalaxy o wrapper locale)
        # Qui richiami la logica di scraping che filtra per 4K e ITA/Multi
        print(f"[BACKEND] Ricerca sorgente per: {q}")
        
        # Simulazione del magnet trovato dallo scraper
        best_magnet = "magnet:?xt=urn:btih:esempio_4k_ita_hash..."
        
        # 2. Invio automatico a Real-Debrid
        headers = {"Authorization": f"Bearer {DEBRID_API_KEY}"}
        
        async with httpx.AsyncClient() as client:
            # Aggiungi magnet
            add_res = await client.post(
                "https://api.real-debrid.com/rest/1.0/torrents/addMagnet",
                data={"magnet": best_magnet},
                headers=headers
            )
            torrent_id = add_res.json().get("id")
            
            # Seleziona i file
            await client.post(
                f"https://api.real-debrid.com/rest/1.0/torrents/selectFiles/{torrent_id}",
                data={"files": "all"},
                headers=headers
            )
            
            # Info torrent per ottenere i link
            info_res = await client.get(
                f"https://api.real-debrid.com/rest/1.0/torrents/info/{torrent_id}",
                headers=headers
            )
            links = info_res.json().get("links", [])
            
            if not links:
                raise HTTPException(status_code=500, detail="Nessun link generato dal cloud Debrid.")
                
            # Sblocca il link diretto
            unrestrict_res = await client.post(
                "https://api.real-debrid.com/rest/1.0/unrestricted/link",
                data={"link": links[0]},
                headers=headers
            )
            
            direct_stream_url = unrestrict_res.json().get("download")
            
            return {
                "success": True,
                "title": q,
                "streamUrl": direct_stream_url
            }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))