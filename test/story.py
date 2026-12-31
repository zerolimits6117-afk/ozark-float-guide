"""Checks the History tab: every river's page opens, stories are complete and labeled, extra stories show."""
import os,threading,http.server,functools
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(self,*a): pass
s=http.server.ThreadingHTTPServer(('localhost',8124),functools.partial(Q,directory=ROOT+'/www'));threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
  b=p.chromium.launch();c=b.new_context(viewport={'width':390,'height':844},service_workers='block');pg=c.new_page();e=[];pg.on('pageerror',lambda x:e.append(str(x)))
  pg.goto('http://localhost:8124/');pg.wait_for_timeout(1000)
  bad=pg.evaluate("""()=>{const o=[],ids=DATA.rivers.map(r=>r.id);for(const[id,x]of Object.entries(DATA.story)){if(!ids.includes(id))o.push(id+': no such river');for(const y of[x,...(x.more||[])])if(!'rnl'.includes(y.k)||!y.t||!y.s||!y.src?.length||y.src.some(q=>!/^https?:/.test(q[1])))o.push(id+': '+y.t)}return o}""")
  assert not bad,bad
  pg.evaluate("()=>{(DATA.story.james.more??=[]).push({k:'l',t:'TEST EXTRA',s:'x',src:[['a','https://a.b']],d:'May 2027'})}")
  ids=pg.evaluate("()=>DATA.rivers.map(r=>r.id)");blank=[]
  for i in ids:
    pg.evaluate("i=>{location.hash=i}",i);pg.wait_for_timeout(100);pg.get_by_text('History',exact=True).first.click();pg.wait_for_timeout(40)
    t=pg.inner_text('#part')
    if 'No confirmed story' in t: blank.append(i)
    else: assert 'Sources:' in t,i
    if i=='james': assert 'TEST EXTRA' in t and 'Checked May 2027' in t
    if i=='littleniangua': pg.screenshot(path='/tmp/story.png',full_page=True)
  assert not e,e
  print('rivers',len(ids),'without a story',blank,'stories',pg.evaluate("()=>Object.values(DATA.story).reduce((n,x)=>n+1+(x.more||[]).length,0)")-1)
