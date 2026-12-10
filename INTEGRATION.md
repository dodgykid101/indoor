# Integration guide

## Use the prediction model from Python

The easiest integration is to copy this folder alongside your application, add
its root to `sys.path`, and call `indoor_api.predict_breathing`. No browser or HTTP
server is required. `examples/predict.py` is a runnable example with an invented
history. For inference only, retain `indoor_api.py`, `model/src/healthy_route/`
and the model's `assets` directory; the demo comparison helpers additionally
require `model/tools/` and `data/indoor-demo/`.

```python
from indoor_api import predict_breathing
result = predict_breathing(future_features, history=past_history,
                          particles=128, seed=42)
```

`future_features` is an N×8 finite numerical array. Each row describes the
average conditions/activity over one **300-second bin**, with time encoded at
the end of that bin. Input order and units:

| Index | Variable | Units / interpretation |
|---|---|---|
| 0 | `pm2_5` | µg/m³ |
| 1 | `temperature` | °C; original model used personal-sensor temperature |
| 2 | `humidity` | Relative humidity in percent, e.g. 45, not 0.45 |
| 3 | `act_level` | Training activity covariate, not a universal MET scale |
| 4 | `step_count` | Training step covariate averaged over the bin, not total steps |
| 5 | `walking` | Training walking covariate averaged over the bin |
| 6 | `hour_sin` | `sin(hour_decimal * pi / 12)` |
| 7 | `hour_cos` | `cos(hour_decimal * pi / 12)` |

Do not standardise these inputs yourself. `scaler.json` supplies the fitted
normalisation in that exact order, with breathing rate as column 9. Future
breathing must not be supplied as an input.

`past_history` is exactly **12×9**: the previous hour's 12 complete five-minute
rows, oldest first. Columns 0–7 are the same covariates; column 8 is past breathing
in breaths/min. This initialises the recurrent model state. Missing histories
must not be silently fabricated as measured data. Omitting `history` uses the
explicit `initial_breathing` value (default 16) without a learned personal history.

The returned `predictions` has N+1 rows: initial breathing at seconds=0, then
predictions at 300, 600, etc. `breathing` is the latent-sample mean; `latent_sd`
is spread across latent draws, **not** a calibrated interval or total uncertainty.
The returned SHA identifies the checkpoint. Mean-feedback recursion is preserved;
the decoder observation noise is not sampled into each next recurrent state.

The synthetic demo uses resting covariates `[0.0160488,0,0]` and walking
`[0.0865311,70.4,0.8]`. These are demo assumptions matched to the existing model
workflow; do not convert speed, accelerometer output, or step totals into these
inputs without matching the original feature definitions.

## HTTP integration

Start `python run.py --no-browser`. JSON endpoints are:

| Endpoint | Purpose | Request |
|---|---|---|
| GET `/api/indoor/status` | Local server/model availability | None |
| GET `/api/indoor/profiles` | Six synthetic histories and labels | None |
| POST `/api/indoor/predict` | Actual route forecast | `features`, optionally `people: true`, or `person_features` |
| POST `/api/indoor/extrema` | Minimum/maximum location means | One scan |
| POST `/api/indoor/response` | Personal T/RH and pollution sweep | `scan`, `environment` |
| POST `/api/indoor/routes` | Two route forecasts | `person`, `variants: {shortest, lower}` |
| POST `/api/indoor/suggest` | Probability-ranked reachable locations | `scan`, `position`, `half_width`, `supported_only` |
| POST `/api/indoor/location-route` | Stay/move distribution comparison | `person`, `variants: {stay, move, reference}`, `half_width` |
| POST `/api/indoor/thermal` | Six individual and shared T/RH settings | `scans`, `pm25`, `half_width`, `supported_only` |

Send `Content-Type: application/json` and `Origin: http://127.0.0.1:8837` (use the
chosen actual host/port). Requests are limited to 16 KiB, processed serially, and
restricted to the server's same origin. The worker timeout is 45 seconds. A busy
or unavailable worker returns 503; queue requests and provide retry feedback.
Malformed requests return 400. The local server is not an authenticated public
service. For a separate frontend use a same-origin reverse proxy, or call Python
directly in your own backend; do not remove the origin protections casually.

Example with Python standard library:

```python
import json, urllib.request
body = json.load(open('examples/prediction.json'))
request = urllib.request.Request('http://127.0.0.1:8837/api/indoor/predict',
    data=json.dumps(body).encode(),
    headers={'Content-Type':'application/json', 'Origin':'http://127.0.0.1:8837'})
print(json.load(urllib.request.urlopen(request)))
```

