"""Compare identical person states across reachable indoor grid locations."""
import json,math,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'data/indoor-demo'

def validate_scan(payload):
    from indoor_predict_worker import validate_features
    if not isinstance(payload,dict) or set(payload)-{'history','partial','time','settings','activity','person'} or not {'history','partial','time','settings','activity'}<=set(payload):raise ValueError('Invalid room comparison')
    if 'person' in payload:
        from indoor_people import profile_history
        profile_history(payload['person'])
    history=payload['history'];time=payload['time']
    if not isinstance(history,list) or len(history)>5:raise ValueError('History exceeds forecast horizon')
    if history:validate_features(history)
    if type(time) not in (float,int) or not math.isfinite(time) or not len(history)*300<=time<(len(history)+1)*300:raise ValueError('Invalid comparison time')
    if payload['activity'] not in ['Walking','Resting']:raise ValueError('Invalid activity')
    settings=payload['settings']
    if not isinstance(settings,dict) or set(settings)!={'temperature','humidity','pm25'}:raise ValueError('Invalid settings')
    for key,low,high in [('temperature',-6,6),('humidity',-20,20),('pm25',0,2)]:
        value=settings[key]
        if type(value) not in (int,float) or not math.isfinite(value) or not low<=value<=high:raise ValueError('Invalid room adjustment')
    partial=payload['partial'];elapsed=time-len(history)*300
    if not isinstance(partial,list) or len(partial)!=6:raise ValueError('Invalid partial exposure')
    for value,(low,high) in zip(partial,[(0,110),(18,38),(20,80),(.015,.09),(0,71),(0,.81)]):
        if type(value) not in (int,float) or not math.isfinite(value) or not low*elapsed-1e-5<=value<=high*elapsed+1e-5:raise ValueError('Invalid accumulated exposure')
    return payload

def score_locations(history,rows,chunk_size=128,person=None):
    import numpy as np
    import torch
    torch.set_num_threads(2)
    if str(ROOT/'model/src') not in sys.path:sys.path.insert(0,str(ROOT/'model/src'))
    from healthy_route.inference import load_model,initial_state
    from indoor_people import profile_history
    model,mean,scale,manifest=load_model();particles=128
    h,last=initial_state(model,mean,scale,particles,16,profile_history(person) if person is not None else None)
    rng=np.random.default_rng(42);scores=[]
    with torch.no_grad():
        for row in history:
            x=torch.tensor((np.asarray(row)-mean[:8])/scale[:8],dtype=torch.float32)[None].repeat(particles,1)
            epsilon=torch.tensor(rng.normal(size=(particles,4)),dtype=torch.float32)
            _,_,(h,last),_=model.step(x,(h,last),epsilon)
        epsilon=torch.tensor(rng.normal(size=(particles,4)),dtype=torch.float32)
        for offset in range(0,len(rows),chunk_size):
            batch=rows[offset:offset+chunk_size];n=len(batch)
            x=torch.tensor((batch-mean[:8])/scale[:8],dtype=torch.float32).repeat_interleave(particles,dim=0)
            _,_,(_,value),_=model.step(x,(h.repeat(n,1),last.repeat(n,1)),epsilon.repeat(n,1))
            values=value[:,0].numpy()*scale[8]+mean[8]
            if not np.isfinite(values).all() or (values<=0).any():raise ValueError('Nonphysical location prediction')
            scores.extend(values.reshape(n,particles).astype(float).mean(axis=1).tolist())
    return np.asarray(scores),manifest

def scan(payload):
    import numpy as np
    validate_scan(payload)
    env=json.loads((DATA/'environment.json').read_bytes());nav=json.loads((DATA/'navigation.json').read_bytes())
    indices=np.flatnonzero(nav['walkable']);g=env['grid'];settings=payload['settings']
    environment=np.stack([np.clip(np.asarray(env['fields'][key])[indices]*settings[key] if key=='pm25' else np.asarray(env['fields'][key])[indices]+settings[key],low,high)
        for key,low,high in [('pm25',0,110),('temperature',18,38),('humidity',20,80)]],axis=1)
    target=(len(payload['history'])+1)*300;remaining=target-payload['time'];walking=payload['activity']=='Walking'
    rows=np.zeros((len(indices),8));rows[:,:3]=environment
    rows[:,3:6]=[.0865311,70.4,.8] if walking else [.0160488,0,0]
    rows[:,:6]=(rows[:,:6]*remaining+np.asarray(payload['partial']))/300
    hour=12+target/3600;rows[:,6:]=[math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
    scores,manifest=score_locations(payload['history'],rows,person=payload.get('person'))
    def record(i):
        index=int(indices[i]);r,c=divmod(index,g['cols'])
        return {'cell':index,'position':[g['x0']+(c+.5)*g['cell_m'],g['z0']+(r+.5)*g['cell_m']],
            'breathing':float(scores[i]),'environment':dict(zip(['pm25','temperature','humidity'],map(float,environment[i])))}
    return {'minimum':record(int(np.argmin(scores))),'maximum':record(int(np.argmax(scores))),
        'evaluated':len(indices),'grid_spacing_m':g['cell_m'],'from':payload['time'],'seconds':target,
        'activity':payload['activity'],'person':payload.get('person'),'model_sha256':manifest['files']['state_cvae.pt'],
        'meaning':'Extrema over reachable grid centres, holding activity/history fixed. Exposure at each location fills the remaining bin; travel is excluded.'}
