"""Select a pre-rendered station icon using the dashboard's PWD conventions."""
from datetime import datetime
from pathlib import Path

from .solar import sun_times

ICON_DIR = Path(__file__).with_name("icons")
ICON_CODES = {
    "PCLOUDY": (0,),
    "FOG": (4, 5, 10, 30, 31, 32, 33, 34),
    "RAIN": (21, 22, 40, 41, 42, 50, 51, 52, 53, 61, 80, 81),
    "SHOWER": (23, 60, 62, 63, 82, 83, 84),
    "SLEET": (25, 54, 55, 56, 64, 65, 66, 67, 68),
    "SNOW": (24, 70, 71, 72, 73, 74, 75, 76, 85, 86, 87),
}
ICON_BY_CODE = {code: name for name, codes in ICON_CODES.items() for code in codes}


def icon_path(code, station_time):
    name = ICON_BY_CODE.get(code)
    if name is None:
        return ICON_DIR / "UNKNOWN.png"
    sunrise, sunset = sun_times(station_time.date())
    daytime = datetime.fromisoformat(sunrise) < station_time < datetime.fromisoformat(sunset)
    return ICON_DIR / (name + (".png" if daytime else "0.png"))
