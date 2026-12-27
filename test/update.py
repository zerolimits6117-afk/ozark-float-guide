# Checks that an installed copy moves to a new version by itself.
import os,shutil,tempfile,threading,http.server,functools,re
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));d=tempfile.mkdtemp()+'/w';shutil.copytree(R+'/www',d)
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=d);s=http.server.ThreadingHTTPServer(('localhost',8098),H);threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
  c=p.chromium.launch().new_context();c.route(re.compile('usgs|weather.gov|openstreetmap'),lambda r:r.abort());g=c.new_page()
  g.goto('http://localhost:8098/');g.evaluate('navigator.serviceWorker.ready.then(()=>1)');g.wait_for_timeout(500);g.reload();g.wait_for_timeout(500)
  for f,a,b in(('app.js','<h1>Ozark Float Guide</h1>','<h1>NEW</h1>'),('sw.js','const V = "ofg-','const V = "ofg-9')):
    x=open(f'{d}/{f}').read();assert a in x;open(f'{d}/{f}','w').write(x.replace(a,b))
  n=[0];g.on('load',lambda *_:n.__setitem__(0,n[0]+1));g.reload();g.wait_for_timeout(2500);print('shows:',g.inner_text('h1'),'loads:',n[0])
