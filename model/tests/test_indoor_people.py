"""Numerical history conditioning checks, using only invented inputs."""
import math,sys,unittest
from pathlib import Path
import numpy as np
import torch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'model/tools'));sys.path.insert(0,str(ROOT/'model/src'))
from indoor_people import PROFILES,profile_history,validate_person_features
from indoor_predict_worker import run
from indoor_extrema import score_locations,validate_scan
from healthy_route.inference import predict,load_model,initial_state
torch.set_num_threads(2)

def features(n=2):
    return [[6,24,45,.0160488,0,0,math.sin((12+(k+1)/12)*math.pi/12),math.cos((12+(k+1)/12)*math.pi/12)] for k in range(n)]

class IndoorPeopleTests(unittest.TestCase):
    def test_individual_routes_match_separate_inference_and_do_not_leak(self):
        rows={p['id']:features() for p in PROFILES}
        original=run(None,person_features=rows)
        rows['a'][0][:6]=[95,34,28,.0865311,70.4,.8]
        changed=run(None,person_features=rows)
        self.assertNotEqual(original['people'][0]['predictions'],changed['people'][0]['predictions'])
        self.assertEqual(original['people'][1:],changed['people'][1:])
        for p,result in zip(PROFILES,changed['people']):
            expected,_,_=predict(rows[p['id']],p['breathing'][-1],128,42,history=profile_history(p['id']))
            np.testing.assert_allclose([r['breathing'] for r in result['predictions']],expected,rtol=0,atol=1e-7)
        for invalid in [{},dict(rows,extra=features()),dict(rows,b=features(1)),dict(rows,d=[[0]*8])]:
            with self.assertRaises(ValueError):validate_person_features(invalid)

    def test_history_memory_changes_response_even_with_same_last_breath(self):
        result=run(features(),True)
        b,c=result['people'][1:3]
        self.assertEqual(b['predictions'][0]['breathing'],c['predictions'][0]['breathing'])
        self.assertGreater(abs(b['predictions'][1]['breathing']-c['predictions'][1]['breathing']),1e-4)
        for p in PROFILES:
            np.testing.assert_array_equal(np.array(profile_history(p['id']))[:,:8],np.array(profile_history('a'))[:,:8])

    def test_warming_matches_native_model_and_prefix_is_stable(self):
        model,mean,scale,_=load_model()
        past=profile_history('c');normalized=(np.array(past)-mean)/scale
        h,last=initial_state(model,mean,scale,128,16,past)
        with torch.no_grad():
            eh,el=model.warm(torch.tensor(normalized[None,:,:8],dtype=torch.float32).repeat(128,1,1),torch.tensor(normalized[None,:,8],dtype=torch.float32).repeat(128,1))
        torch.testing.assert_close(h,eh);torch.testing.assert_close(last,el)
        short=run(features(1),True);long=run(features(6),True)
        for a,b in zip(short['people'],long['people']):
            self.assertEqual(a['predictions'],b['predictions'][:2])
            self.assertTrue(all(p['breathing']>0 and math.isfinite(p['breathing']) for p in b['predictions']))

    def test_warmed_extrema_matches_selected_person_forecast(self):
        for p in PROFILES:
            rows=np.array(features(2))
            scores,_=score_locations([rows[0]],rows[1:],person=p['id'])
            expected,_,_=predict(rows,p['breathing'][-1],128,42,history=profile_history(p['id']))
            self.assertAlmostEqual(scores[0],expected[-1],places=5)

    def test_rejects_invalid_history_and_person(self):
        for history in [[],[[0]*9]*12,[[float('nan')]*9]*12]:
            with self.assertRaises(ValueError):predict(features(),16,128,42,history=history)
        with self.assertRaises(ValueError):profile_history('child')
        with self.assertRaises(ValueError):validate_scan(dict(history=[],partial=[0]*6,time=0,settings=dict(temperature=0,humidity=0,pm25=1),activity='Resting',person='unknown'))

if __name__=='__main__':unittest.main()
