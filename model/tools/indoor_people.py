"""Illustrative history comparison; no demographic or disease parameters."""
import math

PROFILES=[
    dict(id='a',name='Person A',label='Lower, steady',color='#287dba',breathing=[12.8,13.1,12.9,13.2,13.0,12.8,13.1,12.9,13.0,13.2,12.9,13.0]),
    dict(id='b',name='Person B',label='Mid-range, steady',color='#237b69',breathing=[16.1,15.9,16.2,16.0,15.8,16.1,16.0,16.2,15.9,16.1,15.8,16.0]),
    dict(id='c',name='Person C',label='Elevated, recovering',color='#9a6531',breathing=[23.0,22.5,22.0,21.4,20.8,20.1,19.4,18.7,18.0,17.2,16.5,16.0]),
    dict(id='d',name='Person D',label='Higher, variable',color='#8663ad',breathing=[21.0,23.0,20.8,24.0,22.1,23.8,21.5,24.2,22.0,23.5,21.8,22.5]),
    dict(id='e',name='Person E',label='Gradually rising',color='#ba4f58',breathing=[14.0,14.3,14.7,15.1,15.6,16.0,16.5,17.0,17.5,18.0,18.5,19.0]),
    dict(id='f',name='Person F',label='Mid-range, fluctuating',color='#527238',breathing=[14.2,15.4,17.1,18.2,16.8,15.2,14.1,15.5,17.4,16.2,15.0,14.5]),
]

def profile_history(ident):
    profile=next((p for p in PROFILES if p['id']==ident),None)
    if profile is None:raise ValueError('Unknown synthetic person')
    # Same past covariates for everyone: only breathing history differs.
    return [[6,24,45,.0160488,0,0,math.sin((12+(-55+5*k)/60)*math.pi/12),
             math.cos((12+(-55+5*k)/60)*math.pi/12),b] for k,b in enumerate(profile['breathing'])]

def validate_person_features(value):
    from indoor_predict_worker import validate_features
    if not isinstance(value,dict) or set(value)!={p['id'] for p in PROFILES}:
        raise ValueError('Expected one feature history per synthetic person')
    for rows in value.values():validate_features(rows)
    if len({len(rows) for rows in value.values()})!=1:
        raise ValueError('People must share the simulation clock')
    return value

def predict_people(features,person_features=None):
    import numpy as np
    from healthy_route.inference import predict
    results=[]
    if person_features is not None:validate_person_features(person_features)
    for p in PROFILES:
        rows=features if person_features is None else person_features[p['id']]
        uniform=np.array(rows,dtype=float);uniform[:,:3]=[6,24,45]
        history=profile_history(p['id'])
        br,sd,manifest=predict(rows,history[-1][8],128,42,history=history)
        comparison,_,_=predict(uniform,history[-1][8],128,42,history=history)
        results.append(dict(id=p['id'],predictions=[dict(seconds=k*300,breathing=float(b),
            latent_sd=float(sd[k]),uniform_comparison=float(comparison[k])) for k,b in enumerate(br)]))
    return dict(people=results,model_sha256=manifest['files']['state_cvae.pt'],seed=42,particles=128,
                source='Synthetic past breathing; individual exposure/activity and shared random draws' if person_features is not None else 'Synthetic past breathing; identical exposure, activity and random draws')
