import json
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from conftest import wait_event


def create_channel(client, owner, members, kind="direct"):
    body = {"kind": kind, "member_ids": [member["user"]["id"] for member in members]}
    if kind == "group":
        body["title"] = "Тестовая группа"
    response = client.post("/channels", headers=owner["headers"], json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def send(client, owner, channel_id, text="Привет", client_id=None):
    return client.post(f"/channels/{channel_id}/messages", headers=owner["headers"], json={
        "client_message_id": client_id or str(uuid4()), "text": text,
    })


def test_message_delivery_idempotency_unread_and_read(client, register, websocket):
    alice, bob, outsider = register("alice"), register("bob"), register("outsider")
    channel_id = create_channel(client, alice, [bob])
    with websocket(bob) as bob_ws, websocket(alice) as alice_ws, websocket(alice) as other_device:
        response = send(client, alice, channel_id)
        assert response.status_code == 201, response.text
        message = response.json()
        assert isinstance(message["id"], str)
        for connection in (bob_ws, alice_ws, other_device):
            assert wait_event(connection, "message.created")["message"] == message
        repeated = send(client, alice, channel_id, client_id=message["client_message_id"])
        assert repeated.status_code == 200
        assert repeated.json() == message
        assert send(client, alice, channel_id, "Другой текст", message["client_message_id"]).status_code == 409
        assert client.get(f"/channels/{channel_id}", headers=bob["headers"]).json()["unread_count"] == 1
        assert client.get(f"/channels/{channel_id}", headers=alice["headers"]).json()["unread_count"] == 0
        marked = client.put(f"/channels/{channel_id}/read", headers=bob["headers"], json={"message_id": message["id"]})
        assert marked.status_code == 200
        assert wait_event(alice_ws, "read.updated") == marked.json()
        assert client.get(f"/channels/{channel_id}", headers=bob["headers"]).json()["unread_count"] == 0
        history = client.get(f"/channels/{channel_id}/messages", headers=bob["headers"]).json()
        assert history["items"] == [message]
    assert client.get(f"/channels/{channel_id}/messages", headers=outsider["headers"]).status_code == 404
    assert send(client, outsider, channel_id).status_code == 404
    assert client.get("/channels", headers=outsider["headers"]).json() == {"items": []}
    assert send(client, alice, channel_id, " \n\t").status_code == 422
    assert send(client, alice, channel_id, "x" * 4097).status_code == 422


def test_group_read_receipts_are_individual_and_monotonic(client, register):
    alice, bob, carol = register("alice"), register("bob"), register("carol")
    channel_id = create_channel(client, alice, [bob, carol], kind="group")
    first = send(client, alice, channel_id, "Первое").json()
    second = send(client, alice, channel_id, "Второе").json()
    for message in (second, first):
        response = client.put(f"/channels/{channel_id}/read", headers=bob["headers"], json={"message_id": message["id"]})
        assert response.status_code == 200
        assert response.json()["last_read_message_id"] == second["id"]
    channel = client.get(f"/channels/{channel_id}", headers=alice["headers"]).json()
    receipts = {receipt["user_id"]: receipt["last_read_message_id"] for receipt in channel["read_receipts"]}
    assert receipts[bob["user"]["id"]] == second["id"]
    assert receipts[carol["user"]["id"]] is None
    assert client.get(f"/channels/{channel_id}", headers=carol["headers"]).json()["unread_count"] == 2
    another = create_channel(client, alice, [bob])
    assert client.put(f"/channels/{another}/read", headers=bob["headers"], json={"message_id": second["id"]}).status_code == 422


def test_cursor_pagination_before_after_and_channel_validation(client, register):
    alice, bob = register("alice"), register("bob")
    channel_id = create_channel(client, alice, [bob])
    messages = []
    for number in range(110):
        response = send(client, alice, channel_id, str(number))
        assert response.status_code == 201, response.text
        messages.append(response.json())
    url = f"/channels/{channel_id}/messages"
    page = client.get(url, headers=bob["headers"]).json()
    assert page["items"] == messages[60:]
    assert page["has_more"] is True
    page = client.get(url, headers=bob["headers"], params={"before": page["next_cursor"]}).json()
    assert page["items"] == messages[10:60]
    page = client.get(url, headers=bob["headers"], params={"before": page["next_cursor"]}).json()
    assert page == {"items": messages[:10], "next_cursor": None, "has_more": False}
    recovered = []
    cursor = messages[0]["id"]
    while True:
        page = client.get(url, headers=bob["headers"], params={"after": cursor}).json()
        recovered.extend(page["items"])
        if not page["has_more"]:
            break
        cursor = page["next_cursor"]
    assert recovered == messages[1:]
    assert client.get(url, headers=bob["headers"], params={"before": cursor, "after": cursor}).status_code == 422
    assert client.get(url, headers=bob["headers"], params={"before": "9223372036854775808"}).status_code == 422
    group = create_channel(client, alice, [bob], kind="group")
    assert client.get(f"/channels/{group}/messages", headers=bob["headers"], params={"after": cursor}).status_code == 422


def test_concurrent_direct_creation_and_message_retries(client, register):
    alice, bob = register("alice"), register("bob")

    def create(pair):
        owner, member = pair
        return client.post("/channels", headers=owner["headers"], json={"kind": "direct", "member_ids": [member["user"]["id"]]})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(create, [(alice, bob), (bob, alice)]))
    assert sorted(response.status_code for response in results) == [200, 201]
    channel_id = results[0].json()["id"]
    assert results[1].json()["id"] == channel_id
    assert len(results[0].json()["members"]) == 2
    client_id = str(uuid4())
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: send(client, alice, channel_id, client_id=client_id), range(4)))
    assert sorted(response.status_code for response in results) == [200, 200, 200, 201]
    assert len({response.json()["id"] for response in results}) == 1
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda number: send(client, alice, channel_id, str(number)), range(8)))
    assert all(response.status_code == 201 for response in results)
    channel = client.get(f"/channels/{channel_id}", headers=bob["headers"]).json()
    history = client.get(f"/channels/{channel_id}/messages", headers=bob["headers"]).json()["items"]
    assert len(history) == 9
    assert channel["last_message"]["id"] == history[-1]["id"]
    assert channel["unread_count"] == 9
    assert [int(message["id"]) for message in history] == sorted(int(message["id"]) for message in history)


