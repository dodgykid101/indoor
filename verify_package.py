"""Verify hashes and run a real prediction without the original workspace."""
import hashlib,json,math
from pathlib import Path
ROOT=Path(__file__).resolve().parent

def main():
    manifest=json.loads((ROOT/'PACKAGE-MANIFEST.json').read_text())
    for name,record in manifest['files'].items():
        data=(ROOT/name).read_bytes()
        if len(data)!=record['bytes'] or hashlib.sha256(data).hexdigest()!=record['sha256']:
            raise ValueError('Package file differs from release manifest: '+name)
    from indoor_api import predict_breathing, recommend_settings, demo_thermal_request
    from indoor_people import profile_history
    fixture=json.loads((ROOT/'examples/prediction.json').read_text())
    actual=predict_breathing(fixture['features'],history=profile_history('a'))
    expected=json.loads((ROOT/'examples/expected-prediction.json').read_text())
    assert actual['model_sha256']==expected['model_sha256']
    assert all(abs(a['breathing']-b['breathing'])<1e-4 for a,b in zip(actual['predictions'],expected['predictions']))
    r=recommend_settings(demo_thermal_request())
    assert len(r['people'])==6 and r['group'] and math.isfinite(r['group']['worst_penalty'])
    print(json.dumps(dict(verified_files=len(manifest['files']),prediction=actual,
        shared_setting=r['group'],status='PASS'),indent=2))

if __name__=='__main__':main()
