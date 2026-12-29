import os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import json,re,threading,http.server,functools,datetime,urllib.parse
from playwright.sync_api import sync_playwright
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT+'/www');H.log_message=lambda *a:None
s=http.server.ThreadingHTTPServer(('localhost',8099),H);threading.Thread(target=s.serve_forever,daemon=True).start()
U='http://localhost:8099/'
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
def usgs(r):
  q=urllib.parse.unquote_plus(r.request.url);ids=re.findall(r"USGS-(\d+)'",q);assert len(ids)==54,q
  fs=[{"properties":{"monitoring_location_id":"USGS-"+i,"parameter_code":c,"time":now,"value":v}} for n,i in enumerate(ids) for c,v in (("00060",str(90*(n%7+1)+ (9000 if n==3 else 0))),("00065","3.2"))]
  r.fulfill(json={"features":fs},headers={"access-control-allow-origin":"*"})
def wx(r):
  h={"access-control-allow-origin":"*"}
  if '/points/' in r.request.url: r.fulfill(json={"properties":{"forecast":"https://api.weather.gov/f"}},headers=h)
  else: r.fulfill(json={"properties":{"periods":[{"name":"Tonight","temperature":40,"shortForecast":"Thunderstorms","windSpeed":"5 mph","probabilityOfPrecipitation":{"value":60}}]*8}},headers=h)
import math
def bike(r):
  q=urllib.parse.unquote(r.request.url);A,B=[[float(z) for z in y.split(',')] for y in re.search(r'lonlats=([^&]+)',q).group(1).split('|')];k={'trekking':1,'safety':2,'car-vario':.3}[re.search('profile=([\\w-]+)',q).group(1)]
  if 'alternativeidx=1' in q: return r.abort()
  C=[[A[0]+(B[0]-A[0])*i/80+.01*k*math.sin(i/8),A[1]+(B[1]-A[1])*i/80+.006*k*math.sin(i/11),250+60/k*math.sin(i/9)+i/4] for i in range(81)]
  hdr=['Longitude','Latitude','Elevation','Distance','CostPerKm','ElevCost','TurnCost','NodeCost','InitialCost','WayTags','NodeTags','Time','Energy']
  ms=[hdr]+[['0','0','250','400','0','0','0','0','0',w,'','0','0'] for w in ['highway=primary','reversedirection=yes highway=unclassified surface=gravel','highway=tertiary surface=asphalt','highway=unclassified']*6]
  r.fulfill(json={'features':[{'geometry':{'coordinates':C},'properties':{'messages':ms}}]},headers={'access-control-allow-origin':'*'})
