import unittest
from datetime import UTC, date, datetime
from unittest.mock import Mock, patch

from influxdb_client.client.flux_table import FluxRecord
from urllib3.exceptions import HTTPError

from backend.app import create_app
from backend.solar import sun_times
from backend.weather import Weather


def record(field, value, minute=None):
    fields = {"_field": field, "_value": value}
    if minute is not None:
        fields["_time"] = datetime(2026, 12, 9, 12, minute, tzinfo=UTC)
    return FluxRecord(table=0, values=fields)


class WeatherTests(unittest.TestCase):
    def setUp(self):
        self.api = Mock()
        self.client = create_app(Weather(self.api)).test_client()

    def test_station_day_matches_original_solar_calculation(self):
        self.assertEqual(sun_times(date(2026, 12, 9)),
                         ("2026-12-09T06:36:32Z", "2026-12-09T14:55:38Z"))

    def test_current_uses_aggregate_without_time_and_wrapped_snow_counter(self):
        self.api.query_stream.side_effect = [
            [record("pwd_pw_code", 61, 0), record("temp", 8.5, 0), record("wind_dir", 270, 0)],
            [record("rain", 3.75)],
            [record("pwd_snow_sum", 2, 1), record("pwd_snow_sum", 998, 0)],
        ]
        response = self.client.get("/api/meteo")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["rainSum"], 3.75)
        self.assertEqual(response.json["snowSum"], 3)
        self.assertEqual(response.json["code"], 61)
        self.assertEqual(response.json["windDir"], 270)
        self.assertEqual(response.json["temp"], 8.5)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")

    def test_time_order_and_missing_wind_direction(self):
        self.api.query_stream.return_value = [
            record("wind_speed", 2.5, 1), record("wind_speed", 1.5, 0), record("wind_dir", 90, 1)
        ]
        graph = self.client.get("/api/graph").json
        self.assertEqual(graph["windSpeed"], {
            "time": ["Wed Dec  9 12:00:00 UTC 2026", "Wed Dec  9 12:01:00 UTC 2026"],
            "values": [1.5, 2.5], "windDir": [None, 90],
        })
        self.assertEqual(graph["rain"], {"time": [], "values": []})

    def test_empty_bucket_and_unavailable_database(self):
        self.api.query_stream.return_value = []
        self.assertEqual(self.client.get("/api/meteo").status_code, 503)
        self.assertEqual(self.api.query_stream.call_count, 1)
        self.assertIn("range(start: -5m)", self.api.query_stream.call_args.args[0])
        self.api.query_stream.side_effect = HTTPError("upstream unavailable")
        self.assertEqual(self.client.get("/api/meteo").status_code, 503)
        self.assertEqual(self.client.get("/api/graph").status_code, 503)
        self.assertEqual(self.client.get("/.env").status_code, 404)
        with self.client.get("/") as page:
            self.assertIn(b"TelcoSense Meteo", page.data)

    def test_partial_readings_preserve_real_zero(self):
        self.api.query_stream.side_effect = [[record("pwd_pw_code", 0, 0)],
                                            [record("temp", 0, 0)], [], []]
        self.assertEqual(self.client.get("/api/meteo").status_code, 503)
        data = self.client.get("/api/meteo").json
        self.assertEqual(data["temp"], 0)
        for field in ("humi", "code", "rainSum", "snowSum"):
            self.assertIsNone(data[field])

    def test_graph_cache_is_shared_and_expires(self):
        self.api.query_stream.side_effect = [[record("temp", 3, 0)], [record("temp", 4, 1)]]
        with patch("backend.app.monotonic", return_value=100) as clock:
            for now in (100, 159):
                clock.return_value = now
                self.assertEqual(self.client.get("/api/graph").json["temp"]["values"], [3])
            clock.return_value = 160
            self.assertEqual(self.client.get("/api/graph").json["temp"]["values"], [4])
        self.assertEqual(self.api.query_stream.call_count, 2)
