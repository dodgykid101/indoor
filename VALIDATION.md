# Package validation

Validated on 10 December 2026, using an extracted candidate ZIP in a separate
folder from the original Canopy workspace.

## Passed

- SHA-256 checks for every packaged release file, checkpoint/scaler and retained
  office geometry; ZIP CRC and safe relative member paths.
- Fresh Windows virtual-environment installation through `setup.py`: Python
  3.12.14, NumPy 1.26.4, CPU PyTorch 2.2.2. No original project's installed
  libraries or external asset directories are needed by this environment.
- Direct Python prediction matched the original checkpoint's three-step fixture
  within 0.0001 breaths/min. The packaged individual/group optimiser also ran.
- All 27 indoor Python numerical/interface tests and 19 Node behaviour tests.
- All ten indoor browser suites: replay, interactive movement, sliders, live
  preview, extrema, people, independent movement, personal response/routes,
  probability suggestions, and individual/group thermal recommendations.
- Desktop/mobile layouts, each of six histories, actual adopted-route forecast
  agreement, partial-history preservation, error/retry and stale-response checks.
- Separate package test with all external browser requests blocked: geometry,
  fields, scripts and inference remained functional. The Windows antivirus
  injected one external script request; it was blocked and the app did not depend
  on it. No application resource required a remote request.
- HTTP checks: weights, Python source, Git metadata and directory listings were
  not served; cross-origin requests returned 403 and malformed input returned 400.
- Desktop/mobile screenshots were inspected. Packaging retains the existing
  larger office markers and the latest thermal sidebar.
- Outgoing source/data inventory inspected: no raw participant observations,
  real participant history, credentials, local environments, logs or machine-
  specific absolute paths are included. Parameters and aggregate support counts
  remain training-derived; this is not a differential-privacy claim.

The app uses a standalone bootstrap, relative paths and the active Python
interpreter. It no longer depends on the original full-city release directory.
Prediction implementation and trained tensors are unchanged; adaptations are
recorded in `PROVENANCE.json`.

## Limits

Native macOS/Linux setup and Safari were not tested. A compatible Python and
browser must be installed; dependencies are downloaded on first setup and are
not inside the ZIP. Hardware performance will vary.

This validates packaging, numerical consistency and interactions, not clinical
performance, personal comfort, room-air transfer or causal environmental effects.
Reference bands are illustrative and probabilities uncalibrated. The default
initial shared result is a boundary candidate (32°C, 20% RH); several individual
surfaces are nearly flat. These are disclosed in the UI.

Only the indoor package's tests are claimed here. The full parent Canopy suite
was previously run separately and retained six environment/dependency errors
unrelated to this package (SciPy and Windows link privileges).
