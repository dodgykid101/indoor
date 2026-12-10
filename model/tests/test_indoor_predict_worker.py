"""Validate the local interactive demo's bounded inference input."""
import importlib.util, math, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('indoor_worker',Path(__file__).resolve().parents[1]/'tools/indoor_predict_worker.py')
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)

class IndoorPredictionInputTests(unittest.TestCase):
    def row(self):
        hour=12+5/60
        return [6,24,45,.0160488,0,0,math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]
    def test_valid_complete_bin(self):self.assertEqual(worker.validate_features([self.row()]),[self.row()])
    def test_rejects_unbounded_or_invalid_history(self):
        for rows in ([],[self.row()]*7,[[float('nan')]+self.row()[1:]],[[6,24]],[[True]+self.row()[1:]]):
            with self.assertRaises(ValueError):worker.validate_features(rows)
    def test_rejects_inconsistent_time(self):
        row=self.row();row[-1]=0
        with self.assertRaises(ValueError):worker.validate_features([row])
    def test_accepts_roundoff_at_room_bounds(self):
        row=self.row();row[:3]=[0,18-1e-12,20-1e-12]
        self.assertEqual(worker.validate_features([row]),[row])

if __name__=='__main__':unittest.main()