with sync_playwright() as p:
  b=p.chromium.launch()
  pg=b.new_page(viewport={'width':512,'height':512})
  svg=open(ROOT+'/test/icon.svg').read()
  for n in(180,192,512):
    pg.set_viewport_size({'width':n,'height':n});pg.set_content(f'<body style="margin:0">{svg}');pg.screenshot(path=ROOT+f'/www/icons/icon-{n}.png')
  c=b.new_context(viewport={'width':390,'height':800},device_scale_factor=1,permissions=['geolocation'],geolocation={'latitude':36.568,'longitude':-94.425,'accuracy':8})
  c.route(re.compile('api.waterdata'),usgs);c.route(re.compile('api.weather'),wx);c.route(re.compile('brouter.de'),bike);c.route(re.compile('tile.openstreetmap'),lambda r:r.abort())
  c.route(re.compile('thumb.wikimedia'),lambda r:r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="500" height="200"><ellipse cx="250" cy="100" rx="230" ry="80" fill="#7a8f4a"/></svg>',headers={'access-control-allow-origin':'*','content-type':'image/svg+xml'}))
  g=c.new_page();err=[];g.on('pageerror',lambda e:err.append(str(e)));g.on('console',lambda m:m.type=='error' and 'ERR_FAILED' not in m.text and err.append(m.text))
  S=lambda n:g.screenshot(path=ROOT+f'/test/{n}.png')
  def wide(n):
    w=g.evaluate('document.documentElement.scrollWidth');
    if w>390:err.append(f'{n} wide {w}')
  g.goto(U);g.wait_for_timeout(700);S('1home');wide('home')
  # distances follow the phone, wherever it is
  first=lambda:g.inner_text('.rv h3')+' / '+g.inner_text('.rv .small')
  assert 'straight line' not in g.inner_text('#view') and 'Eagle Rock' not in g.content()
  for city,la,lo in(('St. Louis',38.63,-90.2),('Tulsa',36.15,-95.99),('Denver',39.74,-104.99)):
    c.set_geolocation({'latitude':la,'longitude':lo,'accuracy':50});g.click('[data-act=locate]');g.wait_for_timeout(300);g.click('[data-filter=near]');g.wait_for_timeout(100);print(city,'nearest:',first())
    if city=='St. Louis':S('1near');wide('near')
    g.click('[data-filter=home]');g.wait_for_timeout(100);print('  within 100:',g.locator('.rv').count());g.click('[data-filter=all]')
  g.goto(U+'#elk');g.wait_for_timeout(200);print(g.inner_text('#away'));S('1away')
  c.set_geolocation({'latitude':36.568,'longitude':-94.425,'accuracy':8})
  # comes back later from somewhere else: updates with no tap
  g.evaluate("localStorage.setItem('ofg.near',JSON.stringify({ll:[39.74,-104.99],t:Date.now()-864e5}))");g.goto(U);g.reload();g.wait_for_timeout(500);print(g.inner_text('#near'),json.loads(g.evaluate("localStorage.getItem('ofg.near')"))['ll'])
  # says no to location
  n=b.new_context(viewport={'width':390,'height':800});n.route(re.compile('waterdata|weather'),lambda r:r.abort());q=n.new_page();q.on('pageerror',lambda e:err.append(str(e)));q.goto(U);q.click('[data-filter=near]');q.wait_for_timeout(400);print('denied:',q.inner_text('#toast'),'|',q.locator('.rv').count(),'rivers |',q.inner_text('#near'));n.close()
  bad=g.evaluate('''()=>DATA.rivers.map(r=>r.id+": "+r.anchors.length+"/"+r.pts.length+" "+(r.cum.at(-1)).toFixed(0)+"mi line vs "+(r.pts.at(-1).mi-r.pts[0].mi).toFixed(0)+" dropped "+r.pts.filter(p=>!r.anchors.some(a=>a.i===p.i)).map(p=>p.mi))''');print('\n'.join(bad))
  for r in g.evaluate('DATA.rivers.map(r=>r.id)'):
    g.goto(U+'#'+r);g.wait_for_selector('#part')
    for t in('plan','bike','points','camp','out','weather','weeks','fish','story'):
      g.click(f'[data-part={t}]');g.wait_for_timeout(250 if t=='bike' else 60);wide(r+t)
      if r=='elk':S('2'+t);
  # fish pictures: every river with a species list shows some, and they stay on the phone
  for r in g.evaluate('DATA.rivers.map(r=>[r.id,r.fish.species])'):
    g.goto(U+'#'+r[0]);g.click('[data-part=fish]');f=g.locator('.fish b').all_inner_texts();print('fish',r[0]+':',', '.join(f));assert bool(f)==('No species' not in r[1]),r
  g.wait_for_function("caches.open('fishpics-1').then(c=>c.keys()).then(k=>k.length===14)",timeout=20000)
  # every river has a camping answer, and every campground listed is a real stop on that river
  assert g.evaluate("DATA.rivers.every(r=>DATA.camp[r.id]&&(DATA.camp[r.id].s||[]).every(m=>r.pts.some(p=>p.mi===m&&!/hazard|landmark/.test(p.type))))&&Object.keys(DATA.camp).length===DATA.rivers.length")
  g.goto(U);assert g.locator('.camp').count()==48;g.click('[data-filter=camp]');g.wait_for_timeout(100);n=g.locator('.rv').count();print('camping rivers:',n);assert n==g.evaluate("Object.values(DATA.camp).filter(x=>x.k!=='none').length") and 'Gravel bar camping allowed' in g.inner_text('.rv .camp');wide('camp');S('c1');g.click('[data-filter=all]')
  for r in('current','elk'):g.goto(U+'#'+r);g.click('[data-part=camp]');g.evaluate("document.querySelector('.jump').scrollIntoView()");g.wait_for_timeout(100);g.screenshot(path=ROOT+f'/test/c_{r}.png',full_page=True)
  # history: every story belongs to a real river, says how sure we are and names a source; the rest say there is none yet
  assert g.evaluate("Object.entries(DATA.story).every(([k,x])=>DATA.rivers.some(r=>r.id===k)&&'rnl'.includes(x.k)&&x.t&&x.s&&x.v&&x.src.length&&x.src.every(s=>/^https:/.test(s[1])))")
  for r in('elk','meramec','bull'):g.goto(U+'#'+r);g.click('[data-part=story]');g.evaluate("document.querySelector('.jump').scrollIntoView()");g.wait_for_timeout(100);S('h_'+r);print('history',r+':',g.inner_text('#part h2 >> nth=0'))
  # every river lists outfitters or is marked solo
  assert g.evaluate("DATA.rivers.every(r=>DATA.out[r.id])&&Object.keys(DATA.out).length===DATA.rivers.length")
  g.goto(U);g.click('[data-filter=solo]');g.wait_for_timeout(100);n=g.locator('.rv').count();print('solo rivers:',n);assert n==g.locator('.solo').count()==g.evaluate("Object.values(DATA.out).filter(x=>!x.o.length).length");wide('solo');S('o1');g.click('[data-filter=all]')
  for r in('flatcreek','kings'):g.goto(U+'#'+r);g.click('[data-part=out]');g.evaluate("document.querySelector('.jump').scrollIntoView()");g.wait_for_timeout(100);S('o_'+r)
  g.goto(U+'#elk');g.wait_for_timeout(200);S('bk0');g.click('[data-act=bike]');g.wait_for_selector('.opts',timeout=30000);g.wait_for_timeout(300);S('bk1');print(g.inner_text('.opts'));g.evaluate('scrollBy(0,560)');g.click('[data-act=ride]');g.wait_for_timeout(300);print('ride:',g.inner_text('#rideinfo'));S('bk2')
  g.click('[data-part=plan]');g.click('[data-act=save]');g.evaluate('scrollTo(0,620)');g.wait_for_timeout(200);S('3plan2')
  g.click('[data-act=ready]');g.wait_for_timeout(200);S('4ready');g.click('[data-act=start]');g.wait_for_timeout(800);S('5float')
  c.set_geolocation({'latitude':36.5846,'longitude':-94.4518,'accuracy':8});g.wait_for_timeout(700);S('6haz');print(g.inner_text('#next'),'|',g.inner_text('#hud'))
  g.reload();g.wait_for_timeout(600);print('resumed:',g.inner_text('#hud')[:60])
  g.click('[data-act=end]');g.click('[data-act=end]');g.wait_for_timeout(300);S('7trips');wide('trips')
  g.click('#tabs a[href="#map"]');g.wait_for_timeout(500);S('8map');g.click('.leaflet-control-zoom-in');g.wait_for_timeout(400);g.click('#tabs a[href="#safety"]');g.wait_for_timeout(200);S('9safety');wide('safety')
  g.evaluate('navigator.serviceWorker.ready.then(()=>1)');g.wait_for_timeout(500);s.shutdown();s.server_close();c.set_offline(True);g.goto(U);g.wait_for_timeout(600);print('offline opens:',g.inner_text('h1'),'|',g.inner_text('#fresh'))
  c.unroute(re.compile('thumb.wikimedia'));g.goto(U+'#elk');g.click('[data-part=fish]');g.wait_for_timeout(500);n=g.evaluate("[...document.querySelectorAll('.fish img')].filter(m=>m.naturalWidth).length");print('fish pictures offline:',n);assert n==6;S('f1')
  print('errors:',err)
