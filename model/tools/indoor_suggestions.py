"""Exploratory location ranking from conditional Gaussian decoder mixtures.

Uses the existing mean-feedback state trajectory. Includes terminal decoder noise,
but does not propagate earlier decoder observation noise or claim calibration.
"""
import json,math,sys
from collections import deque
from functools import lru_cache
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'data/indoor-demo'
PARTICLES=128

def validate_suggestion(p):
    from indoor_extrema import validate_scan
    if not isinstance(p,dict) or set(p)!={'scan','position','half_width','supported_only'}:raise ValueError('Invalid suggestion request')
    validate_scan(p['scan'])
    if 'person' not in p['scan']:raise ValueError('Person required')
    if not isinstance(p['position'],list) or len(p['position'])!=2 or any(type(x) not in (int,float) or not math.isfinite(x) for x in p['position']):raise ValueError('Invalid position')
    validate_width(p['half_width'])
    if type(p['supported_only']) is not bool:raise ValueError('Invalid support filter')
    return p

def validate_width(x):
    if type(x) not in (int,float) or not math.isfinite(x) or not .5<=x<=8:raise ValueError('Invalid illustrative band width')

def conditional_components(history,rows,person,chunk_size=128):
    import numpy as np
    import torch
    torch.set_num_threads(2)
    if str(ROOT/'model/src') not in sys.path:sys.path.insert(0,str(ROOT/'model/src'))
    from healthy_route.inference import load_model,initial_state
    from indoor_people import profile_history
    model,mean,scale,manifest=load_model()
    h,last=initial_state(model,mean,scale,PARTICLES,16,profile_history(person));rng=np.random.default_rng(42)
    means=[];sds=[]
    with torch.no_grad():
        for row in history:
            x=torch.tensor((np.asarray(row)-mean[:8])/scale[:8],dtype=torch.float32)[None].repeat(PARTICLES,1)
            eps=torch.tensor(rng.normal(size=(PARTICLES,4)),dtype=torch.float32)
            _,_,(h,last),_=model.step(x,(h,last),eps)
        eps=torch.tensor(rng.normal(size=(PARTICLES,4)),dtype=torch.float32)
        for offset in range(0,len(rows),chunk_size):
            batch=np.asarray(rows[offset:offset+chunk_size]);n=len(batch)
            x=torch.tensor((batch-mean[:8])/scale[:8],dtype=torch.float32).repeat_interleave(PARTICLES,dim=0)
            m,logsd,_,_=model.step(x,(h.repeat(n,1),last.repeat(n,1)),eps.repeat(n,1))
            means.append((m[:,0].numpy()*scale[8]+mean[8]).reshape(n,PARTICLES).astype(float))
            sds.append((logsd[:,0].exp().numpy()*scale[8]).reshape(n,PARTICLES).astype(float))
    m=np.concatenate(means);sd=np.concatenate(sds)
    if not np.isfinite(m).all() or not np.isfinite(sd).all() or (sd<=0).any():raise ValueError('Invalid mixture')
    return m,sd,manifest

def cdf(x,m,sd):
    import numpy as np
    import torch
    z=torch.as_tensor((np.asarray(x)-m)/sd,dtype=torch.float64)
    return (.5*(1+torch.erf(z/math.sqrt(2)))).numpy().mean(axis=-1)

def outside_probability(m,sd,band):
    import numpy as np
    return np.clip(1-cdf(band[1],m,sd)+cdf(band[0],m,sd),0,1)

def quantile(q,m,sd):
    lo=float((m-10*sd).min());hi=float((m+10*sd).max())
    for _ in range(50):
        mid=(lo+hi)/2
        if cdf(mid,m,sd)<q:lo=mid
        else:hi=mid
    return (lo+hi)/2

def describe(m,sd,band):
    import numpy as np
    mean=float(m.mean());variance=float(np.mean(sd**2+(m-mean)**2))
    return dict(mean=mean,sd=math.sqrt(variance),interval90=[quantile(.05,m,sd),quantile(.95,m,sd)],
        outside=float(outside_probability(m,sd,band)),nonpositive_mass=float(cdf(0,m,sd)))

def curves(components,band):
    import numpy as np
    low=min([band[0]]+[quantile(.001,m,s) for m,s in components.values()]);high=max([band[1]]+[quantile(.999,m,s) for m,s in components.values()])
    x=np.linspace(low,high,201)
    return dict(x=x.tolist(),**{key:(np.exp(-.5*((x[:,None]-m)/sd)**2)/(sd*math.sqrt(2*math.pi))).mean(axis=1).tolist() for key,(m,sd) in components.items()})

@lru_cache(maxsize=1)
def support_table():
    p=DATA/'training-support.json'
    if not p.is_file():return None
    return json.loads(p.read_bytes())

def training_support(t,rh,activity):
    table=support_table()
    if not table or not 18<=t<=32 or not 20<=rh<=70:return dict(level=0,label='Outside saved support audit',bins=None,people=None)
    ts=min(range(18,33),key=lambda x:abs(x-t));hs=min(range(20,71,5),key=lambda x:abs(x-rh))
    row=table['counts'][('walking' if activity=='Walking' else 'sitting')][f'{ts},{hs}']
    level=2 if row[0]>=20 and row[1]>=3 else 1
    return dict(level=level,label='More sampled' if level==2 else 'Sparse samples',bins=row[0],people=row[1],temperature=ts,humidity=hs)

