let animation;
let lastGraph;
const previewMode = new URLSearchParams(location.search).get("preview") === "1";

// git archive expands the build ID when packaging a release.
const appVersion = document.getElementById("appVersion");
if (appVersion) {
  const build = appVersion.dataset.build;
  appVersion.textContent += /^[0-9a-f]+$/.test(build) ? "+" + build : "-dev";
}

function dashboardTime(value) {
  const time = moment(value);
  return previewMode ? time.utcOffset(60) : time;
}

const ARROW_SVG_URL =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 100 100">' +
      '<g transform="rotate(180, 50, 50)">' +
      '<polygon points="50,0 30,40 45,40 45,100 55,100 55,40 70,40" fill="orange"/>' +
      "</g></svg>"
  );

function fetchWeather(path) {
  // XHR supports request timeouts on the TV's Chromium 56.
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", path);
    request.responseType = "json";
    request.timeout = 12000;
    request.onload = () => {
      if (request.status === 200 && request.response) resolve(request.response);
      else reject(new Error("Weather request failed: " + request.status));
    };
    request.onerror = request.ontimeout = () => reject(new Error("Station connection unavailable"));
    request.send();
  });
}

function createEChart(
  containerId,
  seriesData,
  xLabels,
  yLabel,
  lineColor = "#ffffff",
  symbolOptions = {}
) {
  const container = document.getElementById(containerId);
  const chart = echarts.getInstanceByDom(container) || echarts.init(container);
  if (chart.getWidth() !== container.clientWidth || chart.getHeight() !== container.clientHeight) {
    chart.resize();
  }
  const u =
    parseFloat(
      getComputedStyle(document.querySelector(".container")).getPropertyValue(
        "--u"
      )
    ) || 10;

  const isMobile = window.innerWidth <= 1024;

  const gridLayout = isMobile
    ? {
        top: "15%",
        left: "20%",
        right: "6%",
        bottom: "18%",
      }
    : {
        top: "15%",
        left: "8%",
        right: "4%",
        bottom: "18%",
      };

  const timeData = xLabels.map(function (l, i) {
    return [new Date(l), seriesData[i]];
  });

  const timeMin = timeData.length ? timeData[0][0].getTime() : null;
  const timeMax = timeData.length ? timeData[timeData.length - 1][0].getTime() : null;

  const plotWidth = chart.getWidth() *
    (1 - (parseFloat(gridLayout.left) + parseFloat(gridLayout.right)) / 100);
  const labelWidth = echarts.format.getTextRect("00:00", (u * 1.5) + "px Chivo Mono").width;
  const mobileSplits = Math.max(1, Math.min(6, Math.floor(plotWidth / (labelWidth + 8))));

  const series = [
    {
      type: "line",
      data: timeData,
      smooth: false,
      symbol: "none",
      lineStyle: {
        color: lineColor,
        width: 0.15 * u,
      },
      z: 1,
    },
  ];

  if (symbolOptions && symbolOptions.enabled && symbolOptions.symbolData) {
    series.push({
      type: "scatter",
      data: symbolOptions.symbolData,
      symbol: "image://" + symbolOptions.image,
      symbolSize: u * 2.8,

      symbolRotate: function (value, params) {
        return -symbolOptions.rotations[params.dataIndex];
      },
      tooltip: { show: false },
      label: { show: false },
      itemStyle: { opacity: 1 },
      z: 2,
      animation: false,
    });
  }

  const option = {
    textStyle: { fontFamily: "Inter Variable" },
    backgroundColor: "transparent",
    animation: false,
    grid: gridLayout,

    tooltip: { show: false }, // Disable tooltip

    xAxis: {
      type: "time",
      min: timeMin,
      max: timeMax,
      splitNumber: isMobile ? mobileSplits : 12,
      minInterval: isMobile && timeMax > timeMin ? (timeMax - timeMin) / mobileSplits : 0,
      axisPointer: {
        show: !isMobile,
        label: {
          show: true,
          backgroundColor: "#333",
          color: "#fff",
          fontFamily: "Chivo Mono",
          fontSize: u * 1,
        },
        lineStyle: {
          color: "#aaa",
          width: 1,
          type: "solid",
        },
      },
      axisLabel: {
        hideOverlap: isMobile,
        formatter: function (value) {
          const date = new Date(value);
          const hours = previewMode ? (date.getUTCHours() + 1) % 24 : date.getHours();
          const minutes = previewMode ? date.getUTCMinutes() : date.getMinutes();
          return ("0" + hours).slice(-2) + ":" + ("0" + minutes).slice(-2);
        },
        fontSize: u * 1.5,
        color: "#fff",
        fontFamily: "Chivo Mono",
      },
      axisLine: { lineStyle: { color: "#fff" } },
      splitLine: {
        show: true,
        lineStyle: { color: "rgba(255, 255, 255, 0.35)", type: "solid" },
      },
    },

    yAxis: {
      type: "value",
      scale: true,
      name: yLabel,
      nameLocation: "middle",
      nameGap: u * 5,
      nameRotate: 90,
      nameTextStyle: {
        color: "#fff",
        fontFamily: "Inter Variable",
        fontSize: u * 1.5,
      },
      axisPointer: {
        show: !isMobile,
        label: {
          show: true,
          backgroundColor: "#333",
          color: "#fff",
          fontFamily: "Chivo",
          fontSize: u * 1,
        },
        lineStyle: {
          color: "#aaa",
          width: 1,
          type: "solid",
        },
      },
      axisLabel: {
        fontSize: u * 1.5,
        color: "#fff",
        fontFamily: "Chivo",
      },
      axisLine: { lineStyle: { color: "#fff" } },
      splitLine: {
        show: true,
        lineStyle: { color: "rgba(255, 255, 255, 0.35)", type: "solid" },
      },
    },

    series: series,
  };

  if (containerId === "humiChart" && seriesData.length) {
    // Check the rounded top tick, which can exceed 100 even for valid readings.
    const range = [Math.min.apply(null, seriesData), Math.max.apply(null, seriesData)];
    const scale = echarts.helper.createScale(range, option.yAxis);
    if (scale.getExtent()[1] > 100) option.yAxis.max = 100;
    if (range[0] > 100) option.yAxis.min = 99;
  }
  chart.setOption(option, true);
  return chart;
}

