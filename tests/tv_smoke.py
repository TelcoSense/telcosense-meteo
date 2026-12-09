"""Load the production dashboard on the Chromium engine used in Tizen 4 TVs."""
import json
import socket
import time
from datetime import UTC, datetime, timedelta
from threading import Thread
from urllib.request import Request, urlopen

from flask import request
from urllib3.exceptions import HTTPError
from werkzeug.serving import make_server

from backend.app import create_app


class StationFixture:
    available = False
    history_available = False
    humidity = 65
    code = 61
    graph_requests = 0

    def current(self):
        if not self.available:
            return None
        return dict(temp=7.5, humi=self.humidity, press=990.5, visib=800, windSpeed=2.3,
                    rain=1, rainSum=5, snowSum=0, code=self.code,
                    sunrise="2026-12-09T06:36:32Z", sunset="2026-12-09T14:55:38Z")

    def graph(self):
        self.graph_requests += 1
        if not self.history_available:
            raise HTTPError("fixture history unavailable")
        start = datetime(2026, 12, 8, 18, 7, tzinfo=UTC)
        times = [(start + timedelta(minutes=5 * i)).isoformat() for i in range(145)]
        series = {"time": times, "values": [2 + i / 100 for i in range(len(times))]}
        return dict(temp=series, rain=series, humi=series,
                    windSpeed={**series, "windDir": [45] * len(times)})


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
    app = create_app(fixture)

    @app.before_request
    def delay_fonts():
        if request.path.endswith(".woff2"):
            time.sleep(0.5)

    http = make_server("0.0.0.0", 0, app, threaded=True)
    Thread(target=http.serve_forever, daemon=True).start()
    try:
        session = driver("/session", {"desiredCapabilities": {
            "browserName": "chrome", "loggingPrefs": {"browser": "ALL"},
            "chromeOptions": {"args": ["--window-size=1600,900", "--enable-webgl",
                                       "--ignore-gpu-blacklist", "--use-gl=desktop"]}}})
        path = "/session/" + session["sessionId"]

        def js(script):
            return driver(path + "/execute", {"script": script, "args": []})["value"]

        def wait_for(expression, attempts=100):
            for _ in range(attempts):
                if js("return " + expression):
                    return
                time.sleep(0.1)
            raise AssertionError(expression)

        try:
            host = socket.gethostbyname(socket.gethostname())
            driver(path + "/url", {"url": f"http://{host}:{http.server_port}/"})
            assert "Chrome/56." in js("return navigator.userAgent")
            offline = ("document.body.classList.contains('station-offline') && "
                       "document.getElementById('stationStatus').textContent === "
                       "'Live readings are temporarily unavailable.'")
            live = "!document.body.classList.contains('station-offline')"
            wait_for(offline)
            assert js("return getComputedStyle(document.querySelector('.outer')).visibility") == "hidden"
            assert js("return getComputedStyle(document.querySelector('.station-status')).display") == "flex"
            wait_for("document.querySelector('.station-status img').naturalWidth > 0")
            wait_for("document.fonts.check('400 20px Inter', 'Live readings')")
            assert "Inter" in js("return getComputedStyle(document.getElementById('stationStatus')).fontFamily")
            assert fixture.graph_requests == 0
            fixture.available = True
            wait_for(live, attempts=200)
            assert js("return getComputedStyle(document.querySelector('.station-status')).display") == "none"
            assert js("return document.getElementById('temp').textContent.trim()") == "7.5 °C"
            wait_for("document.getElementById('historyStatus').textContent === "
                     "'Chart history is temporarily unavailable.'")
            fixture.history_available = True
            js("refreshWeather()")
            wait_for("document.querySelectorAll('.flex-cell canvas').length === 4")
            requests_after_history_loaded = fixture.graph_requests
            assert js("return document.querySelector('img[alt*=QR]').naturalWidth") == 444
            assert js("return !!document.querySelector('#animation canvas')")
            js("window.firstCanvas = document.querySelector('#animation canvas')")
            fixture.code = 0
            fixture.humidity = 0
            js("refreshWeather()")
            wait_for("document.getElementById('weatherText').textContent === 'Clear'")
            assert js("return !document.body.contains(window.firstCanvas)")
            assert js("return document.getElementById('dewPoint').textContent") == "N/A"
            assert fixture.graph_requests == requests_after_history_loaded
            fixture.available = False
            js("refreshWeather()")
            wait_for(offline)
            assert js("return getComputedStyle(document.querySelector('.outer')).visibility") == "hidden"
            assert js("return !document.querySelector('#animation canvas')")
            fixture.available = True
            js("refreshWeather()")
            wait_for(live)
            # Compare painted tick bounds with a fresh canvas using the loaded local font.
            check_axes = """
                var ctx = document.createElement('canvas').getContext('2d');
                return ['tempChart','humiChart','rainChart','windChart'].every(function(id) {
                    var chart = echarts.getInstanceByDom(document.getElementById(id));
                    var labels = chart.getZr().storage.getDisplayList().filter(function(e) {
                        return e.type === 'tspan' && !e.ignore && !e.invisible &&
                            /^\\d{2}:\\d{2}$/.test(e.style.text);
                    });
                    var edges = labels.map(function(e) {
                        ctx.font = e.style.font;
                        var box = e.getBoundingRect().clone();
                        box.applyTransform(e.getComputedTransform());
                        return [box.x, box.x + box.width,
                                Math.abs(ctx.measureText(e.style.text).width - box.width)];
                    }).sort(function(a,b) { return a[0] - b[0]; });
                    return edges.length >= 2 && edges.every(function(edge, i) {
                        return edge[2] < 0.1 && (i === 0 || edges[i-1][1] <= edge[0]);
                    });
                });
            """
            assert js("return document.fonts.check('400 16px Chivo', '00:00')")
            assert js(check_axes), "TV axis labels have incorrect font metrics or overlap"
            # An iframe gives Chrome 56 exact mobile viewports below its minimum window width.
            js("window.phone = document.createElement('iframe'); phone.style.border = '0';"
               "phone.style.width = '320px'; phone.src = '/'; document.body.appendChild(phone)")
            wait_for("phone.contentDocument.querySelector('#historyCharts') && "
                     "!phone.contentDocument.body.classList.contains('station-offline') && "
                     "!phone.contentDocument.getElementById('historyCharts').hidden")
            for width in (320, 360, 390, 430):
                js(f"phone.style.width = '{width}px'")
                wait_for("phone.contentWindow.echarts.getInstanceByDom("
                         "phone.contentDocument.getElementById('tempChart')).getWidth() === "
                         "phone.contentDocument.getElementById('tempChart').clientWidth")
                assert js("return phone.contentWindow.Function(" + json.dumps(check_axes) + ")()"), width
            fixture.available = False
            js("phone.contentWindow.refreshWeather()")
            wait_for("phone.contentDocument.body.classList.contains('station-offline')")
            assert js("return phone.contentDocument.querySelector('.station-status img').offsetWidth > 0")
            errors = [log for log in driver(path + "/log", {"type": "browser"})["value"]
                      if log["level"] == "SEVERE" and not (
                          "/api/" in log["message"] and "503" in log["message"])]
            assert not errors, errors[:3]
            print("Chrome 56 rendered current conditions, four charts and a changing weather animation.")
        finally:
            driver(path, method="DELETE")
    finally:
        http.shutdown()
        http.server_close()


if __name__ == "__main__":
    check()
