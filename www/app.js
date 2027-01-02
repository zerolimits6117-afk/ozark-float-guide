"use strict";
{
const V = document.getElementById("view");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => n >= 100 ? Math.round(n).toLocaleString() : (+n).toFixed(n < 10 ? 1 : 0);
const store = {get(k, d) { try { return JSON.parse(localStorage.getItem("ofg." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("ofg." + k, JSON.stringify(v)); return true; } catch { return false; } }};
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const dur = h => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const clock = d => new Date(d).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
let toastT; const toast = s => { const t = document.getElementById("toast"); t.textContent = s; t.className = "on"; clearTimeout(toastT); toastT = setTimeout(() => t.className = "", 3500); };

try { for (const k of Object.keys(localStorage)) if (k.startsWith("ofg.bike.")) localStorage.removeItem(k); } catch {} // early routes, replaced

/* ---------- geometry ---------- */
const decode = s => { let i = 0, la = 0, lo = 0; const o = []; while (i < s.length) { for (let k = 0; k < 2; k++) { let sh = 0, r = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += d; else la += d; } o.push([la / 1e5, lo / 1e5]); } return o; };
const hav = (a, b) => { const r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 7917.6 * Math.asin(Math.sqrt(x)); };
// closest spot on a line: {d: miles off the line, at: miles along it, i: segment}
function snap(R, ll) {
  const kx = 69.17 * Math.cos(ll[0] * Math.PI / 180), ky = 69.0; let best = {d: 1e9, at: 0, i: 0};
  for (let i = 0; i < R.line.length - 1; i++) {
    const ax = (R.line[i][1] - ll[1]) * kx, ay = (R.line[i][0] - ll[0]) * ky, bx = (R.line[i + 1][1] - ll[1]) * kx, by = (R.line[i + 1][0] - ll[0]) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) best = {d, at: R.cum[i] + t * (R.cum[i + 1] - R.cum[i]), i};
  }
  return best;
}
const R = {};
for (const r of DATA.rivers) {
  r.line = decode(r.l);
  r.pts = r.pts.map((p, i) => ({mi: p[0], name: p[1], type: p[2], note: p[3], ll: r.p[i], i}));
  const cum = () => { r.cum = [0]; for (let i = 1; i < r.line.length; i++) r.cum.push(r.cum[i - 1] + hav(r.line[i - 1], r.line[i])); };
  cum();
  if (snap(r, r.pts[0].ll).at > snap(r, r.pts.at(-1).ll).at) { r.line.reverse(); cum(); }
  // anchors tie distance along the drawn line to published river miles; keep the longest run that agrees on order
  const an = r.pts.map(p => ({at: snap(r, p.ll).at, mi: p.mi, i: p.i})), n = an.length, len = Array(n).fill(1), prev = Array(n).fill(-1);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (an[j].at < an[i].at - .01 && an[j].mi < an[i].mi && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
  let k = len.indexOf(Math.max(...len)); r.anchors = []; while (k >= 0) { r.anchors.unshift(an[k]); k = prev[k]; }
  R[r.id] = r;
}
function mileAt(r, at) { const a = r.anchors; let i = 0; while (i < a.length - 2 && at > a[i + 1].at) i++; const p = a[i], q = a[i + 1]; return p.mi + (at - p.at) / (q.at - p.at) * (q.mi - p.mi); }
function locate(r, ll) { const s = snap(r, ll); return {off: s.d, mi: mileAt(r, s.at)}; }

/* ---------- water levels ---------- */
let LV = store.get("levels", null), netState = "idle";
if (!LV) LV = {got: null, g: DATA.snap};
const reading = gid => LV.g[gid] || DATA.snap[gid] || null;
const ageH = v => v && v.time ? (Date.now() - new Date(v.time)) / 36e5 : 1e9;
const ago = h => h < 1 ? Math.max(1, Math.round(h * 60)) + " min ago" : h < 36 ? Math.round(h) + " hr ago" : Math.round(h / 24) + " days ago";
const gaugeFor = (r, mi) => (r.gauges.find(g => mi >= g[1] && mi < g[2]) || r.gauges[0])[0];
const STALE = 12;
function rating(gid) {
  const g = DATA.gauges[gid], v = reading(gid);
  if (g.dam) return {cls: "na", text: "Dam controlled, check releases"};
  if (g.none) return {cls: "na", text: g.id === "nogauge-missouri" ? "Big river, experts only" : "No gauge, ask locally"};
  if (!v || v.cfs == null) return {cls: "na", text: "No reading"};
  if (ageH(v) > STALE) return {cls: "na", text: "Old reading, check first"};
  if (g.floodFt && v.ft != null && v.ft >= g.floodFt) return {cls: "high", text: "Flood stage, stay off"};
  if (v.cfs > g.hi) return {cls: "high", text: "Too high, stay off"};
  if (v.cfs < g.lo) return {cls: "low", text: "Low, expect dragging"};
  return {cls: "good", text: g.est ? "Probably floatable" : "Floatable level"};
}
const FIELD = {"00060": "cfs", "00065": "ft", "00010": "tc"};
function put(o, id, code, val, time) {
  const k = FIELD[code], n = parseFloat(val); if (!k || !isFinite(n) || n < -900 || !time) return;
  const e = o[id] ??= {_t: {}}; if (e._t[k] && new Date(e._t[k]) >= new Date(time)) return;
  e[k] = n; e._t[k] = time; if (k === "cfs" || !e._t.cfs) e.time = time;
}
async function getJSON(u, ms = 15000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, {signal: c.signal, cache: "no-store"}); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
// Current USGS Water Data API
async function fromNew(ids) {
  const list = a => a.map(x => `'${x}'`).join(",");
  const q = new URLSearchParams({f: "json", limit: "500", skipGeometry: "true", properties: "monitoring_location_id,parameter_code,time,value", "filter-lang": "cql-text", filter: `monitoring_location_id IN (${list(ids.map(i => "USGS-" + i))}) AND parameter_code IN (${list(Object.keys(FIELD))})`});
  const j = await getJSON("https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items?" + q), o = {};
  for (const {properties: p} of j.features) put(o, p.monitoring_location_id.replace("USGS-", ""), p.parameter_code, p.value, p.time);
  return o;
}
// Older USGS service, shut off for good on Feb 22, 2027. Backup only.
async function fromOld(ids) {
  const j = await getJSON(`https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${ids.join(",")}&parameterCd=${Object.keys(FIELD).join(",")}`), o = {};
  for (const s of j.value.timeSeries) for (const v of s.values) { const l = v.value.at(-1); if (l) put(o, s.sourceInfo.siteCode[0].value, s.variable.variableCode[0].value, l.value, l.dateTime); }
  return o;
}
async function loadLevels(say) {
  if (netState === "busy") return; netState = "busy"; paintFresh();
  const ids = Object.keys(DATA.gauges).filter(i => /^\d+$/.test(i)); let o = null;
  for (const f of [fromNew, fromOld]) { try { const x = await f(ids); if (Object.values(x).some(v => v.cfs != null)) { o = x; break; } } catch (e) { console.warn("levels:", f.name, String(e)); } }
  if (o) { for (const k in o) delete o[k]._t; LV = {got: Date.now(), g: {...LV.g, ...o}}; store.set("levels", LV); netState = "ok"; if (say) toast("Water levels updated"); if (!/^(float|trips|safety|map)$/.test(route)) render(true); }
  else { netState = "fail"; if (say) toast(navigator.onLine ? "USGS didn't answer. Showing the last saved levels." : "You're offline. Showing the last saved levels."); }
  paintFresh();
}
function freshText() {
  if (netState === "busy") return "Checking USGS gauges…";
  const h = Math.min(...Object.keys(DATA.gauges).map(g => ageH(reading(g))));
  return (netState === "fail" ? "No connection to USGS. " : "") + `Newest reading ${ago(h)}`;
}
const PREVIEW = self !== top;
const fresh = () => PREVIEW ? `<div class="fresh"><span>Preview. Live levels, GPS and street maps turn on when the app is installed on your phone.</span></div>` : `<div class="fresh"><span id="fresh">${freshText()}</span><button data-act="refresh">Refresh</button></div>`;
function paintFresh() { const e = document.getElementById("fresh"); if (e) e.textContent = freshText(); }

/* ---------- history ---------- */
const now = new Date(), W = Math.min(51, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12) - new Date(now.getFullYear(), 0, 1)) / 6048e5));
const odds = (gid, w) => { const c = DATA.hist[gid]?.p[w]; return !c || c === "-" ? null : c === "a" ? 100 : +c * 10; };
const monthOdds = (gid, m) => { const a = []; for (let w = 0; w < 52; w++) if (new Date(now.getFullYear(), 0, 4 + w * 7).getMonth() === m && odds(gid, w) != null) a.push(odds(gid, w)); return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null; };