def test_presence_typing_heartbeat_and_membership(client, register, websocket):
    alice, bob, outsider = register("alice"), register("bob"), register("outsider")
    channel_id = create_channel(client, alice, [bob])
    with websocket(bob) as bob_ws:
        with websocket(alice) as alice_ws:
            assert wait_event(bob_ws, "presence.updated", lambda payload: payload["user_id"] == alice["user"]["id"])["online"] is True
            nonce = str(uuid4())
            alice_ws.send(json.dumps({"event": "ping", "payload": {"nonce": nonce}}))
            assert wait_event(alice_ws, "pong") == {"nonce": nonce}
            with websocket(alice) as other_device:
                for connection, is_typing in [(alice_ws, True), (other_device, True), (alice_ws, False)]:
                    connection.send(json.dumps({"event": "typing.set", "payload": {"channel_id": channel_id, "is_typing": is_typing}}))
                    assert wait_event(bob_ws, "typing.updated")["is_typing"] is True
                other_device.send(json.dumps({"event": "typing.set", "payload": {"channel_id": channel_id, "is_typing": False}}))
                assert wait_event(bob_ws, "typing.updated")["is_typing"] is False
            state = client.get(f"/channels/{channel_id}", headers=bob["headers"]).json()
            assert next(member for member in state["members"] if member["id"] == alice["user"]["id"])["online"] is True
            alice_ws.send(json.dumps({"event": "typing.set", "payload": {"channel_id": channel_id, "is_typing": True}}))
            assert wait_event(bob_ws, "typing.updated")["is_typing"] is True
            assert wait_event(bob_ws, "typing.updated", lambda payload: not payload["is_typing"], timeout=7)["expires_at"] is None
        assert wait_event(bob_ws, "presence.updated", lambda payload: payload["user_id"] == alice["user"]["id"])["online"] is False
        with websocket(outsider) as stranger_ws:
            stranger_ws.send(json.dumps({"event": "typing.set", "payload": {"channel_id": channel_id, "is_typing": True}}))
            assert wait_event(stranger_ws, "error")["code"] == "FORBIDDEN"
