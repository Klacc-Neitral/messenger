import json
from uuid import uuid4

from conftest import wait_event
from test_messages import create_channel, send


def test_cors_preflight_for_attachments_and_profile(client):
    upload = f"/channels/{uuid4()}/messages/file"
    for path, method, requested in (
        (upload, "POST", "authorization,content-type,x-file-name"),
        ("/users/me", "PUT", "authorization,content-type"),
    ):
        response = client.options(path, headers={
            "Origin": "http://localhost:5173", "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": requested,
        })
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert set(requested.split(",")) <= {name.strip().lower() for name in response.headers["access-control-allow-headers"].split(",")}
        rejected = client.options(path, headers={
            "Origin": "https://untrusted.invalid", "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": requested,
        })
        assert rejected.status_code == 400 and "access-control-allow-origin" not in rejected.headers


def test_channel_creation_validates_members_and_activity_reorders_list(client, register):
    alice, bob, carol = register(), register(), register()
    b = bob["user"]["id"]
    for data, status in (
        ({"kind": "group", "title": " ", "member_ids": [b]}, 422),
        ({"kind": "group", "title": "Группа", "member_ids": [b, b]}, 422),
        ({"kind": "direct", "member_ids": [alice["user"]["id"]]}, 422),
        ({"kind": "direct", "member_ids": [str(uuid4())]}, 404),
    ):
        assert client.post("/channels", headers=alice["headers"], json=data).status_code == status
    first = create_channel(client, alice, [bob])
    second = create_channel(client, alice, [carol], kind="group")
    assert [item["id"] for item in client.get("/channels", headers=alice["headers"]).json()["items"]] == [second, first]
    sent = send(client, bob, first, "Подняли чат наверх")
    assert sent.status_code == 201
    items = client.get("/channels", headers=alice["headers"]).json()["items"]
    assert [item["id"] for item in items] == [first, second]
    assert items[0]["last_message"] == sent.json() and items[0]["unread_count"] == 1
    assert client.put(f"/channels/{first}/read", headers=carol["headers"], json={"message_id": sent.json()["id"]}).status_code == 404


def test_bad_websocket_frames_do_not_break_an_authenticated_connection(register, websocket):
    with websocket(register()) as connection:
        for data, code, source in (
            (b"\x00\xff", "INVALID_PAYLOAD", None),
            ("{ broken json", "INVALID_PAYLOAD", None),
            (json.dumps({"event": "ping", "payload": {"nonce": "wrong"}}), "INVALID_PAYLOAD", "ping"),
            (json.dumps({"event": "message.send", "payload": {}}), "INVALID_EVENT", "message.send"),
        ):
            connection.send(data)
            error = wait_event(connection, "error")
            assert (error["code"], error["source_event"]) == (code, source)
        nonce = str(uuid4())
        connection.send(json.dumps({"event": "ping", "payload": {"nonce": nonce}}))
        assert wait_event(connection, "pong") == {"nonce": nonce}
