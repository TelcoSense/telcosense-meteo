# TelcoSense Meteo

The Technická 12 weather dashboard shows current station readings and four time-series charts. Waitress serves the Flask application, API and bundled frontend in one Python process. It reads the `reference_vut` measurement in the `realtime_gauges` bucket of an existing InfluxDB 2 server.

## Run locally

Use Python 3.11 or newer with the standard library's `venv`. The tested version is Python 3.13. From the repository root, run the following commands. Skip the copy if you already have a local `.env`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
.venv/bin/python -m pip check
cp -n .env.example .env
```

Edit `.env` with the InfluxDB URL, organization and a token with read access to the bucket. For local Bash runs, quote values containing spaces or shell characters. Load your trusted local file and start Waitress.

```sh
set -a
source .env
set +a
.venv/bin/python -m backend.app
```

Open [the dashboard](http://127.0.0.1:8080/). The default listener is `127.0.0.1:8080`. Set `METEO_BIND_IP` and `METEO_HTTP_PORT` to change it. The legacy `METEO_PORT=host:port` takes precedence if set.

## Deploy on a VPN-only Debian VM

The VM checks GitHub's `main` branch about once a minute over outbound SSH. It needs access to GitHub on TCP 22, Python package downloads over HTTPS and the station's InfluxDB. Only trusted changes should reach `main`, since the deployed Python code runs with access to station credentials.

1. Merge this version into `main`. From your local checkout, copy the installer and environment template over the VPN. Replace `user@vm` with the SSH target.

   ```sh
   ssh user@vm 'mkdir -p ~/meteo-setup'
   scp -r deploy .env.example user@vm:meteo-setup/
   ```

2. On the VM, install the prerequisites and run the installer. It creates separate `meteo` and `meteo-deploy` accounts, installs the systemd units and prints the public deploy key. Rerunning it preserves the key and existing configuration.

   ```sh
   cd ~/meteo-setup
   sudo apt update
   sudo apt install python3 python3-venv git openssh-client ca-certificates curl sudo
   sudo bash deploy/install.sh
   sudoedit /etc/meteo/meteo.env
   ```

3. Enter the InfluxDB settings in the file above. Add the printed public key under [GitHub deploy keys](https://github.com/TelcoSense/telcosense-meteo/settings/keys) with write access disabled. The private key stays on the VM. The installer pins [GitHub's Ed25519 host key](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints).

4. On the VM, run the first deployment, then enable polling. Use the configured listener for the checks below.

   ```sh
   sudo systemctl start meteo-deploy.service
   sudo systemctl enable --now meteo-deploy.timer
   curl -fsS http://127.0.0.1:8080/ -o /dev/null
   curl -fsS http://127.0.0.1:8080/api/meteo
   ```

For `https://meteo.telcosense.cz/`, point DNS at the HTTPS reverse proxy and forward all paths to the app. A proxy on the same VM can use `http://127.0.0.1:8080`. For a separate proxy, set `METEO_BIND_IP` to the VM's private IPv4 address and allow only the proxy to reach `METEO_HTTP_PORT`.

### Updates and recovery

The dashboard footer shows the release version and short Git commit ID, for example `v1.0.0+abc1234`. The VM's existing `git archive` step fills in the build ID through `.gitattributes`. A local checkout displays `v1.0.0-dev`. For a new numbered release, update the version in `#appVersion` in `frontend/index.html`.

Push or merge into `main` to deploy. Each new commit gets its own `.venv` under `/opt/meteo/releases/<commit>`. The updater installs the locked dependencies and runs the Python tests before switching `/opt/meteo/current` and restarting Waitress. The restart briefly interrupts requests. If the dashboard fails its startup check, the updater restores the previous release and skips the failed commit. The check uses `/` so a station outage does not trigger a rollback.

```sh
sudo journalctl -u meteo-deploy.service -n 50
sudo journalctl -u meteo.service -n 50
sudo systemctl list-timers meteo-deploy.timer
readlink /opt/meteo/current
```

To roll back a working but unwanted release, revert the change on `main`. To retry a failed startup after fixing VM settings, remove `/opt/meteo/failed` and run `sudo systemctl start meteo-deploy.service`. After editing the running app's environment, run `sudo systemctl restart meteo.service`. For changes to the installer, updater or systemd units, repeat the copy and installation steps and restart the timer.

