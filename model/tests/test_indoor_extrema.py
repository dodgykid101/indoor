import json,math,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'model/tools'));sys.path.insert(0,str(ROOT/'model/src'))
from indoor_extrema import validate_scan,scan,score_locations

def request():return {'history':[],'partial':[0]*6,'time':0,'settings':{'temperature':0,'humidity':0,'pm25':1},'activity':'Resting'}

class IndoorExtremaTests(unittest.TestCase):
    def test_rejects_inconsistent_history_and_unbounded_request(self):
        for key,value in [('time',300),('time',float('nan')),('partial',[1]*6),('activity','Running'),('settings',{'temperature':7,'humidity':0,'pm25':1})]:
            p=request();p[key]=value
            with self.assertRaises(ValueError):validate_scan(p)
    def test_batched_scores_match_unchanged_inference_after_history(self):
        import numpy as np
        from healthy_route.inference import predict
        history=[[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]]
        rows=np.array([[pm,t,rh,.0865311,70.4,.8,math.sin((12+10/60)*math.pi/12),math.cos((12+10/60)*math.pi/12)] for pm,t,rh in [(0,18,20),(95,34,28),(21,22,64),(110,38,80)]])
        actual,_=score_locations(history,rows,chunk_size=2)
        for i,row in enumerate(rows):
            expected,_,_=predict(history+[row.tolist()],16,128,42)
            self.assertAlmostEqual(actual[i],expected[-1],places=5)
        single,_=score_locations(history,rows,chunk_size=1)
        self.assertLess(float(np.max(np.abs(actual-single))),1e-5)
    def test_all_reachable_locations_and_reported_endpoints(self):
        from healthy_route.inference import predict
        p=request();result=scan(p)
        nav=json.loads((ROOT/'data/indoor-demo/navigation.json').read_bytes())
        self.assertEqual(result['evaluated'],sum(nav['walkable']))
        self.assertEqual(result['seconds'],300);self.assertLessEqual(result['minimum']['breathing'],result['maximum']['breathing'])
        for key in ['minimum','maximum']:
            point=result[key];self.assertEqual(nav['walkable'][point['cell']],1)
            e=point['environment'];hour=12+5/60
            row=[e['pm25'],e['temperature'],e['humidity'],.0160488,0,0,math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
            predicted,_,_=predict([row],16,128,42)
            self.assertAlmostEqual(point['breathing'],predicted[-1],places=5)

if __name__=='__main__':unittest.main()
