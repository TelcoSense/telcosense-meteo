import os
from pathlib import Path

from flask import Flask, jsonify, request
from influxdb_client import InfluxDBClient
from influxdb_client.client.exceptions import InfluxDBError
from urllib3.exceptions import HTTPError
from waitress import serve

from .weather import Weather

FRONTEND = Path(__file__).resolve().parents[1] / "frontend-rewrite"


def create_app(weather):
    app = Flask(__name__, static_folder=str(FRONTEND), static_url_path="")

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
        return jsonify(weather.current())

    @app.get("/api/graph")
    def graph():
        return jsonify(weather.graph())

    return app


if __name__ == "__main__":
    required = ("METEO_INFLUX_URL", "METEO_INFLUX_ORG", "METEO_INFLUXDB_TOKEN")
    missing = [key for key in required if not os.environ.get(key)]
    if missing:
        raise SystemExit("Missing settings: " + ", ".join(missing))
    address = os.getenv("METEO_PORT", ":8080")
    host, _, port = address.rpartition(":")
    with InfluxDBClient(url=os.environ["METEO_INFLUX_URL"], org=os.environ["METEO_INFLUX_ORG"],
                        token=os.environ["METEO_INFLUXDB_TOKEN"], timeout=10000) as client:
        serve(create_app(Weather(client.query_api())), host=host or "0.0.0.0", port=int(port))
