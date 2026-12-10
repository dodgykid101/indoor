"""Small in-process integration entry points; no HTTP server or browser required."""
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'model/src'));sys.path.insert(0,str(ROOT/'model/tools'))

def predict_breathing(features, *, history=None, initial_breathing=16., particles=128, seed=42):
    """N x 8 future covariates and optional 12 x 9 past covariates+breathing.

    Times are five-minute interval ends. The returned first row is initialization.
    `latent_sd` is latent-draw spread, not total predictive uncertainty.
    """
    import torch
    from healthy_route.inference import predict
    torch.set_num_threads(2)
    values,spread,manifest=predict(features,initial_breathing,particles,seed,history=history)
    return dict(predictions=[dict(seconds=i*300,breathing=float(b),latent_sd=float(spread[i])) for i,b in enumerate(values)],model_sha256=manifest['files']['state_cvae.pt'])

def recommend_settings(payload):
    """Six-person demo sweep; exact request schema is in INTEGRATION.md."""
    from indoor_thermal import thermal_recommendations
    return thermal_recommendations(payload)

def demo_thermal_request(activity='Resting', pm25=6., supported_only=True):
    return dict(scans=[dict(person=p,history=[],partial=[0.]*6,time=0.,activity=activity,
        settings=dict(temperature=0.,humidity=0.,pm25=1.)) for p in 'abcdef'],
        pm25=pm25,half_width=2.,supported_only=supported_only)
