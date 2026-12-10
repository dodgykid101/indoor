"""Run: python examples/predict.py. No server needed."""
import json,math,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from indoor_api import predict_breathing,recommend_settings,demo_thermal_request

# Twelve invented past 5-minute bins ending at noon, including measured/invented BR.
history=[]
for k in range(12):
    hour=12+(-55+5*k)/60
    history.append([6,24,45,.0160488,0,0,math.sin(hour*math.pi/12),math.cos(hour*math.pi/12),13.])
# Candidate next five-minute interval: resting at 26 C, 50% RH, PM2.5 = 10.
hour=12+5/60
features=[[10,26,50,.0160488,0,0,math.sin(hour*math.pi/12),math.cos(hour*math.pi/12)]]
print(json.dumps(predict_breathing(features,history=history),indent=2))
group=recommend_settings(demo_thermal_request())
print('Six-person shared setting:',group['group'])
