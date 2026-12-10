"""Bounded exploratory response sweeps and route forecasts using frozen CVAE weights."""
import math,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]

def validate_response(payload):
    from indoor_extrema import validate_scan
    if not isinstance(payload,dict) or set(payload)!={'scan','environment'}:raise ValueError('Invalid response request')
    validate_scan(payload['scan'])
    if 'person' not in payload['scan']:raise ValueError('A synthetic person is required')
    e=payload['environment']
    if not isinstance(e,dict) or set(e)!={'temperature','humidity','pm25'}:raise ValueError('Invalid current environment')
    for key,low,high in [('temperature',18,38),('humidity',20,80),('pm25',0,110)]:
        if type(e[key]) not in (float,int) or not math.isfinite(e[key]) or not low<=e[key]<=high:raise ValueError('Unbounded environment')
    return payload

def response_surface(payload):
    import numpy as np
    from indoor_extrema import score_locations
    validate_response(payload);s=payload['scan'];e=payload['environment']
    temperatures=list(range(18,39));humidities=list(range(20,81,5));pollution=list(range(0,111,5))
    target=(len(s['history'])+1)*300;remaining=target-s['time'];hour=12+target/3600
    results={}
    for activity in ['Resting','Walking']:
        covariates=[.0865311,70.4,.8] if activity=='Walking' else [.0160488,0,0]
        scenarios=[[e['pm25'],t,rh] for rh in humidities for t in temperatures]
        grid_count=len(scenarios)
        scenarios.extend([[pm,e['temperature'],e['humidity']] for pm in pollution])
        # A local +10 interval, shifted below the current value at the upper boundary.
        lo=min(e['pm25'],100);hi=lo+10
        scenarios.extend([[pm,e['temperature'],e['humidity']] for pm in [lo,hi,e['pm25']]])
        rows=np.zeros((len(scenarios),8));rows[:,:3]=scenarios;rows[:,3:6]=covariates
        rows[:,:6]=(rows[:,:6]*remaining+np.asarray(s['partial']))/300
        rows[:,6:]=[math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
        values,manifest=score_locations(s['history'],rows,person=s['person'])
        grid=values[:grid_count];index=int(np.argmin(grid));r,c=divmod(index,len(temperatures))
        boundary=r in (0,len(humidities)-1) or c in (0,len(temperatures)-1)
        results[activity]=dict(heatmap=grid.tolist(),pollution=values[grid_count:grid_count+len(pollution)].tolist(),
            current=float(values[-1]),minimum=dict(temperature=temperatures[c],humidity=humidities[r],breathing=float(grid[index]),index=index),
            boundary=boundary,flat=float(np.ptp(grid))<.1,near_minimum=[int(i) for i in np.flatnonzero(grid<=grid.min()+.1)],
            sensitivity=dict(from_pm25=lo,to_pm25=hi,delta_breathing=float(values[-2]-values[-3])))
    return dict(person=s['person'],from_seconds=s['time'],seconds=target,remaining_seconds=remaining,
        temperatures=temperatures,humidities=humidities,pm25=pollution,environment=e,activities=results,
        model_sha256=manifest['files']['state_cvae.pt'],meaning='Conditional next-boundary model response, not measured comfort, causal sensitivity or health vulnerability')

def validate_route_forecast(payload):
    from indoor_people import profile_history
    from indoor_predict_worker import validate_features
    if not isinstance(payload,dict) or set(payload)!={'person','variants'}:raise ValueError('Invalid route forecast')
    profile_history(payload['person']);v=payload['variants']
    if not isinstance(v,dict) or set(v)!={'shortest','lower'}:raise ValueError('Expected two routes')
    for rows in v.values():validate_features(rows)
    if len(v['shortest'])!=len(v['lower']):raise ValueError('Routes need a common forecast horizon')
    return payload

def forecast_routes(payload):
    import torch
    torch.set_num_threads(2)
    if str(ROOT/'model/src') not in sys.path:sys.path.insert(0,str(ROOT/'model/src'))
    from healthy_route.inference import predict
    from indoor_people import profile_history
    validate_route_forecast(payload);history=profile_history(payload['person']);results={}
    for key,rows in payload['variants'].items():
        values,_,manifest=predict(rows,history[-1][8],128,42,history=history)
        results[key]=[dict(seconds=k*300,breathing=float(v)) for k,v in enumerate(values)]
    return dict(person=payload['person'],variants=results,model_sha256=manifest['files']['state_cvae.pt'])
