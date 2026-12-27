# Saves a river's map, loses the signal, and checks the map still draws. Also a dropped signal, a resume, an app update, cleared files and removal.
import os,re,threading,http.server,functools,io
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT+'/www');H.log_message=lambda *a:None
s=http.server.ThreadingHTTPServer(('localhost',8097),H);threading.Thread(target=s.serve_forever,daemon=True).start();U='http://localhost:8097/'
SVG='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cfe3c0" stroke="#567"/><text x="20" y="130" font-size="22">%s</text></svg>'
n=[0];fail=[None]
def tile(r):
  n[0]+=1
  if fail[0] is not None and n[0]>fail[0]: return r.abort()
  r.fulfill(body=SVG%r.request.url.split('/tile/')[1],headers={'access-control-allow-origin':'*','content-type':'image/svg+xml'})
with sync_playwright() as p:
  c=p.chromium.launch().new_context(viewport={'width':390,'height':800});c.route(re.compile('usgs.gov|weather.gov|openstreetmap|brouter'),lambda r:r.abort());c.route(re.compile('basemap.nationalmap'),tile)
  g=c.new_page();err=[];g.on('pageerror',lambda e:err.append(str(e)));box=lambda:g.inner_text('[data-row=map]')
  shown=lambda:g.evaluate("[...document.querySelectorAll('.leaflet-tile-pane div.leaflet-tile img')].filter(i=>i.naturalWidth).length")
  g.goto(U+'#elk');g.evaluate('navigator.serviceWorker.ready.then(()=>1)');g.wait_for_selector('.keep');print('before:',g.inner_text('.keep'))
  assert g.evaluate("DATA.rivers.length")==48
  fail[0]=60;g.click('[data-act=pack]');g.wait_for_selector('[data-act=pack]',timeout=30000);g.wait_for_timeout(200);assert 'only' in box();print('signal drops:',box(),'|',g.inner_text('#toast'));g.locator('.keep').screenshot(path=ROOT+'/test/m1.png')
  fail[0]=None;a=n[0];g.click('[data-act=pack]');g.wait_for_selector('[data-row=map].good',timeout=30000);print('resumed:',box(),'fetched',n[0]-a);assert n[0]-a<200
  k=g.evaluate("JSON.parse(localStorage['ofg.maps']).elk");print(k);assert k['n']==k['of']==g.evaluate("caches.open('ofgmap-elk').then(c=>c.keys()).then(k=>k.length)")
  # an app update must not wipe saved maps
  g.evaluate("caches.open('ofg-old').then(()=>navigator.serviceWorker.getRegistration()).then(r=>r.unregister())");g.reload();g.evaluate('navigator.serviceWorker.ready.then(()=>1)');g.wait_for_timeout(500);print('caches after update:',g.evaluate('caches.keys()'));assert 'ofgmap-elk' in g.evaluate('caches.keys()') and 'ofg-old' not in g.evaluate('caches.keys()')
  c.unroute(re.compile('basemap.nationalmap'));s.shutdown();s.server_close();c.set_offline(True)
  g.goto(U+'#rivers');g.goto(U+'#elk');g.reload();g.wait_for_timeout(900);print('offline squares, plan map:',shown());assert shown()>3
  g.locator('#rmap').scroll_into_view_if_needed();g.screenshot(path=ROOT+'/test/m2.png')
  for _ in range(5):g.click('#rmap .leaflet-control-zoom-in');g.wait_for_timeout(350)
  g.wait_for_timeout(400);print('offline zoomed in:',shown());assert shown()>0;g.screenshot(path=ROOT+'/test/m3.png')
  g.click('[data-act=ready]');g.wait_for_timeout(200);print('float tab:',box());g.click('[data-act=start]');g.wait_for_timeout(700);print('offline squares, on the water:',shown());assert shown()>3;g.click('[data-act=end]');g.click('[data-act=end]')
  g.wait_for_timeout(200);g.screenshot(path=ROOT+'/test/m4.png',full_page=True);assert g.evaluate('document.documentElement.scrollWidth')<=390
  g.goto(U+'#elk');g.evaluate("caches.open('ofgmap-elk').then(async c=>{for(const k of (await c.keys()).slice(0,50))await c.delete(k)})");g.reload();g.wait_for_timeout(500);print('phone cleared some:',box());assert 'only' in box()
  g.goto(U+'#trips');g.click('[data-act=dropmap]');g.click('[data-act=dropmap]');g.wait_for_timeout(300);print('removed:',g.evaluate('caches.keys()'));assert 'ofgmap-elk' not in g.evaluate('caches.keys()')
  print('errors:',err);assert not err