function renderMeteo(data, now = Date.now()) {
  const {temp, press, visib, humi, windSpeed} = data;
  showReading("temp", temp, 1, "°C");
  showReading("press", press, 1, "hPa");
  document.getElementById("visib").textContent = Number.isFinite(visib) ? visib + " m" : "N/A";
  const vapor = Number.isFinite(humi) && Number.isFinite(temp)
    ? (humi / 100) * 6.105 * Math.exp(17.27 * temp / (237.7 + temp)) : NaN;
  const feelsLike = Number.isFinite(windSpeed) ? temp + 0.33 * vapor - 0.7 * windSpeed - 4 : NaN;
  showReading("feelsLike", feelsLike, 1, "°C");
  const gamma = humi > 0 && Number.isFinite(temp)
    ? Math.log(humi / 100) + 17.625 * temp / (243.04 + temp) : NaN;
  showReading("dewPoint", 243.04 * gamma / (17.625 - gamma), 1, "°C");
  showReading("rainSum", data.rainSum, 1, "mm");
  document.getElementById("snowDiv").style.visibility =
    Number.isFinite(temp) && Math.round(temp * 10) < 30 ? "visible" : "hidden";
  showReading("snowSum", data.snowSum, 1, "mm");

  const sunrise = dashboardTime(data.sunrise);
  const sunset = dashboardTime(data.sunset);
  document.getElementById("sunrise").textContent = sunrise.format("HH:mm");
  document.getElementById("sunset").textContent = sunset.format("HH:mm");

  const sun = stationSun(now, sunrise.valueOf(), sunset.valueOf());
  const weather = mapCode(data.code, sun.isDay);

  const weatherTextSpan = document.getElementById("weatherText");
  weatherTextSpan.textContent = weather.text;

  const weatherIcon = document.getElementById("weatherIcon");
  weatherIcon.src = `../public/SVG/${weather.icon}.svg`;

  // The scene faces south: an easterly wind carries flakes toward screen right.
  const crosswind = Number.isFinite(windSpeed) && Number.isFinite(data.windDir)
    ? windSpeed * Math.sin(data.windDir * Math.PI / 180) : 0;
  animation = showWeatherSky(document.getElementById("animation"), weather, sun, crosswind, animation);
}

