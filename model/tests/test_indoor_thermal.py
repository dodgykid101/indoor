import copy, math, sys, unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'model/tools'))
from indoor_thermal import choose_settings, validate_thermal, thermal_recommendations


def request():
    return dict(scans=[dict(person=p, history=[], partial=[0]*6, time=0, activity='Resting',
        settings=dict(temperature=0, humidity=0, pm25=1)) for p in 'abcdef'],
        pm25=12, half_width=2, supported_only=True)


class ThermalTests(unittest.TestCase):
    def test_fair_compromise_not_best_average_and_order_invariant(self):
        # Five favour the first setting, but the last person would pay 80 pp.
        scores=np.array([[.1,.3,.5]]*5+[[.9,.4,.1]])
        grid=[(20,40),(24,45),(28,50)];mask=np.ones(3,dtype=bool)
        r=choose_settings(scores,mask,grid)
        self.assertEqual(r['group'],1);self.assertEqual(r['individual'],[0]*5+[2])
        self.assertEqual(choose_settings(scores[::-1],mask,grid)['group'],1)
        self.assertEqual(choose_settings(scores,np.array([True,False,False]),grid)['group'],0)
        self.assertIsNone(choose_settings(scores,np.zeros(3,dtype=bool),grid))

    def test_ties_identical_people_and_flat_response(self):
        grid=[(18,20),(24,45),(38,80)]
        r=choose_settings(np.full((6,3),.2),np.ones(3,dtype=bool),grid)
        self.assertEqual(r['group'],1);self.assertEqual(r['individual'],[1]*6)
        self.assertEqual(float(r['regret'].max()),0)

    def test_actual_six_person_grid_and_compromise(self):
        p=request();original=copy.deepcopy(p);r=thermal_recommendations(p)
        self.assertEqual(p,original);self.assertEqual(r['seconds'],300)
        scores=np.array(r['probabilities']);ids=r['eligible_indices'];group=r['group']['index']
        self.assertEqual(scores.shape,(6,273));self.assertGreater(len(ids),0)
        minima=scores[:,ids].min(axis=1);regret=scores[:,ids]-minima[:,None]
        self.assertAlmostEqual(r['group']['worst_penalty'],regret.max(axis=0).min(),places=10)
        for k,person in enumerate(r['people']):
            self.assertAlmostEqual(person['individual']['outside'],minima[k],places=10)
            self.assertAlmostEqual(person['penalty'],scores[k,group]-minima[k],places=10)
            self.assertEqual(person['individual']['support']['level'],2)
            self.assertEqual(person['shared']['temperature'],r['group']['temperature'])

    def test_partial_history_and_fixed_reference_no_eligible(self):
        p=request();p['supported_only']=False;seen=[]
        row=[6,24,45,.0160488,0,0,math.sin((12+5/60)*math.pi/12),math.cos((12+5/60)*math.pi/12)]
        for s in p['scans']:
            s.update(history=[row],time=337.25,partial=[v*37.25 for v in row[:6]],activity='Walking')
        def components(history,rows,person):
            self.assertEqual(history,[row]);seen.append(rows.copy())
            return np.full((len(rows),2),16.),np.full((len(rows),2),2.),{'files':{'state_cvae.pt':'test'}}
        with patch('indoor_suggestions.conditional_components',side_effect=components):
            r=thermal_recommendations(p)
            self.assertEqual(r['seconds'],600);self.assertEqual(r['remaining_seconds'],262.75)
            self.assertEqual(r['group']['worst_penalty'],0);self.assertTrue(all(x['flat'] for x in r['people']))
            for rows in seen:
                np.testing.assert_allclose(rows[0,:6],(np.array([12,18,20,.0865311,70.4,.8])*262.75+np.array(row[:6])*37.25)/300)
                self.assertAlmostEqual(rows[-1,0],6);self.assertAlmostEqual(rows[-1,1],24);self.assertAlmostEqual(rows[-1,2],45)
            p['supported_only']=True
            with patch('indoor_suggestions.support_table',return_value=None):r=thermal_recommendations(p)
            self.assertEqual(r['eligible'],0);self.assertIsNone(r['group']);self.assertTrue(all(x['individual'] is None for x in r['people']))

    def test_validation_rejects_missing_duplicate_clock_activity_and_pollution(self):
        variants=[]
        for key,value in [('pm25',float('nan')),('pm25',True),('pm25',111),('supported_only',1),('half_width',0)]:
            p=request();p[key]=value;variants.append(p)
        p=request();p['scans'].pop();variants.append(p)
        p=request();p['scans'][0]['person']='b';variants.append(p)
        p=request();p['scans'][0]['activity']='Walking';variants.append(p)
        p=request();p['scans'][0]['time']=1;p['scans'][0]['partial']=[6,24,45,.0160488,0,0];variants.append(p)
        for p in variants:
            with self.assertRaises(ValueError):validate_thermal(p)


if __name__=='__main__':unittest.main()