def field_at(env,key,p,settings):
    g=env['grid'];v=env['fields'][key]
    c=max(0,min(g['cols']-1.001,(p[0]-g['x0'])/g['cell_m']-.5));r=max(0,min(g['rows']-1.001,(p[1]-g['z0'])/g['cell_m']-.5))
    j=math.floor(c);i=math.floor(r);a=c-j;b=r-i;k=i*g['cols']+j
    raw=v[k]*(1-a)*(1-b)+v[k+1]*a*(1-b)+v[k+g['cols']]*(1-a)*b+v[k+g['cols']+1]*a*b
    low,high={'pm25':(0,110),'temperature':(18,38),'humidity':(20,80)}[key]
    return max(low,min(high,raw*settings[key] if key=='pm25' else raw+settings[key]))

def reachable(nav,position):
    g=nav['grid'];point=lambda i:[g['x0']+(i%g['cols']+.5)*g['cell_m'],g['z0']+(i//g['cols']+.5)*g['cell_m']]
    candidates=[(math.dist(position,point(i)),i) for i,w in enumerate(nav['walkable']) if w]
    distance,start=min(candidates)
    if distance>.5:raise ValueError('Position is outside walkable space')
    seen={start};queue=deque([start]);distances={start:distance}
    while queue:
        i=queue.popleft();c=i%g['cols']
        for n in [i-g['cols'],i+g['cols'],i-1 if c else -1,i+1 if c<g['cols']-1 else -1]:
            if 0<=n<len(nav['walkable']) and nav['walkable'][n] and n not in seen:
                seen.add(n);queue.append(n);distances[n]=distances[i]+g['cell_m']
    return sorted(seen),point,distances

def scan_locations(p):
    import numpy as np
    validate_suggestion(p);s=p['scan'];env=json.loads((DATA/'environment.json').read_bytes());nav=json.loads((DATA/'navigation.json').read_bytes())
    ids,point,distances=reachable(nav,p['position'])
    ids=[i for i in ids if s['time']+distances[i]/.65<=1800+1e-8]
    keys=['pm25','temperature','humidity'];settings=s['settings'];positions=[point(i) for i in ids]+[p['position']]
    conditions=[[field_at(env,k,pos,settings) for k in keys] for pos in positions]+[[6,24,45]]
    target=(len(s['history'])+1)*300;remaining=target-s['time'];hour=12+target/3600
    rows=np.zeros((len(conditions),8));rows[:,:3]=conditions
    rows[:,3:6]=[.0865311,70.4,.8] if s['activity']=='Walking' else [.0160488,0,0]
    rows[:,:6]=(rows[:,:6]*remaining+np.asarray(s['partial']))/300;rows[:,6:]=[math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
    m,sd,manifest=conditional_components(s['history'],rows,s['person'])
    center=float(m[-1].mean());band=[max(0,center-p['half_width']),center+p['half_width']]
    probabilities=outside_probability(m,sd,band)
    supports=[training_support(e[1],e[2],s['activity']) for e in conditions[:-1]]
    eligible=[j for j in range(len(ids)) if not p['supported_only'] or supports[j]['level']==2]
    # For exact ties choose the nearer cell; no arbitrary opposite-corner suggestion.
    best=min(eligible,key=lambda j:(round(float(probabilities[j]),12),distances[ids[j]])) if eligible else None
    def record(j,pos,cell=None):
        return dict(cell=cell,position=pos,environment=dict(zip(keys,conditions[j])),support=supports[j],**describe(m[j],sd[j],band))
    current=record(len(ids),p['position']);candidate=record(best,positions[best],ids[best]) if best is not None else None
    components={'current':(m[-2],sd[-2])}
    if best is not None:components['candidate']=(m[best],sd[best])
    gain=current['outside']-candidate['outside'] if candidate else None
    negative=max(current['nonpositive_mass'],candidate['nonpositive_mass'] if candidate else 0)
    return dict(person=s['person'],activity=s['activity'],from_seconds=s['time'],seconds=target,remaining_seconds=remaining,
        band=band,reference_center=center,half_width=p['half_width'],supported_only=p['supported_only'],
        current=current,candidate=candidate,improvement=gain,clear_advantage=gain is not None and gain>=.01 and negative<.01,
        minimum_improvement=.01,eligible=len(eligible),evaluated=len(ids),cells=ids,probabilities=probabilities[:len(ids)].tolist(),
        support_levels=[a['level'] for a in supports[:len(ids)]],density=curves(components,band),
        support_available=support_table() is not None,model_sha256=manifest['files']['state_cvae.pt'],
        method='128-component conditional Gaussian mixture; terminal decoder noise included; earlier observation noise not propagated; uncalibrated',
        meaning='Outside an illustrative model-reference band, not an adverse health event. Map excludes travel.')

def validate_location_route(p):
    from indoor_people import profile_history
    from indoor_predict_worker import validate_features
    if not isinstance(p,dict) or set(p)!={'person','variants','half_width'}:raise ValueError('Invalid location route request')
    profile_history(p['person']);validate_width(p['half_width']);v=p['variants']
    if not isinstance(v,dict) or set(v)!={'stay','move','reference'}:raise ValueError('Missing route variants')
    for rows in v.values():validate_features(rows)
    if len({len(rows) for rows in v.values()})!=1:raise ValueError('Common forecast horizon required')

def location_route(p):
    validate_location_route(p);components={}
    for k,rows in p['variants'].items():
        m,sd,manifest=conditional_components(rows[:-1],[rows[-1]],p['person']);components[k]=(m[0],sd[0])
    center=float(components.pop('reference')[0].mean());band=[max(0,center-p['half_width']),center+p['half_width']]
    return dict(person=p['person'],seconds=len(p['variants']['stay'])*300,band=band,
        variants={k:describe(*v,band) for k,v in components.items()},density=curves(components,band),model_sha256=manifest['files']['state_cvae.pt'])