The HTTP demo is deliberately bounded: 1–6 completed bins, time starting at noon,
temperature 18–38°C, RH 20–80%, PM2.5 0–110 µg/m³, and the existing activity ranges.
`person_features` is an object with all six keys `a`–`f`, each an N×8 array of
completed bins. Their lengths must agree. `features` without `people` starts at
16 breaths/min; with `people:true`, all six synthetic histories see those same
future inputs. Use the direct Python API for custom 12×9 initial histories.

## Individual and group optimisation

`examples/thermal.json` is a complete initial-state request. In Python:

```python
from indoor_api import recommend_settings, demo_thermal_request
result = recommend_settings(demo_thermal_request(activity='Resting', pm25=6))
print(result['group'])
print(result['people'])
```

Each scan has `person` (`a`–`f`), `history` (completed N×8 bins, at most five),
`partial` (six integrated covariates for the elapsed current bin), `time`
(simulation seconds), `activity` (`Resting` or `Walking`) and `settings`.
`partial[i]` is the integral of covariate i over elapsed seconds, not its average.
At a bin boundary it is six zeros. `settings` is `{temperature:0, humidity:0,
pm25:1}` by default: two field offsets and a pollution multiplier. All six scans
must have the same time and hypothetical activity, but histories may differ.

For thermal optimisation, `pm25` is the common hypothetical concentration held
throughout the sweep. The UI uses the average of all six current locations.
Absolute candidate T/RH values are independent of field offsets. Each person's
reference band is fixed during the sweep: their same-history forecast at
24°C/45% RH/PM2.5 6, plus/minus `half_width` (UI: 2 breaths/min).

Individual best minimises the conditional probability outside that band.
The shared setting minimises the **largest increase relative to each person's
own best**. Mean increase breaks ties, then grid-step distance from 24°C/45% RH.
This is equal-standing minimax regret, not minimising mean breathing rate.
`penalty`, `worst_penalty` and `mean_penalty` are fractions: multiply by 100 for
percentage points. Returned probabilities include final-step Gaussian decoder
noise but not propagation of earlier observation noise. They are uncalibrated.

`supported_only:true` filters to ≥20 prior bins from ≥3 people near an audited
T/RH point. Counts are descriptive, not validation of the full history/activity/
pollution combination. No eligible grid means `group:null`. Respect this case,
`boundary`, `flat` and `near_best_count` in your UI. Do not interpret precise grid
coordinates as a uniquely established physiological optimum.

The six demo identifiers refer to invented histories in `model/tools/indoor_people.py`.
Age, body mass and disease are not model inputs. To generalise group optimisation
to your own population, replace the history provider explicitly and update its
validator and client profile contract together. Direct prediction already accepts
arbitrary complete histories; the HTTP demo intentionally retains six profiles.

## Connect another room/environment model

Keep your geometry, field grid and navigation grid in the same coordinate frame.
`data/indoor-demo/environment.json` has `grid: {x0,z0,cols,rows,cell_m}`, row-major
scalar arrays in `fields`, world-X/Z route points, and `floor_m`. Coordinates are
metres; Three.js uses Y vertically. `navigation.json` uses the same grid and a
row-major 0/1 `walkable` array. Movement uses four-neighbour walkways and rejects
disconnected destinations. Environment sampling is bilinear with demo bounds.

`web/viewer/3d/indoor-journey.mjs` integrates encountered conditions into five-minute
covariates; `indoor-people-journeys.mjs` coordinates the six independent histories.
Route previews preserve elapsed exposure. Do not feed instantaneous CFD outputs
directly as a five-minute mean without the corresponding temporal integration.

To replace bundled fields/geometry, regenerate the related replay, navigation,
geometry and package hashes consistently. `server.verify()` checks these
relationships. Do not simply bypass integrity checks. The existing room fields
are synthetic and contain no airflow solution.

## Tests and packaging

```sh
python -m unittest discover -s model/tests -p "test_indoor_*.py" -v
node --test tests/test_indoor_exposure.mjs tests/test_indoor_journey.mjs tests/test_indoor_people_journeys.mjs tests/test_indoor_route_options.mjs
```

Node is only needed for frontend tests. Browser scripts additionally require
Playwright and a local Chromium/Edge installation. Create `test-output/`, set
`INDOOR_URL` to the running package, optionally set `PLAYWRIGHT_MODULE` and
`CANOPY_BROWSER_PATH`, then run `node tests/browser_indoor_thermal.cjs` (and the
other `browser_indoor_*.cjs` files). The ZIP manifest excludes local environments,
test output and Git metadata. Verify release hashes before modifying source.
