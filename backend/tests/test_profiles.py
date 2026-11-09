import pytest

from conftest import wait_event


def test_profile_access_persistence_and_live_updates(client, register, websocket):
    author, peer, outsider = register(), register(), register()
    user_id = author["user"]["id"]
    profile_path = f"/users/{user_id}"
    assert author["user"]["display_name"] is None and author["user"]["bio"] == ""
    assert client.get(profile_path).status_code == 401
    assert client.get(profile_path, headers=peer["headers"]).status_code == 404

    channel = client.post("/channels", headers=author["headers"], json={
        "kind": "group", "title": "Команда", "member_ids": [peer["user"]["id"]],
    })
    assert channel.status_code == 201, channel.text
    with websocket(author) as own_socket, websocket(peer) as peer_socket, websocket(outsider) as outsider_socket:
        updated = client.put("/users/me", headers=author["headers"], json={
            "display_name": "  Мария 🔧  ", "bio": "  Разрабатываю приложения.\r\nЛюблю музыку.  ",
        })
        assert updated.status_code == 200, updated.text
        assert wait_event(own_socket, "profile.updated") == {"user_id": user_id}
        assert wait_event(peer_socket, "profile.updated") == {"user_id": user_id}
        with pytest.raises(TimeoutError):
            outsider_socket.recv(timeout=0.2)

    saved = {**author["user"], "display_name": "Мария 🔧", "bio": "Разрабатываю приложения.\nЛюблю музыку."}
    assert updated.json() == saved
    assert client.get("/users/me", headers=author["headers"]).json() == saved
    assert client.get(profile_path, headers=peer["headers"]).json() == saved
    assert client.get(profile_path, headers=outsider["headers"]).status_code == 404
    lookup = client.get(f"/users/by-username/{saved['username']}", headers=outsider["headers"])
    assert lookup.status_code == 200
    assert lookup.json() == {"id": user_id, "username": saved["username"], "display_name": saved["display_name"]}
    members = client.get(f"/channels/{channel.json()['id']}", headers=peer["headers"]).json()["members"]
    member = next(item for item in members if item["id"] == user_id)
    assert member["display_name"] == saved["display_name"] and "bio" not in member

    login = client.post("/auth/login", json={"username": saved["username"], "password": "strong-password-123"})
    assert login.status_code == 200 and login.json()["user"] == saved


def test_profile_update_validates_fields_and_allows_reset(client, register):
    author, peer = register(), register()
    headers = author["headers"]
    initial = {"display_name": "Настраиваемый профиль", "bio": "Описание"}
    assert client.put("/users/me", json=initial).status_code == 401
    assert client.put("/users/me", headers=headers, json=initial).status_code == 200
    for invalid in (
        {**initial, "username": "different_login"},
        {**initial, "id": peer["user"]["id"]},
        {**initial, "display_name": "я" * 65},
        {**initial, "display_name": "Две\nстроки"},
        {**initial, "bio": "я" * 281},
        {**initial, "bio": "Нельзя\x00"},
        {"display_name": "Без второго поля"},
    ):
        assert client.put("/users/me", headers=headers, json=invalid).status_code == 422
    assert client.put(f"/users/{peer['user']['id']}", headers=headers, json=initial).status_code == 405
    assert client.get("/users/me", headers=peer["headers"]).json() == peer["user"]

    cleared = client.put("/users/me", headers=headers, json={"display_name": "   ", "bio": "\n "})
    assert cleared.status_code == 200
    assert cleared.json() == author["user"]