/* ---------- offline maps ---------- */
// Saved maps are USGS topo squares (public domain, no use limits). OpenStreetMap's own servers don't allow saving, so never point this at them.
const topo = (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/${z}/${y}/${x}`;
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const NEARBY = {8: 3, 9: 3, 10: 3, 11: 3, 12: 3, 13: 2.5, 14: 1.5, 15: .4}; // zoom level: miles saved on each side of the river
const TILE_KB = 26, CAN_SAVE = !PREVIEW && "caches" in self;
const mapStore = id => "ofgmap-" + id; // sw.js clears old "ofg-" caches on every release, so these must not start that way
let mapsKept = CAN_SAVE ? store.get("maps", {}) : {}, job = null; // mapsKept[id] = {n: squares saved, of: squares needed, kb, at}
const mapDone = id => { const k = mapsKept[id]; return !!k && k.n >= k.of; };
function tilesFor(r) {
  const out = new Set(), pts = [...r.pts.map(p => p.ll)];
  r.line.forEach((a, i) => { const b = r.line[i + 1]; pts.push(a); if (!b) return; const n = Math.ceil(hav(a, b) / .15); for (let j = 1; j < n; j++) pts.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); });
  for (const z in NEARBY) { const n = 2 ** z;
    for (const [la, lo] of pts) { const s = Math.sin(la * Math.PI / 180), x = (lo + 180) / 360 * n, y = (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n, q = NEARBY[z] * n / (24902 * Math.cos(la * Math.PI / 180));
      for (let X = Math.floor(x - q); X <= x + q; X++) for (let Y = Math.floor(y - q); Y <= y + q; Y++) out.add(`${z}/${X}/${Y}`); } }
  return [...out].map(t => topo(...t.split("/"))); // widest view first, so a half-finished save is still useful
}
const mb = kb => kb < 1024 ? "1 MB" : Math.round(kb / 1024) + " MB";
const setKept = (id, v) => { if (v) mapsKept[id] = v; else delete mapsKept[id]; store.set("maps", mapsKept); };
const sizes = {}; const sizeOf = r => sizes[r.id] ??= tilesFor(r).length;
// Everything a float needs with no signal, in one box with one button.
let packing = null;
const planNow = r => { if (route === "float" && ready?.r === r.id) return {a: r.pts[ready.a], b: r.pts[ready.b]}; return planOf(r); };
function packRows(r) {
  const {a, b} = planNow(r), k = mapsKept[r.id], gid = gaugeFor(r, a.mi), g = DATA.gauges[gid], v = reading(gid), w = store.get("wx." + r.id, null), wh = w ? (Date.now() - w.at) / 36e5 : 1e9, bk = bikeFor(r, a, b);
  return [
    ["map", mapDone(r.id) ? "good" : "low", mapDone(r.id) ? `Map saved, ${mb(k.kb)}` : k?.n ? `Map only ${Math.min(99, Math.floor(k.n / k.of * 100))}% saved` : `Map not saved, about ${mb(sizeOf(r) * TILE_KB)}`],
    ["water", g.dam || g.none ? "na" : ageH(v) < 3 ? "good" : "low", g.dam ? "Dam controlled, so check the release schedule yourself" : g.none ? "No gauge here, so ask locally about the water" : v ? `Water level read ${ago(ageH(v))}` : "No water level yet"],
    ["weather", wh < 6 ? "good" : "low", w ? `Forecast saved ${ago(wh)}` : "Forecast not saved"],
    ["bike", bk?.x ? "good" : "low", bk?.x ? "Bike route and hills saved" : bk ? "Bike route saved, without hills" : "Bike route not saved"]
  ];
}
function mapBoxHTML(r) {
  const rows = packRows(r), all = rows.every(x => x[1] !== "low"), wet = rating(gaugeFor(r, planNow(r).a.mi)).cls === "high", saving = job?.id === r.id, p = saving ? Math.min(99, Math.floor(job.n / job.of * 100)) : 0, busy = saving || packing === r.id;
  const list = rows.map(([k, c, t]) => `<div class="st ${c}" data-row="${k}">${k === "map" && saving ? `Saving the map: ${p}%` : t}</div>`).join("");
  return `<b>${busy ? "Getting you ready…" : wet ? "River is too high. Don't launch." : all ? "Ready for the river" : "Ready for the river?"}</b>${list}${saving ? `<div class="prog"><i style="width:${p}%"></i></div>` : ""}<p class="small mute">${busy ? "Keep the app open until it finishes." : all ? "All of this opens with no signal. Update it the morning you go." : "One tap saves all of this to your phone for when there's no signal. Wi-Fi is best."}</p>${saving ? `<button class="btn alt" data-act="stopmap">Stop saving the map</button>` : busy ? "" : `<button class="btn${all ? " alt" : ""}" data-act="pack" data-r="${r.id}">${all ? "Update it" : "Get me ready"}</button>`}`;
}
async function pack(r) {
  if (packing || job) return toast(`Still working on ${R[packing || job.id].name}.`);
  const {a, b} = planNow(r); packing = r.id; paintKeep(); let bad = [];
  const step = (name, p) => p.catch(e => { bad.push(name); console.warn("ready:", name, String(e)); }).then(paintKeep);
  await Promise.all([
    step("water level", loadLevels().then(async () => { for (let i = 0; netState === "busy" && i < 80; i++) await nap(500); if (netState === "fail") throw Error("no answer"); })),
    step("forecast", getWx(r, a.ll)),
    bikeFor(r, a, b)?.x ? null : step("bike route", hillsFor(r, a, b)),
    mapDone(r.id) ? null : saveMap(r).then(ok => { if (!ok) bad.push("map"); })
  ]);
  packing = null;
  if (!/^(float|map)$/.test(route) && !V.contains(document.activeElement?.closest("select,input"))) render(true); else paintKeep();
  const high = rating(gaugeFor(r, a.mi)).cls === "high";
  toast(high ? "Saved, but the river is too high. Stay off it." : bad.length ? `Didn't get: ${bad.join(", ")}. Try again with a better signal.` : "You're ready for the river");
}
const mapBox = r => CAN_SAVE ? `<div class="keep" data-keep="${r.id}">${mapBoxHTML(r)}</div>` : PREVIEW ? `<p class="small mute">On your phone, one tap here saves the map, water level, forecast and bike route for when there's no signal.</p>` : "";
const paintKeep = () => document.querySelectorAll("[data-keep]").forEach(e => { e.innerHTML = mapBoxHTML(R[e.dataset.keep]); });
async function getTile(u, stop) {
  for (let k = 0; ; k++) { const c = new AbortController(), t = setTimeout(() => c.abort(), 20000), end = () => c.abort(); stop.addEventListener("abort", end);
    try { const r = await fetch(u, {signal: c.signal}); if (r.status === 404) return null; if (!r.ok) throw Error(r.status); const b = await r.blob(); if (!/^image\//.test(b.type)) throw Error("not a map square"); return b; }
    catch (e) { if (k >= 2 || stop.aborted) throw e; await nap(1000 * (k + 1)); } finally { clearTimeout(t); stop.removeEventListener("abort", end); } }
}
async function saveMap(r) {
  const ac = new AbortController(), me = job = {id: r.id, n: 0, of: sizeOf(r), ac}; let kb = 0, why = null, awakeLock = null, last = 0; paintKeep();
  try {
    navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear it when space runs short
    try { awakeLock = await navigator.wakeLock?.request("screen"); } catch {}
    const all = tilesFor(r), c = await caches.open(mapStore(r.id)), have = new Set((await c.keys()).map(q => q.url)), todo = all.filter(u => !have.has(u));
    kb = mapsKept[r.id]?.kb || have.size * TILE_KB; me.of = all.length; me.n = all.length - todo.length;
    const one = async () => { while (todo.length && !why && !ac.signal.aborted) { const u = todo.shift();
      try { const b = await getTile(u, ac.signal); if (b) { await c.put(u, new Response(b, {headers: {"Content-Type": b.type}})); kb += b.size / 1024; me.n++; } else me.of--; }
      catch (e) { if (!ac.signal.aborted) { why ??= e; ac.abort(); } return; }
      if (Date.now() - last > 250) { last = Date.now(); paintKeep(); } } };
    await Promise.all(Array.from({length: 6}, one));
  } catch (e) { why ??= e; }
  awakeLock?.release?.().catch(() => {}); if (trip) awake();
  setKept(r.id, me.n ? {n: me.n, of: me.of, kb: Math.round(kb), at: Date.now()} : null); job = null;
  if (why) console.warn("map:", String(why));
  if (why?.name === "QuotaExceededError") setTimeout(() => toast("This phone is out of space. Remove a saved map in My trips, then try again."), 3600);
  paintKeep(); return mapDone(r.id);
}
async function dropMap(id) { if (job?.id === id) return toast("This map is still saving. Stop it first."); await caches.delete(mapStore(id)); setKept(id, null); toast("Map removed"); render(true); }
// Phones can clear saved files. Count them on open, so the app never says a map is there when it isn't.
async function checkMaps() {
  let lost = false; for (const id of Object.keys(mapsKept)) { if (!R[id]) { await caches.delete(mapStore(id)); setKept(id, null); continue; }
    try { const n = await caches.has(mapStore(id)) ? (await (await caches.open(mapStore(id))).keys()).length : 0; if (job?.id === id) continue; if (n < mapsKept[id].n) { lost = true; setKept(id, n ? {...mapsKept[id], n} : null); } } catch {} }
  if (lost) paintKeep();
}
// Draws saved squares underneath the live map. Where a close-up wasn't saved, it enlarges the nearest wider one.
const SavedTiles = L.GridLayer.extend({createTile(c, done) {
  const box = document.createElement("div"); box.style.overflow = "hidden";
  (async () => { for (let k = 0; k <= 5 && c.z - k >= 8; k++) { const f = 2 ** k, hit = await caches.match(topo(c.z - k, Math.floor(c.x / f), Math.floor(c.y / f))); if (!hit) continue;
    const u = URL.createObjectURL(await hit.blob()), i = new Image(), w = this.getTileSize().x * f; i.alt = ""; i.onload = i.onerror = () => { URL.revokeObjectURL(u); done(null, box); };
    i.style.cssText = `position:absolute;max-width:none;width:${w}px;height:${w}px;left:${-(c.x % f) * w / f}px;top:${-(c.y % f) * w / f}px`; i.src = u; box.append(i); return; } done(null, box); })().catch(() => done(null, box));
  return box; }});

/* ---------- maps ---------- */
let maps = [];
const COL = {public: "#1f7f53", private: "#a8854a", road: "#a8854a", hazard: "#c8412b", landmark: "#2b8cbe"};
function mkMap(id) {
  const m = L.map(id, {zoomControl: false}); L.control.zoom({position: "topright"}).addTo(m); m.attributionControl.setPrefix(false);
  const kept = Object.values(mapsKept).some(x => x.n); if (kept) new SavedTiles({minNativeZoom: 8, maxNativeZoom: 15, maxZoom: 18, zIndex: 1, attribution: "Saved maps: USGS"}).addTo(m);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 18, zIndex: 2, errorTileUrl: BLANK, attribution: "© OpenStreetMap contributors"}).addTo(m);
  maps.push(m); return m;
}
const line = (m, pts, o) => L.polyline(pts, o).addTo(m);
// Arrows that point downstream. Every r.line already runs from the upstream end down, so the arrow follows the line. Spaced in screen pixels and redrawn as the map moves.
const FLOW_GAP = 90, FLOW_KEY = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3l6 5-6 5"/></svg>River flow`;
function flow(m, rivers, spots = []) {
  const o = {interactive: false, smoothFactor: 0, lineJoin: "round", lineCap: "round"}, under = L.polyline([], {...o, color: "#fff", weight: 7}), top = L.polyline([], {...o, color: "#0b5c8a", weight: 3.5});
  const draw = () => {
    const z = m.getZoom(), v = m.getPixelBounds(), sz = m.getSize(), x0 = v.min.x - sz.x / 2, x1 = v.max.x + sz.x / 2, y0 = v.min.y - sz.y / 2, y1 = v.max.y + sz.y / 2, out = [], put = [], keep = spots.map(p => m.project(p, z));
    const near = (q, a, d) => a.some(k => Math.abs(k.x - q.x) < d && Math.abs(k.y - q.y) < d && Math.hypot(k.x - q.x, k.y - q.y) < d);
    for (const r of rivers) {
      const w = r.line.map(p => m.project(p, z)), c = [0]; for (let i = 1; i < w.length; i++) c.push(c[i - 1] + w[i].distanceTo(w[i - 1]));
      const len = c.at(-1); if (len < 26) continue;
      const at = d => { d = Math.max(0, Math.min(len, d)); let lo = 0, hi = c.length - 1; while (hi - lo > 1) { const k = lo + hi >> 1; if (c[k] <= d) lo = k; else hi = k; } const t = (d - c[lo]) / ((c[hi] - c[lo]) || 1); return L.point(w[lo].x + t * (w[hi].x - w[lo].x), w[lo].y + t * (w[hi].y - w[lo].y)); };
      const n = Math.max(1, Math.round(len / FLOW_GAP)), st = len / n;
      for (let i = 1, k = 0; i < w.length; i++) { // only the stretches on screen
        const skip = Math.max(w[i].x, w[i - 1].x) < x0 || Math.min(w[i].x, w[i - 1].x) > x1 || Math.max(w[i].y, w[i - 1].y) < y0 || Math.min(w[i].y, w[i - 1].y) > y1;
        for (; k < n && (k + .5) * st <= c[i]; k++) { if (skip) continue;
          const d = (k + .5) * st, q = at(d); if (q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1 || near(q, keep, 17) || near(q, put, 40)) continue;
          const a = at(d - 9), b = at(d + 9), g = Math.hypot(b.x - a.x, b.y - a.y); if (g < 7) continue; // too tight a bend to point anywhere
          const ux = (b.x - a.x) / g, uy = (b.y - a.y) / g, P = (f, sd) => m.unproject(L.point(q.x + ux * f - uy * sd, q.y + uy * f + ux * sd), z);
          put.push(q); out.push([P(-4, -7), P(5, 0), P(-4, 7)]); } } }
    under.setLatLngs(out); top.setLatLngs(out);
  };
  const key = L.control({position: "bottomleft"}); key.onAdd = () => { const d = L.DomUtil.create("div", "flowkey"); d.innerHTML = FLOW_KEY; return d; }; key.addTo(m);
  m.whenReady(() => { under.addTo(m); top.addTo(m); draw(); m.on("moveend", draw); }); // added only once the map has loaded: earlier, they stall the rivers drawn with them
}
function dots(m, r, a, b) {
  for (const p of r.pts) { const s = p === a || p === b;
    L.circleMarker(p.ll, {radius: s ? 11 : p.type === "landmark" ? 5 : 8, color: "#fff", weight: 2, fillColor: s ? "#f4b942" : COL[p.type], fillOpacity: 1}).addTo(m)
     .bindPopup(`<b>${esc(p.name)}</b><br>Mile ${r.approx ? "about " : ""}${p.mi}${p.type === "hazard" ? " · hazard" : p.type === "private" ? " · private, ask first" : ""}${p.note ? "<br>" + esc(p.note) : ""}`); }
}
function floatLine(r, a, b) { let i = snap(r, a.ll).i, j = snap(r, b.ll).i; if (j < i) [i, j] = [j, i]; return [a.ll, ...r.line.slice(i + 1, j + 1), b.ll]; }

