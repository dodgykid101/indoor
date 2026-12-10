# Local indoor exposure demonstration

Open `http://127.0.0.1:8837/` using `Open Indoor Demo.ps1` in the local checkout.
This loopback-only extension reuses the existing city viewer, camera, renderer and
checksummed I-HUB office. Ordinary city URLs and publication settings are unchanged.
This is an exported folder without Git metadata; no publication or PR is made.

## Interactive walking

Click an open floor area to start walking, or use **Go to** for a named destination.
Click another area to redirect. Routes use the connected 0.2 m navigation raster with
0.4 m clearance from authored walls and furniture. A click snaps to the closest reachable
cell within 0.8 m; more distant or disconnected destinations are rejected. Camera drags
and multi-touch gestures do not issue movement commands. Walking speed is 0.65 m/s.
This is illustrative navigation through the concept geometry, not surveyed access.

**Stop / Rest** stops movement immediately but keeps exposure and simulation time running.
Arrival also switches to resting. **Pause** freezes both movement and exposure time.
**Restart** discards the current journey and begins again from the original position.
The live progress slider is read-only: future exposure is unknown. The journey ends at
30 simulated minutes. Select **Guided replay** to use the original recording with seeking.
Switching modes starts a new journey; interactive history is held only in browser memory.

Temperature, humidity and PM2.5 readings follow the actual position. Environmental
covariates are integrated along the route using sub-second/waypoint segments and midpoint
sampling, then averaged over each completed 300-second interval. Walking/resting activity
uses the same synthetic source-scale profiles as the original demonstration. A boundary
waits for inference before advancing further; it never silently substitutes a saved curve.

The local server invokes `model/tools/indoor_predict_worker.py` with the complete history
of up to six completed bins. It uses the unchanged packaged CVAE, initial breathing 16,
128 particles and seed 42. Replaying this short history with identical random draws
preserves the recurrent model state. The comparison uses the same activity and time,
but uniform 24 C / 45% RH / 6 micrograms/m3 PM2.5. Python runs in the existing
`AI and Health/tmp/canopy-mac-compat-qa` environment; no new packages are required.
Inference occurs only after the user starts the interactive clock, chooses a destination,
or adjusts a slider to request a preview.

Exact results appear as chart dots when available. The circle transitions from the previous
result toward the new one over 30 simulated seconds and is labelled **smoothed** during
that transition. It does not interpolate toward unknown future results. At the final
boundary the final result is shown directly. This is display smoothing, not a finer-time
physiology model. The original guided replay retains its labelled interpolation between
saved samples. Restart/mode changes discard late responses from the previous journey.
A failed request pauses the clock at the boundary and exposes **Retry prediction**.

The circular gauge uses the chart range. Blue, teal and amber mean lower to higher
values within this demo, not health thresholds. Ring position, text and a small numeric
readout supplement colour. The range expands if a new prediction falls outside it.

## Room sliders

In Click to move mode, the Room adjustments panel changes the entire synthetic room while
retaining spatial variation: temperature shifts by -6 to +6 C, humidity shifts by -20 to
+20 percentage points, and PM2.5 scales from 0 to 2 times its original level. Adjusted
values are clipped to the demo input bounds: 18–38 C, 20–80% RH and 0–110 micrograms/m3.
These are demo bounds, not a statement of model validity or safe exposure limits.

Readouts and the selected heatmap update immediately. Moving a slider pauses simulation
and makes the circle show a live **what-if preview** for the next model boundary. The
preview preserves completed bins and the already accumulated part of the current bin;
for the remaining time it assumes the person's current exposure and activity continue.
It is a conditional five-minute-model forecast computed now, not instantaneous physiology.

Requests are throttled at 120 ms with the newest settings retained. They continue during
continuous adjustment rather than waiting until the drag ends. A persistent local Python
worker avoids repeated Torch startup; the first request can take longer. The circle is
labelled **updating preview** while a more recent setting is being calculated, then
**what-if preview** with the forecast timestamp. A separate line retains the journey value.
The chart still contains only completed journey predictions; no preview is committed.

Press Play, choose a destination or Stop / Rest to leave preview and continue the journey.
Show journey value dismisses the preview without advancing time. Reset and mode changes
discard late preview responses. Preview failures do not alter recorded values; another
slider change retries. Completed model inputs and past exposure remain unchanged.

Restart keeps the chosen slider settings so routes can be compared under the same room.
Restore defaults restores the original fields from the current time onward, preserving
past exposure. Guided replay disables the sliders and uses its original saved environment;
switching back starts a new interactive journey with the chosen settings. The uniform-room
comparison remains fixed at 24 C / 45% RH / 6 micrograms/m3, with the same activity history.
The live heatmap and exposure chart use fixed axes spanning the adjustment bounds.

