"""La mia lista e i Mi piace: ogni account vede e modifica solo i propri titoli."""
import uuid


def guest():
    return "user_" + uuid.uuid4().hex[:9]


def item(user_id, media_id=550, media_type="movie"):
    return {"user_id": user_id, "media_id": media_id, "media_type": media_type, "title": "Fight Club"}


def test_lista_del_browser_senza_account(api):
    g = guest()
    assert api.post("/api/user/list/add", json=item(g)).json()["in_list"] is True
    rows = api.get(f"/api/user/list/{g}").json()["items"]
    assert [(r["media_id"], r["media_type"]) for r in rows] == [(550, "movie")]
    assert api.get(f"/api/user/list/check/{g}/movie/550").json()["in_list"] is True
    assert api.post("/api/user/list/remove", json=item(g)).json()["in_list"] is False


def test_nessuno_legge_o_scrive_la_lista_di_un_account(api, make_user):
    owner, owner_token = make_user()
    _, other_token = make_user()
    assert api.post("/api/user/list/add", token=owner_token, json=item(guest(), 603)).status_code == 200

    # Senza token, l'id di un account non basta.
    assert api.get(f"/api/user/list/{owner['id']}").status_code == 401
    assert api.post("/api/user/list/add", json=item(owner["id"], 13)).status_code == 401
    assert api.post("/api/user/like/toggle", json=item(owner["id"], 13)).status_code == 401
    # Con il token di un altro account si vede la lista dell'altro, non quella del proprietario.
    seen = api.get(f"/api/user/list/{owner['id']}", token=other_token).json()["items"]
    assert all(r["media_id"] != 603 for r in seen)
    assert [r["media_id"] for r in api.get(f"/api/user/list/{owner['id']}", token=owner_token).json()["items"]] == [603]


def test_i_titoli_salvati_prima_dell_accesso_passano_all_account(api, make_user):
    g = guest()
    api.post("/api/user/list/add", json=item(g, 680))
    api.post("/api/user/like/toggle", json=item(g, 680))
    _, token = make_user()
    api.post("/api/user/list/add", token=token, json=item(g, 155))

    mine = {r["media_id"] for r in api.get(f"/api/user/list/{g}", token=token).json()["items"]}
    assert mine == {680, 155}
    assert api.get(f"/api/user/like/check/{g}/movie/680", token=token).json()["liked"] is True
    # Il browser non conserva più una copia a parte.
    assert api.get(f"/api/user/list/{g}").json()["items"] == []
