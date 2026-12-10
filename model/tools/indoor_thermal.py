"""Exploratory individual and minimax-regret shared T/RH recommendations."""
import math


def validate_thermal(p):
    from indoor_extrema import validate_scan
    from indoor_people import PROFILES
    from indoor_suggestions import validate_width
    if not isinstance(p, dict) or set(p) != {'scans', 'pm25', 'half_width', 'supported_only'}:
        raise ValueError('Invalid thermal request')
    if not isinstance(p['scans'], list) or len(p['scans']) != len(PROFILES):
        raise ValueError('All six people required')
    for s in p['scans']: validate_scan(s)
    if {s.get('person') for s in p['scans']} != {x['id'] for x in PROFILES}:
        raise ValueError('Each person must occur once')
    if len({s['time'] for s in p['scans']}) != 1 or len({s['activity'] for s in p['scans']}) != 1:
        raise ValueError('Shared clock and comparison activity required')
    if type(p['pm25']) not in (int, float) or not math.isfinite(p['pm25']) or not 0 <= p['pm25'] <= 110:
        raise ValueError('Invalid common pollution')
    validate_width(p['half_width'])
    if type(p['supported_only']) is not bool: raise ValueError('Invalid support filter')
    return p


def choose_settings(scores, eligible, grid):
    """Each person has equal standing; minimise worst excess probability.

    Ties: mean excess probability, then distance from 24 C / 45% RH in grid
    steps. Rounding only at 12 decimal places makes numerical ties stable.
    """
    import numpy as np
    ids = np.flatnonzero(eligible)
    if not len(ids): return None
    distance = lambda i: (grid[i][0] - 24)**2 + ((grid[i][1] - 45)/5)**2
    own = [min(ids, key=lambda i: (round(float(row[i]), 12), distance(i), int(i))) for row in scores]
    minima = np.min(scores[:, ids], axis=1)
    regret = np.maximum(0, scores - minima[:, None])
    group = min(ids, key=lambda i: (round(float(regret[:, i].max()), 12),
        round(float(regret[:, i].mean()), 12), distance(i), int(i)))
    return dict(individual=[int(i) for i in own], group=int(group), regret=regret)


def thermal_recommendations(payload):
    import numpy as np
    from indoor_suggestions import conditional_components, outside_probability, training_support, describe
    validate_thermal(payload)
    scans = sorted(payload['scans'], key=lambda s: s['person'])
    temperatures = list(range(18, 39)); humidities = list(range(20, 81, 5))
    grid = [(t, h) for h in humidities for t in temperatures]
    activity = scans[0]['activity']; target = (len(scans[0]['history']) + 1)*300
    remaining = target - scans[0]['time']; hour = 12 + target/3600
    support = [training_support(t, h, activity) for t, h in grid]
    eligible = np.array([s['level'] == 2 or not payload['supported_only'] for s in support])
    scores = []; mixtures = []; bands = []
    for scan in scans:
        rows = np.zeros((len(grid)+1, 8))
        rows[:, :3] = [[payload['pm25'], t, h] for t, h in grid] + [[6, 24, 45]]
        rows[:, 3:6] = [.0865311, 70.4, .8] if activity == 'Walking' else [.0160488, 0, 0]
        rows[:, :6] = (rows[:, :6]*remaining + np.asarray(scan['partial']))/300
        rows[:, 6:] = [math.sin(hour*math.pi/12), math.cos(hour*math.pi/12)]
        m, sd, manifest = conditional_components(scan['history'], rows, scan['person'])
        center = float(m[-1].mean()); width = payload['half_width']
        band = [max(0, center-width), center+width]
        scores.append(outside_probability(m[:-1], sd[:-1], band)); bands.append(band); mixtures.append((m, sd))
    scores = np.array(scores); choice = choose_settings(scores, eligible, grid)
    people = []; group = None
    def location(i):
        t, h = grid[i]
        return dict(index=i, temperature=t, humidity=h, support=support[i],
            boundary=t in (18, 38) or h in (20, 80))
    for k, scan in enumerate(scans):
        record = dict(person=scan['person'], band=bands[k], individual=None, shared=None,
            penalty=None, near_best_count=0, flat=False)
        if choice:
            own = choice['individual'][k]; shared = choice['group']; m, sd = mixtures[k]
            record.update(individual={**location(own), **describe(m[own], sd[own], bands[k])},
                shared={**location(shared), **describe(m[shared], sd[shared], bands[k])},
                penalty=float(choice['regret'][k, shared]),
                near_best_count=int(np.sum(eligible & (scores[k] <= scores[k, own]+.01))),
                flat=float(np.ptp(scores[k, eligible])) < .01)
        people.append(record)
    if choice:
        i = choice['group']
        group = {**location(i), 'worst_penalty': float(choice['regret'][:, i].max()),
            'mean_penalty': float(choice['regret'][:, i].mean()), 'mean_outside': float(scores[:, i].mean())}
    return dict(people=people, group=group, temperatures=temperatures, humidities=humidities,
        probabilities=scores.tolist(), eligible_indices=np.flatnonzero(eligible).tolist(),
        evaluated=len(grid), eligible=int(eligible.sum()), activity=activity, pm25=payload['pm25'],
        half_width=payload['half_width'], supported_only=payload['supported_only'],
        from_seconds=scans[0]['time'], seconds=target, remaining_seconds=remaining,
        model_sha256=manifest['files']['state_cvae.pt'],
        objective='Minimise the largest individual increase in probability outside the illustrative reference band, relative to each own best eligible setting; mean increase breaks ties.',
        meaning='Absolute hypothetical common room settings; not validated comfort, medical advice or HVAC control. Histories and elapsed exposure are preserved.')
