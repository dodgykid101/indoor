# Indoor health demo and prediction model

Standalone Canopy indoor exposure demo, packaged 10 December 2026 for collaboration
and integration. Includes the actual frozen breathing prediction checkpoint and
normalisation, source code, office geometry, synthetic fields, six illustrative
breathing histories, and all current indoor controls.

Download the ZIP from [Releases](https://github.com/dodgykid101/indoor/releases).
Extract it before running. Live predictions require the local Python server;
opening the HTML directly or hosting it on GitHub Pages will not run the model.

## Run the demo

Install **64-bit Python 3.10, 3.11 or 3.12** and use a recent browser with WebGL2
and `DecompressionStream` support. The tested combination is Windows, Edge,
Python 3.12, NumPy 1.26.4 and CPU PyTorch 2.2.2. No GPU or Node.js is required.

From the extracted folder, on Windows:

```powershell
py -3.12 setup.py
.\.venv\Scripts\python.exe run.py
```

After setup, `Start-Indoor.cmd` also starts it. On macOS/Linux:

```sh
python3 setup.py
sh start-indoor.sh
```

Use a Python 3.10–3.12 interpreter for `setup.py`; the pinned Torch does not
support newer Python. Setup downloads dependencies from PyPI/PyTorch and creates
`.venv` inside this folder. Windows/Linux use the CPU wheel index. Native macOS
and Linux installation were not tested. Once dependencies are installed, the demo
works locally without external data downloads. The ZIP does not contain Python
or dependency wheels.

The browser opens at **http://127.0.0.1:8837/**. Keep the terminal running; Ctrl+C
stops it. If that port is busy:

```sh
python run.py --port 8840
```

Here and below, `python` means the installed `.venv` interpreter. To verify the
release files and exercise the real model:

```sh
python verify_package.py
python examples/predict.py
```

## What is included

- Six independently selectable people; click to move, stop/rest, obstacle-aware routes.
- Synthetic temperature, humidity and PM2.5 fields and interactive sliders.
- Breathing-rate gauge, histories, instant what-if previews, minimum/maximum locations.
- Personal response heatmaps, pollution-response comparisons and two route options.
- Probability-based location suggestions and stay-versus-walk forecasts.
- Individual temperature/RH choices and a fair shared group setting with trade-offs.
- Python prediction source, `state_cvae.pt`, `scaler.json`, model/hash manifests.
- Local HTTP API, direct Python API, request examples, tests and integration notes.

Start with **[INTEGRATION.md](INTEGRATION.md)** to connect another model or app.
**[docs/DEMO.md](docs/DEMO.md)** describes demo behaviour and scientific assumptions.
**[VALIDATION.md](VALIDATION.md)** records what was tested.

## Scope and interpretation

This is an exploratory research demo. People and environmental fields are
illustrative; physical backgrounds are stories, not demographic model inputs.
The same frozen model receives different breathing and exposure histories.
There is no airflow solver, heart-rate predictor, live wearable feed or HVAC
controller. Five-minute model bins remain five-minute bins even though the display
animates smoothly and sliders generate immediate hypothetical previews.

Temperature/RH recommendations optimise model probability relative to an
illustrative breathing reference band, not measured comfort or clinical health.
Boundary solutions and nearly flat responses are labelled. The model's transfer
from personal-sensor temperature to room-air temperature is unvalidated.

The package contains **no raw participant observations or real participant
initialisation histories**. The checkpoint/scaler are training-derived parameters;
their inclusion is not a differential-privacy guarantee. Support counts are
aggregated. See [NOTICES.md](NOTICES.md) for source/attribution information.

## Layout

```text
run.py, server.py       Local app and bounded JSON endpoints
indoor_api.py           Direct Python integration entry points
model/src/healthy_route Prediction implementation and trained assets
model/tools/            Six-person comparison and optimisation code
data/indoor-demo/       Synthetic fields, navigation, replay and aggregate support
web/                   Indoor UI, bundled Three.js and office geometry
examples/              Python example and JSON requests
model/tests/, tests/   Numerical and browser behaviour checks
PACKAGE-MANIFEST.json   Release file hashes (verify before editing)
PROVENANCE.json        Source hashes and packaging adaptations
```

The full city, underground model, training pipeline and original study dataset
are not needed to run this package and are not bundled. The server listens only
on loopback. Deployment to a shared web server needs authentication, bounded
inference concurrency and a same-origin backend; it is outside this local package.
