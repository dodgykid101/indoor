import copy,json,math,sys,unittest
from pathlib import Path
from statistics import NormalDist
from unittest.mock import patch
import numpy as np
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'model/tools'));sys.path.insert(0,str(ROOT/'model/src'))
from indoor_suggestions import (conditional_components,cdf,quantile,describe,curves,outside_probability,
    scan_locations,validate_suggestion,training_support,reachable,location_route,validate_location_route)
from indoor_extrema import score_locations

def request(person='a'):
    env=json.loads((ROOT/'data/indoor-demo/environment.json').read_bytes())
    return {'scan':{'person':person,'history':[],'partial':[0]*6,'time':0,'activity':'Resting','settings':{'temperature':0,'humidity':0,'pm25':1}},'position':env['route_paths'][0][0],'half_width':2,'supported_only':True}

class SuggestionTests(unittest.TestCase):
    def test_normal_mixture_probabilities_quantiles_and_total_variance(self):
        m=np.array([16.,16.]);sd=np.array([2.,2.]);normal=NormalDist(16,2)
        self.assertAlmostEqual(float(cdf(15,m,sd)),normal.cdf(15),places=12)
        self.assertAlmostEqual(quantile(.95,m,sd),normal.inv_cdf(.95),places=10)
        d=describe(m,sd,[14,18]);self.assertAlmostEqual(d['outside'],1-(normal.cdf(18)-normal.cdf(14)),places=12);self.assertEqual(d['sd'],2)
        d=describe(np.array([14.,18.]),sd,[14,18]);self.assertAlmostEqual(d['sd'],math.sqrt(8))
        pdf=curves({'current':(m,sd)},[14,18]);area=sum((a+b)/2*(y-x) for a,b,x,y in zip(pdf['current'],pdf['current'][1:],pdf['x'],pdf['x'][1:]));self.assertAlmostEqual(area,.998,places=4)

    def test_decoder_noise_preserves_existing_means_and_adds_variance(self):
        rows=np.array([[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)],
            [40,28,50,.0865311,70.4,.8,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]])
        for person in 'abcdef':
            m,s,_=conditional_components([],rows,person,chunk_size=1);old,_=score_locations([],rows,person=person)
            np.testing.assert_allclose(m.mean(axis=1),old,atol=1e-6)
            for a,b in zip(m,s):self.assertGreater(describe(a,b,[12,18])['sd'],float(a.std()))
        history=[rows[0].tolist()];nextrows=rows.copy();nextrows[:,6:]=[math.sin((12+10/60)*math.pi/12),math.cos((12+10/60)*math.pi/12)]
        m,s,_=conditional_components(history,nextrows,'c');old,_=score_locations(history,nextrows,person='c');np.testing.assert_allclose(m.mean(axis=1),old,atol=1e-6)

    def test_scan_support_filter_ranking_no_advantage_and_history_isolation(self):
        p=request();before=copy.deepcopy(p);r=scan_locations(p);self.assertEqual(p,before)
        self.assertEqual(r['evaluated'],len(r['cells']));self.assertEqual(r['candidate']['support']['level'],2)
        eligible=[v for v,s in zip(r['probabilities'],r['support_levels']) if s==2]
        self.assertAlmostEqual(r['candidate']['outside'],min(eligible),places=10)
        self.assertEqual(r['clear_advantage'],r['improvement']>=.01)
        self.assertFalse(r['clear_advantage']);self.assertEqual(r['seconds'],300)
        self.assertTrue(all(0<=v<=1 for v in r['probabilities']))
        with patch('indoor_suggestions.support_table',return_value=None):r=scan_locations(p)
        self.assertEqual(r['eligible'],0);self.assertIsNone(r['candidate']);self.assertFalse(r['clear_advantage'])

    def test_sparse_missing_and_audited_support_are_distinct(self):
        self.assertEqual(training_support(37,45,'Resting')['level'],0)
        self.assertEqual(training_support(18,40,'Walking')['level'],1)
        self.assertEqual(training_support(30,40,'Walking')['level'],2)

    def test_reachable_search_excludes_disconnected_cells(self):
        n={'grid':{'x0':0,'z0':0,'cols':5,'rows':3,'cell_m':.25},'walkable':[1,1,0,1,1]*3}
        ids,_,dist=reachable(n,[.125,.125]);self.assertEqual(ids,[0,1,5,6,10,11]);self.assertAlmostEqual(dist[11],.75)

    def test_route_distribution_identical_variants_and_validation(self):
        row=[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]
        p={'person':'f','half_width':2,'variants':{k:[row] for k in ['stay','move','reference']}}
        r=location_route(p);self.assertEqual(r['variants']['stay'],r['variants']['move']);self.assertEqual(r['seconds'],300)
        p['variants']['move']=[]
        with self.assertRaises(ValueError):validate_location_route(p)
        for k,v in [('half_width',0),('half_width',float('nan')),('supported_only','yes'),('position',[True,0])]:
            p=request();p[k]=v
            with self.assertRaises(ValueError):validate_suggestion(p)

if __name__=='__main__':unittest.main()
