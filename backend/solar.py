"""Station sunrise and sunset, using the original go-sunrise v1.1.0 equations."""
from datetime import UTC, datetime, time
from math import acos, asin, cos, degrees, radians, sin

LATITUDE = 49.2271187779858
LONGITUDE = 16.57441338218726


def sun_times(day):
    noon = datetime.combine(day, time(12), UTC)
    solar_noon = noon.timestamp() / 86400 + 2440587.5 - LONGITUDE / 360
    days_since_j2000 = solar_noon - 2451545
    anomaly = radians((357.5291 + 0.98560028 * days_since_j2000) % 360)
    center = 1.9148 * sin(anomaly) + 0.0200 * sin(2 * anomaly) + 0.0003 * sin(3 * anomaly)
    perihelion = 102.93005 + 0.3179526 * days_since_j2000 / 36525
    longitude = radians((degrees(anomaly) + center + 180 + perihelion) % 360)
    transit = solar_noon + 0.0053 * sin(anomaly) - 0.0069 * sin(2 * longitude)
    declination = asin(sin(longitude) * 0.39779)
    latitude = radians(LATITUDE)
    angle = acos((-0.01449 - sin(latitude) * sin(declination)) / (cos(latitude) * cos(declination)))
    half_day = degrees(angle) / 360

    def utc_timestamp(julian_day):
        seconds = int((julian_day - 2440587.5) * 86400)
        return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    return utc_timestamp(transit - half_day), utc_timestamp(transit + half_day)
