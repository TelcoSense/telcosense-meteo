"""Load the production dashboard on the Chromium engine used in Tizen 4 TVs."""
import json
import os
import time
from datetime import UTC, datetime, timedelta
from threading import Thread
from urllib.request import Request, urlopen

from flask import request
from urllib3.exceptions import HTTPError
from werkzeug.serving import make_server

from backend.app import create_app

WEBDRIVER_URL = os.getenv("WEBDRIVER_URL", "http://127.0.0.1:9515").rstrip("/")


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
    request = Request(WEBDRIVER_URL + path, method=method,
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
        if request.path.endswith((".woff2", ".ttf")):
            time.sleep(0.5)

    http = make_server("127.0.0.1", 0, app, threaded=True)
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
            host = "127.0.0.1"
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
            wait_for("Array.from(document.fonts.values()).some(f => f.family.includes('Inter Variable') && f.status === 'loaded')")
            assert "Inter Variable" in js("return getComputedStyle(document.getElementById('stationStatus')).fontFamily")
            assert fixture.graph_requests == 0
            fixture.available = True
            wait_for(live, attempts=200)
            wait_for("Array.from(document.fonts.values()).some(f => f.family === 'Chivo' && f.status === 'loaded')")
            assert js("""return ['date', 'time'].every(id => {
                var style = getComputedStyle(document.getElementById(id));
                return style.fontFamily.split(',')[0] === 'Chivo' && style.fontWeight === '600';
            })""")
            assert js("return getComputedStyle(document.querySelector('.station-status')).display") == "none"
            assert js("return document.getElementById('temp').textContent.trim()") == "7.5 °C"
            assert js("""return ['temp', 'dewPoint', 'press', 'humiCurrent', 'sunrise'].every(id =>
                getComputedStyle(document.getElementById(id)).fontFamily.includes('Inter Variable'))""")
            wait_for("document.getElementById('historyStatus').textContent === "
                     "'Chart history is temporarily unavailable.'")
            fixture.history_available = True
            js("refreshWeather()")
            wait_for("document.querySelectorAll('.flex-cell canvas').length === 4")
            # The history panel can reflow without changing the viewport.
            js("""window.panel = document.getElementById('historyCharts');
                window.plots = Array.from(panel.querySelectorAll('.flex-cell > [id]'));
                window.plotSizes = () => plots.map(el => {
                    var chart = echarts.getInstanceByDom(el);
                    return [chart.getWidth(), chart.getHeight()];
                });
                window.initialSizes = plotSizes();
                panel.style.width = '80%'; panel.style.height = '80%';""")
            wait_for("""plots.length === 4 && plotSizes().every(([w, h], i) =>
                w === plots[i].clientWidth && h === plots[i].clientHeight &&
                w < initialSizes[i][0] && h < initialSizes[i][1])""", attempts=30)
            js("panel.style.width = ''; panel.style.height = ''")
            wait_for("JSON.stringify(plotSizes()) === JSON.stringify(initialSizes)", attempts=30)
            requests_after_history_loaded = fixture.graph_requests
            assert js("return document.querySelector('img[alt*=QR]').naturalWidth") == 444
            assert js("return document.querySelector('img[alt*=QR]').closest('a').href") == "https://telcosense.cz/"
            assert js("return document.querySelector('.mobile-telcosense').offsetWidth === 0")
            check_dashboard_info = r"""
                var link = document.querySelector('.dashboard-info a');
                var version = document.getElementById('appVersion');
                var footer = document.querySelector('.col-2-1').getBoundingClientRect();
                return link.href === 'https://meteo.telcosense.cz/' &&
                    link.textContent === 'meteo.telcosense.cz' && link.offsetWidth > 0 &&
                    /^v\d+\.\d+\.\d+(-dev|\+[0-9a-f]+)$/.test(version.textContent) &&
                    link.getBoundingClientRect().left >= footer.left &&
                    version.getBoundingClientRect().right <= footer.right;
            """
            assert js(check_dashboard_info)
            check_logos = """
                var logos = Array.from(document.querySelectorAll('.top-col-icon img'));
                var visibleHeights = logos.map((img, i) => img.getBoundingClientRect().height *
                    [1, 836/921, 780/847][i]);
                var [utko, eu, tacr] = visibleHeights;
                return logos.length === 3 && utko > 0 &&
                    Math.abs(eu - utko) < 1 && Math.abs(tacr - 0.95 * utko) < 1;
            """
            assert js(check_logos), "Unexpected partner logo proportions"
            assert js("return !!document.querySelector('#animation canvas')")
            assert js("""var canvas = animation.renderer.domElement;
                return canvas.width <= 768 && canvas.height <= 432 &&
                    canvas.clientWidth === innerWidth && canvas.clientHeight === innerHeight;""")
            assert js("""var avg = averageByInterval([0,150000,300000,450000,600000],
                [1,1,3,3,5], 5, [350,350,null,null,10]);
                return avg.values.join() === '1,1,2,3,4' && Math.abs(avg.windDirs[3]) < 0.0001;""")
            js("window.firstCanvas = document.querySelector('#animation canvas')")
            fixture.code = 0
            fixture.humidity = 0
            js("refreshWeather()")
            wait_for("document.getElementById('weatherText').textContent === 'Clear'")
            assert js("return /PCLOUDY0?\\.svg$/.test(document.getElementById('weatherIcon').src)")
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
                    var text = chart.getZr().storage.getDisplayList().filter(e =>
                        e.type === 'tspan' && !e.ignore && !e.invisible);
                    var labels = text.filter(e => /^\\d{2}:\\d{2}$/.test(e.style.text));
                    var yAxis = chart.getOption().yAxis[0];
                    var ticks = text.filter(e => /^-?\\d/.test(e.style.text) && labels.indexOf(e) === -1);
                    if (!ticks.length || !ticks.every(e => e.style.font.endsWith(' Chivo')) ||
                        yAxis.axisPointer.label.fontFamily !== 'Chivo' ||
                        !text.some(e => e.style.text === yAxis.name && e.style.font.includes('Inter Variable')) ||
                        !labels.every(e => e.style.font.includes('Chivo Mono'))) return false;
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
            assert js("return Array.from(document.fonts.values()).some(f => f.family.includes('Chivo Mono') && f.status === 'loaded')")
            assert js(check_axes), "TV axis labels have incorrect font metrics or overlap"
            # An iframe gives Chrome 56 exact mobile viewports below its minimum window width.
            js("window.phone = document.createElement('iframe'); phone.style.border = '0';"
               "phone.style.width = '320px'; phone.height = 640; phone.src = '/'; document.body.appendChild(phone)")
            wait_for("phone.contentDocument.querySelector('#historyCharts') && "
                     "!phone.contentDocument.body.classList.contains('station-offline') && "
                     "!phone.contentDocument.getElementById('historyCharts').hidden")
            for width in (320, 360, 390, 430, 390, 391):
                js(f"phone.style.width = '{width}px'")
                wait_for("phone.contentWindow.echarts.getInstanceByDom("
                         "phone.contentDocument.getElementById('tempChart')).getWidth() === "
                         "phone.contentDocument.getElementById('tempChart').clientWidth")
                assert js("return phone.contentWindow.Function(" + json.dumps(check_axes) + ")()"), width
                assert js("return phone.contentWindow.Function(" + json.dumps(check_logos) + ")()"), width
                assert js("return phone.contentWindow.Function(" + json.dumps(check_dashboard_info) + ")()"), width
            # Chrome 56 uses the percentage fallback for the mobile scroll area.
            js("""window.scroller = phone.contentDocument.querySelector('.outer');
                scroller.scrollTop = 260;
                window.chartTop = phone.contentDocument.getElementById('tempChart').getBoundingClientRect().top;""")
            for height in (704, 640):
                js(f"phone.height = {height}")
                wait_for(f"scroller.clientHeight === {height}")
                assert js("""return phone.contentWindow.scrollY === 0 && scroller.scrollTop === 260 &&
                    phone.contentDocument.getElementById('tempChart').getBoundingClientRect().top === chartTop""")
            assert js("""scroller.scrollTop = scroller.scrollHeight;
                var doc = phone.contentDocument;
                var link = doc.querySelector('.col-2-1 .mobile-telcosense');
                var box = link.getBoundingClientRect();
                return doc.querySelector('.col-2-2').offsetWidth === 0 &&
                    link.href === 'https://telcosense.cz/' && link.querySelector('img').naturalWidth > 0 &&
                    box.height >= 44 && box.top >= doc.querySelector('.col-2-1-bottom').getBoundingClientRect().bottom &&
                    box.bottom <= phone.contentWindow.innerHeight &&
                    link.contains(doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));""")
            fixture.available = False
            js("phone.contentWindow.refreshWeather()")
            wait_for("phone.contentDocument.body.classList.contains('station-offline')")
            assert js("return phone.contentDocument.querySelector('.station-status img').offsetWidth > 0")

            driver(path + "/url", {"url": f"http://{host}:{http.server_port}/?preview=1&pwd=0&minute=540"})
            wait_for("document.querySelectorAll('.flex-cell canvas').length === 4 && !!animation")
            js("window.skyTarget = document.getElementById('animation');"
               "window.codeSelect = document.getElementById('preview-pwd');"
               "window.minutes = document.getElementById('preview-minute')")
            assert js("return codeSelect.value === '0' && animation.clouds.length === 3 && !animation.precipitation.length")
            assert js("return document.getElementById('weatherIcon').src.endsWith('/PCLOUDY.svg')")
            assert js("""var plot = echarts.getInstanceByDom(document.getElementById('humiChart'));
                function topTick() {
                    return plot.getModel().getComponent('yAxis').axis.scale.getExtent()[1];
                }
                var normal = topTick();
                // ECharts would round this range up to 102%.
                createEChart('humiChart', [86, 99.8], lastGraph.humi.time.slice(0, 2), 'Humidity [%]');
                var capped = topTick();
                renderGraph(lastGraph);
                return normal >= Math.max.apply(null, lastGraph.humi.values) && normal < 100 &&
                    capped === 100 && topTick() === normal;""")
            wait_for("animation.cloudMaterials.every(m => m.map.image && m.map.image.width === 512)")
            assert js("return new Set(animation.cloudMaterials.map(m => m.map.image.src)).size === 3")
            js("document.querySelector('.preview-times [value=\"1320\"]').click()")
            assert js("return document.getElementById('weatherIcon').src.endsWith('/PCLOUDY0.svg')")
            assert js("""var stars = skyTarget.querySelector('.sky-stars');
                return stars === skyTarget.firstChild && stars.querySelectorAll('circle').length > 15 &&
                    getComputedStyle(stars).display === 'block';""")
            assert js("""var moon = skyTarget.querySelector('.sky-moon');
                return moon && getComputedStyle(moon).display === 'block' && +moon.style.opacity > 0.5 &&
                    moon.querySelector('path').getAttribute('d').includes('A');""")
            js("codeSelect.value = '63'; codeSelect.onchange()")
            assert js("return getComputedStyle(skyTarget.querySelector('.sky-moon')).display === 'none'")
            assert js("return getComputedStyle(skyTarget.querySelector('.sky-stars')).display === 'none'")
            js("codeSelect.value = '0'; codeSelect.onchange()")
            assert js("""var low = stationMoon(Date.UTC(2026,0,1,7));
                return low.altitude < 0 && skyLighting(mapCode(0,false),
                    {time:Date.UTC(2026,0,1,7),elevation:-12,x:50,y:120}).moonOpacity === 0""")
            js("var sun = stationSun(540*60000,480*60000,960*60000);"
               "animation.setLighting(skyLighting(mapCode(0,true),sun), 0);"
               "window.calmStart = animation.clouds[1].position.x")
            wait_for("Math.abs(animation.clouds[1].position.x - window.calmStart) > 0.001")
            for minute in (480, 569, 720, 960):
                js(f"minutes.value = {minute}; minutes.oninput()")
                assert js("return getComputedStyle(skyTarget).backgroundImage.startsWith('radial-gradient')")
                assert js("return getComputedStyle(skyTarget.querySelector('.sky-stars')).display === 'none'")
                if minute == 569:
                    assert js("return document.getElementById('time').textContent") == "09:29:00"
            assert js("""var arc = [480,569,720,871,960].map(m => stationSun(m*60000,480*60000,960*60000));
                return arc[0].y === 100 && arc[4].y === 100 && arc[2].y < 20 &&
                    arc[1].y > arc[2].y && arc[3].y > arc[2].y && arc[2].x === 50;""")
            js("codeSelect.value = '72'; codeSelect.onchange()")
            wait_for("animation.precipitation[0].material.uniforms.flake.value.image")
            # Compare two transparent snow-only frames, independent of the cloud texture and CSS sky.
            assert js("""var scene = animation;
                scene.clouds.forEach(cloud => cloud.visible = false);
                var gl = scene.renderer.getContext(), time = scene.precipitation[0].material.uniforms.seconds;
                function frame(seconds) {
                    time.value = seconds;
                    scene.renderer.render(scene.scene, scene.camera);
                    var pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
                    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                    return pixels;
                }
                var a = frame(0), b = frame(0.5);
                scene.clouds.forEach(cloud => cloud.visible = true);
                return a.some((v,i) => i%4 === 3 && v > 30) && b.some((v,i) => i%4 === 3 && Math.abs(v-a[i]) > 30);""")
            expected_codes = [0, 4, 5, 10, *range(20, 26), *range(30, 35), 40, 41, 42,
                              *range(50, 57), *range(60, 69), *range(70, 77), *range(80, 88)]
            assert js("return Array.from(pwdConditions.keys())") == expected_codes
            assert js("return Array.from(codeSelect.options, opt => opt.value)") == [
                *map(str, expected_codes), "Other"]
            assert js("return [19,20,21,29,30].map(t => stationIsDay(t, 20, 30))") == [False, False, True, True, False]
            assert js("""var icons = {
                PCLOUDY: [0], FOG: [4,5,10,30,31,32,33,34], UNKNOWN: [20,99],
                RAIN: [21,22,40,41,42,50,51,52,53,61,80,81],
                SHOWER: [23,60,62,63,82,83,84], SLEET: [25,54,55,56,64,65,66,67,68],
                SNOW: [24,70,71,72,73,74,75,76,85,86,87]
            };
            return Object.keys(icons).every(name => icons[name].every(code =>
                mapCode(code, true).icon === name &&
                mapCode(code, false).icon === (name === 'UNKNOWN' ? name : name + '0')));""")
            assert js("return [20,21,22,23,24,25].every(code => mapCode(code,true).rain === 0)")
            assert js("return mapCode(74,true).drops") == ["particle"]
            assert js("return mapCode(67,false).drops") == ["drop", "snowflake"]
            js("codeSelect.value = '67'; codeSelect.onchange(); document.querySelector('.preview-times [value=\"1320\"]').click()")
            wait_for("minutes.value === '1320' && animation.precipitation.length === 2")
            assert js("return document.getElementById('weatherIcon').src.endsWith('/SLEET0.svg')")
            assert js("""return animation.precipitation.map(points =>
                !!points.material.defines.SNOW)""") == [False, True]
            assert js("""return [480, 720, 960].every(minute => {
                var sun = stationSun(minute*60000, 480*60000, 960*60000);
                return minute === 720 ? sun.elevation > 10 : Math.abs(sun.elevation + 0.83) < 0.01;
            })""")
            js("window.snowCanvas = skyTarget.querySelector('canvas'); window.backgrounds = []")
            for minute in (480, 720, 960, 1320):
                js(f"document.querySelector('.preview-times [value=\"{minute}\"]').click();"
                   "backgrounds.push(skyTarget.style.backgroundImage)")
            assert js("return new Set(backgrounds).size === 4 && backgrounds.every(v => v.includes('gradient'))")
            js("minutes.value = 943; minutes.oninput()")
            assert js("return document.getElementById('preview-clock').textContent") == "15:43"
            assert js("return skyTarget.querySelector('canvas') === snowCanvas")
            js("codeSelect.value = 'Other'; codeSelect.onchange()")
            wait_for("!document.querySelector('#animation canvas') && document.getElementById('weatherIcon').naturalWidth > 0")
            assert js("return document.getElementById('weatherText').textContent") == "Weather unknown"
            assert js("return document.getElementById('time').textContent") == "15:43:00"
            js("var pwd = document.getElementById('preview-pwd'); pwd.value = '72'; pwd.onchange();"
               "document.querySelector('.preview-times [value=\"1320\"]').click()")
            assert js("return document.getElementById('weatherText').textContent") == "Moderate snow"
            assert js("return document.getElementById('time').textContent") == "22:00:00"
            assert js("return document.getElementById('sunrise').textContent") == "08:00"
            js("var wind = document.getElementById('preview-wind'); wind.value='8'; wind.onchange()")
            assert js("return document.getElementById('windCurrent').textContent") == "8.0 m/s"
            js("document.querySelector('.preview-controls summary').click()")
            assert js("return !document.querySelector('.preview-controls').open && "
                      "document.querySelector('.preview-times button').offsetWidth === 0")
            js("document.querySelector('.preview-controls summary').click(); document.getElementById('hide-controls').click()")
            assert js("return document.querySelector('.preview-controls').offsetWidth === 0")
            js("document.getElementById('weatherText').click()")
            assert js("return document.querySelector('.preview-times button').offsetWidth > 0")
            assert js("return location.search.includes('pwd=72') && location.search.includes('wind=8')")
            assert js("return performance.getEntriesByType('resource').every(e => !e.name.includes('/api/'))")
            js("window.previewPhone = document.createElement('iframe'); previewPhone.width = 360; "
               "previewPhone.height = 640; previewPhone.src = location.href; document.body.appendChild(previewPhone)")
            wait_for("previewPhone.contentDocument.querySelectorAll('.flex-cell canvas').length === 4")
            assert js("""var doc = previewPhone.contentDocument, box = doc.querySelector('.preview-controls').getBoundingClientRect();
                return box.left >= 0 && box.right <= previewPhone.contentWindow.innerWidth &&
                    box.bottom <= 640 && doc.getElementById('windCurrent').textContent === '8.0 m/s' &&
                    doc.getElementById('weatherText').textContent === 'Moderate snow'""")
            fixture.available = True
            driver(path + "/url", {"url": f"http://{host}:{http.server_port}/?motion=off"})
            wait_for(live + " && document.querySelectorAll('.flex-cell canvas').length === 4")
            assert js("return !animation && !document.querySelector('#animation canvas') && "
                      "getComputedStyle(document.getElementById('animation')).backgroundImage.includes('gradient')")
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
