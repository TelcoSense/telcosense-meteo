"""Load the production dashboard on the Chromium engine used in Tizen 4 TVs."""
import json
import socket
import time
from threading import Thread
from urllib.request import Request, urlopen

from werkzeug.serving import make_server

from backend.app import create_app


class StationFixture:
    code = 61
    graph_requests = 0

    def current(self):
        return dict(temp=7.5, humi=65, press=990.5, visib=800, windSpeed=2.3,
                    rain=1, rainSum=5, snowSum=0, code=self.code,
                    sunrise="2026-12-09T06:36:32Z", sunset="2026-12-09T14:55:38Z")

    def graph(self):
        self.graph_requests += 1
        series = {"time": ["Wed Dec  9 11:00:00 UTC 2026", "Wed Dec  9 12:00:00 UTC 2026"],
                  "values": [2, 3]}
        return dict(temp=series, rain=series, humi=series, windSpeed={**series, "windDir": [45, 90]})


def driver(path, data=None, method=None):
    request = Request("http://browser:4444/wd/hub" + path, method=method,
                      data=None if data is None else json.dumps(data).encode(),
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        result = json.load(response)
    if result.get("status", 0):
        raise RuntimeError(result["value"])
    return result


def check():
    for _ in range(60):
        try:
            driver("/status")
            break
        except OSError:
            time.sleep(1)
    fixture = StationFixture()
    http = make_server("0.0.0.0", 0, create_app(fixture), threaded=True)
    Thread(target=http.serve_forever, daemon=True).start()
    try:
        session = driver("/session", {"desiredCapabilities": {
            "browserName": "chrome", "loggingPrefs": {"browser": "ALL"},
            "chromeOptions": {"args": ["--window-size=1600,900", "--enable-webgl",
                                       "--ignore-gpu-blacklist", "--use-gl=desktop"]}}})
        path = "/session/" + session["sessionId"]

        def js(script):
            return driver(path + "/execute", {"script": script, "args": []})["value"]

        def wait_for(expression):
            for _ in range(100):
                if js("return " + expression):
                    return
                time.sleep(0.1)
            raise AssertionError(expression)

        try:
            host = socket.gethostbyname(socket.gethostname())
            driver(path + "/url", {"url": f"http://{host}:{http.server_port}/"})
            assert "Chrome/56." in js("return navigator.userAgent")
            wait_for("document.getElementById('loading').style.display === 'none'")
            assert js("return document.getElementById('temp').textContent.trim()") == "7.5  °C"
            assert js("return document.querySelectorAll('.flex-cell canvas').length") == 4
            assert js("return !!document.querySelector('#animation canvas')")
            js("window.firstCanvas = document.querySelector('#animation canvas')")
            fixture.code = 0
            js("refreshWeather()")
            wait_for("document.getElementById('weatherText').textContent === 'Clear'")
            assert js("return !document.body.contains(window.firstCanvas)")
            assert fixture.graph_requests >= 2
            errors = [log for log in driver(path + "/log", {"type": "browser"})["value"]
                      if log["level"] == "SEVERE"]
            assert not errors, errors[:3]
            print("Chrome 56 rendered current conditions, four charts and a changing weather animation.")
        finally:
            driver(path, method="DELETE")
    finally:
        http.shutdown()
        http.server_close()


if __name__ == "__main__":
    check()
