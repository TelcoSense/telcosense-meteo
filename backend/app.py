import os
from datetime import datetime
from pathlib import Path
from threading import Lock
from time import monotonic

from flask import Flask, jsonify, request, send_file
from influxdb_client import InfluxDBClient
from influxdb_client.client.exceptions import InfluxDBError
from urllib3.exceptions import HTTPError
from waitress import serve

from .weather import CODE_FIELDS, STATION_ZONE, Weather
from .weather_icon import icon_path

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"


def create_app(weather):
    app = Flask(__name__, static_folder=str(FRONTEND), static_url_path="")
    graph_lock = Lock()
    graph_payload = None
    graph_expires = 0
    icon_lock = Lock()
    icon_codes = {}
    icon_expires = 0

    @app.get("/")
    def dashboard():
        return app.send_static_file("index.html")

    @app.after_request
    def api_headers(response):
        if request.path.startswith("/api/"):
            response.headers["Access-Control-Allow-Origin"] = "*"
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.errorhandler(InfluxDBError)
    @app.errorhandler(HTTPError)
    @app.errorhandler(OSError)
    def unavailable(error):
        app.logger.warning("Weather database query failed (%s)", type(error).__name__)
        return jsonify(error="Weather data temporarily unavailable"), 503

    @app.get("/api/meteo")
    def current():
        readings = weather.current()
        if readings is None:
            return jsonify(error="No recent station readings"), 503
        return jsonify(readings)

    @app.get("/api/meteo/icon.png", defaults={"field": "code"})
    @app.get("/api/meteo/icon-15m.png", defaults={"field": "code15m"})
    def weather_icon(field):
        nonlocal icon_codes, icon_expires
        # Both URLs share one bounded query, including during station outages.
        with icon_lock:
            if monotonic() >= icon_expires:
                try:
                    icon_codes = weather.latest(CODE_FIELDS)
                except (InfluxDBError, HTTPError, OSError) as error:
                    app.logger.warning("Weather icon query failed (%s)", type(error).__name__)
                    icon_codes = {}
                icon_expires = monotonic() + 15
            code = icon_codes.get(field)

        path = icon_path(code, datetime.now(STATION_ZONE))
        response = send_file(path, mimetype="image/png", conditional=False, etag=False)
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/api/graph")
    def graph():
        nonlocal graph_payload, graph_expires
        with graph_lock:
            if graph_payload is None or monotonic() >= graph_expires:
                graph_payload = app.json.dumps(weather.graph())
                graph_expires = monotonic() + 60
            return app.response_class(graph_payload, mimetype="application/json")

    return app


if __name__ == "__main__":
    required = ("METEO_INFLUX_URL", "METEO_INFLUX_ORG", "METEO_INFLUXDB_TOKEN")
    missing = [key for key in required if not os.environ.get(key)]
    if missing:
        raise SystemExit("Missing settings: " + ", ".join(missing))
    host = os.getenv("METEO_BIND_IP", "127.0.0.1")
    port = os.getenv("METEO_HTTP_PORT", "8080")
    if os.getenv("METEO_PORT"):
        host, _, port = os.environ["METEO_PORT"].rpartition(":")
    with InfluxDBClient(url=os.environ["METEO_INFLUX_URL"], org=os.environ["METEO_INFLUX_ORG"],
                        token=os.environ["METEO_INFLUXDB_TOKEN"], timeout=10000) as client:
        serve(create_app(Weather(client.query_api())), host=host or "0.0.0.0", port=int(port))