/* ---------- daylight ---------- */
// Sunrise and sunset at a spot, good to a minute or two. Hills and trees make a river dark sooner.
function sun(ll, day = Date.now()) {
  const d2 = new Date(day); d2.setHours(12, 0, 0, 0); const k = Math.PI / 180, lw = -ll[1] * k, ph = ll[0] * k, ds = .0009 + lw / (2 * Math.PI) + Math.round(d2 / 864e5 + 2440587.5 - 2451545 - .0009 - lw / (2 * Math.PI));
  const M = k * (357.5291 + .98560028 * ds), L_ = M + k * (1.9148 * Math.sin(M) + .02 * Math.sin(2 * M) + .0003 * Math.sin(3 * M) + 102.9372) + Math.PI, dec = Math.asin(Math.sin(L_) * Math.sin(k * 23.4397));
  const noon = 2451545 + ds + .0053 * Math.sin(M) - .0069 * Math.sin(2 * L_), w = Math.acos((Math.sin(-.833 * k) - Math.sin(ph) * Math.sin(dec)) / (Math.cos(ph) * Math.cos(dec))) / (2 * Math.PI), ms = j => (j - 2440587.5) * 864e5;
  return {rise: ms(noon - w), set: ms(noon + w)};
}
const central = t => new Date(t).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", timeZone: "America/Chicago"}); // every river here is on Central time
function daylight(a, hrs, low) {
  const s = sun(a.ll), by = Math.floor((s.set - (hrs + 2) * 36e5) / 3e5) * 3e5, slow = low ? " The water is low, so dragging may add time." : "";
  if (by < s.rise) return `<div class="warn"><b>Too long for one day right now.</b> At this pace you'd finish in the dark. Sunset is ${central(s.set)}. Pick a closer take-out or plan to camp.${slow}</div>`;
  return `<div class="note"><b>Launch by ${central(by)}</b> to be off the water an hour before dark, with an hour for stops. Sunset today is ${central(s.set)}.${slow}</div>`;
}

/* ---------- plans ---------- */
const canUse = p => p.type !== "hazard" && p.type !== "landmark";
let plans = store.get("plans", {}), pace = store.get("pace", 2);
const planOf = r => { const s = plans[r.id] || r.defs; let a = r.pts[s[0]], b = r.pts[s[1]]; if (!a || !b || !canUse(a) || !canUse(b)) { a = r.pts[r.defs[0]]; b = r.pts[r.defs[1]]; } return {a, b, ok: b.mi > a.mi, mi: +(b.mi - a.mi).toFixed(1)}; };
const RISK = /danger|portage|low-water|slab|\bdam\b|ledge|scout|walk boats/i;
const risky = p => p.type === "hazard" || RISK.test(p.name + " " + p.note);
const gmap = p => `https://www.google.com/maps/dir/?api=1&destination=${p.ll[0]},${p.ll[1]}`;
function bikeFor(r, a, b) {
  const sv = store.get(`bike2.${r.id}.${a.i}-${b.i}`, null)?.r[0]; if (sv) return {mi: sv.mi, line: sv.ll, up: sv.up, hrs: sv.hrs, x: sv};
  const B = DATA.bike[r.id] || {}, x = B[a.i + "-" + b.i]; if (x) return {mi: x[0], line: decode(x[1])};
  const s = r.pts.filter(canUse).map(p => p.i); let mi = 0, l = [];
  for (let k = s.indexOf(a.i); k < s.indexOf(b.i); k++) { const y = B[s[k] + "-" + s[k + 1]]; if (!y) return null; mi += y[0]; l = l.concat(decode(y[1])); }
  return l.length ? {mi: +mi.toFixed(1), line: l, sum: true} : null;
}

/* ---------- bike routes: roads, hills and traffic ---------- */
// Candidate routes come from BRouter (OpenStreetMap roads + satellite elevation). Each is scored here for a loaded rider on a hilly gravel road.
const PROFILES = [["trekking", 0], ["safety", 0], ["trekking", 1]];
const nap = ms => new Promise(ok => setTimeout(ok, ms));
const BUSY = {motorway: 3, trunk: 3, primary: 2, secondary: 1}, LOOSE = /gravel|unpaved|dirt|ground|earth|pebble|compacted|sand|grass|mud|rock/;
function rideMph(grade, loose) { // steady 110 W, 100 kg of rider, bike and gear
  if (grade > .11) return 2.6; // walking the bike
  let lo = .5, hi = 14; for (let i = 0; i < 24; i++) { const v = (lo + hi) / 2, P = 981 * v * (grade + (loose ? .016 : .007)) + .33 * v ** 3; P > 110 ? hi = v : lo = v; }
  return Math.max(2.6, Math.min(lo * 2.237, loose ? 13 : 20));
}
function gradeRoute(j) {
  const f = j.features[0], c = f.geometry.coordinates, ll = c.map(x => [+x[1].toFixed(5), +x[0].toFixed(5)]), cum = [0]; for (let i = 1; i < ll.length; i++) cum.push(cum[i - 1] + hav(ll[i - 1], ll[i]));
  const mi = cum.at(-1), n = Math.max(2, Math.round(mi / .06)), st = mi / n, raw = [];
  for (let k = 0, i = 0; k <= n; k++) { const d = Math.min(mi, k * st); while (i < cum.length - 2 && cum[i + 1] < d) i++; const t = (d - cum[i]) / ((cum[i + 1] - cum[i]) || 1); raw.push(((c[i][2] ?? 0) * (1 - t) + (c[i + 1][2] ?? c[i][2] ?? 0) * t) * 3.281); }
  const el = raw.map((_, k) => { const a = raw.slice(Math.max(0, k - 1), k + 2); return a.reduce((x, y) => x + y, 0) / a.length; });
  const M = f.properties.messages, H = M[0], iD = H.indexOf("Distance"), iW = H.indexOf("WayTags"), iN = H.indexOf("NodeTags"), seg = []; let tot = 0, ford = false, foot = 0;
  for (const m of M.slice(1)) { const t = m[iW] || "", d = +m[iD] / 1609.34, hw = /(?:^| )highway=(\w+)/.exec(t)?.[1]?.replace("_link", ""), sf = /(?:^| )surface=(\S+)/.exec(t)?.[1]; if (/bicycle=no|access=(private|no)/.test(t) || /highway=(path|footway|bridleway|steps)/.test(t) && !/bicycle=(yes|designated|permissive)/.test(t)) foot += d; if (/ford=yes/.test(t + " " + (m[iN] || ""))) ford = true; seg.push({to: tot += d, busy: BUSY[hw] || 0, loose: sf ? LOOSE.test(sf) : hw === "track", known: !!sf || /^(motorway|trunk|primary|secondary)$/.test(hw)}); }
  let up = 0, down = 0, hrs = 0, busy = 0, loose = 0, unk = 0, walk = 0, pain = 0, max = 0; const g = [];
  for (let k = 0, i = 0; k < n; k++) { const at = (k + .5) * st * tot / mi; while (i < seg.length - 1 && seg[i].to < at) i++; const q = seg[i] || {}, dh = el[k + 1] - el[k], gr = dh / (st * 5280); g.push(+gr.toFixed(3)); dh > 0 ? up += dh : down -= dh; if (gr > max) max = gr; if (gr > .11) walk += st;
    hrs += st / rideMph(gr, q.loose || !q.known); if (q.busy > 1) busy += st; if (q.loose) loose += st; if (!q.known) unk += st; pain += st * [0, .05, .14, .4][q.busy || 0]; }
  return {ll, el: el.map(x => Math.round(x)), g, mi: +mi.toFixed(1), up: Math.round(up / 10) * 10, down: Math.round(down / 10) * 10, hrs, busy: +busy.toFixed(1), loose: +loose.toFixed(1), unk: +unk.toFixed(1), walk: +walk.toFixed(1), max: Math.round(max * 100), ford, foot: +foot.toFixed(1), score: hrs + pain + foot * .8};
}
const bikeKey = (r, a, b) => `bike2.${r.id}.${a.i}-${b.i}`;
async function findBike(r, a, b) {
  // Boats get to an access by car, so first find where a car can reach each end. That keeps a route from starting on a trail or the wrong bank.
  const ask = async (p, q, pr, alt) => { const u = `https://brouter.de/brouter?lonlats=${p[1]},${p[0]}|${q[1]},${q[0]}&profile=${pr}&alternativeidx=${alt}&format=geojson`; for (let k = 0; ; k++) { try { return gradeRoute(await getJSON(u, 25000)); } catch (e) { if (k || !navigator.onLine) throw e; await nap(3500); } } };
  let got = [], err, p = b.ll, q = a.ll;
  try { const car = await ask(p, q, "car-vario", 0); p = car.ll[0]; q = car.ll.at(-1); got.push(car); } catch (e) { err = e; }
  for (const [pr, alt] of PROFILES) { await nap(600); try { got.push(await ask(p, q, pr, alt)); } catch (e) { err = e; console.warn("bike:", pr, alt, String(e)); } }
  if (got.some(x => x.foot < .3)) got = got.filter(x => x.foot < .3);
  if (!got.length) throw err;
  got.sort((x, y) => x.score - y.score);
  const same = (x, y) => Math.abs(x.mi - y.mi) < .25 && Math.abs(x.up - y.up) < 60, u = got.filter((x, i) => !got.slice(0, i).some(y => same(x, y))), best = u[0], out = [{...best, why: "Best overall"}];
  const flat = [...u].sort((x, y) => x.up - y.up)[0], quiet = [...u].sort((x, y) => x.busy - y.busy || x.score - y.score)[0], short = [...u].sort((x, y) => x.mi - y.mi)[0];
  if (flat !== best && flat.up < best.up - 60) out.push({...flat, why: "Less climbing"});
  if (quiet !== best && quiet !== flat && quiet.busy < best.busy - .2) out.push({...quiet, why: "Fewer highway miles"});
  if (short !== best && !out.some(x => x.ll === short.ll) && short.mi < best.mi - .4) out.push({...short, why: "Shorter"});
  const res = {at: Date.now(), r: out.slice(0, 3)}; store.set(bikeKey(r, a, b), res); return res;
}