function averageByInterval(times, values, intervalMinutes, windDirs = null) {
  const intervalMs = intervalMinutes * 60 * 1000;
  const buckets = {};
  const timestamps = times.map(time => new Date(time).getTime());

  // Step 1: Group values (and optionally windDirs) into buckets
  for (let i = 0; i < times.length; i++) {
    const t = timestamps[i];
    const bucketTime = Math.floor(t / intervalMs) * intervalMs;

    if (!buckets[bucketTime]) {
      buckets[bucketTime] = { values: [], dirs: [] };
    }
    buckets[bucketTime].values.push(values[i]);
    if (windDirs && Number.isFinite(windDirs[i])) {
      buckets[bucketTime].dirs.push(windDirs[i]);
    }
  }

  const bucketKeys = Object.keys(buckets)
    .map(Number)
    .sort((a, b) => a - b);

  const averagedValues = [];
  const averagedDirs = [];

  for (const key of bucketKeys) {
    const { values: vals, dirs } = buckets[key];

    // Linear average for speed
    const avgVal = vals.reduce((sum, val) => sum + val, 0) / (vals.length || 1);
    averagedValues.push([key + intervalMs / 2, avgVal]);

    if (windDirs && dirs.length) {
      // Circular mean for wind direction
      let sinSum = 0;
      let cosSum = 0;
      for (let d of dirs) {
        const rad = (d * Math.PI) / 180;
        sinSum += Math.sin(rad);
        cosSum += Math.cos(rad);
      }
      const avgRad = Math.atan2(sinSum, cosSum);
      const avgDeg = (avgRad * 180) / Math.PI;
      const normalized = (avgDeg + 360) % 360;
      averagedDirs.push([key + intervalMs / 2, normalized]);
    }
  }

  // Bucket centers are sorted. Locate each interval without rescanning the series.
  function interpolate(samples, t, circular) {
    if (!samples.length || !Number.isFinite(t)) return null;
    let lo = 0, hi = samples.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (samples[mid][0] < t) lo = mid + 1;
      else hi = mid;
    }
    const [end, value] = samples[lo];
    if (lo === 0 || t >= end) return value;
    const [start, previous] = samples[lo - 1];
    const delta = circular ? ((value - previous + 540) % 360) - 180 : value - previous;
    const result = previous + delta * (t - start) / (end - start);
    return circular ? (result + 360) % 360 : result;
  }
  const resultValues = timestamps.map(t => interpolate(averagedValues, t, false));
  const resultDirs = windDirs && timestamps.map(t => interpolate(averagedDirs, t, true));

  return windDirs
    ? { times: times.slice(), values: resultValues, windDirs: resultDirs }
    : { times: times.slice(), values: resultValues };
}

function absoluteHumidity(T, RH) {
    return 216.7 * (RH / 100) *
        (6.112 * Math.exp((17.62 * T) / (243.12 + T))) /
        (273.15 + T);
}

function showReading(id, value, precision, unit, roundFirst = true) {
  let text = "N/A";
  if (Number.isFinite(value)) {
    const scale = Math.pow(10, precision);
    const rounded = roundFirst ? Math.round(value * scale) / scale : value;
    text = rounded.toFixed(precision) + " " + unit;
  }
  document.getElementById(id).textContent = text;
}

