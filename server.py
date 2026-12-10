"""Serve the local working viewer with retained local city assets; loopback only."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlsplit,unquote
import argparse,json,hashlib,subprocess,threading,sys,queue,atexit
ROOT=Path(__file__).resolve().parent
WORK=ROOT.parents[1]
RELEASE=ROOT/'web'
EXPERIMENT=ROOT/'data/indoor-demo'
MODEL_PYTHON=Path(sys.executable)
MODEL_WORKER=ROOT/'model/tools/indoor_predict_worker.py'
INFERENCE_LOCK=threading.Lock()
sys.path.insert(0,str(ROOT/'model/tools'))
from indoor_predict_worker import validate_features
from indoor_extrema import validate_scan
from indoor_people import PROFILES,validate_person_features
from indoor_analysis import validate_response,validate_route_forecast
from indoor_suggestions import validate_suggestion,validate_location_route
from indoor_thermal import validate_thermal
WORKER=None
WORKER_OUTPUT=None

def stop_worker():
    global WORKER
    if WORKER is not None:
        if WORKER.poll() is None:WORKER.kill()
        WORKER.wait(timeout=5);WORKER=None

atexit.register(stop_worker)

def predict_local(payload):
    global WORKER,WORKER_OUTPUT
    if WORKER is None or WORKER.poll() is not None:
        WORKER=subprocess.Popen([str(MODEL_PYTHON),'-X','utf8',str(MODEL_WORKER),'--serve'],
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),cwd=ROOT)
        WORKER_OUTPUT=queue.Queue()
        def read_output(stream,output):
            try:
                for line in stream:output.put(line)
            finally:output.put(None)
        threading.Thread(target=read_output,args=(WORKER.stdout,WORKER_OUTPUT),daemon=True).start()
    try:
        WORKER.stdin.write(json.dumps(payload)+'\n');WORKER.stdin.flush()
        line=WORKER_OUTPUT.get(timeout=45)
        if line is None:raise RuntimeError('Model worker exited')
        result=json.loads(line)
        if 'error' in result:raise RuntimeError('Model prediction failed')
        return result
    except (OSError,RuntimeError,ValueError,queue.Empty):
        stop_worker();raise RuntimeError('Local model unavailable')

def verify():
    for record in json.loads((ROOT/'data/geometry-manifest.json').read_text()):
        data=(ROOT/record['path']).read_bytes()
        assert len(data)==record['bytes'] and hashlib.sha256(data).hexdigest()==record['sha256']
    env=(EXPERIMENT/'environment.json').read_bytes();rec=json.loads((EXPERIMENT/'recording.json').read_bytes())
    assert rec['provenance']['environment_sha256']==hashlib.sha256(env).hexdigest()
    nav=json.loads((EXPERIMENT/'navigation.json').read_bytes())
    assert nav['environment_sha256']==hashlib.sha256(env).hexdigest()
    assert nav['geometry_sha256']==json.loads(env)['geometry_sha256']

class Handler(SimpleHTTPRequestHandler):
    def json_response(self,status,payload):
        body=json.dumps(payload,allow_nan=False).encode()
        self.send_response(status);self.send_header('Content-Type','application/json')
        try:
            self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError):pass  # User restarted or left this journey.
    def do_POST(self):
        endpoint=urlsplit(self.path).path
        if endpoint not in ['/api/indoor/predict','/api/indoor/extrema','/api/indoor/response','/api/indoor/routes','/api/indoor/suggest','/api/indoor/location-route','/api/indoor/thermal']:return self.json_response(404,{'error':'Unknown endpoint'})
        expected='127.0.0.1:'+str(self.server.server_port)
        hosts={expected,'localhost:'+str(self.server.server_port)}
        if self.headers.get('Host') not in hosts or self.headers.get('Origin') not in {'http://'+h for h in hosts}:
            return self.json_response(403,{'error':'Local same-origin requests only'})
        if self.headers.get('Content-Type','').split(';')[0]!='application/json':
            return self.json_response(415,{'error':'JSON required'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16384:raise ValueError('Request too large or empty')
            self.connection.settimeout(10)
            payload=json.loads(self.rfile.read(size))
            if endpoint.endswith('/extrema'):
                validate_scan(payload);payload={'operation':'extrema','scan':payload}
            elif endpoint.endswith('/response'):
                validate_response(payload);payload={'operation':'response','request':payload}
            elif endpoint.endswith('/routes'):
                validate_route_forecast(payload);payload={'operation':'routes','request':payload}
            elif endpoint.endswith('/suggest'):
                validate_suggestion(payload);payload={'operation':'suggest','request':payload}
            elif endpoint.endswith('/thermal'):
                validate_thermal(payload);payload={'operation':'thermal','request':payload}
            elif endpoint.endswith('/location-route'):
                validate_location_route(payload);payload={'operation':'location-route','request':payload}
            elif isinstance(payload,dict) and set(payload)=={'person_features'}:
                validate_person_features(payload['person_features'])
            else:
                if not isinstance(payload,dict) or set(payload)-{'features','people'} or 'features' not in payload:raise ValueError('Expected completed feature bins only')
                if 'people' in payload and type(payload['people']) is not bool:raise ValueError('Invalid people comparison')
                validate_features(payload['features'])
        except (ValueError,TypeError,TimeoutError):return self.json_response(400,{'error':'Invalid completed five-minute feature bins'})
        if not INFERENCE_LOCK.acquire(blocking=False):return self.json_response(503,{'error':'Model busy; retry this update'})
        try:
            return self.json_response(200,predict_local(payload))
        except (OSError,RuntimeError,subprocess.TimeoutExpired,ValueError):
            return self.json_response(503,{'error':'Local model unavailable. Check the Python environment and retry.'})
        finally:INFERENCE_LOCK.release()
    def translate_path(self,path):
        value=unquote(urlsplit(path).path).lstrip('/')
        if any(p in ['..','.'] for p in value.split('/')) or '\\' in value:return str(EXPERIMENT/'not-found')
        if value.startswith('indoor-demo/'):base=EXPERIMENT;rel=value[len('indoor-demo/'):]
        elif value.startswith('viewer/'):base=ROOT/'web/viewer';rel=value[len('viewer/'):]
        elif value.startswith('src/visualization/'):base=ROOT/'web/not-found';rel=value[len('src/visualization/'):]
        else:base=RELEASE;rel=value
        target=(base/rel).resolve()
        if not target.is_relative_to(base.resolve()):return str(EXPERIMENT/'not-found')
        return str(target)
    def list_directory(self,path):
        self.send_error(404);return None
    def do_GET(self):
        if urlsplit(self.path).path=='/api/indoor/profiles':return self.json_response(200,{'profiles':PROFILES,'synthetic':True})
        if urlsplit(self.path).path=='/api/indoor/status':return self.json_response(200,{'interactive':True,'people':True,'model_available':MODEL_PYTHON.is_file()})
        if urlsplit(self.path).path=='/':
            self.send_response(302);self.send_header('Location','/viewer/3d/?scene=imperial_corridor_8km&indoorDemo=1&play=0');self.end_headers();return
        super().do_GET()
    def end_headers(self):
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
        self.send_header('Cache-Control','no-store')
        super().end_headers()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=8837);args=p.parse_args();verify()
    print(f'Indoor demo: http://127.0.0.1:{args.port}/',flush=True)
    ThreadingHTTPServer(('127.0.0.1',args.port),Handler).serve_forever()