/* ---------- views ---------- */
const solo = r => !DATA.out[r.id].o.length; // no outfitter found
// Overnight camping. k: yes = the agency in charge allows gravel bars, some = gravel bars with limits, sites = campgrounds only, none = nothing confirmed
const CAMP = {yes: ["Gravel bar camping allowed", "good"], some: ["Gravel bar camping, with limits", "low"], sites: ["Campgrounds only", "na"], none: ["No camping confirmed", "high"]};
const campOf = r => DATA.camp[r.id];
const TENT = `<svg viewBox="0 0 20 16" aria-hidden="true"><path d="M10 2L2 14h16zM10 7l-3.5 7h7z"/></svg>`;
const campTag = r => `<div class="camp ${campOf(r).k}">${TENT}${CAMP[campOf(r).k][0]}</div>`;
let route = "rivers", filter = "all", part = "plan", here = null;
// Distances are measured from wherever this phone is, never from a fixed town. The spot stays on the phone, rounded to about half a mile.
let near = PREVIEW ? null : store.get("near", null), nearBusy = false;
const closest = r => near && r.pts.filter(canUse).map(p => ({p, d: hav(near.ll, p.ll)})).sort((a, b) => a.d - b.d)[0];
const miles = d => d < 1 ? "Less than 1 mi" : `${Math.round(d).toLocaleString()} mi`;
const awayText = r => { const c = closest(r); return c ? `${miles(c.d)} from you in a straight line, to ${esc(c.p.name)}` : esc(r.where); };
const nearText = () => nearBusy ? "Finding your location…" : !near ? "See how far each river is from you" : Date.now() - near.t < 36e5 ? "Distances are from where you are now" : `Distances are from where you were ${ago((Date.now() - near.t) / 36e5)}`;
const nearBar = () => PREVIEW ? "" : `<div class="fresh loc"><span id="near">${nearText()}</span><button data-act="locate">${near ? "Update" : "Use my location"}</button></div>`;
function paintNear() {
  if (route === "rivers") return render(true);
  const e = document.getElementById("away"); if (e) e.innerHTML = awayText(R[route]);
}
// asked = the person tapped for it, so tell them if it fails. Otherwise it's a quiet refresh.
async function findNear(asked) {
  if (PREVIEW) { if (asked) toast("Your location works in the app on your phone, not in this preview."); return false; }
  if (nearBusy) return false;
  if (!navigator.geolocation) { if (asked) noGPS(); return false; }
  nearBusy = true; const label = document.getElementById("near"); if (label) label.textContent = nearText();
  const got = await new Promise(ok => navigator.geolocation.getCurrentPosition(p => ok(p), e => ok({err: e.code}), {timeout: 20000, maximumAge: asked ? 0 : 300000}));
  nearBusy = false;
  if (got.coords) { near = {ll: [+got.coords.latitude.toFixed(2), +got.coords.longitude.toFixed(2)], t: Date.now()}; store.set("near", near); }
  else if (asked) toast(got.err === 1 ? "Location is turned off for this app. Allow it in your phone's settings, then try again." : "Couldn't find your location. Try again in a minute.");
  paintNear(); return !!got.coords;
}
const HERO = `<svg viewBox="0 0 420 118" aria-hidden="true"><path d="M0 60V24l34-9 30 7 24-15 40 11 22-6 26 14 18 1v33zM420 58V16l-28-9-32 12-26-6-30 17-20 2v26z" fill="#d8bd88"/><path d="M0 60V38l60 4 70-7 64 8v17zM420 58V34l-54 6-60-4-22 6v16z" fill="#a98a56"/><path d="M0 20l10-12 9 11 11-13 12 15 10-9 9 11 12-14 9 11 13-10 14 14 12-9 12 13 14-8 10 12-24-8-55-9-60 7zM420 13l-11-12-10 11-13-12-12 16-13-9-12 14-15-10-12 14-15-4-12 12 30-13 26 6 32-12z" fill="#2c7a5a"/><path d="M0 56h420v62H0z" fill="#1c7285"/><path d="M0 74c40-9 70 9 110 0s70 9 110 0 70 9 110 0 60 6 90 0v44H0z" fill="#155d6e"/><path d="M0 97c40-8 70 8 110 0s70 8 110 0 70 8 110 0 60 6 90 0v21H0z" fill="#f4f1e8" opacity=".09"/><path d="M168 80c14 13 76 13 92 0-20 5-72 5-92 0z" fill="#f4b942"/><circle cx="213" cy="58" r="6" fill="#f6d9b8"/><path d="M206 66h14l4 14h-22z" fill="#c8412b"/><path d="M186 88l54-26" stroke="#f6f1e2" stroke-width="3" stroke-linecap="round"/><path d="M181 91l9-7 2 4zM236 62l9-6 1 5z" fill="#f6f1e2" stroke="#f6f1e2" stroke-width="3" stroke-linejoin="round"/></svg>`;
let find = "";
const plain = t => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Hides rivers that don't match by name, county or access point
function paintFind() {
  const q = plain(find); let n = 0;
  V.querySelectorAll(".rv").forEach(e => { const r = R[e.dataset.r], own = plain(r.name + " " + r.where).includes(q), p = !own && r.pts.find(p => canUse(p) && plain(p.name).includes(q)); e.hidden = !!q && !own && !p; if (!e.hidden) n++; const h = e.querySelector(".hit"); h.textContent = q && p ? "Has " + p.name : ""; });
  const m = document.getElementById("nofind"); m.hidden = !q || n > 0; m.textContent = `Nothing matches "${find.trim()}". Try a river, a county or an access point.`;
}
function vRivers() {
  const typing = document.activeElement?.id === "find";
  const ord = {good: 0, low: 1, na: 2, high: 3};
  let L_ = DATA.rivers.map(r => { const gid = r.gauges[0][0]; return {r, gid, t: rating(gid), v: reading(gid), o: odds(gid, W), d: closest(r)?.d}; });
  if (filter === "home") L_ = L_.filter(x => x.d <= 100); else if (filter === "solo") L_ = L_.filter(x => solo(x.r)); else if (filter === "camp") L_ = L_.filter(x => campOf(x.r).k !== "none"); else if (filter === "good") L_ = L_.filter(x => x.t.cls === "good"); else if (/^(MO|AR|OK)$/.test(filter)) L_ = L_.filter(x => x.r.state === filter);
  const cr = x => filter === "camp" ? ["yes", "some", "sites"].indexOf(campOf(x.r).k) : 0;
  L_.sort((a, b) => cr(a) - cr(b) || (filter === "near" && near ? a.d - b.d : ord[a.t.cls] - ord[b.t.cls] || (b.o ?? 0) - (a.o ?? 0)));
  const F = [["all", "All " + DATA.rivers.length], ["near", "Nearest first"], ["home", "Within 100 mi of me"], ["good", "Floatable now"], ["camp", "Camping"], ["solo", "Solo rivers"], ["MO", "Missouri"], ["AR", "Arkansas"], ["OK", "Oklahoma"]];
  V.innerHTML = `<header class="hero"><h1>Ozark Float Guide</h1>${HERO}</header>${fresh()}${nearBar()}
  <div class="find"><input type="search" id="find" value="${esc(find)}" placeholder="Search rivers, counties, access points" aria-label="Search rivers, counties and access points" autocomplete="off" enterkeyhint="search"></div>
  <div class="chips">${F.map(([k, t]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${t}</button>`).join("")}</div>${filter === "solo" ? `<p class="pad small mute">No outfitter was found on these ${L_.length} rivers. Bring your own boat and plan your own way back. That doesn't make them easy, so check each river's hazards first.</p>` : filter === "camp" ? `<p class="pad small mute">Rivers where gravel bar camping is clearly allowed come first. Open a river and tap Camping for its rules and campgrounds.</p>` : ""}
  ${L_.map(({r, t, v, o, d}) => `<a class="rv" href="#${r.id}" data-r="${r.id}"><div><h3>${esc(r.name)}</h3><div class="small hit"></div><div class="st ${t.cls}">${t.text}</div><div class="small mute">${d != null ? miles(d) + " from you in a straight line" : esc(r.where)}${o != null ? `. This week: floatable ${o}% of days in past years` : ""}</div>${campTag(r)}${solo(r) ? ` <div class="solo">Solo river, no outfitter</div>` : ""}</div><div class="n"><b>${v?.cfs != null ? fmt(v.cfs) : "–"}</b><span class="small mute">cfs</span></div></a>`).join("") || `<p class="pad mute">${filter === "home" ? `No rivers in this guide are within 100 miles of you. Choose Nearest first to see the closest ones.` : `No rivers match right now. Water levels may be low, or the readings may be too old to judge. Tap Refresh, or choose All ${DATA.rivers.length}.`}</p>`}<p class="pad mute" id="nofind" hidden></p>`;
  paintFind();
  if (typing) { const e = document.getElementById("find"); e.focus(); e.setSelectionRange(find.length, find.length); }
}
function gaugeBox(gid) {
  const g = DATA.gauges[gid], v = reading(gid), t = rating(gid), h = DATA.hist[gid];
  if (g.dam) return `<div class="gauge"><div class="small mute">${esc(g.name)}</div><div class="st na" style="margin-top:8px">${t.text}</div><p class="small">Water can rise fast with no rain. Check the day's schedule before you launch, and keep in mind it can change without notice.</p><div class="pb"><a target="_blank" rel="noopener" href="${esc(g.url)}">Release schedule</a><a href="tel:${esc(g.tel)}">Call ${esc(g.tel)}</a></div></div>`;
  if (g.none) return `<div class="gauge"><div class="small mute">${esc(g.name)}</div><div class="st na" style="margin-top:8px">${t.text}</div><p class="small">${esc(g.why)}</p></div>`;
  if (!v) return "";
  const c = v.cfs, x = c == null ? null : c < g.lo ? 25 * c / g.lo : c <= g.hi ? 25 + 50 * Math.log(c / g.lo) / Math.log(g.hi / g.lo) : Math.min(98, 75 + 12 * Math.log2(c / g.hi) + 3);
  return `<div class="gauge"><div class="small mute">${esc(g.name)}</div><div class="big">${c != null ? fmt(c) : "–"} <small>cfs</small>${v.ft != null ? ` <small class="mute">${v.ft.toFixed(2)} ft</small>` : ""}</div>
  <div class="st ${t.cls}" style="margin-top:8px">${t.text}</div>${x != null ? `<div class="scale"><i style="left:${Math.max(2, x)}%"></i></div><div class="scl"><span>Too low</span><span>${fmt(g.lo)} to ${fmt(g.hi)} cfs</span><span>Too high</span></div>` : ""}
  <p class="small mute">Read ${ago(ageH(v))}${h ? `. Typical this week: ${fmt(h.m[W])} cfs` : ""}${v.tc != null ? `. Water ${Math.round(v.tc * 1.8 + 32)}°F` : ""}. Range source: ${esc(g.src)}. <a href="https://waterdata.usgs.gov/monitoring-location/USGS-${gid}/" target="_blank" rel="noopener">See it on USGS</a></p></div>`;
}
function vRiver(r) {
  const T = [["plan", "Plan"], ["bike", "Bike route"], ["points", "Access"], ["camp", "Camping"], ["out", "Outfitters"], ["weather", "Weather"], ["weeks", "Best months"], ["fish", "Fishing"], ["story", "History"]];
  V.innerHTML = `<header class="rh"><a class="back" href="#rivers">‹ All rivers</a><h1>${esc(r.name)}</h1><p>${esc(r.blurb)}</p><p class="small" id="away">${awayText(r)}</p>${DATA.video?.[r.id] ? `<a class="btn vid" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${esc(DATA.video[r.id])}">Watch us float this river</a>` : ""}</header>
  ${r.gauges.length > 1 ? gaugeBox(gaugeFor(r, planOf(r).a.mi)) : gaugeBox(r.gauges[0][0])}
  <div class="pad small mute"><p>${esc(r.gnote)}${r.approx ? " Mile numbers on this river are estimates." : ""}</p></div>
  <div class="pad"><button class="btn bk" data-act="bike"><svg viewBox="0 0 32 20" aria-hidden="true"><circle cx="7" cy="13" r="5.5"/><circle cx="25" cy="13" r="5.5"/><path d="M7 13l5-8h9l4 8M12 5l4 8h-9M16 13l5-8M10 3h4M20 2h4"/></svg>Bike route</button></div>
  <div class="jump" role="tablist">${T.map(([k, t]) => `<button role="tab" data-part="${k}" aria-selected="${part === k}">${t}</button>`).join("")}</div><div class="pad" id="part"></div>`;
  ({plan: pPlan, bike: pBike, points: pPoints, camp: pCamp, out: pOut, weather: pWeather, weeks: pWeeks, fish: pFish, story: pStory})[part](r, document.getElementById("part"));
}
function pPlan(r, E) {
  const {a, b, ok, mi} = planOf(r), opt = s => r.pts.filter(canUse).map(p => `<option value="${p.i}"${p === s ? " selected" : ""}>${p.mi} · ${esc(p.name)}</option>`).join("");
  const gid = gaugeFor(r, a.mi), t = rating(gid), hz = ok ? r.pts.filter(p => p.mi >= a.mi && p.mi <= b.mi && risky(p)) : [], bk = ok ? bikeFor(r, a, b) : null;
  E.innerHTML = `<label for="pin">Put in at</label><select id="pin" data-pick="0">${opt(a)}</select><label for="pout">Take out at</label><select id="pout" data-pick="1">${opt(b)}</select>
  <label for="pace">Your pace</label><select id="pace"><option value="1.5">Lazy, 1.5 mph</option><option value="2">Average, 2 mph</option><option value="2.5">Paddling, 2.5 mph</option></select>
  ${ok ? `<div class="facts"><div><b>${mi}</b><span>river miles</span></div><div><b>${dur(mi / pace)}</b><span>on the water, plus stops</span></div><div><b>${bk ? bk.mi : "–"}</b><span>${bk ? "mile bike shuttle" : "no bike route yet"}</span></div></div>
  ${daylight(a, mi / pace, t.cls === "low")}
  ${t.cls === "high" ? `<div class="warn"><b>${t.text}.</b> The ${esc(DATA.gauges[gid].short)} gauge is above the safe range.</div>` : ""}
  ${hz.length ? `<div class="warn"><b>${hz.length === 1 ? "1 spot" : hz.length + " spots"} to watch on this float</b><ul>${hz.map(p => `<li>Mile ${p.mi}: ${esc(p.name)}. ${esc(p.note)}</li>`).join("")}</ul></div>` : ""}
  <button class="btn sand" data-act="ready">Use this float on the water</button>
  <div class="two"><button class="btn alt" data-act="save">Save trip</button><button class="btn alt" data-act="share">Share plan</button></div>
  <div class="map" id="rmap"></div>${mapBox(r)}<p class="small mute">Gold is your float.${bk ? ` The ${bk.x ? "green, orange and red line is" : "gray dashes are"} the bike ride back to the put-in, ${bk.hrs ? `about ${dur(bk.hrs)} with ${bk.up.toLocaleString()} ft of climbing` : `about ${dur(bk.mi / 10)} at 10 mph`}${bk.sum ? " and pieced together, so a shorter road may exist" : ""}. ${bk.x ? "Green is easy or downhill, orange is a 4 to 8% climb and red is steeper than 8%, same as the hill graph." : "Its hill colors show up once the hills have been checked, which needs a signal."} Many of these roads are gravel with no shoulder.` : ""} Access spots can be off by a few hundred yards. Pins marked as estimated can be off by a mile or more, so check a map before you drive.</p>
  <div class="two"><a class="btn" target="_blank" rel="noopener" href="${gmap(a)}">Drive to put-in</a><a class="btn" target="_blank" rel="noopener" href="${gmap(b)}">Drive to take-out</a></div>` : `<div class="warn">Pick a take-out downstream of your put-in. Mile numbers go up as you head downstream.</div>`}`;
  E.querySelector("#pace").value = String(pace);
  if (ok) { const m = mkMap("rmap"); line(m, r.line, {color: "#2b8cbe", weight: 4}); const f = floatLine(r, a, b); line(m, f, {color: "#0a3440", weight: 11, opacity: .4}); const g = line(m, f, {color: "#f4b942", weight: 7}); if (bk) bikeLine(m, bk); flow(m, [r], r.pts.map(p => p.ll)); dots(m, r, a, b); m.fitBounds(g.getBounds(), {padding: [26, 26]});
    if (!bk?.x) hillsFor(r, a, b).then(() => { const p = planOf(r); if (part === "plan" && route === r.id && E.isConnected && p.a === a && p.b === b && bikeFor(r, a, b)?.x && !E.contains(document.activeElement)) render(true); }, () => {}); }
}
// Draws the ride in the hill graph's colors, or gray dashes until the hills are known.
function bikeLine(m, bk) {
  if (!bk.x) return line(m, bk.line, {color: "#4d5a5e", weight: 5, dashArray: "8 7"});
  const g = line(m, bk.line, {color: "#14262b", weight: 9}); hillRuns(bk.x).forEach(s => line(m, s.pts, {color: s.c, weight: 5})); return g;
}
const hillJobs = {}; // one lookup per ride at a time; a failed one waits 5 minutes before the Plan tab tries again
function hillsFor(r, a, b) {
  const k = bikeKey(r, a, b), j = hillJobs[k]; if (j && (!j.bad || Date.now() - j.bad < 3e5)) return j.p;
  const n = hillJobs[k] = {p: findBike(r, a, b)}; n.p.then(() => { delete hillJobs[k]; }, () => { n.bad = Date.now(); }); return n.p;
}
let bikeSel = 0, bikeWatch = null;
const hillCol = g => g > .08 ? "#c8412b" : g > .04 ? "#e39a1f" : "#2f9e6b"; // shared by the hill graph and the map
// Splits the route into stretches colored like the hill graph. x.g holds one grade per equal slice of the ride.
function hillRuns(x) {
  const w = x.ll, cum = [0]; for (let i = 1; i < w.length; i++) cum.push(cum[i - 1] + hav(w[i - 1], w[i]));
  const st = cum.at(-1) / x.g.length, runs = []; let i = 1, cur = {c: hillCol(x.g[0]), pts: [w[0]]};
  for (let k = 1; k <= x.g.length; k++) {
    const c = k < x.g.length ? hillCol(x.g[k]) : null; if (c === cur.c) continue;
    const d = k * st; while (i < w.length - 1 && cum[i] < d) cur.pts.push(w[i++]);
    const t = c ? Math.min(1, (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)) : 1, p = [0, 1].map(j => w[i - 1][j] + (w[i][j] - w[i - 1][j]) * t);
    cur.pts.push(p); runs.push(cur); cur = {c, pts: [p]};
  }
  return runs;
}
function hills(x) {
  const W_ = 360, H_ = 120, lo = Math.min(...x.el), hi = Math.max(lo + 100, ...x.el), X = i => i / (x.el.length - 1) * W_, Y = v => H_ - 8 - (v - lo) / (hi - lo) * (H_ - 30);
  return `<div class="hill"><svg viewBox="0 0 ${W_} ${H_}" preserveAspectRatio="none" role="img" aria-label="Hills from take-out to put-in, ${lo} to ${Math.max(...x.el)} feet">${x.g.map((g, i) => `<path d="M${X(i).toFixed(1)} ${H_}V${Y(x.el[i]).toFixed(1)}L${(X(i + 1) + .4).toFixed(1)} ${Y(x.el[i + 1]).toFixed(1)}V${H_}z" fill="${hillCol(g)}"/>`).join("")}</svg></div><div class="scl"><span>Take-out, ${x.el[0].toLocaleString()} ft</span><span>Put-in, ${x.el.at(-1).toLocaleString()} ft</span></div><div class="key"><span><i style="background:#2f9e6b"></i>Easy or downhill</span><span><i style="background:#e39a1f"></i>Climb, 4 to 8%</span><span><i style="background:#c8412b"></i>Steep, over 8%</span></div>`;
}
async function pBike(r, E) {
  const {a, b, ok} = planOf(r), here_ = () => part === "bike" && route === r.id && E.isConnected;
  const opt = s => r.pts.filter(canUse).map(p => `<option value="${p.i}"${p === s ? " selected" : ""}>${p.mi} · ${esc(p.name)}</option>`).join("");
  const top = `<h2>Ride back to your car</h2><p class="mute">Leave the bike at your take-out. After the float, ride it back to the put-in.</p><label for="bout">Ride from (take-out)</label><select id="bout" data-pick="1">${opt(b)}</select><label for="bin">Ride to (put-in)</label><select id="bin" data-pick="0">${opt(a)}</select>`;
  if (!ok) { E.innerHTML = top + `<div class="warn">The take-out has to be downstream of the put-in. Mile numbers go up as you head downstream.</div>`; return; }
  const show = res => { const x = res.r[bikeSel] || res.r[0], w = x.ll, pick = [.25, .5, .75].map(t => w[Math.round(t * (w.length - 1))].join(",")).join("|");
    E.innerHTML = `${top}<div class="opts">${res.r.map((y, i) => `<button data-bike="${i}" aria-pressed="${y === x}"><b>${y.why}</b><span>${y.mi} mi, ${y.up.toLocaleString()} ft up, ${dur(y.hrs)}${y.busy >= .3 ? `, ${y.busy} mi on highway` : ""}</span></button>`).join("")}</div>
    <div class="facts"><div><b>${x.mi}</b><span>road miles</span></div><div><b>${dur(x.hrs)}</b><span>easy riding pace</span></div><div><b>${x.up.toLocaleString()} ft</b><span>of climbing</span></div></div>${hills(x)}
    <div class="map" id="bmap"></div><div class="two"><button class="btn" data-act="ride">${bikeWatch != null ? "Stop following" : "Follow my ride"}</button><a class="btn alt" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${b.ll.join(",")}&destination=${a.ll.join(",")}&waypoints=${encodeURIComponent(pick)}&travelmode=bicycling">Google Maps</a></div><p id="rideinfo" class="st na" hidden></p>
    <h2>What the ride is like</h2><ul class="ride"><li>Steepest stretch is about ${x.max}%${x.walk >= .1 ? `. Expect to push the bike for around ${x.walk} mi` : ""}.</li><li>${x.busy >= .1 ? `<b>${x.busy} mi on a main highway.</b> Wear bright colors and use lights.` : "No main highways."}</li><li>${x.loose >= .1 ? `${x.loose} mi of gravel or dirt.` : "No gravel shown on the map."}${x.unk >= .1 ? ` Another ${x.unk} mi doesn't say, so plan on some gravel.` : ""}</li>${x.foot >= .1 ? `<li><b>${x.foot} mi may be closed to bikes</b> or private. Walk the bike or find another way around.</li>` : ""}${x.ford ? `<li><b>Crosses a ford or low-water crossing.</b> Don't ride through moving water.</li>` : ""}</ul>
    <div class="note">Nobody has ridden this for the app yet. It's picked from map and elevation data, so check for private roads, dogs and closed bridges before you count on it.</div><p class="small mute">Compares up to four routes by hills, surface and highway traffic. Saved on this phone for when you have no signal. Routes by <a href="https://brouter.de" target="_blank" rel="noopener">BRouter</a>, roads from OpenStreetMap.</p>`;
    const m = mkMap("bmap"); res.r.forEach(y => { if (y !== x) line(m, y.ll, {color: "#6d787b", weight: 4, opacity: .6}); }); line(m, r.line, {color: "#2b8cbe", weight: 3}); const g = line(m, x.ll, {color: "#14262b", weight: 10}); hillRuns(x).forEach(s => line(m, s.pts, {color: s.c, weight: 6})); flow(m, [r], [a.ll, b.ll]);
    for (const [p, t] of [[b, "Take-out: start riding"], [a, "Put-in: your car"]]) L.circleMarker(p.ll, {radius: 10, color: "#fff", weight: 2, fillColor: "#f4b942", fillOpacity: 1}).addTo(m).bindPopup(`<b>${t}</b><br>${esc(p.name)}`);
    m.fitBounds(g.getBounds(), {padding: [24, 24]}); bm = {m, x, dot: null}; };
  const sv = store.get(bikeKey(r, a, b), null); if (sv) { show(sv); if (Date.now() - sv.at < 60 * 864e5) return; }
  else E.innerHTML = top + `<p class="st na" style="margin-top:18px">Comparing roads and hills. This takes about 10 seconds…</p>`;
  if (hillJobs[bikeKey(r, a, b)]?.bad) delete hillJobs[bikeKey(r, a, b)];
  try { const res = await hillsFor(r, a, b); if (here_() && planOf(r).a === a && planOf(r).b === b) show(res); }
  catch { if (!sv && here_()) { const o = bikeFor(r, a, b); E.innerHTML = top + `<div class="note"><b>Couldn't check the hills right now.</b> That needs a signal. ${o ? `Here's the basic route: ${o.mi} mi by road, without hill info.` : ""}</div><button class="btn" data-act="bike">Try again</button>${o ? `<div class="map" id="bmap"></div>` : ""}`; if (o) { const m = mkMap("bmap"); line(m, r.line, {color: "#2b8cbe", weight: 3}); const g = bikeLine(m, o); flow(m, [r], [a.ll, b.ll]); m.fitBounds(g.getBounds(), {padding: [24, 24]}); } } }
}
let bm = null;
function stopRide() { if (bikeWatch != null) navigator.geolocation.clearWatch(bikeWatch); bikeWatch = null; }
function onRide(p) { if (!bm || !document.getElementById("bmap")) return stopRide(); here = [p.coords.latitude, p.coords.longitude];
  if (!bm.dot) bm.dot = L.marker(here, {icon: L.divIcon({className: "me", iconSize: [22, 22]})}).addTo(bm.m); else bm.dot.setLatLng(here); bm.m.setView(here, Math.max(14, bm.m.getZoom()));
  const t = {line: bm.x.ll, cum: [0]}; for (let i = 1; i < t.line.length; i++) t.cum.push(t.cum[i - 1] + hav(t.line[i - 1], t.line[i])); const s = snap(t, here), e = document.getElementById("rideinfo"); e.hidden = false; e.textContent = s.d > .12 ? `You're ${s.d.toFixed(1)} mi off the route` : `${(t.cum.at(-1) - s.at).toFixed(1)} mi to your car`; e.className = "st " + (s.d > .12 ? "high" : "good"); }
function pPoints(r, E) {
  const {a, b} = planOf(r);
  E.innerHTML = `<ol class="pts">${r.pts.map(p => `<li class="${p.type}${p === a || p === b ? " sel" : ""}"><span class="mi">${p.mi}</span><h3>${esc(p.name)}</h3><div class="small mute">${{public: "Public access", private: "Private, ask or pay first", road: "Bridge or road access", hazard: "Hazard", landmark: "Landmark"}[p.type]}${p.note ? ". " + esc(p.note) : ""}</div>${canUse(p) ? `<div class="pb"><button data-set="0" data-i="${p.i}">Put in</button><button data-set="1" data-i="${p.i}">Take out</button><a target="_blank" rel="noopener" href="${gmap(p)}">Directions</a></div>` : ""}</li>`).join("")}</ol>
  <p class="small mute">Sources: ${r.src.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(", ")}</p>`;
}
const MOLAW = `<h2>Missouri gravel bars</h2><p>A 1954 Missouri court case backed the public's right to use streams you can float, and the order it upheld let the floater camp on the gravel bars. That is not a blanket permit:</p><ul class="rules"><li>Stay on open gravel below the high-water line. The land above it is usually private.</li><li>Small creeks that only float after rain are less certain, so ask the landowner.</li><li>If a sign or a landowner says no, move on.</li><li>Conservation Department (MDC) accesses allow camping only where the area's own page lists it.</li></ul><div class="pb"><a target="_blank" rel="noopener" href="https://mdc.mo.gov/fishing/regulations/trespassing">MDC stream rules</a><a target="_blank" rel="noopener" href="https://mdc.mo.gov/discover-nature/places">Check an MDC area</a></div>`;
const hasCamp = o => /camp|\bRV\b/i.test(o[0] + " " + o[3]) && !/^Cedar Camp/.test(o[0]);
function pCamp(r, E) {
  const c = campOf(r), [name, cls] = CAMP[c.k], S = (c.s || []).map(m => r.pts.find(p => p.mi === m && canUse(p))), O = DATA.out[r.id].o.filter(hasCamp);
  E.innerHTML = `<h2 class="st ${cls}">${name}</h2><p>${esc(c.t)}</p>${c.mo ? MOLAW : ""}
  ${S.length ? `<h2>Campgrounds on the river</h2>${S.map(p => `<div class="tl"><h3>${esc(p.name)}</h3><p class="small mute">Mile ${p.mi}${p.type === "private" ? ". Private, call first" : ""}${p.note ? ". " + esc(p.note) : ""}</p><div class="pb"><a target="_blank" rel="noopener" href="${gmap(p)}">Directions</a></div></div>`).join("")}` : ""}
  ${O.length ? `<h2>Outfitters to ask</h2><p class="small mute">Call about tent sites, prices and winter closings.</p>${O.map(([n, town, tel, site]) => `<div class="tl"><h3>${esc(n)}</h3><p class="small mute">${esc(town)}</p><div class="pb">${tel ? `<a href="tel:${tel}">Call ${tel}</a>` : ""}${site ? `<a target="_blank" rel="noopener" href="http://${esc(site)}">Website</a>` : ""}</div></div>`).join("")}` : ""}
  <div class="warn"><b>Rivers rise at night.</b> Rain upstream can flood a gravel bar while you sleep. Check the forecast, pitch your tent high with a way to higher ground behind you, and tie up your boat.${c.dam ? " Dam releases can raise this river with no rain at all." : ""}</div>
  <p class="small mute">Checked December 2026. Rules, fees and closings change, and this isn't legal advice, so confirm before you go.${c.src ? ` Sources: ${c.src.map(([t, u]) => `<a target="_blank" rel="noopener" href="${esc(u)}">${esc(t)}</a>`).join(", ")}.` : ""}</p>`;
}
function pOut(r, E) {
  const x = DATA.out[r.id], n = x.n ? `<p>${esc(x.n)}</p>` : "", tail = `<p class="small mute">Listed as a convenience, not a recommendation. Checked December 2026 against the 2025 Missouri outfitter directory, the National Park Service, the Illinois River guide from GRDA, tourism listings and outfitters' own sites.</p>`;
  if (solo(r)) { E.innerHTML = `<h2>Solo river</h2><p>${x.sure ? "Nobody rents boats or runs shuttles here." : "No outfitter turned up for this river."} Bring your own boat and get yourself back to your car.</p>${n}<button class="btn" data-act="bike">Plan the bike ride back</button><div class="warn"><b>Nobody is here to pick you up.</b> Before you launch, tap Share plan on the Plan tab and send it to someone who will call for help if you don't check in.</div>${x.sure ? "" : `<p class="small mute">Know someone who runs shuttles here? They may just not be listed anywhere.</p>`}${tail}`; return; }
  E.innerHTML = `<h2>Boats and shuttles</h2><p class="mute">Many close for winter and some only shuttle their own boats, so call first.</p>${n}${x.o.map(([name, town, tel, site]) => `<div class="tl"><h3>${esc(name)}</h3><p class="small mute">${esc(town)}</p><div class="pb">${tel ? `<a href="tel:${tel}">Call ${tel}</a>` : ""}${site ? `<a target="_blank" rel="noopener" href="http://${esc(site)}">Website</a>` : ""}</div></div>`).join("")}${tail}`;
}
async function getWx(r, ll) {
  // weather.gov often fails once and then answers, so ask up to three times
  const ask = async u => { for (let k = 0; ; k++) { try { return await getJSON(u); } catch (e) { if (k >= 2 || !navigator.onLine) throw e; await nap(1500 * (k + 1)); } } };
  const p = await ask(`https://api.weather.gov/points/${ll[0].toFixed(4)},${ll[1].toFixed(4)}`), f = await ask(p.properties.forecast);
  const w = {at: Date.now(), p: f.properties.periods.slice(0, 10).map(x => ({n: x.name, t: x.temperature, s: x.shortForecast, w: x.windSpeed, r: x.probabilityOfPrecipitation?.value}))}; store.set("wx." + r.id, w); return w;
}
async function pWeather(r, E) {
  const key = "wx." + r.id, ll = planOf(r).a.ll;
  const draw = (w, live) => { if (part !== "weather" || route !== r.id) return; const storm = w.p.slice(0, 4).find(x => /thunder|flood/i.test(x.s));
    E.innerHTML = `<p class="small mute">National Weather Service forecast near ${esc(planOf(r).a.name)}, ${live ? "updated just now" : "saved " + ago((Date.now() - w.at) / 36e5)}.</p>${storm ? `<div class="warn"><b>${esc(storm.n)}: ${esc(storm.s)}.</b> Ozark creeks can rise fast after rain, even rain upstream.</div>` : ""}${w.p.map(x => `<div class="wx"><b>${esc(x.n)}</b><b class="t">${esc(x.t)}°</b><span class="small mute">${esc(x.s)}. Wind ${esc(x.w)}</span><span class="small mute">${x.r ? esc(x.r) + "% rain" : ""}</span></div>`).join("")}`; };
  const old = store.get(key, null); if (old) draw(old, false); else E.innerHTML = `<p class="mute">Getting the forecast…</p>`;
  try { draw(await getWx(r, ll), true);
  } catch { if (!old && part === "weather" && route === r.id) E.innerHTML = `<div class="note">The forecast didn't load. It needs an internet connection. Try again when you have signal.</div><a class="btn alt" target="_blank" rel="noopener" href="https://forecast.weather.gov/MapClick.php?lat=${ll[0]}&lon=${ll[1]}">Open weather.gov</a>`; }
}
function pWeeks(r, E) {
  const gid = gaugeFor(r, planOf(r).a.mi), g = DATA.gauges[gid], m = MONTHS.map((n, i) => [n, monthOdds(gid, i)]), best = m.filter(x => x[1] >= 70).map(x => x[0]);
  if (!DATA.hist[gid]) { E.innerHTML = g.none ? `<h2>No month chart</h2><p class="mute">${esc(g.why)}</p>` : g.dam ? `<h2>Depends on the dam</h2><p class="mute">Rain and season matter less here than power releases from ${esc(g.short)}. Check the release schedule for the day you want to go.</p>` : `<h2>No month chart yet</h2><p class="mute">This river is new to the guide and its past water levels haven't been added. Go by the live reading above and the notes for this river.</p>`; return; }
  E.innerHTML = `<h2>${best.length ? `Best bets: ${best.length === 12 ? "any month" : best.join(", ")}` : "Floats mostly after rain"}</h2><p class="mute">Share of days the ${esc(g.short)} gauge sat in the floatable range.</p>${m.map(([n, o], i) => `<div class="wk${i === now.getMonth() ? " now" : ""}"><span>${n}</span><i><u style="width:${o ?? 0}%"></u></i><b>${o == null ? "–" : o + "%"}</b></div>`).join("")}<p class="small mute">From USGS daily flows, December 2023 to November 2026. This looks at water level only, not weather.</p>`;
}
const SEASON = ["Cold water. Bass hold in deep, slow pools. Fish small baits slowly at midday.", "Still cold. The first warm spells wake fish up near deep cover.", "Water warms into the 50s. Bass move toward the heads of pools.", "Prime time, with active fish and rising water.", "Spawn. Bass guard beds in calm water, so release them quickly.", "Excellent. Try topwater early and late.", "Hot and low. Fish shade and riffle heads early and late.", "Lowest water of the year. Wade the deeper runs.", "Nights cool off and fish feed harder.", "Some of the year's best fishing if rain brings the water up.", "Fish slide toward winter pools. Warm afternoons are best.", "Cold and slow. Take short trips on sunny days and dress for a swim."];
// Fish pictures come from Wikimedia Commons. The phone keeps its own copy (see saveFish) so they open with no signal.
const WM = "https://thumb.wikimedia.org/wikipedia/commons/thumb/", FISH_STORE = "fishpics-1";
const pic = (dir, f) => `${WM}${dir}/${f}/500px-${f}`;
const FISH = [ // [name, shows when the river's list says this, picture, how to tell it, photo fills the frame]
  ["Smallmouth bass", /smallmouth|black bass/i, pic("d/d0", "Smallmouth_bass.png"), "Bronze with dark up-and-down bars. Jaw stops below the eye."],
  ["Largemouth bass", /largemouth|black bass/i, pic("1/1a", "Largemouth_bass_-_DPLA_-_%28white_background%29.jpg"), "Dark stripe down the side. Jaw reaches past the eye."],
  ["Spotted bass", /spotted|black bass/i, pic("0/00", "Micropterus_punctulatus_1.jpg"), "Blotchy dark stripe, with rows of small spots below it.", 1],
  ["Ozark bass", /ozark (\(goggle-eye\) )?bass/i, pic("5/5d", "Ambloplites_constellatus.jpg"), "Dark freckles scattered over the sides. Often called goggle-eye.", 1],
  ["Rock bass (goggle-eye)", /rock bass/i, pic("3/3b", "Rock_Bass_%28Ambloplites_rupestris%29_%2851042377358%29.jpg"), "Big reddish eye and rows of dark spots."],
  ["Walleye", /walleye/i, pic("9/96", "Sander_vitreus.jpg"), "Large glassy eye. White tip on the bottom of the tail.", 1],
  ["White bass", /white bass/i, pic("1/14", "Morone_chrysops_white_bass_fish_%28white_background%29.jpg"), "Silver with thin dark stripes along the side."],
  ["Rainbow trout", /rainbow|(^|, )trout/i, pic("c/cf", "Oncorhynchus_mykiss_mid_res_150dpi_whiteBG.jpg"), "Pink stripe down the side. Black spots, even on the tail."],
  ["Brown trout", /brown|(^|, )trout/i, pic("4/45", "Brown_trout_FWS_white_background.jpg"), "Black and red spots with pale rings. Few or none on the tail."],
  ["Channel catfish", /channel|(^|, )catfish/i, pic("b/bf", "Ictalurus_punctatus_%28white_background%29.png"), "Deeply forked tail. Often has small dark spots."],
  ["Flathead catfish", /flathead|(^|, )catfish/i, pic("9/99", "Flathead_catfish_%28white_background%29.jpg"), "Wide flat head, lower jaw sticks out, tail barely notched."],
  ["Blue catfish", /blue.*catfish/i, pic("f/fa", "Blue_catfish_ictalurus_furcatus_fish_%28white_background%29.jpg"), "Forked tail, no spots, and a long straight-edged belly fin."],
  ["Longear sunfish", /sunfish/i, pic("c/c9", "Lepomis_megalotis2_%28white_background%29.jpg"), "Long black ear flap and bright blue lines on the cheek."],
  ["Green sunfish", /green sunfish|(^|, |and )sunfish/i, pic("6/6c", "Lepomis_cyanellus_Raver_%28white_background%29.jpg"), "Big mouth for a sunfish. Yellow or orange fin edges."]
];
const fishOf = r => FISH.filter(f => f[1].test(r.fish.species));
async function saveFish() {
  if (!CAN_SAVE || !navigator.onLine) return;
  try { const c = await caches.open(FISH_STORE); for (const f of FISH) if (!await c.match(f[2])) { const x = await fetch(f[2], {mode: "cors"}).catch(() => fetch(f[2], {mode: "no-cors"})); if (x.ok || x.type === "opaque") await c.put(f[2], x); } } catch {} // tries again next time the app opens
}
setTimeout(saveFish, 4000);
function pFish(r, E) {
  const F = fishOf(r), loose = /(^|, |and )(sunfish|catfish)/i.test(r.fish.species);
  E.innerHTML = `<h2>${MONTHS[now.getMonth()]}: what to expect</h2><p>${SEASON[now.getMonth()]}</p><h2>What's here</h2><p>${esc(r.fish.species)}.</p>${F.length ? `<div class="fish">${F.map(f => `<figure><div${f[4] ? ' class="ph"' : ""}><img src="${f[2]}" alt="${esc(f[0])}" decoding="async"></div><figcaption><b>${esc(f[0])}</b>${esc(f[3])}</figcaption></figure>`).join("")}</div>${loose ? `<p class="small mute">Where the list only says sunfish or catfish, the pictures show common kinds.</p>` : ""}` : ""}<p>${esc(r.fish.notes)}</p>${r.fish.reg ? `<div class="note">${esc(r.fish.reg)}</div>` : ""}<div class="pb"><a target="_blank" rel="noopener" href="${{MO: "https://mdc.mo.gov/fishing", AR: "https://www.agfc.com/fishing/", OK: "https://www.wildlifedepartment.com/fishing"}[r.state]}">Rules and licenses</a></div>${F.length ? `<p class="small mute">Pictures from <a target="_blank" rel="noopener" href="https://commons.wikimedia.org/wiki/Category:Duane_Raver">Wikimedia Commons</a>: Duane Raver and others, U.S. Fish and Wildlife Service.${F.some(f => f[0] === "Ozark bass") ? ` Ozark bass by <a target="_blank" rel="noopener" href="https://commons.wikimedia.org/wiki/File:Ambloplites_constellatus.jpg">kristofz</a>, <a target="_blank" rel="noopener" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.` : ""} Check the rules before you keep a fish.</p>` : ""}`;
  E.querySelectorAll(".fish img").forEach(m => m.onerror = () => { m.parentNode.textContent = PREVIEW ? "Picture shows in the phone app" : "Picture needs a signal the first time"; });
}
const STORY = {r: ["On record", "good"], n: ["On record, but near the river", "na"], l: ["Legend", "low"]};
function pStory(r, E) {
  const x = DATA.story[r.id];
  if (!x) { E.innerHTML = `<h2>No confirmed story yet</h2><p>We haven't confirmed one for this river yet, so this is blank instead of a guess. The county historical society or library is the best place to ask.</p>`; return; }
  const one = y => { const [name, cls] = STORY[y.k]; return `<h2>${esc(y.t)}</h2><div class="st ${cls}">${name}</div><p>${esc(y.s)}</p>${y.v ? `<p><b>What you can see:</b> ${esc(y.v)}</p>` : ""}<p class="small mute">Checked ${esc(y.d || "December 2026")}. Sources: ${y.src.map(([t, u]) => `<a target="_blank" rel="noopener" href="${esc(u)}">${esc(t)}</a>`).join(", ")}.</p>`; };
  E.innerHTML = `${[x, ...(x.more || [])].map(one).join("")}<div class="note">Leave relics where they are, and ask before you cross private land.</div>`;
}
function vMap() {
  V.innerHTML = `<div id="amap" class="map" style="margin:0;height:calc(100dvh - var(--tab))"></div>`; V.style.paddingBottom = "0";
  const m = mkMap("amap"), all = L.featureGroup().addTo(m), spots = L.layerGroup(), names = L.layerGroup(), showNames = () => m.getZoom() >= 9 ? names.addTo(m) : names.remove(); m.on("zoomend", showNames);
  for (const r of DATA.rivers) { const c = {good: "#1f9a63", low: "#d9901a", high: "#c8412b", na: "#2b7fa3"}[rating(r.gauges[0][0]).cls];
    L.polyline(r.line, {color: c, weight: 6}).addTo(all).bindPopup(`<b>${esc(r.name)}</b><br>${rating(r.gauges[0][0]).text}<a class="btn" href="#${r.id}">Open river</a>`);
    L.marker(r.line[r.line.length >> 1], {icon: L.divIcon({className: "nm", iconSize: null, html: `<span>${esc(r.name.replace(/ (River|Creek|National River|of the White)$/, "").replace(" National", ""))}</span>`})}).addTo(names).on("click", () => { location.hash = r.id; });
    for (const p of r.pts.filter(canUse)) L.circleMarker(p.ll, {radius: 5, color: "#fff", weight: 1.5, fillColor: COL[p.type], fillOpacity: 1}).addTo(spots).bindPopup(`<b>${esc(p.name)}</b><br>${esc(r.name)}, mile ${p.mi}<a class="btn" href="#${r.id}">Open river</a>`); }
  flow(m, DATA.rivers);
  m.on("zoomend", () => m.getZoom() >= 11 ? spots.addTo(m) : spots.remove());
  m.fitBounds(all.getBounds(), {padding: [28, 28]});
  if (here) L.marker(here, {icon: L.divIcon({className: "me", iconSize: [22, 22]})}).addTo(m);
}

/* ---------- on the water ---------- */
let trip = store.get("active", null), ready = store.get("ready", null), watch = null, lock = null, gps = null, gpsErr = "", fm = null, meDot = null, trk = null, alerted = {};
function startGPS() {
  if (watch != null || !navigator.geolocation) { if (!navigator.geolocation) gpsErr = "This device has no GPS available here."; return; }
  watch = navigator.geolocation.watchPosition(onFix, e => { gpsErr = e.code === 1 ? "Location is turned off for this app. Allow it in your phone's settings." : "Looking for GPS. Hold the phone where it can see the sky."; paintHud(); }, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
  awake();
}
async function awake() { try { if (trip && "wakeLock" in navigator && document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen"); } catch {} }
function stopGPS() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; lock?.release?.().catch(() => {}); lock = null; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { awake(); if (Date.now() - (LV.got || 0) > 6e5) loadLevels(); } });
function onFix(p) {
  gpsErr = ""; const ll = [p.coords.latitude, p.coords.longitude], t = p.timestamp || Date.now(); here = ll; gps = {ll, acc: p.coords.accuracy, t};
  if (trip && p.coords.accuracy < 60) { const q = trip.track.at(-1), d = q ? hav(q, ll) : 0;
    if (!q || d > .012) { if (q) trip.dist += d; trip.track.push([+ll[0].toFixed(5), +ll[1].toFixed(5), t]); if (trip.track.length > 4000) trip.track = trip.track.filter((_, i) => i % 2 === 0 || i > 3990); store.set("active", trip); } }
  paintHud();
}
function status() {
  const r = R[trip.r], a = r.pts[trip.a], b = r.pts[trip.b]; if (!gps) return {r, a, b};
  const L_ = locate(r, gps.ll), onRiver = L_.off < .35, mi = L_.mi, left = b.mi - mi;
  // pace over the last 30 minutes of track, once there is enough to trust
  let sp = pace, own = false; const tr = trip.track, e = tr.at(-1), s = e && tr.find(x => e[2] - x[2] < 18e5);
  if (s && e[2] - s[2] > 6e5) { const v = (locate(r, e).mi - locate(r, s).mi) / ((e[2] - s[2]) / 36e5); if (v > .5 && v < 8) { sp = v; own = true; } }
  const next = r.pts.filter(p => p.mi > mi - .05 && p.mi <= b.mi && (p === b || risky(p) || p.type !== "private")).sort((x, y) => x.mi - y.mi)[0];
  const haz = r.pts.filter(p => p.mi > mi - .05 && p.mi <= b.mi && risky(p)).sort((x, y) => x.mi - y.mi)[0];
  return {r, a, b, onRiver, off: L_.off, mi, left, sp, own, next, haz};
}
function vFloat() {
  if (trip) { V.innerHTML = `<div id="fmap" class="map fmap"></div><div id="next"></div><section class="hud" id="hud"></section><div class="pad"><div class="two"><button class="btn alt" data-act="where">Send my location</button><button class="btn red" data-act="end">End float</button></div><p class="small mute">Keep the app open to track. Phones pause GPS when an app is closed or the screen is off, so this keeps your screen on. Bring a power bank and a dry bag. Hazard spots are placed by river mile and can be off, so always look ahead.</p></div>`;
    const r = R[trip.r], a = r.pts[trip.a], b = r.pts[trip.b]; fm = mkMap("fmap"); line(fm, r.line, {color: "#2b8cbe", weight: 4}); const g = line(fm, floatLine(r, a, b), {color: "#f4b942", weight: 7}); flow(fm, [r], r.pts.map(p => p.ll)); dots(fm, r, a, b); trk = line(fm, trip.track.map(x => [x[0], x[1]]), {color: "#1b74e4", weight: 4}); meDot = null; fm.fitBounds(g.getBounds(), {padding: [20, 20]}); startGPS(); paintHud(); return; }
  const r = ready && R[ready.r];
  V.innerHTML = `<div class="top"><h1>On the water</h1><p class="mute">Follow your float by GPS: miles to the take-out, when you'll get there, and what's coming up. It works without cell service.</p></div><div class="pad">${r ? (() => { const a = r.pts[ready.a], b = r.pts[ready.b], t = rating(gaugeFor(r, a.mi)); return `<h2>${esc(r.name)}</h2><p>${esc(a.name)} to ${esc(b.name)}</p><div class="facts"><div><b>${(b.mi - a.mi).toFixed(1)}</b><span>river miles</span></div><div><b>${dur((b.mi - a.mi) / pace)}</b><span>at ${pace} mph</span></div><div><b class="${t.cls}" style="font-size:18px">${t.text}</b></div></div>${t.cls === "high" ? `<div class="warn"><b>The river is too high.</b> Don't launch.</div>` : ""}<button class="btn sand" data-act="start">Start float</button>${mapBox(r)}<div class="two"><a class="btn alt" href="#${r.id}">Change it</a><button class="btn alt" data-act="share">Share plan</button></div>`; })() : `<div class="note">Pick a river and plan a float first. Then tap <b>Use this float on the water</b> and it shows up here.</div><a class="btn" href="#rivers">Choose a river</a>`}</div>`;
}
function paintHud() {
  const H = document.getElementById("hud"), N = document.getElementById("next"); if (!trip || !H) return;
  const s = status(), el = (Date.now() - trip.start) / 36e5;
  if (!gps) { H.innerHTML = `<h3>${esc(s.r.name)}</h3><p>${esc(gpsErr || "Finding you…")}</p>`; N.innerHTML = ""; return; }
  if (!meDot) { meDot = L.marker(gps.ll, {icon: L.divIcon({className: "me", iconSize: [22, 22]})}).addTo(fm); if (s.onRiver) fm.setView(gps.ll, 14); } else { meDot.setLatLng(gps.ll); if (s.onRiver) fm.panTo(gps.ll); }
  trk.setLatLngs(trip.track.map(x => [x[0], x[1]]));
  const weak = gps.acc > 60 ? `<p class="small">Weak GPS, within ${Math.round(gps.acc * 3.28)} ft.</p>` : gpsErr ? `<p class="small">${esc(gpsErr)} Last fix ${clock(gps.t)}.</p>` : "";
  if (!s.onRiver) { N.innerHTML = ""; H.innerHTML = `<h3>You're ${s.off < 10 ? s.off.toFixed(1) : Math.round(s.off)} miles from the ${esc(s.r.name)}</h3><p>River miles start counting when you reach the water.</p>${weak}`; return; }
  const n = s.haz && s.haz.mi - s.mi < 1.5 ? s.haz : s.next, hz = n && risky(n), d = n ? Math.max(0, n.mi - s.mi) : 0;
  N.innerHTML = s.left <= -.15 ? `<div class="next haz"><b>You may have passed your take-out</b>${esc(s.b.name)} was about ${(-s.left).toFixed(1)} miles back.</div>` : n ? `<div class="next${hz ? " haz" : ""}"><b>${d < .1 ? "Right about here" : `In ${d.toFixed(1)} miles`}: ${esc(n.name)}</b>${esc(n === s.b && !hz ? "Your take-out" : n.note)}</div>` : "";
  if (hz && d < .75 && !alerted[n.i]) { alerted[n.i] = 1; navigator.vibrate?.([300, 150, 300, 150, 300]); }
  const set = sun(s.b.ll).set, eta = Date.now() + Math.max(0, s.left) / s.sp * 36e5, dark = s.left > .1 && eta > set - 36e5 && Date.now() < set + 6 * 36e5 ? `<p><b>${eta > set ? "You'll reach the take-out after dark." : "You'll reach the take-out close to dark."}</b> Sunset is ${central(set)}. Keep stops short.</p>` : "";
  H.innerHTML = `<div class="big">${Math.max(0, s.left).toFixed(1)} <small>miles to take-out</small></div><div class="facts"><div><b>${s.left > 0 ? clock(Date.now() + s.left / s.sp * 36e5) : "Now"}</b><span>arrive at ${s.sp.toFixed(1)} mph${s.own ? ", your pace" : ""}</span></div><div><b>${s.mi.toFixed(1)}</b><span>river mile, about</span></div><div><b>${dur(el)}</b><span>${trip.dist.toFixed(1)} mi tracked</span></div></div>${dark}${weak}`;
}
setInterval(() => { if (route === "float") paintHud(); }, 30000);

/* ---------- trips and safety ---------- */
let saved = store.get("saved", []), log = store.get("log", []);
function vTrips() {
  const tot = log.reduce((s, x) => s + x.dist, 0);
  V.innerHTML = `<div class="top"><h1>My trips</h1></div><div class="pad">${log.length ? `<div class="facts"><div><b>${log.length}</b><span>${log.length === 1 ? "float" : "floats"}</span></div><div><b>${tot.toFixed(1)}</b><span>miles tracked</span></div><div><b>${new Set(log.map(x => x.r)).size}</b><span>of ${DATA.rivers.length} rivers</span></div></div>` : ""}
  <h2>Saved plans</h2>${saved.map((x, i) => { const r = R[x.r]; return `<div class="tl"><h3>${esc(r.name)}</h3><div class="st ${rating(gaugeFor(r, r.pts[x.a].mi)).cls}">${rating(gaugeFor(r, r.pts[x.a].mi)).text}</div><p>${esc(r.pts[x.a].name)} to ${esc(r.pts[x.b].name)}, ${(r.pts[x.b].mi - r.pts[x.a].mi).toFixed(1)} mi</p><div class="pb"><button data-open="${i}">Open</button><button data-del="saved" data-i="${i}">Remove</button></div></div>`; }).join("") || `<p class="mute">Nothing saved yet. Plan a float and tap Save trip.</p>`}
  ${CAN_SAVE ? `<h2>Offline maps</h2>${Object.entries(mapsKept).filter(([id]) => R[id]).map(([id, k]) => `<div class="tl"><h3>${esc(R[id].name)}</h3><p>${mapDone(id) ? "Saved" : `${Math.floor(k.n / k.of * 100)}% saved`}, ${mb(k.kb)}</p><div class="pb"><a href="#${id}">Open</a><button data-act="dropmap" data-r="${id}">Remove</button></div></div>`).join("") || `<p class="mute">None yet. Open a river and tap Get me ready.</p>`}` : ""}
  <h2>Float log</h2>${log.map((x, i) => `<div class="tl"><h3>${esc(R[x.r].name)}</h3><p>${new Date(x.start).toLocaleDateString([], {weekday: "short", month: "short", day: "numeric", year: "numeric"})}, ${x.dist.toFixed(1)} mi in ${dur((x.end - x.start) / 36e5)}</p><label for="n${i}" class="small">Notes</label><input type="text" id="n${i}" data-note="${i}" value="${esc(x.note)}" placeholder="Fish caught, trees down, who came"><div class="pb"><button data-del="log" data-i="${i}">Delete</button></div></div>`).join("") || `<p class="mute">Your finished floats show up here.</p>`}
  <p class="small mute">Trips are kept only on this phone. Deleting the app deletes them.</p></div>`;
}
const GEAR = ["Life jacket for everyone, worn", "Paddle, plus a spare", "Phone in a waterproof case", "Power bank", "Drinking water and food", "Whistle", "First aid kit", "Dry clothes in a dry bag", "Throw rope", "Car keys clipped in"];
function vSafety() {
  const c = store.get("gear", {});
  V.innerHTML = `<div class="top"><h1>Safety</h1></div><div class="pad"><a class="btn red" href="tel:911">Call 911</a><div class="note" id="wh"><b>Where am I?</b><p>${here ? `${here[0].toFixed(5)}, ${here[1].toFixed(5)}` : "Tap below to get coordinates you can read to 911. This works without cell service."}</p></div><div class="two"><button class="btn alt" data-act="fix">Get my coordinates</button><button class="btn alt" data-act="where">Send my location</button></div>
  <h2>Know before you go</h2><div class="warn"><b>Low-water bridges and dams kill good swimmers.</b> Water can pin you against them. Get out well upstream and carry around.</div><p>Stay off high, muddy or rising water. If a creek starts to rise, get out and move to high ground.</p><p>Stay clear of downed trees. Current pushes boats and people into the branches.</p><p>If you flip, get upstream of your boat, float on your back with your feet downstream, and work toward shore. Don't stand up in fast water.</p><p>In cold months, dress for the water temperature, not the air.</p><p>Tell someone your plan and when to call for help. <b>Share plan</b> on any float does this.</p>
  <h2>Gear check</h2>${GEAR.map((g, i) => `<label class="ck"><input type="checkbox" data-gear="${i}"${c[i] ? " checked" : ""}>${g}</label>`).join("")}<div class="two"><button class="btn alt" data-act="clear">Clear checks</button></div>
  <h2>Share the app</h2><p>Know someone who floats? Send them the app.</p><button class="btn" data-act="tell">Share this app</button>
  <h2>About this app</h2><p class="small mute">Water levels come from the U.S. Geological Survey and are provisional. Forecasts come from the National Weather Service. Rivers and maps are from OpenStreetMap contributors (ODbL). Saved offline maps are from the U.S. Geological Survey. Most floatable ranges are rules of thumb from paddlers. Any of this can be wrong or out of date, and none of it promises a float is safe. Check conditions yourself.</p></div>`;
}

/* ---------- sharing ---------- */
async function share(text) { if (navigator.share) { try { await navigator.share({text}); return; } catch (e) { if (e.name === "AbortError") return; } } try { await navigator.clipboard.writeText(text); toast("Copied. Paste it into a text message."); } catch { toast("Sharing isn't available here."); } }
const appLink = h => PREVIEW ? "" : location.origin + location.pathname + (h ? "#" + h : ""); // the preview has no address to share
function sharePlan() { const r = R[route], x = r ? planOf(r) : ready && {a: R[ready.r].pts[ready.a], b: R[ready.r].pts[ready.b]}, q = r || R[ready.r]; const h = (x.b.mi - x.a.mi) / pace;
  share(`Float plan: ${q.name}\nPut in: ${x.a.name} (${x.a.ll.join(", ")})\nTake out: ${x.b.name} (${x.b.ll.join(", ")})\nAbout ${(x.b.mi - x.a.mi).toFixed(1)} river miles, ${dur(h)} of floating plus stops.\nI'll text you when I'm off the water. If you don't hear from me, call 911 and give them this.${PREVIEW ? "" : `\n\nSee this float in Ozark Float Guide: ${appLink(`${q.id}/${x.a.mi}/${x.b.mi}`)}`}`); }
const fixOnce = () => new Promise((ok, no) => { if (!navigator.geolocation) return no(Error("none")); navigator.geolocation.getCurrentPosition(p => { here = [p.coords.latitude, p.coords.longitude]; ok(here); }, no, {enableHighAccuracy: true, timeout: 20000, maximumAge: 60000}); });
const noGPS = () => toast("Couldn't get your location. Check that location is allowed for this app.");

/* ---------- routing and events ---------- */
function render(keep) {
  const y = scrollY; bm = null; stopRide(); maps.forEach(m => m.remove()); maps = []; fm = null; V.style.paddingBottom = "";
  const f = location.hash.match(/^#([a-z-]+)\/([\d.]+)\/([\d.]+)$/);
  if (f) { const r = R[f[1]], at = m => r?.pts.find(p => p.mi === +m && canUse(p)), a = at(f[2]), b = at(f[3]); if (a && b && b.mi > a.mi) { plans[r.id] = [a.i, b.i]; store.set("plans", plans); } history.replaceState(null, "", r ? "#" + r.id : "#rivers"); }
  const h = location.hash.slice(1); if (!keep && h !== route && R[h]) part = "plan"; route = R[h] || /^(map|float|trips|safety)$/.test(h) ? h : "rivers";
  R[route] ? vRiver(R[route]) : ({rivers: vRivers, map: vMap, float: vFloat, trips: vTrips, safety: vSafety})[route]();
  document.querySelectorAll("#tabs a").forEach(a => { const on = a.hash === "#" + (R[route] ? "rivers" : route); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  scrollTo(0, keep ? y : 0);
}
const setPlan = (r, k, i) => { const p = planOf(r), s = [p.a.i, p.b.i]; s[k] = i; plans[r.id] = s; store.set("plans", plans); };
addEventListener("hashchange", () => render());
V.addEventListener("input", e => { if (e.target.id !== "find") return; find = e.target.value; if (find && filter !== "all") { filter = "all"; render(true); } else paintFind(); });
V.addEventListener("change", e => { const t = e.target;
  if (t.dataset.pick) { bikeSel = 0; setPlan(R[route], +t.dataset.pick, +t.value); render(true); }
  if (t.id === "pace") { pace = +t.value; store.set("pace", pace); render(true); }
  if (t.dataset.gear) { const c = store.get("gear", {}); c[t.dataset.gear] = t.checked; store.set("gear", c); }
  if (t.dataset.note) { log[+t.dataset.note].note = t.value; store.set("log", log); toast("Note saved"); }
});
V.addEventListener("click", async e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset, r = R[route];
  if (d.filter) { if (/^(near|home)$/.test(d.filter) && !near && !await findNear(true)) return; filter = d.filter; if (route === "rivers") render(true); }
  if (d.part) { part = d.part; render(true); }
  if (d.set) { setPlan(r, +d.set, +d.i); toast(d.set === "0" ? "Put-in set" : "Take-out set"); render(true); }
  if (d.open) { const x = saved[+d.open]; plans[x.r] = [x.a, x.b]; store.set("plans", plans); location.hash = x.r; }
  if (d.del) { if (b.textContent !== "Tap again to confirm") { b.textContent = "Tap again to confirm"; return; } const L_ = d.del === "log" ? log : saved; L_.splice(+d.i, 1); store.set(d.del, L_); render(true); }
  if (d.bike) { bikeSel = +d.bike; stopRide(); render(true); }
  const A = {
    bike: () => { part = "bike"; bikeSel = 0; render(true); document.querySelector(".jump").scrollIntoView(); },
    ride: () => { if (bikeWatch != null) { stopRide(); b.textContent = "Follow my ride"; return; } if (!navigator.geolocation) return noGPS(); b.textContent = "Stop following"; bikeWatch = navigator.geolocation.watchPosition(onRide, () => { noGPS(); stopRide(); b.textContent = "Follow my ride"; }, {enableHighAccuracy: true, maximumAge: 4000, timeout: 30000}); },
    pack: () => pack(R[d.r]),
    stopmap: () => job?.ac.abort(),
    dropmap: () => { if (b.textContent !== "Tap again to confirm") { b.textContent = "Tap again to confirm"; return; } dropMap(d.r); },
    refresh: () => loadLevels(true),
    locate: () => findNear(true),
    ready: () => { if (trip) return toast("Finish your current float first."); const p = planOf(r); ready = {r: r.id, a: p.a.i, b: p.b.i}; store.set("ready", ready); location.hash = "float"; },
    save: () => { const p = planOf(r); if (saved.some(x => x.r === r.id && x.a === p.a.i && x.b === p.b.i)) return toast("Already saved in My trips"); saved.unshift({r: r.id, a: p.a.i, b: p.b.i}); toast(store.set("saved", saved) ? "Saved to My trips" : "Couldn't save on this device"); },
    share: sharePlan,
    tell: () => PREVIEW ? toast("Sharing works in the phone app") : share(`Ozark Float Guide: live river levels, access points, hazards and GPS for ${DATA.rivers.length} Ozark and Missouri rivers. Free. ${appLink()}`),
    start: () => { trip = {...ready, start: Date.now(), dist: 0, track: []}; alerted = {}; store.set("active", trip); render(); },
    end: () => { if (b.textContent !== "Tap again to end") { b.textContent = "Tap again to end"; return; } log.unshift({r: trip.r, a: trip.a, b: trip.b, start: trip.start, end: Date.now(), dist: trip.dist, note: ""}); store.set("log", log); trip = null; store.set("active", null); stopGPS(); location.hash = "trips"; toast("Float saved to your log"); },
    where: async () => { try { const l = await fixOnce(); share(`I'm here: ${l[0].toFixed(5)}, ${l[1].toFixed(5)}\nhttps://maps.google.com/?q=${l[0].toFixed(5)},${l[1].toFixed(5)}`); } catch { noGPS(); } },
    fix: async () => { b.textContent = "Finding you…"; try { await fixOnce(); } catch { noGPS(); } render(true); },
    clear: () => { store.set("gear", {}); render(true); }
  };
  if (d.act) A[d.act]();
});
render();
if (CAN_SAVE) checkMaps();
if (trip) startGPS();
// Once someone has turned distances on, keep them current as they travel.
const relocate = () => { if (near && !trip && document.visibilityState === "visible" && Date.now() - near.t > 10 * 60000) findNear(false); };
relocate(); document.addEventListener("visibilitychange", relocate);
loadLevels(); setInterval(() => { if (document.visibilityState === "visible") loadLevels(); }, 15 * 60000);
// Get new versions by itself: check on open and whenever the app comes back to the front, then reload once.
if ("serviceWorker" in navigator && !PREVIEW && (location.protocol === "https:" || location.hostname === "localhost")) {
  const had = !!navigator.serviceWorker.controller; let done = false, waiting = false;
  const swap = () => { if (done) return; if (trip || job || packing) { waiting = true; return; } done = true; location.reload(); }; // never during a float or a map save
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) swap(); });
  navigator.serviceWorker.register("sw.js", {updateViaCache: "none"}).then(r => { const chk = () => { if (document.visibilityState === "visible") { r.update().catch(() => {}); if (waiting) swap(); } }; chk(); document.addEventListener("visibilitychange", chk); }).catch(() => {});
}
}