function renderGraph(data) {
  const temps = data.temp.values;
  const humidity = data.humi.values;
  const rain = data.rain.values;
  const wind = data.windSpeed.values;
  showReading("tempMin", Math.min.apply(null, temps), 1, "°C");
  showReading("tempMax", Math.max.apply(null, temps), 1, "°C");
  showReading("humiAbs", absoluteHumidity(temps[temps.length - 1], humidity[humidity.length - 1]), 1, "g/m³", false);
  showReading("humiCurrent", humidity[humidity.length - 1], 1, "%", false);
  showReading("humiMax", Math.max.apply(null, humidity), 1, "%");
  showReading("rainCurrent", rain[rain.length - 1], 2, "mm/h");
  showReading("rainMax", Math.max.apply(null, rain), 2, "mm/h");

  const windAvg = averageByInterval(
    data.windSpeed.time,
    data.windSpeed.values,
    5,
    data.windSpeed.windDir
  );

  showReading("windCurrent", wind[wind.length - 1], 1, "m/s", false);
  showReading("windMax", Math.max.apply(null, wind), 1, "m/s", false);

  var arrowData = [];
  var arrowRotations = [];

  const isMobile = window.innerWidth <= 1024;

  for (var i = 0; i < windAvg.times.length; i++) {
    var t = new Date(windAvg.times[i]);
    const minute = previewMode ? t.getUTCMinutes() : t.getMinutes();
    const hour = previewMode ? t.getUTCHours() + 1 : t.getHours();
    const showArrow = minute === 0 && (!isMobile || hour % 2 === 0);
    if (showArrow && Number.isFinite(windAvg.windDirs[i])) {
      var v = windAvg.values[i];
      var d = windAvg.windDirs[i];
      arrowData.push([t, v]);
      arrowRotations.push(d);
    }
  }

  createEChart(
    "tempChart",
    data.temp.values,
    data.temp.time,
    "Temperature [°C]"
  );

  createEChart(
    "humiChart",
    data.humi.values,
    data.humi.time,
    "Humidity [%]"
  );

  createEChart(
    "rainChart",
    data.rain.values,
    data.rain.time,
    "Rain intensity [mm/h]"
  );

  const symbolOptions = {
    enabled: true,
    image: ARROW_SVG_URL,
    symbolData: arrowData,
    rotations: arrowRotations,
  };

  createEChart(
    "windChart",
    windAvg.values,
    windAvg.times,
    "Wind speed [m/s]",
    "#ffffff",
    symbolOptions
  );
}

function setTimeDate(value) {
  const now = dashboardTime(value);
  const dateDiv = document.getElementById("date");
  const date = now.format("DD.MM.YYYY");
  if (dateDiv.textContent !== date) dateDiv.textContent = date;
  const timeDiv = document.getElementById("time");
  timeDiv.textContent = now.format("HH:mm:ss");
}

let resizeTimeout = null;
const chartHosts = Array.from(document.querySelectorAll(".history-chart"));

function handleChartResize() {
  if (!lastGraph || document.hidden || resizeTimeout !== null) return;
  resizeTimeout = setTimeout(() => {
    resizeTimeout = null;
    if (lastGraph && !document.hidden) renderGraph(lastGraph);
  }, 100);
}

function checkChartSizes() {
  if (!lastGraph || document.hidden) return;
  const changed = chartHosts.some(host => {
    const chart = echarts.getInstanceByDom(host);
    return chart && host.clientWidth && host.clientHeight &&
      (chart.getWidth() !== host.clientWidth || chart.getHeight() !== host.clientHeight);
  });
  if (changed) handleChartResize();
}

if (window.ResizeObserver) {
  const observer = new ResizeObserver(checkChartSizes);
  chartHosts.forEach(host => observer.observe(host));
} else {
  // The TV's Chromium 56 has no ResizeObserver.
  setInterval(checkChartSizes, 1000);
}