## Dashboard

The dashboard loads the API, fonts and other assets through the same public address. The footer uses the branded QR asset from `telcosense-design/packages/assets/telcosense-qr.svg`, which links to `https://telcosense.cz`.

Tizen displays and Chrome 56 use a smaller animation canvas (up to 768 × 432) and draw at most 24 weather frames per second, or 15 for clouds alone. Text and charts use the display’s normal resolution. For displays that still lag, open `/?motion=off` to keep the live readings, charts and sky lighting with the animation disabled.

The live dashboard estimates the sun’s elevation from the station’s sunrise, sunset and latitude. The horizon warms near sunrise and sunset, with a more subdued glow in fog and precipitation. Snowflakes drift and tumble at individual speeds. Station wind speed and direction control the crosswind in the south-facing scene. Codes 20–25 describe weather in the preceding hour and use a dry scene. [Vaisala PWD code definitions](https://docs.vaisala.com/r/M211607EN-AB/en-US/GUID-AB8B2DBD-5801-4337-B2CD-B6944EDDF9C2/GUID-4ACEA762-2E41-4FDC-92CA-201C64FEA045/GUID-A16C18DE-D8AF-4525-8C46-FD31D65DF819) and [Solar geometry](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)

The clouds use locally bundled photographs. At night, their brightness follows lunar illumination and altitude. The moon follows the station’s coordinates and time, with its lit portion facing the sun. The dashboard preview uses the evening of 1 January 2026 so the Night preset can be used to compare moonlight across weather conditions. [Image credits](frontend/public/sky/CREDITS.txt) and [SunCalc](https://github.com/mourner/suncalc/tree/v1.9.0)

Open [the full dashboard preview](http://127.0.0.1:8080/?preview=1) to try sample readings and all four charts together. Select a PWD report, time or wind speed in **Preview settings**. Choose **Hide controls** for a clean screen, then tap the dashboard or press H to bring them back. The URL keeps your selections. Preview data is generated in the browser and works even when the station is offline.

The dashboard reads current conditions from `GET /api/meteo` and chart history from `GET /api/graph`. Both paths also work directly for other clients. The current conditions endpoint checks the InfluxDB connection.

### Weather icons

In Grafana's image panel, set **Base URL** to `https://meteo.telcosense.cz/api/synop/`. Keep the existing query, icon field and `.png` suffix. For example, a value of `61` loads [the rain icon](https://meteo.telcosense.cz/api/synop/61.png).

`GET /api/synop/{code}.png` accepts one or two ASCII digits (0–99, including `00`). It returns a transparent 256 × 256 PNG using the station's current sunrise and sunset for day and night artwork. Unmapped codes return the question-mark icon. Invalid inputs return HTTP 404. Image requests never query InfluxDB.

For code `0` or `00`, the PNG shows a sun by day and a crescent moon at night. The dashboard keeps its partly cloudy icon for the same code.

### Data availability

The dashboard checks current readings every 15 seconds. When InfluxDB is unreachable or the station has no numeric observation other than a condition code in the last five minutes, the current endpoint returns HTTP 503. The site shows the TelcoSense wordmark and “Live readings are temporarily unavailable.” The dashboard returns automatically when fresh readings arrive. A missing individual reading displays as `N/A`. Chart history refreshes separately, with a shared 60-second cache per server process.

## Test

Run the Python tests from the repository root. They use fixture observations and work without station credentials.

```sh
.venv/bin/python -m unittest discover -v -s tests
```

The optional TV smoke test requires Chrome 56 and a compatible legacy ChromeDriver running locally on port 9515. It checks all four charts and the weather animation against fixture data on loopback. Run `PYTHONPATH=. .venv/bin/python tests/tv_smoke.py`. Set `WEBDRIVER_URL` for another local driver endpoint.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.

## Acknowledgements

This output was financed through the projects “Precipitation Detection and Quantification System Based on Networks of Microwave Links” (SS06020416) and “Spatial Air Temperature Monitoring Using Microwave Links Data” (SS07020434), which are co-funded with state support from the Technology Agency of the Czech Republic under the Environment for Life Programme and further funded within the National Recovery Plan from the European Recovery and Resilience Facility.

<p align="center">
  <img src="assets/tacr.png" alt="Technology Agency of the Czech Republic" height="64" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="assets/eu.png" alt="European Union" height="64" />
</p>