## Minimum and maximum locations

Select **Min / Max** to pause and compare the person at every reachable 0.2 m grid centre
(12,396 points in this office). Blue and amber markers identify the grid locations with
the lowest and highest mean predicted breathing at the next five-minute boundary. The
panel shows values, forecast time, comparison time and activity. Go to minimum/maximum
starts a normal obstacle-avoiding walk to that location; travel exposure then follows the
actual route and may differ from the hypothetical comparison.

All candidate locations share the same completed feature history, accumulated partial-bin
exposure, activity and latent random draws. Only exposure for the remainder of the current
bin changes to that candidate's local temperature/humidity/PM2.5. The worker replays the
past once, then evaluates the final model step in batches of 128 locations × 128 particles.
Tests compare these batched means against the unchanged single-scenario inference API.

This is a forecast comparison across sampled reachable positions, not a continuous-space
global optimum, comfort optimum or health recommendation. Travel time is excluded, and
multiple positions may share an extremal value. No comparison updates the journey history.
Slider changes hide old markers and refresh the comparison after a short pause in input.
Play, movement, Stop / Rest, restart or changing modes clears the comparison so stale
locations are not displayed for a different person state. Guided replay does not offer
this interactive comparison. The worker endpoint validates bounded history/time/settings
and uses the local verified navigation data; arbitrary candidate lists are not accepted.

## Scientific scope

The temperature, humidity and pollution fields are invented high-contrast scalar maps,
not CFD, measurements or transport simulation. No airflow field is included. Office
geometry remains unchanged; the roof and upper partitions are hidden/clipped for viewing.
The person, initial breathing value and activity schedule are synthetic. The model's
personal-sensor temperature channel is not validated as room-air temperature. No comfort
optimum, causal health benefit, clinical risk or heart rate is claimed. A lower prediction
must not be interpreted as healthier air. Latent spread is not calibrated total uncertainty.

## Reproduce locally

1. Run `model/tools/prepare_indoor_demo.py prepare` with the bundled Python and existing
   plotting packages to generate the synthetic fields, retained route and navigation mask.
2. Run the same script with `predict` using the existing PyTorch environment to regenerate
   the optional guided replay. Outputs live under `data/indoor-demo`.
3. Run `python visualizer/tools/serve_indoor_demo.py --port 8837`, or use the launcher.

The server verifies retained geometry, environment and navigation hashes. The prediction
endpoint accepts bounded JSON arrays from the local origin only, limits history to six bins,
serializes model work and applies a 45-second worker-response timeout. The persistent
worker is replaced after failure or timeout; each prediction resets the model to the same
declared initial state and replays its supplied history with the same seed. Model weights, participant records
and arbitrary filesystem locations are not served. Interactive inputs stay on this machine.
The compatibility demo is not a newly registered Method or curated Scenario.

## Verification

Run `node --test visualizer/tests/test_indoor_journey.mjs visualizer/tests/test_indoor_exposure.mjs visualizer/tests/test_viewer.mjs`,
`python -m unittest discover -s model/tests -p test_indoor_predict_worker.py -v`, and
`node visualizer/tests/browser_indoor_interactive.cjs` with the existing local Playwright/Edge
paths configured. The browser check exercises real floor clicks, actual model outputs for
two routes, Stop/Rest, pause, retry, stale-response rejection and mobile controls.
`browser_indoor_demo.cjs` checks the preserved guided replay.

`browser_indoor_sliders.cjs` checks all three sliders, immutable past exposure, restart
settings, replay isolation, mobile controls and real model responses to each covariate.

`browser_indoor_preview.cjs` verifies immediate forecasts without clock advancement,
updates during continuous input, exact agreement with model inference, history isolation,
resume/close, stale response rejection, failure handling and mobile presentation.

`test_indoor_extrema.py` verifies batched inference against the original model and the
reachable-grid endpoints. `browser_indoor_extrema.cjs` checks markers, automatic slider
refresh, navigation, history isolation, stale responses, failure and mobile controls.

## Viewer presentation

The indoor UI opens directly into the controls and measurements, without a headline or
introductory block. A compact white sidebar, neutral grey canvas, plain section dividers
and small rectangular controls keep attention on the room, exposure and predictions.
The responsive layout retains the breathing circle, slider previews and extrema markers.


## Independent people

