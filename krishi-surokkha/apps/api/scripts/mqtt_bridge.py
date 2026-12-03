"""Optional MQTT bridge: subscribes to device topics and forwards readings to the API's /api/iot/ingest.

Field devices (ESP32 etc.) publish JSON to   ks/<STATION_CODE>/readings
    {"key": "<device key>", "readings": [{"kind": "soil_moisture", "value": 31.2, "measured_at": "2026-12-03T10:00:00Z"}]}

The bridge holds no database access: the API authenticates every message with the station's device key, exactly as for
devices that post over HTTPS. Requires a broker (e.g. Mosquitto) and `pip install paho-mqtt httpx`.

    KS_MQTT_URL=mqtt://localhost:1883 KS_API_URL=http://localhost:8000 python -m scripts.mqtt_bridge
"""
import json
import logging
import os
from urllib.parse import urlparse

import httpx

log = logging.getLogger("krishi.mqtt")


def main() -> None:
    import paho.mqtt.client as mqtt  # imported here so the API never depends on it

    broker = urlparse(os.environ.get("KS_MQTT_URL", "mqtt://localhost:1883"))
    api = os.environ.get("KS_API_URL", "http://localhost:8000").rstrip("/") + "/api/iot/ingest"
    http = httpx.Client(timeout=10)

    def on_connect(client, *_):
        client.subscribe("ks/+/readings", qos=1)
        log.info("subscribed on %s", broker.geturl())

    def on_message(_client, _userdata, msg):
        station = msg.topic.split("/")[1]
        try:
            body = json.loads(msg.payload)
            r = http.post(api, json={"station": station, "readings": body["readings"]}, headers={"X-Device-Key": body["key"]})
            if r.status_code >= 300:
                log.warning("station %s rejected: %s %s", station, r.status_code, r.text[:200])
        except (ValueError, KeyError) as e:
            log.warning("station %s sent a malformed message: %s", station, e)
        except httpx.HTTPError as e:
            log.error("API unreachable: %s", e)

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    if broker.username:
        client.username_pw_set(broker.username, broker.password)
    if broker.scheme == "mqtts":
        client.tls_set()
    client.on_connect, client.on_message = on_connect, on_message
    client.connect(broker.hostname or "localhost", broker.port or (8883 if broker.scheme == "mqtts" else 1883))
    client.loop_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