function resizeToAspect() {
  const container = document.querySelector(".container");
  const qrCol = document.querySelector(".col-2-2");
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw <= 1024;

  if (!container) return;

  // Clear dimensions first
  container.style.removeProperty("width");
  container.style.removeProperty("height");

  if (isMobile) {
    // Mobile layout: natural height and stacking
    container.style.height = "auto";
    container.style.width = "100%";

    // Set smaller base unit (u) for scaling
    container.style.setProperty("--u", "7px");

    // Hide QR code column
    if (qrCol) {
      qrCol.style.width = "0px";
      qrCol.style.height = "0px";
    }
    return;
  }

  // Desktop 16:9 layout
  const aspectW = 16;
  const aspectH = 9;

  let width = vw;
  let height = Math.round((vw * aspectH) / aspectW);

  if (height > vh) {
    height = vh;
    width = Math.round((vh * aspectW) / aspectH);
  }

  container.style.width = width + "px";
  container.style.height = height + "px";

  const scaleUnit = height / 100;
  container.style.setProperty("--u", scaleUnit + "px");

  if (qrCol) {
    const row = qrCol.parentElement;
    const rowHeight = row.clientHeight;
    qrCol.style.width = rowHeight + "px";
    qrCol.style.height = rowHeight + "px";
  }
}

function adjustQrSquare() {
  const qrCol = document.querySelector(".col-2-2");
  if (!qrCol) return;

  // row height is defined as 20% of container height
  const row = qrCol.parentElement;
  const rowHeight = row.clientHeight;

  qrCol.style.width = rowHeight + "px";
  qrCol.style.height = rowHeight + "px";
}

// Canvas keeps its first text measurements. Load the local faces before chart layout.
const chartFontsReady = document.fonts ? Promise.all([
  document.fonts.load("400 16px Inter Variable", "Temperature [°C] 0123456789"),
  document.fonts.load("400 16px Chivo Mono", "00:00"),
  document.fonts.load("400 16px Chivo", "-0123456789.")
]).catch(error => console.warn("Dashboard font load failed", error)) : Promise.resolve();

let refreshing = false;
let fetchingGraph = false;
let nextGraphAt = 0;

function historyStatus(message) {
  document.getElementById("historyCharts").hidden = !!message;
  const status = document.getElementById("historyStatus");
  status.hidden = !message;
  status.textContent = message;
}

async function refreshHistory() {
  if (fetchingGraph || Date.now() < nextGraphAt) return;
  fetchingGraph = true;
  try {
    const graph = await fetchWeather("/api/graph");
    if (document.body.classList.contains("station-offline")) return;
    if (Object.keys(graph).some(key => graph[key].values.length)) {
      historyStatus("");
      renderGraph(graph);
      lastGraph = graph;
    } else {
      lastGraph = null;
      historyStatus("Chart history is temporarily unavailable.");
    }
    nextGraphAt = Date.now() + 60000;
  } catch (error) {
    lastGraph = null;
    historyStatus("Chart history is temporarily unavailable.");
  } finally {
    fetchingGraph = false;
  }
}

async function refreshWeather() {
  if (refreshing) return;
  refreshing = true;
  try {
    const [current] = await Promise.all([fetchWeather("/api/meteo"), chartFontsReady]);
    document.body.classList.remove("station-offline");
    renderMeteo(current);
    refreshHistory();
  } catch (error) {
    document.body.classList.add("station-offline");
    const status = document.getElementById("stationStatus");
    if (status.textContent !== "Live readings are temporarily unavailable.") {
      status.textContent = "Live readings are temporarily unavailable.";
    }
    if (animation) animation.dispose();
    animation = null;
    lastGraph = null;
    nextGraphAt = 0;
    historyStatus("Loading chart history…");
  } finally {
    refreshing = false;
  }
}

let lastLayoutWidth;
function layoutDashboard() {
  // Mobile charts scale with width. Browser toolbar changes only affect height.
  if (window.innerWidth <= 1024 && window.innerWidth === lastLayoutWidth) return;
  lastLayoutWidth = window.innerWidth;
  resizeToAspect();
  adjustQrSquare();
  handleChartResize();
}
window.addEventListener("load", layoutDashboard);
window.addEventListener("resize", layoutDashboard);
document.addEventListener("visibilitychange", handleChartResize);
if (previewMode) {
  const script = document.createElement("script");
  script.src = "dashboard-preview.js";
  document.head.appendChild(script);
} else {
  setTimeDate();
  setTimeout(refreshWeather, 150);
  setInterval(refreshWeather, 15000);
  setInterval(setTimeDate, 1000);
}