The default Independent people mode uses six explicitly synthetic breathing histories,
with twelve five-minute bins ending at time zero. A is lower and steady (13 at the
end), B is mid-range and steady (16), C declines from 23 to 16, and D is higher and
variable (22.5 at the end). E rises gradually from 14 to 19, and F fluctuates
between 14.1 and 18.2, ending at 14.5. These are illustrative inputs, not child, older-adult,
body-size, fitness or disease models. All profiles share the same historical
24 C, 45% RH, 6 micrograms/m3 PM2.5 and resting covariates. Profile definitions
are in `model/tools/indoor_people.py`.

Each history initializes the unchanged CVAE weights through its existing `warm`
method. Each person then receives their own integrated route exposure and
walking/resting bins, with the same latent draws (seed 42, 128 particles).
Breathing differences therefore reflect both personal history and current routes. Forecasts replay the synthetic
past plus completed simulation bins; previous predictions are checked for stability.
No person records or model weights are edited. Population applicability is unvalidated.

The six people start at distinct, nearby reachable grid centres. Their rendered
positions are their actual exposure-sampling positions. Select a card or click a
person in the scene, then click the floor to give only that person a route. Other
people continue their existing routes. Stop / Rest affects the selected person;
Pause and Restart affect everyone. Cards show individual walking/resting status.
The circle, exposure readings/chart, Follow person, visible path and Min / Max
use the selected person. Selection does not reset histories or pause movement.
Room sliders affect everyone, preserving completed exposure. A slider pauses the
shared clock and previews all six next-boundary forecasts from their own current
location, activity and partial bins without committing them to the journeys. Change from start includes history dynamics; it is not an isolated causal
environmental effect. The history disclosure plots the invented past samples.
One person mode preserves the original cold start and uniform-room comparison;
Guided replay preserves the original saved recording. Restart resets each history.

Verification: `model/tests/test_indoor_people.py` checks native warm-state agreement,
prefix stability, positivity, same-last-rate/different-history behavior and profile-
specific extrema agreement. `visualizer/tests/browser_indoor_people.cjs` checks
individual previews, selection, extrema refresh, stale responses,
errors, restart and mobile layout. Outputs are under `cache/indoor-demo-20261207`.


### Illustrative background descriptions

The six cards now carry presentation-only backgrounds: a younger adult resting
quietly, an older adult with settled breathing, an adult with higher body mass
settling after exertion, a school-age child with faster breathing, a working adult
with a gradually rising history, and an adult on a quiet break with a fluctuating
mid-range history. Selecting a
card displays its description and a supporting external reference. Both the group
and selected-person descriptions explicitly label these as illustrative. They are
not inferred demographic characteristics and never enter prediction requests.
Person C explicitly retains the caveat that historical activity is resting; its
exertion story and recovery duration are invented. Person D explicitly notes that
the model is not a validated child-specific predictor. Histories and predictions
are unchanged by these descriptions.


Independent movement verification also uses `test_indoor_people_journeys.mjs`
and `browser_indoor_independent.cjs`: route/position isolation, selected-only rest,
actual scene picking, per-person model inputs, synchronized boundaries, atomic
prediction acceptance, selection during inference and restart are covered.
The API accepts exactly six `person_features` histories on the same clock;
changing one person's features leaves the others' predictions unchanged.
The simulator waits for all six predictions at each five-minute boundary. Person
collisions are not simulated; each route uses the existing obstacle navigation grid.

### Personal response and route comparison

Select any of the six people and choose **Personal response**. The shared clock
pauses while the unchanged CVAE evaluates a temperature/humidity grid (18–38°C,
1°C spacing; 20–80% RH, 5-point spacing) and a PM2.5 curve (0–110 µg/m³,
5 µg/m³ spacing). Resting and Walking can be compared from the same saved state.
Each comparison preserves completed history and accumulated exposure in the
current interval. The candidate conditions fill only the remainder of the next
five-minute bin. Heatmaps hold current local PM2.5 fixed; pollution curves hold
current local temperature and RH fixed. The numerical sensitivity is a 10 µg/m³
PM increment, shifted downward near the upper bound. All candidates share latent
random draws. Selecting another person or changing sliders refreshes an open
response panel; continuing movement clears the conditional preview.

These are exploratory conditional responses, not measured preferences, comfort
limits, causal pollution sensitivity or demographic vulnerability. A minimum at
the range boundary is labelled as having no clear optimum within the range.
If the total breathing range is below 0.10 breaths/min, the panel reports no
distinct model-favoured region. Outlines identify cells within 0.10 of the sampled
minimum; each map has its own labelled numerical colour scale. Small or negative
pollution responses must not be interpreted as evidence of safety. The first-bin
checks found small, often negative resting responses to +10 µg/m³ PM2.5.

