from urllib.parse import quote
from uuid import uuid4

from app.api.messages import MAX_FILE_BYTES
from conftest import wait_event


def send_file(client, channel_id, author, name, content, key=None, media_type="application/octet-stream"):
    return client.post(
        f"/channels/{channel_id}/messages/file",
        params={"client_message_id": str(key or uuid4())},
        headers={**author["headers"], "X-File-Name": quote(name, safe=""), "Content-Type": media_type},
        content=content,
    )


def direct(client, author, peer):
    response = client.post("/channels", headers=author["headers"], json={
        "kind": "direct", "member_ids": [peer["user"]["id"]],
    })
    assert response.status_code == 201
    return response.json()["id"]


def test_attachment_delivery_history_download_and_permissions(client, register, websocket):
    author, peer, outsider = register(), register(), register()
    channel_id = direct(client, author, peer)
    wrong_channel_id = direct(client, peer, outsider)
    name = "Отчёт за ноябрь.pdf"
    content = b"%PDF-1.7\r\n\x00\x80\xff"
    with websocket(peer) as connection:
        upload = send_file(client, channel_id, author, name, content)
        assert upload.status_code == 201, upload.text
        message = upload.json()
        assert message["attachment"] == {"name": name, "size": len(content)}
        assert wait_event(connection, "message.created")["message"] == message

    history = client.get(f"/channels/{channel_id}/messages", headers=peer["headers"])
    assert history.json()["items"] == [message]
    channel = client.get(f"/channels/{channel_id}", headers=peer["headers"]).json()
    assert channel["last_message"] == message
    assert channel["unread_count"] == 1
    route = f"/channels/{channel_id}/messages/{message['id']}/file"
    download = client.get(route, headers=peer["headers"])
    assert download.status_code == 200
    assert download.content == content
    assert download.headers["content-type"] == "application/octet-stream"
    assert download.headers["content-disposition"] == f"attachment; filename*=UTF-8''{quote(name, safe='')}"
    assert download.headers["cache-control"] == "private, no-store"
    assert client.get(route).status_code == 401
    assert client.get(route, headers=outsider["headers"]).status_code == 404
    assert client.get(f"/channels/{wrong_channel_id}/messages/{message['id']}/file", headers=peer["headers"]).status_code == 404
    assert send_file(client, channel_id, outsider, name, content).status_code == 404


def test_attachment_retry_and_rejected_uploads(client, register):
    author, peer = register(), register()
    channel_id = direct(client, author, peer)
    key = uuid4()
    sent = send_file(client, channel_id, author, "document.txt", b"first", key)
    assert sent.status_code == 201, sent.text
    retry = send_file(client, channel_id, author, "document.txt", b"first", key)
    assert retry.status_code == 200 and retry.json() == sent.json()
    assert send_file(client, channel_id, author, "document.txt", b"other", key).status_code == 409
    text = client.post(f"/channels/{channel_id}/messages", headers=author["headers"], json={
        "client_message_id": str(key), "text": "document.txt",
    })
    assert text.status_code == 409
    assert send_file(client, channel_id, author, "../secret.txt", b"invalid").status_code == 422
    assert send_file(client, channel_id, author, "empty.txt", b"").status_code == 422
    assert send_file(client, channel_id, author, "plain.txt", b"data", media_type="text/plain").status_code == 415

    # Неизвестный Content-Length: лимит должен работать и для потокового тела.
    def too_large():
        chunk = b"x" * (1024 * 1024)
        for _ in range(MAX_FILE_BYTES // len(chunk)):
            yield chunk
        yield b"x"

    response = send_file(client, channel_id, author, "oversized.bin", too_large())
    assert response.status_code == 413, response.text
    assert response.json()["error"]["code"] == "FILE_TOO_LARGE"
    history = client.get(f"/channels/{channel_id}/messages", headers=author["headers"])
    assert history.json()["items"] == [sent.json()]
