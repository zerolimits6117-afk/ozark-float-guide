# One tap saves map, water, forecast and bike route; it all opens offline. Also checks sunset times and the dark warning.
import os,re,threading,http.server,functools,datetime,urllib.parse
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(ROOT+'/test/t.py').read();import json;exec(src[src.index('now=datetime'):src.index('with sync_playwright')])
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT+'/www');H.log_message=lambda *a:None
s=http.server.ThreadingHTTPServer(('localhost',8096),H);threading.Thread(target=s.serve_forever,daemon=True).start();U='http://localhost:8096/'
seen=[0]
def flaky(r): # every third answer is a weather.gov error
  seen[0]+=1
  r.fulfill(status=500,body='{}',headers={'access-control-allow-origin':'*'}) if seen[0]%3==1 else wx(r)
with sync_playwright() as p:
  B=p.chromium.launch()
  def ctx():
   c=B.new_context(viewport={'width':390,'height':800},timezone_id='America/Chicago',permissions=['geolocation'],geolocation={'latitude':36.568,'longitude':-94.425,'accuracy':8})
   c.route(re.compile('openstreetmap'),lambda r:r.abort());c.route(re.compile('api.waterdata'),usgs);c.route(re.compile('api.weather'),flaky);c.route(re.compile('brouter.de'),bike)
   c.route(re.compile('basemap.nationalmap'),lambda r:r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cfe3c0"/></svg>',headers={'access-control-allow-origin':'*','content-type':'image/svg+xml'}))
   return c
  err=[]
  def at(h,iso):
    k=ctx();g=k.new_page();g.on('pageerror',lambda e:err.append(str(e)));g.clock.set_fixed_time(datetime.datetime.fromisoformat(iso));g.goto(U+h);g.wait_for_timeout(500);x=g.inner_text('#part .note, #part .warn');k.close();return x
  for iso in('2026-12-27T10:00:00-06:00','2026-06-21T10:00:00-05:00'):print(iso[:10],at('#elk',iso))
  c=ctx();g=c.new_page();g.on('pageerror',lambda e:err.append(str(e)));g.goto(U+'#elk');g.wait_for_selector('.keep');g.evaluate('navigator.serviceWorker.ready.then(()=>1)');print(g.inner_text('.keep'))
  g.click('[data-act=pack]');g.wait_for_function("document.querySelector('.keep>b').textContent==='Ready for the river'",timeout=60000);print('---\n'+g.inner_text('.keep'),'|',g.inner_text('#toast'));g.locator('.keep').scroll_into_view_if_needed();g.screenshot(path=ROOT+'/test/r1.png')
  # never says ready when the river is too high
  h=g.evaluate("DATA.rivers.find(r=>r.gauges[0][0]===Object.keys(DATA.gauges).filter(i=>/^\\d+$/.test(i))[3])?.id");g.goto(U+'#'+h);g.wait_for_selector('.keep');print('high water,',h+':',g.inner_text('.keep>b'));assert 'too high' in g.inner_text('.keep>b')
  g.click('[data-act=pack]');g.wait_for_selector('[data-act=pack]',timeout=60000);assert 'too high' in g.inner_text('#toast');g.goto(U+'#elk');g.wait_for_timeout(300)
  s.shutdown();s.server_close();c.set_offline(True);g.reload();g.wait_for_timeout(700);assert g.inner_text('.keep>b')=='Ready for the river';g.click('[data-part=weather]');g.wait_for_timeout(300);assert 'Thunderstorms' in g.inner_text('#part');g.click('[data-part=bike]');g.wait_for_timeout(300);assert g.locator('.opts').count();print('offline: forecast and bike route open')
  g.click('[data-part=plan]');g.click('[data-act=pack]');g.wait_for_timeout(3000);g.wait_for_selector('[data-act=pack]',timeout=60000);print('update with no signal:',g.inner_text('#toast'),'|',g.inner_text('.keep>b'))
  g.click('[data-act=ready]');g.wait_for_timeout(300);g.screenshot(path=ROOT+'/test/r2.png');g.click('[data-act=start]');g.wait_for_timeout(500)
  c.set_geolocation({'latitude':36.5681,'longitude':-94.4251,'accuracy':8});g.wait_for_timeout(700);print(g.inner_text('#hud'))
  print('errors:',err);assert not err
