let tempChart, rainChart, windChart, humiChart;
let animation;
let lastWeather;
let lastGraph;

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
  const labelWidth = echarts.format.getTextRect("00:00", (u * 1.5) + "px Chivo").width;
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
        hideOverlap: isMobile,
        formatter: function (value) {
          var d = new Date(value);
          var hours = d.getHours();
          var minutes = d.getMinutes();
          if (hours < 10) hours = "0" + hours;
          if (minutes < 10) minutes = "0" + minutes;
          return hours + ":" + minutes;
        },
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

    yAxis: {
      type: "value",
      scale: true,
      name: yLabel,
      nameLocation: "middle",
      nameGap: u * 5,
      nameRotate: 90,
      nameTextStyle: {
        color: "#fff",
        fontFamily: "Chivo",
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

  chart.setOption(option, true);
  return chart;
}

function renderMeteo(data) {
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

  const sunrise = moment(data.sunrise);
  const sunset = moment(data.sunset);
  document.getElementById("sunrise").textContent = sunrise.format("HH:mm");
  document.getElementById("sunset").textContent = sunset.format("HH:mm");

  const isDay = moment().isAfter(sunrise) && moment().isBefore(sunset);
  const weather = mapCode(data.code, isDay);

  const weatherTextSpan = document.getElementById("weatherText");
  weatherTextSpan.textContent = weather.text;

  const weatherIcon = document.getElementById("weatherIcon");
  weatherIcon.src = `../public/SVG/${weather.icon}.svg`;

  document.documentElement.style.backgroundColor = weather.skyColor;

  const settings = {cloud: weather.cloudTexture, drop: weather.dropTexture || "drop",
    rain: weather.rain, color: weather.skyColor, density: weather.cloudDensity};
  const key = JSON.stringify(settings);
  if (key === lastWeather) return;
  lastWeather = key;
  if (animation) animation.dispose();
  animation = null;
  try {
    animation = new Rain({
      target: document.getElementById("animation"),
      resources: {cloud: "public/" + settings.cloud + ".png", drop: "public/" + settings.drop + ".png"},
      rainCount: settings.rain,
      skyColor: settings.color,
      cloudDensity: settings.density
    });
  } catch (error) {
    // The station readings and charts also work on TVs without WebGL.
    console.warn("Weather animation unavailable", error);
  }
}

function averageByInterval(times, values, intervalMinutes, windDirs = null) {
  const intervalMs = intervalMinutes * 60 * 1000;
  const buckets = {};

  // Step 1: Group values (and optionally windDirs) into buckets
  for (let i = 0; i < times.length; i++) {
    const t = new Date(times[i]).getTime();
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

  // Step 3: Interpolate back to original timestamps
  const resultValues = [];
  const resultDirs = [];

  for (let i = 0; i < times.length; i++) {
    const t = new Date(times[i]).getTime();

    let beforeVal = null,
      afterVal = null;
    let beforeDir = null,
      afterDir = null;

    for (let j = 0; j < averagedValues.length; j++) {
      if (averagedValues[j][0] <= t) beforeVal = averagedValues[j];
      if (averagedValues[j][0] >= t) {
        afterVal = averagedValues[j];
        break;
      }
    }

    if (!beforeVal && afterVal) {
      resultValues.push(afterVal[1]);
    } else if (beforeVal && !afterVal) {
      resultValues.push(beforeVal[1]);
    } else if (beforeVal && afterVal) {
      const [t0, v0] = beforeVal;
      const [t1, v1] = afterVal;
      resultValues.push(
        t1 === t0 ? v0 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0)
      );
    } else {
      resultValues.push(null);
    }

    if (windDirs) {
      for (let j = 0; j < averagedDirs.length; j++) {
        if (averagedDirs[j][0] <= t) beforeDir = averagedDirs[j];
        if (averagedDirs[j][0] >= t) {
          afterDir = averagedDirs[j];
          break;
        }
      }

      if (!beforeDir && afterDir) {
        resultDirs.push(afterDir[1]);
      } else if (beforeDir && !afterDir) {
        resultDirs.push(beforeDir[1]);
      } else if (beforeDir && afterDir) {
        const [t0, d0] = beforeDir;
        const [t1, d1] = afterDir;
        // Interpolate circularly
        let delta = ((d1 - d0 + 540) % 360) - 180;
        const interp = t0 === t1 ? d0 : (d0 + (delta * (t - t0)) / (t1 - t0) + 360) % 360;
        resultDirs.push(interp);
      } else {
        resultDirs.push(null);
      }
    }
  }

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
    const showArrow = isMobile
      ? t.getMinutes() === 0 && t.getHours() % 2 === 0
      : t.getMinutes() === 0;
    if (showArrow && Number.isFinite(windAvg.windDirs[i])) {
      var v = windAvg.values[i];
      var d = windAvg.windDirs[i];
      arrowData.push([t, v]);
      arrowRotations.push(d);
    }
  }

  tempChart = createEChart(
    "tempChart",
    data.temp.values,
    data.temp.time,
    "Temperature [°C]"
  );

  humiChart = createEChart(
    "humiChart",
    data.humi.values,
    data.humi.time,
    "Humidity [%]"
  );

  rainChart = createEChart(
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

  windChart = createEChart(
    "windChart",
    windAvg.values,
    windAvg.times,
    "Wind speed [m/s]",
    "#ffffff",
    symbolOptions
  );
}

function setTimeDate() {
  const now = moment();
  const dateDiv = document.getElementById("date");
  dateDiv.textContent = now.format("DD.MM.YYYY");
  const timeDiv = document.getElementById("time");
  timeDiv.textContent = now.format("HH:mm:ss");
}

let prevBoundingRect = null;
let resizeTimeout = null;

function handleChartResize() {
  if (resizeTimeout) clearTimeout(resizeTimeout);

  resizeTimeout = setTimeout(() => {
    const container = document.querySelector(".container");
    if (!container) return;

    const rect = container.getBoundingClientRect();

    // Only skip if dimensions didn’t actually change (to avoid false resizes)
    if (
      prevBoundingRect &&
      Math.abs(rect.width - prevBoundingRect.width) < 2 &&
      Math.abs(rect.height - prevBoundingRect.height) < 2
    ) {
      return;
    }

    // Update previous rect (whether it's first resize or not)
    prevBoundingRect = rect;

    if (lastGraph) {
      [tempChart, humiChart, rainChart, windChart].forEach(chart => chart.resize());
      renderGraph(lastGraph);
    }
  }, 150);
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
  document.fonts.load("400 16px Chivo", "Temperature 00:00"),
  document.fonts.load("600 16px Chivo", "0123456789")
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
    document.getElementById("loading").style.display = "none";
    refreshHistory();
  } catch (error) {
    document.body.classList.add("station-offline");
    document.getElementById("stationStatus").textContent = "Live readings temporarily unavailable";
    document.getElementById("stationDetail").hidden = false;
    document.getElementById("loading").style.display = "flex";
    if (animation) animation.dispose();
    animation = null;
    lastWeather = null;
    lastGraph = null;
    nextGraphAt = 0;
    historyStatus("Loading chart history…");
  } finally {
    refreshing = false;
  }
}

setTimeDate();
window.addEventListener("load", () => {
  resizeToAspect();
  adjustQrSquare();
});
window.addEventListener("resize", () => {
  resizeToAspect();
  adjustQrSquare();
  handleChartResize();
});
setTimeout(refreshWeather, 150);
setInterval(refreshWeather, 15000);
setInterval(setTimeDate, 1000);
