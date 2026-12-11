# TelcoSense Meteo

The Technická 12 weather dashboard shows current station readings and four time-series charts. A single Python container serves the dashboard and its API. It reads the `reference_vut` measurement in the `realtime_gauges` bucket of an existing InfluxDB 2 server. The browser loads the fonts, charts and weather animation from the app itself.

## Run with Docker Compose

Copy the configuration template and edit `.env` on the host.

```sh
cp .env.example .env
```

Set `METEO_INFLUX_URL` to an address reachable from the container, `METEO_INFLUX_ORG` to the organization name and `METEO_INFLUXDB_TOKEN` to a token with read access to the bucket. The token stays on the server.

```sh
docker compose up -d --build --wait
```

Open `http://127.0.0.1:8082` for a local preview. All viewers open `https://meteo.telcosense.cz/`. Point the DNS record at the public reverse proxy and configure that host to serve HTTPS and forward all paths to the app. A proxy on the same VM can use the default upstream `http://127.0.0.1:8082`. For a proxy on another machine, bind `METEO_BIND_IP` to the VM's private address and allow the proxy to reach `METEO_HTTP_PORT` (default 8082).

The dashboard loads the API, fonts and other assets through the same public address. The footer uses the branded QR asset from `telcosense-design/packages/assets/telcosense-qr.svg`, which links to `https://telcosense.cz`.

Tizen displays and Chrome 56 use a smaller animation canvas (up to 768 × 432) and draw at most 24 weather frames per second, or 15 for clouds alone. Text and charts use the display’s normal resolution. For displays that still lag, open `/?motion=off` to keep the live readings, charts and sky lighting with the animation disabled.

The [weather palette showcase](http://127.0.0.1:8082/showcase.html) previews every supported PWD code without station readings. Scrub the example winter day or jump to sunrise, noon, sunset or night. The live dashboard estimates the sun’s elevation from the station’s sunrise, sunset and latitude. The horizon warms near sunrise and sunset, with a more subdued glow in fog and precipitation. Snowflakes drift and tumble at individual speeds. Station wind speed and direction control the crosswind in the south-facing scene. Codes 20–25 describe weather in the preceding hour and use a dry scene. [Vaisala PWD code definitions](https://docs.vaisala.com/r/M211607EN-AB/en-US/GUID-AB8B2DBD-5801-4337-B2CD-B6944EDDF9C2/GUID-4ACEA762-2E41-4FDC-92CA-201C64FEA045/GUID-A16C18DE-D8AF-4525-8C46-FD31D65DF819) and [Solar geometry](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)

The clouds use locally bundled photographs. At night, their brightness follows lunar illumination and altitude. The moon follows the station’s coordinates and time, with its lit portion facing the sun. The showcase uses the evening of 1 January 2026 so the Night preset can be used to compare moonlight across weather conditions. [Image credits](frontend/public/sky/CREDITS.txt) and [SunCalc](https://github.com/mourner/suncalc/tree/v1.9.0)

Open [the full dashboard preview](http://127.0.0.1:8082/?preview=1) to try sample readings and all four charts together. Select a PWD report, time or wind speed in **Preview settings**. Choose **Hide controls** for a clean screen, then tap the dashboard or press H to bring them back. The URL keeps your selections. Preview data is generated in the browser and works even when the station is offline.

The dashboard reads current conditions from `GET /api/meteo` and chart history from `GET /api/graph`. Both paths also work directly for other clients. Compose checks whether the dashboard is served. The current conditions endpoint checks the InfluxDB connection.

The dashboard checks current readings every 15 seconds. When InfluxDB is unreachable or the station has no numeric observation other than a condition code in the last five minutes, the current endpoint returns HTTP 503. The site shows the TelcoSense wordmark and “Live readings are temporarily unavailable.” The dashboard returns automatically when fresh readings arrive. A missing individual reading displays as `N/A`. Chart history refreshes separately, with a shared 60-second cache per server process.

## Test

Run the Python tests and the Chrome 56 smoke test from the repository root. Both use fixture observations and work without station credentials. The browser test starts an isolated test network, loads the dashboard, checks the four charts, and changes the weather to exercise the animation. Chrome 56 covers the Tizen browser on the university displays. The test image targets Linux x86-64.

```sh
docker compose -f tests/compose.yaml run --build --rm --no-deps check python -m unittest discover -v -s /checks
docker compose -f tests/compose.yaml up --build --abort-on-container-exit --exit-code-from check
docker compose -f tests/compose.yaml down
```

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.

## Acknowledgements

This output was financed through the projects “Precipitation Detection and Quantification System Based on Networks of Microwave Links” (SS06020416) and “Spatial Air Temperature Monitoring Using Microwave Links Data” (SS07020434), which are co-funded with state support from the Technology Agency of the Czech Republic under the Environment for Life Programme and further funded within the National Recovery Plan from the European Recovery and Resilience Facility.

<p align="center">
  <img src="assets/tacr.png" alt="Technology Agency of the Czech Republic" height="64" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="assets/eu.png" alt="European Union" height="64" />
</p>
