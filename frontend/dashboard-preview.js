"use strict";

(function startDashboardPreview() {
  const params = new URLSearchParams(location.search);
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "dashboard-preview.css";
  document.head.appendChild(css);
  document.title = "TelcoSense Meteo dashboard preview";
  document.body.insertAdjacentHTML("beforeend", `
    <details class="preview-controls" open>
      <summary>Preview settings</summary>
      <div class="preview-body">
        <p>Sample readings for 1 January 2026</p>
        <label for="preview-pwd">Weather</label>
        <select id="preview-pwd"></select>
        <label for="preview-minute">Time in Brno <output id="preview-clock" for="preview-minute"></output></label>
        <input id="preview-minute" type="range" min="0" max="1439" step="1">
        <div class="preview-times" aria-label="Time presets">
          <button type="button" value="480">Sunrise</button><button type="button" value="720">Noon</button>
          <button type="button" value="960">Sunset</button><button type="button" value="1320">Night</button>
        </div>
        <label for="preview-wind">Easterly wind <output id="preview-speed" for="preview-wind"></output></label>
        <input id="preview-wind" type="range" min="0" max="12" step="0.5">
        <div class="preview-actions">
          <button type="button" id="hide-controls">Hide controls</button>
          <a href="./">Live dashboard</a>
        </div>
        <small>Tap the dashboard or press H to bring hidden controls back.</small>
      </div>
    </details>`);

  const panel = document.querySelector(".preview-controls");
  const code = document.getElementById("preview-pwd");
  const minute = document.getElementById("preview-minute");
  const wind = document.getElementById("preview-wind");
  pwdConditions.forEach(([label], number) => code.add(new Option(("0" + number).slice(-2) + "  " + label, number)));
  code.add(new Option("Unknown weather", "Other"));
  const initialCode = Number(params.get("pwd"));
  code.value = params.get("pwd") === "Other" ? "Other" : pwdConditions.has(initialCode) ? initialCode : 0;
  function restoreRange(input, key, fallback) {
    const raw = params.get(key);
    input.value = raw && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
  }
  restoreRange(minute, "minute", 1320);
  restoreRange(wind, "wind", 2);

  const midnight = Date.UTC(2025, 11, 31, 23);
  const sunrise = midnight + 8 * 3600000;
  const sunset = midnight + 16 * 3600000;

  function readings(at) {
    const number = Number(code.value);
    const weather = mapCode(number, stationIsDay(at, sunrise, sunset));
    const snowy = weather.drops.includes("snowflake");
    const freezing = snowy || (number >= 54 && number <= 57) || (number >= 64 && number <= 66);
    const fog = weather.palette.icon === "FOG";
    const hour = (at - midnight) / 3600000;
    const warmth = Math.cos((hour - 14) * Math.PI / 12);
    const variation = 0.25 * Math.sin(hour * 2.1) + 0.12 * Math.cos(hour * 4.3);
    const intensity = weather.rain / 1600;
    const liquidRate = snowy && weather.drops.length === 1 ? 0 : intensity;
    const dayAngle = hour * Math.PI / 12;
    const rain = liquidRate * (1 + 0.6 * Math.cos(5 * dayAngle) + 0.3 * Math.sin(8 * dayAngle));
    return {
      code: number, sunrise, sunset, rain,
      temp: (freezing ? -2.4 : fog ? 2 : 4.5) + warmth * (freezing ? 1.4 : 2) + variation,
      humi: Math.min(100, (fog ? 98 : weather.rain ? 92 : 72) - 2 * warmth - 3 * variation),
      press: (weather.rain ? 1004 : 1019) + Math.cos(hour / 5),
      visib: fog ? Math.round(weather.cloudDensity / 100) : Math.round(20000 / (1 + intensity)),
      windSpeed: Number(wind.value), windDir: 90,
      rainSum: liquidRate * 24, snowSum: snowy ? intensity * 3 : 0,
    };
  }

  function sampleHistory(at) {
    const times = [];
    const graph = {};
    ["temp", "humi", "rain", "windSpeed"].forEach(key => { graph[key] = {time: times, values: []}; });
    graph.windSpeed.windDir = [];
    // Five-minute samples end at the selected instant, as do the current readings.
    const step = 300000;
    const start = Math.ceil((at - 12 * 3600000) / step) * step;
    for (let stamp = start; stamp < at + step; stamp += step) {
      const t = Math.min(stamp, at);
      const i = (at - t) / step;
      const sample = readings(t);
      times.push(t);
      graph.temp.values.push(sample.temp);
      graph.humi.values.push(sample.humi);
      graph.rain.values.push(sample.rain);
      const gust = 0.12 * Math.sin(i / 5) + 0.10 * Math.sin(i / 1.9) + 0.06 * Math.sin(i * 1.3);
      graph.windSpeed.values.push(sample.windSpeed * (1 + gust));
      graph.windSpeed.windDir.push(90 + 15 * Math.sin(i / 7));
    }
    return graph;
  }

  const presets = Array.from(panel.querySelectorAll(".preview-times button"));
  function update(withCharts) {
    const selectedMinute = Number(minute.value);
    const at = midnight + selectedMinute * 60000;
    document.getElementById("preview-clock").textContent = dashboardTime(at).format("HH:mm");
    document.getElementById("preview-speed").textContent = wind.value + " m/s";
    presets.forEach(button => button.setAttribute("aria-pressed", Number(button.value) === selectedMinute));
    setTimeDate(at);
    renderMeteo(readings(at), at);
    if (!withCharts) return;
    historyStatus("");
    lastGraph = sampleHistory(at);
    renderGraph(lastGraph);
    params.set("pwd", code.value);
    params.set("minute", minute.value);
    params.set("wind", wind.value);
    window.history.replaceState(null, "", "?" + params.toString());
  }

  chartFontsReady.then(() => {
    resizeToAspect();
    document.body.classList.remove("station-offline");
    update(true);
    code.onchange = () => update(true);
    [minute, wind].forEach(input => {
      input.oninput = () => update(false);
      input.onchange = () => update(true);
    });
    presets.forEach(button => {
      button.onclick = () => { minute.value = button.value; update(true); };
    });
  });
  function showControls() {
    panel.hidden = false;
    panel.open = true;
    panel.querySelector("summary").focus();
  }
  document.getElementById("hide-controls").onclick = event => {
    event.stopPropagation();
    panel.hidden = true;
  };
  document.addEventListener("click", event => {
    if (panel.hidden && !event.target.closest("a")) showControls();
  });
  document.addEventListener("keydown", event => {
    if ((event.key === "h" || event.key === "H") && !event.altKey && !event.ctrlKey && !event.metaKey &&
        !event.target.closest("input, select")) {
      if (panel.hidden) showControls();
      else panel.hidden = true;
    }
    if (event.key === "Escape" && panel.open) {
      panel.open = false;
      panel.querySelector("summary").focus();
    }
  });
}());
