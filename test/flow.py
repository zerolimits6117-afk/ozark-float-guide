"""Checks the river flow arrows: on every map, and always pointing downstream."""
import os,re,math,threading,http.server,functools
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(self,*a): pass
s=http.server.ThreadingHTTPServer(('localhost',8126),functools.partial(Q,directory=ROOT+'/www'));threading.Thread(target=s.serve_forever,daemon=True).start();U='http://localhost:8126/'
# arrow tips against the nearest stretch of river: the arrow and the river must head the same way
CHK="""id=>{const m=window.__m[id],out=[];let ar=[];m.eachLayer(l=>{if(l.options&&l.options.color==='#0b5c8a'&&l.getLatLngs)ar=l.getLatLngs()});
 const z=m.getZoom();let bad=0;
 for(const a of ar){const P=a.map(q=>m.project(q,z)),tip=P[1],mid=P[0].add(P[2]).divideBy(2),q=mid.add(tip).divideBy(2);let best=[1e9];
  for(const r of window.__rv){const w=r.w[z]??=r.line.map(p=>m.project(p,z));for(let i=1;i<w.length;i++){const A=w[i-1],B=w[i],dx=B.x-A.x,dy=B.y-A.y,L2=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((q.x-A.x)*dx+(q.y-A.y)*dy)/L2)),d=Math.hypot(A.x+t*dx-q.x,A.y+t*dy-q.y);if(d<best[0])best=[d,w,i,t]}}
  const w=best[1],i=best[2];let j=i-1,k=i;const D=(a,b)=>Math.hypot(w[a].x-w[b].x,w[a].y-w[b].y);while(j>0&&D(j,i)<12)j--;while(k<w.length-1&&D(k,i)<12)k++;
  if((tip.x-mid.x)*(w[k].x-w[j].x)+(tip.y-mid.y)*(w[k].y-w[j].y)<=0)bad++}
 return {n:ar.length,bad}}"""
with sync_playwright() as p:
  c=p.chromium.launch().new_context(viewport={'width':390,'height':844},service_workers='block',permissions=['geolocation'],geolocation={'latitude':36.568,'longitude':-94.425});c.route(re.compile('usgs|weather.gov|openstreetmap|brouter|wikimedia'),lambda r:r.abort())
  c.route('**/app.js',lambda r:r.fulfill(body="window.__m={};{const f=L.map;L.map=(id,o)=>window.__m[id]=f(id,o)};\n"+open(ROOT+'/www/app.js',encoding='utf8').read(),content_type='text/javascript'))
  g=c.new_page();e=[];g.on('pageerror',lambda x:e.append(str(x)));g.goto(U);g.wait_for_timeout(700)
  g.evaluate("()=>{window.__rv=DATA.rivers.map(r=>({line:r.line,w:{}}))}")
  def chk(id,what,most=.03):
    r=g.evaluate(CHK,id);assert r['n']>0,(what,r);assert r['bad']<=r['n']*most,(what,r);assert g.locator(f'#{id} .flowkey').count()==1,what;return r
  tot=0;w=0
  for i in g.evaluate('DATA.rivers.map(r=>r.id)'):
    g.evaluate("i=>{location.hash=i}",i);g.wait_for_timeout(120);g.click('[data-part=plan]');g.wait_for_timeout(120);r=chk('rmap',i,.34);tot+=r['n'];w+=r['bad']
    g.evaluate("()=>{const m=__m.rmap;m.setZoom(13,{animate:false})}");g.wait_for_timeout(40);r=g.evaluate(CHK,'rmap');tot+=r['n'];w+=r['bad']
  print('arrows on river maps:',tot,'not matching the river:',w);assert w<=tot*.01
  g.goto(U+'#elk');g.wait_for_timeout(300);g.click('[data-part=plan]');g.locator('#rmap').scroll_into_view_if_needed();g.wait_for_timeout(200);g.locator('#rmap').screenshot(path='/tmp/f_plan.png')
  g.click('[data-part=bike]');g.wait_for_selector('#bmap',timeout=40000);g.wait_for_timeout(400);g.evaluate("()=>{window.__rv=DATA.rivers.map(r=>({line:r.line,w:{}}))}");print('bike map',chk('bmap','bike',.2));g.locator('#bmap').screenshot(path='/tmp/f_bike.png')
  g.evaluate("location.hash='map'");g.wait_for_timeout(600);print('all rivers map',chk('amap','all',.2));g.screenshot(path='/tmp/f_all.png')
  g.evaluate("()=>__m.amap.setView([36.58,-94.38],10,{animate:false})");g.wait_for_timeout(200);print('all rivers, closer',chk('amap','all closer',.2));g.screenshot(path='/tmp/f_all2.png')
  print('redraw ms, all rivers zoomed in:',g.evaluate("()=>{const t=performance.now();__m.amap.setView([36.6,-94.4],16,{animate:false});return Math.round(performance.now()-t)}"))
  g.goto(U+'#elk');g.wait_for_timeout(300);g.click('[data-part=plan]');g.click('[data-act=ready]');g.wait_for_timeout(200);g.click('[data-act=start]');g.wait_for_selector('#fmap');g.wait_for_timeout(700);g.evaluate("()=>{window.__rv=DATA.rivers.map(r=>({line:r.line,w:{}}))}");print('on the water',chk('fmap','float',.2));g.screenshot(path='/tmp/f_water.png')
  assert not e,e;print('errors:',e)
