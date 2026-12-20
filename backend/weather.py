"""Read the reference station's current observations and graph series."""
from datetime import UTC, datetime
from math import isfinite
from zoneinfo import ZoneInfo

from .solar import sun_times

CODE_FIELDS = {"pwd_pw_code": "code", "pwd_pw_code_15m": "code15m"}
CURRENT_FIELDS = {
    "humi": "humi", "press": "press", "pwd_visibility": "visib", "temp": "temp",
    "wind_speed": "windSpeed", "wind_dir": "windDir", "rain": "rain", **CODE_FIELDS,
}
GRAPH_FIELDS = {
    "temp": "temp", "wind_speed": "windSpeed", "pwd_water_intensity": "rain", "humi": "humi",
}
STATION_ZONE = ZoneInfo("Europe/Prague")


class Weather:
    def __init__(self, query_api):
        self.query_api = query_api

    def records(self, period, fields, operation=""):
        # Inputs are the fixed station field names and windows below.
        field_filter = " or ".join(f'r._field == "{name}"' for name in fields)
        query = (
            'from(bucket: "realtime_gauges")'
            f' |> range(start: -{period})'
            ' |> filter(fn: (r) => r._measurement == "reference_vut")'
            f' |> filter(fn: (r) => {field_filter}) {operation}'
        )
        for record in self.query_api.query_stream(query):
            value = record.get_value()
            if type(value) in (float, int) and isfinite(value):
                yield record.get_field(), record.values.get("_time"), value

    def latest(self, fields):
        result = dict.fromkeys(fields.values())
        for field, _, value in self.records("5m", fields, "|> last()"):
            result[fields[field]] = value
        return result

    def current(self):
        result = self.latest(CURRENT_FIELDS)
        if not any(value is not None for key, value in result.items()
                   if key not in ("code", "code15m", "windDir")):
            return None

        result["rainSum"] = None
        for _, _, value in self.records("24h", ["rain"], "|> sum()"):
            result["rainSum"] = value

        first = last = None
        for _, timestamp, value in self.records("24h", ["pwd_snow_sum"]):
            if first is None or timestamp < first[0]:
                first = timestamp, value
            if last is None or timestamp >= last[0]:
                last = timestamp, value
        result["snowSum"] = None
        if first:
            snow = last[1] - first[1]
            result["snowSum"] = snow + 999 if snow < 0 else snow
        result["sunrise"], result["sunset"] = sun_times(datetime.now(STATION_ZONE).date())
        return result

    def graph(self):
        series = {key: [] for key in GRAPH_FIELDS.values()}
        directions = {}
        for field, timestamp, value in self.records("12h4m", [*GRAPH_FIELDS, "wind_dir"]):
            if field == "wind_dir":
                directions[timestamp] = value
            else:
                series[GRAPH_FIELDS[field]].append((timestamp, value))

        result = {}
        for name, samples in series.items():
            samples.sort(key=lambda sample: sample[0])
            times = [stamp.astimezone(UTC) for stamp, _ in samples]
            # Preserve the Go time.UnixDate representation consumed by existing clients.
            result[name] = {
                "time": [f"{t:%a %b} {t.day:2d} {t:%H:%M:%S UTC %Y}" for t in times],
                "values": [value for _, value in samples],
            }
            if name == "windSpeed":
                result[name]["windDir"] = [directions.get(t) for t in times]
        return result
