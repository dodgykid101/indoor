import copy,math,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'model/tools'));sys.path.insert(0,str(ROOT/'model/src'))
from indoor_analysis import response_surface,validate_response,forecast_routes,validate_route_forecast
from indoor_people import profile_history

def payload(person='a'):
    return {'scan':{'history':[],'partial':[0]*6,'time':0,'settings':{'temperature':0,'humidity':0,'pm25':1},'activity':'Resting','person':person},'environment':{'temperature':24,'humidity':45,'pm25':6}}

class IndoorAnalysisTests(unittest.TestCase):
    def test_all_people_both_activities_and_boundary_labels(self):
        values=[]
        for person in 'abcdef':
            p=payload(person);before=copy.deepcopy(p);r=response_surface(p)
            self.assertEqual(p,before);self.assertEqual(r['person'],person)
            for a in r['activities'].values():
                self.assertEqual(len(a['heatmap']),273);self.assertEqual(len(a['pollution']),23)
                self.assertTrue(all(math.isfinite(v) and v>0 for v in a['heatmap']+a['pollution']))
                low=a['minimum'];self.assertEqual(low['breathing'],min(a['heatmap']))
                self.assertEqual(a['boundary'],low['temperature'] in (18,38) or low['humidity'] in (20,80))
            values.append(r['activities']['Resting']['current'])
        self.assertEqual(len(set(round(v,5) for v in values)),6)

    def test_partial_history_sweep_matches_direct_frozen_model(self):
        from healthy_route.inference import predict
        p=payload('c');row=[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]
        p['scan'].update(history=[row],time=375,partial=[v*75 for v in row[:6]])
        r=response_surface(p);history=profile_history('c');hour=12+10/60
        for name,activity in [('Resting',[.0160488,0,0]),('Walking',[.0865311,70.4,.8])]:
            def direct(pm,t,rh):
                inputs=[pm,t,rh]+activity
                final=[(v*225+old*75)/300 for v,old in zip(inputs,row[:6])]+[math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
                return predict([row,final],history[-1][8],128,42,history=history)[0][-1]
            a=r['activities'][name]
            self.assertAlmostEqual(a['heatmap'][0],direct(6,18,20),places=5)
            self.assertAlmostEqual(a['current'],direct(6,24,45),places=5)
            self.assertAlmostEqual(a['sensitivity']['delta_breathing'],direct(16,24,45)-direct(6,24,45),places=5)

    def test_route_forecasts_share_horizon_and_warm_history(self):
        from healthy_route.inference import predict
        rows=[[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]]
        p={'person':'f','variants':{'shortest':rows,'lower':copy.deepcopy(rows)}}
        r=forecast_routes(p);self.assertEqual(r['variants']['shortest'],r['variants']['lower'])
        h=profile_history('f');expected=predict(rows,h[-1][8],128,42,history=h)[0]
        self.assertEqual([x['breathing'] for x in r['variants']['lower']],[float(v) for v in expected])
        p['variants']['lower']=rows*2
        with self.assertRaises(ValueError):validate_route_forecast(p)

    def test_rejects_unbounded_or_unknown_requests(self):
        for field,value in [('temperature',100),('pm25',float('nan')),('humidity',True)]:
            p=payload();p['environment'][field]=value
            with self.assertRaises(ValueError):validate_response(p)
        p=payload('unknown')
        with self.assertRaises(ValueError):validate_response(p)

if __name__=='__main__':unittest.main()
