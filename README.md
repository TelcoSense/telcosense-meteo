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

Open `http://127.0.0.1:8082` on the host. For a TV on the LAN, set `METEO_BIND_IP` in `.env` to the VM's LAN address and run the same Compose command. Open that address on port 8082 from the TV. Set `METEO_HTTP_PORT` to choose another host port.

The dashboard reads current conditions from `GET /api/meteo` and chart history from `GET /api/graph`. Both paths also work directly for other clients. Compose checks whether the dashboard is served. A request to either API endpoint also exercises the InfluxDB connection.

## Test

Run the Python tests and the Chrome 56 smoke test from the repository root. Both use fixture observations and work without station credentials. The browser test starts an isolated test network, loads the dashboard, checks the four charts, and changes the weather to exercise the animation. The legacy Chrome image targets Linux x86-64.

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
