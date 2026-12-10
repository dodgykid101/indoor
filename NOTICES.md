# Source and attribution notes

This package is extracted from the Canopy local indoor demo. It preserves the
frozen prediction tensors, fitted scaler, synthetic environment, synthetic replay,
navigation grid and retained I-HUB concept-office geometry. `PROVENANCE.json`
records original and packaged SHA-256 hashes and any packaging adaptations.

The I-HUB office is a concept interior, not a measured as-built reconstruction.
Geometry placement, original geometry hashes and interior metadata are retained.

Three.js is bundled with its upstream MIT license at `web/vendor/three/LICENSE`.
Keep that license and notices when redistributing its files. Python, NumPy and
PyTorch are installed separately and retain their respective licenses.

No project-wide license was found in the source export for the Canopy research
code, weights or geometry. This package does not invent or grant a new license
for those materials. Public repository visibility is not a substitute for a
license; coordinate wider redistribution/reuse terms with the project owners.

Six breathing histories and person backgrounds are explicitly illustrative.
The demographic descriptions never enter the model. Raw participant records,
participant-specific saved recurrent states, training logs and optimizer state
are not bundled. Model weights and fitted normalisation are training-derived.
