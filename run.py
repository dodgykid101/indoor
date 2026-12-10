"""Portable loopback server. Run from any working directory."""
import argparse, threading, webbrowser
from server import Handler, ThreadingHTTPServer, verify, stop_worker

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=8837);p.add_argument('--no-browser',action='store_true');args=p.parse_args()
    if not 1<=args.port<=65535:p.error('port must be 1..65535')
    verify()
    httpd=ThreadingHTTPServer(('127.0.0.1',args.port),Handler)
    url=f'http://127.0.0.1:{args.port}/';print('Indoor Health: '+url,flush=True)
    if not args.no_browser:threading.Timer(.5,lambda:webbrowser.open(url)).start()
    try:httpd.serve_forever()
    except KeyboardInterrupt:pass
    finally:httpd.server_close();stop_worker()
