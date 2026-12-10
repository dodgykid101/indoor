"""Bounded local inference for the explicitly requested interactive indoor demo.

Read bounded five-minute histories or explicit preview hypotheses on stdin; return CVAE samples.
Replaying the short full history with the same seed preserves recurrent memory.
No model weights, training records or precomputed route are changed.
"""
import json, math, sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]

def validate_features(value):
    if not isinstance(value,list) or not 1<=len(value)<=6:
        raise ValueError('Expected 1 to 6 completed five-minute bins')
    limits=[(0,110),(18,38),(20,80),(.015,.09),(0,71),(0,.81),(-1,1),(-1,1)]
    for k,row in enumerate(value):
        if not isinstance(row,list) or len(row)!=8:raise ValueError('Expected eight covariates')
        for x,(low,high) in zip(row,limits):
            if type(x) not in (int,float) or not math.isfinite(x) or not low-1e-8<=x<=high+1e-8:
                raise ValueError('Invalid synthetic indoor covariate')
        hour=12+(k+1)*5/60
        if abs(row[6]-math.sin(hour*math.pi/12))>1e-8 or abs(row[7]-math.cos(hour*math.pi/12))>1e-8:
            raise ValueError('Time covariates must match completed five-minute bins')
    return value

def run(features,people=False,person_features=None):
    import numpy as np
    import torch
    torch.set_num_threads(2)
    if str(ROOT/'model/src') not in sys.path:sys.path.insert(0,str(ROOT/'model/src'))
    from healthy_route.inference import predict
    if people or person_features is not None:
        from indoor_people import predict_people
        return predict_people(features,person_features)
    br,sd,manifest=predict(features,16,128,42)
    uniform=np.array(features,dtype=float);uniform[:,:3]=[6,24,45]
    comparison,_,_=predict(uniform,16,128,42)
    return {'predictions':[{'seconds':k*300,'breathing':float(b),'latent_sd':float(sd[k]),
        'uniform_comparison':float(comparison[k])} for k,b in enumerate(br)],
        'model_sha256':manifest['files']['state_cvae.pt'],'seed':42,'particles':128,
        'source':'conditional feature history'}

if __name__=='__main__':
    if '--serve' in sys.argv:
        # Keep Python/Torch imported for responsive slider previews. Each call still
        # starts from the declared initial state and deterministic feature history.
        for line in sys.stdin:
            try:
                payload=json.loads(line)
                if payload.get('operation')=='extrema':
                    from indoor_extrema import scan
                    result=scan(payload['scan'])
                elif payload.get('operation')=='response':
                    from indoor_analysis import response_surface
                    result=response_surface(payload['request'])
                elif payload.get('operation')=='routes':
                    from indoor_analysis import forecast_routes
                    result=forecast_routes(payload['request'])
                elif payload.get('operation')=='suggest':
                    from indoor_suggestions import scan_locations
                    result=scan_locations(payload['request'])
                elif payload.get('operation')=='thermal':
                    from indoor_thermal import thermal_recommendations
                    result=thermal_recommendations(payload['request'])
                elif payload.get('operation')=='location-route':
                    from indoor_suggestions import location_route
                    result=location_route(payload['request'])
                elif 'person_features' in payload:result=run(None,person_features=payload['person_features'])
                else:result=run(validate_features(payload['features']),payload.get('people',False))
            except Exception:result={'error':'Local inference failed'}
            print(json.dumps(result,allow_nan=False),flush=True)
    else:
        payload=json.load(sys.stdin)
        print(json.dumps(run(validate_features(payload['features'])),allow_nan=False))
