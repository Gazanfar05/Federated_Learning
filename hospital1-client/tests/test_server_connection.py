from __future__ import annotations

from client.api.server_client import ServerClient


def test_server_client_init_uses_tls_config():
    client = ServerClient()
    assert client.session.verify.endswith('ca.crt')
    assert client.session.cert[0].endswith('hospital1.crt')


def test_heartbeat_omits_round_id_from_request_body(monkeypatch):
    client = ServerClient()
    request_data = {}

    class Response:
        def raise_for_status(self):
            return None

        def json(self):
            return {"status": "alive"}

    def fake_post(url, *, json, timeout):
        request_data.update(url=url, payload=json, timeout=timeout)
        return Response()

    monkeypatch.setattr(client.session, "post", fake_post)

    result = client.heartbeat(round_id=4, status="TRAINING")

    assert result["ok"] is True
    assert request_data["payload"]["client_id"] == "hospital_01"
    assert request_data["payload"]["status"] == "TRAINING"
    assert "round_id" not in request_data["payload"]
