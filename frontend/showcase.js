const codeSelect = document.getElementById("code");
const minutes = document.getElementById("minutes");
const timeButtons = document.querySelectorAll("#times button");
const rows = document.getElementById("palettes");
const skyTarget = document.getElementById("sky");
const codes = Array.from(pwdConditions.keys()).concat(null);
let previewAnimation;
let selectedSwatch;

function displayCode(code) {
  return code === null ? "Other" : ("0" + code).slice(-2);
}

function showSelection() {
  const code = codes[codeSelect.selectedIndex];
  const minute = Number(minutes.value);
  const midnight = Date.UTC(2025, 11, 31, 23); // Brno midnight on 1 January (CET).
  const sun = stationSun(midnight + minute * 60000, midnight + 480 * 60000, midnight + 960 * 60000);
  const weather = mapCode(code, sun.isDay);
  previewAnimation = showWeatherSky(skyTarget, weather, sun, 2, previewAnimation);
  const clock = ("0" + Math.floor(minute / 60)).slice(-2) + ":" + ("0" + minute % 60).slice(-2);
  document.getElementById("dashboard-preview").href =
    "./?preview=1&pwd=" + displayCode(code) + "&minute=" + minute;
  document.getElementById("clock").textContent = clock;
  minutes.setAttribute("aria-valuetext", clock);
  Array.from(timeButtons).forEach(button => button.setAttribute("aria-pressed", Number(button.value) === minute));
  document.getElementById("icon").src = "public/SVG/" + weather.icon + ".svg";
  document.getElementById("condition").textContent = weather.text;
  const report = code === null ? "Missing or unrecognized PWD" : "PWD " + displayCode(code);
  document.getElementById("details").textContent = report + " " + clock;
  if (selectedSwatch) selectedSwatch.setAttribute("aria-pressed", "false");
  selectedSwatch = null;
  if (minute === 720 || minute === 1320) {
    selectedSwatch = rows.rows[codeSelect.selectedIndex].querySelectorAll("button")[minute === 720 ? 0 : 1];
    selectedSwatch.setAttribute("aria-pressed", "true");
  }
}

codes.forEach((code, index) => {
  const label = mapCode(code, true).text;
  codeSelect.add(new Option(displayCode(code) + " " + label, displayCode(code)));
  const row = rows.insertRow();
  const heading = document.createElement("th");
  heading.scope = "row";
  const number = document.createElement("span");
  number.textContent = displayCode(code);
  heading.appendChild(number);
  heading.appendChild(document.createTextNode(" " + label));
  row.appendChild(heading);
  [true, false].forEach(day => {
    const color = mapCode(code, day).skyColor;
    const swatch = document.createElement("button");
    swatch.className = "swatch";
    swatch.textContent = color;
    swatch.style.setProperty("--color", color);
    swatch.setAttribute("aria-label", label + ", " + (day ? "day" : "night") + ", " + color);
    swatch.setAttribute("aria-pressed", "false");
    swatch.onclick = () => {
      codeSelect.selectedIndex = index;
      minutes.value = day ? 720 : 1320;
      showSelection();
      if (window.innerWidth <= 720) skyTarget.scrollIntoView();
    };
    row.insertCell().appendChild(swatch);
  });
});

codeSelect.value = "00";
codeSelect.onchange = showSelection;
minutes.oninput = showSelection;
Array.from(timeButtons).forEach(button => {
  button.onclick = () => {
    minutes.value = button.value;
    showSelection();
  };
});
showSelection();