Choose **Compare routes**, then click a reachable floor location or use **Go to**.
Both candidates end at the same grid centre: the shortest four-neighbour grid
path is blue, and the lower-pollution candidate is orange/dashed. The latter uses
Dijkstra search with midpoint PM concentration × edge travel time costs. Travel
speed remains 0.65 m/s. It is not guaranteed to have lower mean concentration or
to be globally optimal under continuous exposure integration. Both candidates
are independently integrated using the existing journey engine; a candidate
whose actual integrated walk exposure exceeds the shortest path is replaced by
the shortest path. Coincident paths and unavailable detours are labelled.

Cards report distance, walking time, mean PM, integrated walking exposure
(µg·min/m³), and breathing at a common five-minute boundary after both arrivals.
The earlier arrival rests at the destination until that boundary. Exposure
including the resting period is shown separately. The route forecast replays
each person's own completed and partial exposure history, then the hypothetical
route, through their original synthetic warm history and frozen CVAE. Previewing
never changes live histories. **Walk this route** adopts the exact preview path;
other people's existing routes resume with the shared clock. Room or person
changes invalidate route previews. Neither route uses an inferred comfort target;
ventilation control and inhaled-dose estimation remain outside this demo.

Implementation: `model/tools/indoor_analysis.py`, the local `/api/indoor/response`
and `/api/indoor/routes` endpoints, and the `indoor-personal-analysis.mjs` and
`indoor-route-options.mjs` viewer modules. Verification adds
`model/tests/test_indoor_analysis.py`, `visualizer/tests/test_indoor_route_options.mjs`
and `visualizer/tests/browser_indoor_analysis.cjs`. The browser test checks every
person, slider/selection refresh, failure/retry, route adoption, unchanged live
histories, shared forecast timing and agreement with actual subsequent inference.

### Suggested locations from conditional breathing distributions

**Suggested location** pauses the demo and evaluates each reachable walkable grid
centre for the selected person. Choose Resting or Walking, an illustrative band
half-width (default ±2 breaths/min, adjustable from 0.5 to 8), and whether to limit
candidates to more-sampled temperature/humidity cells. This does not change the
person's actual activity. Completed environmental history and the current partial
bin are preserved; the candidate environment fills the remaining interval. The
map forecasts the next five-minute boundary and excludes travel. Cells that cannot
be reached before the 30-minute demo ends are excluded.

The reference centre is the same person's conditional mean forecast under
24°C / 45% RH / PM2.5 6 µg/m³, with the same past and selected activity. The band
is this centre ± the chosen half-width (lower endpoint bounded at zero). This is
an illustrative model reference, not a learned personal normal range, comfort
label or medical threshold. The map ranks the probability outside that band;
it does not minimise breathing rate or claim to identify the healthiest location.

`model/tools/indoor_suggestions.py` retains 128 latent draws with the existing
seed and mean-feedback state trajectory. At the forecast endpoint it evaluates
the decoder's Gaussian mean and standard deviation for every draw, transformed
back to breaths/min. Equal-weight Gaussian mixtures provide analytic CDF values,
numerical mixture quantiles, mean and total standard deviation. The total
variance includes within-component decoder variance and between-component mean
variance. These are conditional endpoint distributions: earlier decoder observation
noise is not propagated into recurrent states, and neither model-parameter nor
all measurement uncertainty is represented. The probabilities and central 90%
model ranges are not calibrated coverage guarantees. Existing journey forecasts,
weights and model inputs are unchanged.

The panel compares current and candidate PDFs, mean, central 90% model range,
probability outside the illustrative band, and local environmental conditions.
Blue-to-orange floor colours always mean 0–100% probability outside this band;
they are not health-risk categories. A purple marker identifies the best eligible
candidate. Improvements below one percentage point show **No clear model advantage**.
This is an explicit display tolerance, not statistical significance or an estimate
of sampling error. Nonpositive predicted breathing mass of 1% or more also prevents
a clear-advantage flag. A candidate can still be inspected when it offers no clear
advantage; the UI never automatically moves a person.

Support information comes from aggregate counts in
`data/indoor-demo/training-support.json`, derived from the
saved 6 December audit CSV and carrying its SHA-256. No participant identifiers
or raw histories are included. Counts are looked up at the nearest audited
temperature/RH grid point (18–32°C, 20–70% RH). Each original count used a
±1°C / ±5 RH-point neighbourhood. “More sampled” means at least 20 bins from
three people, a descriptive UI filter. Lower counts are sparse; conditions outside
the audit bounds or missing metadata are unassessed, not proven unsupported.
These two-dimensional counts do not validate the full joint input/history or
room-air transfer. Sparse and unassessed map cells are muted and hatched. With the
filter enabled and no eligible cells, the panel reports no eligible suggestion.

**Preview walk and rest** compares staying and resting at the current location
with taking the shortest obstacle-aware path to the candidate and resting after
arrival. Both scenarios end at the same five-minute boundary. The route panel
has its own PDFs, reference band, numerical forecasts, walking distance/time and
total PM concentration-time exposure from now until that boundary (µg·min/m³,
not inhaled dose). Its reference preserves the past but assumes resting in the
reference room for the remaining future, so it is recalculated at this horizon.
A destination's travel-free map score does not imply its route is better than
staying. The route panel reports this comparison independently.

**Walk this route** adopts the exact previewed path for the selected person and
resumes the shared clock; other people retain their routes. Selection and slider
changes refresh an open map. Moving, restarting, changing mode, playing, opening
another analysis or choosing an environmental layer clears stale suggestions.
Requests share the existing bounded same-origin inference queue and verify the
checkpoint hash. Endpoints are `/api/indoor/suggest` and
`/api/indoor/location-route`.

Tests: `test_indoor_suggestions.py` checks Gaussian-mixture probabilities,
quantiles, variance, frozen-model mean agreement, all six histories, support
filtering, missing support metadata, disconnected cells and request validation.
`test_indoor_route_options.mjs` checks shared timing, partial history and adopted
route exposure. `browser_indoor_suggestions.cjs` covers all six people, activity,
band width, support toggle, slider refresh, stale requests, retry, selected-only
route adoption, actual forecast agreement and desktop/mobile layout.

Office markers use larger rings and high-resolution, outlined text plaques.
Text keeps a readable screen size when zooming (34 px plaque height on desktop,
30 px on mobile); person badges are 36/32 px. Nearby labels are separated in
screen space, with leader lines to their original anchors. Layout avoids the
environment legend and navigation controls, without moving people or locations.


## Individual and shared temperature/humidity settings

The left sidebar's **Temperature & humidity** section has **Find settings**.
It pauses the simulation and compares all six people's own histories for sitting/
resting or walking. The sidebar shows each individual's best grid temperature
and RH, a shared group setting, and each person's compromise in percentage
points. Clicking a row selects that person and shows their own/shared predicted
breathing rate, outside-band probabilities, reference band and near-best count.
Nothing is applied to the environmental sliders or committed to journey history.

`POST /api/indoor/thermal` accepts exactly six validated scans on one clock and
one comparison activity, common PM2.5, illustrative band half-width, and a support
filter. The UI fixes the half-width at 2 breaths/min. The backend sweeps 273
absolute settings (18–38°C by 1°C; 20–80% RH by 5 percentage points). Pollution
is held at the arithmetic mean of the six current location concentrations. This
is a hypothetical homogeneous-room comparison, not a forecast of HVAC operation.
Each person's completed and partial exposure remains intact; only the unelapsed
part of the current five-minute bin uses candidate conditions and chosen activity.

The reference band is centred on that person's same-history forecast at 24°C,
45% RH and PM2.5 6 µg/m³, using the selected activity. It stays fixed during the
sweep. Individual settings minimise conditional probability outside this band.
The group minimises the largest excess probability relative to each person's
own best eligible setting (minimax regret). Everyone has equal standing;
mean excess breaks ties, then distance to 24°C/45% RH in grid steps. This differs
from minimising mean breathing rate or majority preference. All use the same
eligible grid. The default descriptive support filter requires ≥20 bins from
≥3 people near an audited T/RH point. Missing support produces no recommendation.

The result exposes the objective grid and eligibility indices for verification.
The UI labels boundary candidates, nearly flat response (<1 percentage point
range), and counts eligible settings within 1 point of the best. It does not
invent distinct preferences when the frozen model gives similar choices. The
probabilities remain uncalibrated and the band is not a measured personal normal
range; lower breathing is not presumed healthier. See the distribution and
training-support caveats in Suggested location above.

Selection preserves a valid six-person result. Sliders refresh an active
comparison (pollution changes its common PM value; temperature/RH offsets do not
shift the absolute search grid). Movement, play, restart and mode changes clear
it. Activity/support changes recalculate it, stale responses are ignored, and a
visible retry is provided. The panel is only available in Independent people mode.

Verification: `test_indoor_thermal.py` covers minimax fairness versus a majority
choice, ordering, ties, real six-person inference, partial histories, fixed
references, missing support and request validation. `browser_indoor_thermal.cjs`
covers sidebar values, all six selections, activity/support/pollution updates,
retry, stale requests, route/history preservation and desktop/mobile layout.
