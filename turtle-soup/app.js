{
// ===== 서버 설정 =====
// anon 키는 공개용 키입니다. 정답과 AI 키는 서버(Edge Function)에만 있습니다.
const API = "https://jewiralxeamuitlyrpfw.supabase.co/functions/v1/turtle-soup";
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impld2lyYWx4ZWFtdWl0bHlycGZ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyNDM0NzQsImV4cCI6MjEwNzgxOTQ3NH0.zT_co7BMMh3Q1iDrWAU8YjtH7bbhFfWYHUpFhKhHFmA";

const LABEL = {YES:"네, 그렇습니다.", NO:"아니오, 그렇지 않습니다.", MAYBE:"아니오, 그렇지 않습니다.", IRRELEVANT:"중요하지 않습니다.", INVALID:"예/아니오로 답할 수 있는 질문으로 물어봐 주세요."};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const store = {
  get(k, d){ try{ const v = JSON.parse(localStorage.getItem(k)); return v ?? d }catch(e){ return d } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
};

// 기기 ID: 처음 실행할 때 한 번 만들어 저장
const newId = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
// 저장 강화: 기기 ID와 진행 상태를 여러 곳에 겹쳐 저장하고, 하나라도 남아 있으면 되살린다
//  - localStorage, 쿠키(기기 ID만), IndexedDB, 안드로이드 앱 전용 저장소(Preferences)
const PREF = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
const cookie = {
  get(k){ const m = document.cookie.match(new RegExp("(?:^|; )" + k + "=([^;]*)")); return m ? decodeURIComponent(m[1]) : null },
  set(k, v){ try{ document.cookie = `${k}=${encodeURIComponent(v)}; max-age=34560000; path=/; SameSite=Lax` }catch(e){} }
};
const idb = (() => {
  let dbp = null;
  const open = () => dbp ||= new Promise((ok, no) => {
    try { const r = indexedDB.open("turtle-soup", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) } catch(e){ no(e) }
  });
  const tx = (mode, fn) => open().then(db => new Promise((ok, no) => { const t = db.transaction("kv", mode); const q = fn(t.objectStore("kv")); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error) }));
  return { get: k => tx("readonly", s => s.get(k)).catch(() => null), set: (k, v) => tx("readwrite", s => s.put(v, k)).catch(() => {}) };
})();
const withTimeout = (pr, ms) => Promise.race([pr, new Promise(r => setTimeout(() => r(null), ms))]);
const prefGet = k => PREF ? PREF.get({key: k}).then(r => r && r.value ? JSON.parse(r.value) : null).catch(() => null) : Promise.resolve(null);
const backup = (k, v) => { idb.set(k, v); if (PREF) PREF.set({key: k, value: JSON.stringify(v)}).catch(() => {}) };

let device = store.get("ts_device", null) || cookie.get("ts_device");
const DEF_L = {curId:null, lastId:null, seenRules:false, seenCoach:false, p:{}};
let L = store.get("ts_local2", null);
// 로컬 상태: 지금 보는 문제, 안내 확인 여부, 문제별 힌트·별·진실
const local = id => (L.p[id] ||= {hints:0, hintText:[], stars:0, truth:""});
const saveL = () => { store.set("ts_local2", L); backup("ts_local2", L) };
const saveDevice = () => { store.set("ts_device", device); cookie.set("ts_device", device); backup("ts_device", device) };
// 앱 시작 때 한 번: 비어 있는 저장소는 다른 곳의 사본으로 채움
async function restoreStorage() {
  const [pDev, pL, iDev, iL] = await withTimeout(Promise.all([prefGet("ts_device"), prefGet("ts_local2"), idb.get("ts_device"), idb.get("ts_local2")]), 1500) || [];
  device = pDev || device || iDev || newId();   // 안드로이드 앱 저장소를 가장 믿음
  L = {...DEF_L, ...(L || pL || iL || {})};
  saveDevice(); saveL();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist() } catch(e){}
}

let PUZ = store.get("ts_puzzles", []);   // 마지막으로 받은 문제 목록(오프라인 표시용)
let PROG = {}, LIMIT = {MAX_Q:20, MAX_TRY:3}, LOG = [];
let busy = false, cur = null;              // cur = 지금 문제 객체

async function call(action, extra = {}) {
  let res;
  try {
    res = await fetch(API, {method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer " + ANON, apikey: ANON},
      body: JSON.stringify({action, device, ...extra})});
  } catch (e) { throw {code:"offline", message:"인터넷 연결을 확인해 주세요."} }
  let data = null; try { data = await res.json() } catch (e) {}
  if (!res.ok || !data || data.error) throw (data && data.error) || {code:"server", message:"서버 오류가 발생했어요."};
  return data;
}

const progOf = id => PROG[id] || {used:0, tries:0, solved:false, revealed:false};
const done = () => cur && (progOf(cur.id).solved || progOf(cur.id).revealed);
const starsFor = (used, hints) => used <= 10 && hints === 0 ? 3 : used <= 16 && hints <= 1 ? 2 : 1;
// 그림: 생성 이미지가 있으면 사진, 없으면 기본 일러스트(SVG)
const picHTML = (p, fit = "slice") => p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.title)} 장면" loading="lazy" decoding="async">`
  : String(p.art || "").replace("<svg ", `<svg preserveAspectRatio="xMidYMid ${fit}" `);
const teaser = p => p.blurb || String(p.situation || "").split(/(?<=[.!?。])\s/)[0];

// ===== 홈 =====
function renderHome() {
  const box = $("cards");
  $("boot").hidden = PUZ.length > 0;
  const lp = PUZ.find(p => p.id === L.lastId), lpr = lp && progOf(lp.id);
  const cont = lp && lpr.used && !lpr.solved && !lpr.revealed
    ? `<button class="cont" data-id="${esc(lp.id)}"><div class="cthumb">${picHTML(lp)}</div><div class="ctext"><b>이어하기</b><span>${esc(lp.title)}</span><small>질문 ${lpr.used}/${LIMIT.MAX_Q} 사용</small></div><span class="carrow">›</span></button>` : "";
  box.innerHTML = cont + PUZ.map(p => {
    const pr = progOf(p.id), lc = L.p[p.id];
    const badge = pr.solved ? `<span class="badge done">해결 ${"★".repeat((lc && lc.stars) || 1)}</span>`
      : pr.revealed ? `<span class="badge">진실 확인</span>`
      : pr.used ? `<span class="badge">진행 중 · ${pr.used}/${LIMIT.MAX_Q}</span>` : "";
    return `<button class="card" data-id="${esc(p.id)}"><div class="thumb">${picHTML(p)}${badge}</div>
      <div class="cbody"><div class="cmeta"><span class="tag">${esc(p.diff)}</span></div><h2>${esc(p.title)}</h2><p>${esc(teaser(p))}</p></div></button>`;
  }).join("");
}
function showHome(push = true) {
  cur = null; hide(); closeCoach(); closeViewer();
  if (L.curId) { L.curId = null; saveL() }
  $("game").hidden = true; $("home").hidden = false;
  if (push && location.hash) history.pushState(null, "", location.pathname + location.search);
  renderHome(); window.scrollTo(0, 0);
}

// ===== 문제 화면 =====
async function openGame(id, push = true) {
  const p = PUZ.find(x => x.id === id); if (!p) return showHome(false);
  cur = p; L.curId = id; L.lastId = id; saveL(); LOG = []; $("ai").value = ""; $("res").hidden = true; note("");
  $("home").hidden = true; $("game").hidden = false;
  if (push) history.pushState(null, "", "#p-" + id);
  window.scrollTo(0, 0); render();
  if (!L.seenCoach) { L.seenCoach = true; saveL(); setTimeout(showCoach, 350) }
  await loadLog();
}
function render() {
  if (!cur) return;
  const p = cur, pr = progOf(p.id), idx = PUZ.indexOf(p);
  const isScene = p.image_url || /<img/.test(p.art || "");
  $("pic").innerHTML = picHTML(p) + (isScene ? '<span class="pichint">눌러서 확대 · 단서 찾기</span>' : "") + `<button class="zoom" id="bZoom" aria-label="그림 크게 보기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button>`;
  $("diff").textContent = p.diff;
  $("num").textContent = `${idx + 1} / ${PUZ.length}`;
  $("title").textContent = p.title;
  $("sit").textContent = p.situation;
  const left = LIMIT.MAX_Q - pr.used;
  $("status").textContent = pr.solved ? "해결 완료" : pr.revealed ? "진실 확인함" : `남은 질문 ${left}`;
  const log = $("log"); log.innerHTML = "";
  if (!LOG.length) { const e = document.createElement("div"); e.className = "empty"; e.textContent = "첫 질문을 해 보세요. 사람, 장소, 이유를 하나씩 좁혀 가면 좋아요."; log.append(e) }
  LOG.forEach(x => {
    const q = document.createElement("div"); q.className = "q"; q.textContent = x.question; log.append(q);
    const a = document.createElement("div"); a.className = "a " + (x.answer || "wait");
    if (x.answer) { a.innerHTML = "<i></i><span></span>"; a.querySelector("span").textContent = LABEL[x.answer] || "" }
    else a.innerHTML = '<span class="typing" aria-label="사회자가 생각하는 중"><b></b><b></b><b></b></span>';
    log.append(a);
  });
  const closed = done() || left <= 0;
  $("qi").disabled = closed; $("qs").disabled = closed || busy;
  $("qi").placeholder = done() ? "끝난 문제입니다" : left <= 0 ? "질문을 모두 썼어요. ✓ 버튼으로 정답을 제출하세요" : "예/아니오로 답할 수 있는 질문";
}
const note = msg => { const n = $("note"); n.hidden = !msg; n.textContent = msg || "" };
const scrollEnd = () => window.scrollTo({top: document.body.scrollHeight, behavior: "smooth"});

async function loadList() {
  try {
    const d = await call("list");
    PUZ = d.puzzles; PROG = d.progress || {}; LIMIT = d.limits || LIMIT;
    store.set("ts_puzzles", PUZ);
    if (cur) cur = PUZ.find(x => x.id === cur.id) || cur;
  } catch (e) {
    if (!PUZ.length) { $("bootMsg").textContent = e.message; $("retry").hidden = false }
  }
}
async function loadLog() {
  if (!cur) return;
  const id = cur.id;
  try {
    const d = await call("log", {puzzle: id});
    if (!cur || cur.id !== id) return;
    LOG = d.log; if (d.progress) PROG[id] = d.progress;
  } catch (e) { note(e.message) }
  render();
}

async function ask(e) {
  e.preventDefault();
  const q = $("qi").value.trim();
  if (!q || busy || done() || !cur) return;
  busy = true; $("qi").value = ""; grow();
  const id = cur.id, item = {question: q, answer: null};
  LOG.push(item); render(); scrollEnd();
  try {
    const d = await call("ask", {puzzle: id, question: q});
    item.answer = d.answer;
    PROG[id] = {...progOf(id), used: d.used};
  } catch (err) {
    LOG.splice(LOG.indexOf(item), 1);
    $("qi").value = q; grow();       // 실패하면 질문을 되돌려 놓음
    note(err.message);
  }
  busy = false; render(); scrollEnd();
}
function grow(){ const t = $("qi"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 120) + "px" }

// ===== 아래에서 올라오는 창 =====
let open = null;
function show(id){ if (open) open.classList.remove("on"); open = $(id); open.classList.add("on"); $("scrim").classList.add("on") }
function hide(){ if (open) open.classList.remove("on"); open = null; $("scrim").classList.remove("on") }

function drawHints() {
  const p = cur, lc = local(p.id), box = $("hintBox"); box.innerHTML = "";
  for (let i = 0; i < (p.hint_count || 3); i++) {
    const d = document.createElement("div"); d.className = "hint";
    const s = document.createElement("small"); s.textContent = `힌트 ${i + 1}`; d.append(s);
    if (i < lc.hints) { const t = document.createElement("div"); t.textContent = lc.hintText[i] || ""; d.append(t) }
    else if (i === lc.hints) { const b = document.createElement("button"); b.className = "lock"; b.id = "openHint"; b.textContent = "탭해서 열기"; d.append(b) }
    else { const t = document.createElement("div"); t.style.color = "var(--sub)"; t.textContent = "이전 힌트를 먼저 여세요"; d.append(t) }
    box.append(d);
  }
}
async function openHint() {
  const p = cur, lc = local(p.id), b = $("openHint"); b.disabled = true; b.textContent = "여는 중…";
  try { const d = await call("hint", {puzzle: p.id, index: lc.hints}); lc.hintText[lc.hints] = d.hint; lc.hints++; saveL() }
  catch (e) { b.disabled = false; b.textContent = e.message + " (다시 탭)"; return }
  drawHints();
}
function drawAns() {
  const pr = progOf(cur.id); $("left").textContent = LIMIT.MAX_TRY - pr.tries;
  $("bSubmit").disabled = done() || pr.tries >= LIMIT.MAX_TRY;
}
async function submit() {
  const g = $("ai").value.trim(); const p = cur;
  if (!g || done()) return;
  const b = $("bSubmit"), res = $("res"); b.disabled = true; b.textContent = "채점 중…"; res.hidden = true;
  try {
    const d = await call("judge", {puzzle: p.id, guess: g});
    PROG[p.id] = {...progOf(p.id), tries: d.tries, solved: d.correct};
    if (d.correct) {
      const lc = local(p.id); lc.stars = starsFor(progOf(p.id).used, lc.hints); lc.truth = d.truth; saveL();
      b.textContent = "제출하기"; finish(true); return;
    }
    res.hidden = false;
    res.innerHTML = `<b>아직 진실에 닿지 않았어요.</b><div style="color:var(--sub);font-size:14px">핵심 포인트 ${d.total}개 중 ${d.matched}개를 맞혔습니다.${d.left <= 0 ? " 기회를 모두 사용했어요." : ""}</div><div class="dots">${d.dots.map(h => `<i class="${h ? "on" : ""}"></i>`).join("")}</div>`;
  } catch (e) { res.hidden = false; res.textContent = e.message }
  b.textContent = "제출하기"; drawAns(); render();
}
async function giveUp() {
  const p = cur;
  try { const d = await call("reveal", {puzzle: p.id}); local(p.id).truth = d.truth; saveL(); PROG[p.id] = {...progOf(p.id), revealed: true} }
  catch (e) { const r = $("res"); r.hidden = false; r.textContent = e.message; return }
  hide(); setTimeout(() => finish(false), 150);
}
function finish(win) {
  const p = cur, lc = local(p.id), idx = PUZ.indexOf(p);
  $("doneT").textContent = win ? "사건 해결" : "사건의 진실";
  $("stars").textContent = win ? "★".repeat(lc.stars) + "☆".repeat(3 - lc.stars) : "";
  $("truth").textContent = lc.truth || "";
  $("bNext").hidden = idx >= PUZ.length - 1;
  render(); show("shDone");
}

// ===== 그림 크게 보기 (두 손가락 확대 · 끌어서 이동 · 두 번 탭 확대) =====
let viewer = null;
function openViewer() {
  if (!cur) return;
  const MAXS = 4;
  viewer = document.createElement("div"); viewer.className = "viewer";
  const content = cur.image_url ? `<img src="${esc(cur.image_url)}" alt="${esc(cur.title)} 장면" draggable="false">` : picHTML(cur, "meet");
  viewer.innerHTML = `<div class="vwrap" id="vwrap"><div class="vcon" id="vcon">${content}</div></div>
    <div class="vtop"><span>두 손가락으로 확대 · 두 번 탭</span><button class="vbtn" id="vClose" aria-label="닫기">✕</button></div>
    <div class="vbar"><button class="vbtn" id="vOut" aria-label="축소">−</button><span id="vPct">100%</span><button class="vbtn" id="vIn" aria-label="확대">+</button></div>`;
  document.body.append(viewer);
  viewer.querySelectorAll("img[data-full]").forEach(i => { i.src = i.dataset.full });
  const wrap = $("vwrap"), con = $("vcon");
  let s = 1, base = 0;
  const fit = () => { base = Math.min(wrap.clientWidth, wrap.clientHeight * 4 / 3) };
  const apply = () => { con.style.width = base * s + "px"; con.style.height = base * s * 0.75 + "px"; $("vPct").textContent = Math.round(s * 100) + "%" };
  // (fx, fy) = 화면 기준 고정점: 그 지점을 중심으로 확대
  const setScale = (ns, fx = wrap.clientWidth / 2, fy = wrap.clientHeight / 2) => {
    ns = Math.max(1, Math.min(MAXS, ns));
    const r = con.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const px = (fx + wr.left - r.left) / r.width, py = (fy + wr.top - r.top) / r.height;
    s = ns; apply();
    const r2 = con.getBoundingClientRect();
    wrap.scrollLeft += (r2.left - wr.left) + px * r2.width - fx;
    wrap.scrollTop += (r2.top - wr.top) + py * r2.height - fy;
  };
  fit(); apply();
  viewer._resize = () => { fit(); apply() };
  addEventListener("resize", viewer._resize);
  // 핀치 확대
  let pinch = null, lastTap = 0, tapStart = null;
  const mid = (t) => { const wr = wrap.getBoundingClientRect(); return [(t[0].clientX + t[1].clientX) / 2 - wr.left, (t[0].clientY + t[1].clientY) / 2 - wr.top] };
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  wrap.addEventListener("touchstart", e => {
    if (e.touches.length === 2) { pinch = {d: dist(e.touches), s}; tapStart = null }
    else if (e.touches.length === 1) tapStart = {x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now()};
  }, {passive: true});
  wrap.addEventListener("touchmove", e => {
    if (pinch && e.touches.length === 2) { e.preventDefault(); const [mx, my] = mid(e.touches); setScale(pinch.s * dist(e.touches) / pinch.d, mx, my) }
    else if (tapStart && e.touches.length === 1 && Math.hypot(e.touches[0].clientX - tapStart.x, e.touches[0].clientY - tapStart.y) > 10) tapStart = null;
  }, {passive: false});
  wrap.addEventListener("touchend", e => {
    if (e.touches.length < 2) pinch = null;
    if (tapStart && e.touches.length === 0 && Date.now() - tapStart.t < 300) {
      const now = Date.now(), wr = wrap.getBoundingClientRect();
      if (now - lastTap < 320) { e.preventDefault(); setScale(s > 1.5 ? 1 : 3, tapStart.x - wr.left, tapStart.y - wr.top); lastTap = 0 }
      else lastTap = now;
    }
    tapStart = null;
  });
  // 데스크톱: 더블클릭, Ctrl+휠, 마우스로 끌기
  wrap.addEventListener("dblclick", e => { const wr = wrap.getBoundingClientRect(); setScale(s > 1.5 ? 1 : 3, e.clientX - wr.left, e.clientY - wr.top) });
  wrap.addEventListener("wheel", e => { if (!e.ctrlKey) return; e.preventDefault(); const wr = wrap.getBoundingClientRect(); setScale(s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - wr.left, e.clientY - wr.top) }, {passive: false});
  let drag = null;
  wrap.addEventListener("mousedown", e => { drag = {x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: wrap.scrollTop}; wrap.classList.add("grab") });
  addEventListener("mousemove", viewer._mm = e => { if (drag) { wrap.scrollLeft = drag.l - (e.clientX - drag.x); wrap.scrollTop = drag.t - (e.clientY - drag.y) } });
  addEventListener("mouseup", viewer._mu = () => { drag = null; wrap.classList.remove("grab") });
  $("vIn").onclick = () => setScale(s * 1.6);
  $("vOut").onclick = () => setScale(s / 1.6);
  $("vClose").onclick = closeViewer;
}
function closeViewer() {
  if (!viewer) return;
  removeEventListener("resize", viewer._resize); removeEventListener("mousemove", viewer._mm); removeEventListener("mouseup", viewer._mu);
  viewer.remove(); viewer = null;
}

// ===== 버튼 안내(코치마크) =====
let coach = null;
const COACH = [
  {sel:"#bHome", t:"문제 목록", s:"다른 문제 고르기", shape:"circle", place:"below", align:"left", dy:14},
  {sel:"#bAns", t:"정답 제출", s:"진실을 알아냈다면", shape:"circle", place:"below", align:"right", dy:14},
  {sel:"#bHint", t:"힌트", s:"막힐 때 단서 보기", shape:"circle", place:"below", align:"right", dy:78},
  {sel:"#pic", t:"사건 그림", s:"눌러서 확대 · 숨은 단서를 찾아보세요", shape:"rect", place:"inside"},
  {sel:"#bRules", t:"게임 방법", s:"답변 종류·규칙", shape:"pill", place:"above", align:"right", dy:12},
  {sel:"#qf", t:"질문하기", s:"예/아니오로 답할 수 있게", shape:"pill", place:"above", align:"left", dy:14},
];
function showCoach() {
  if (!cur || $("game").hidden) return;
  closeCoach(); hide(); window.scrollTo(0, 0);
  requestAnimationFrame(() => {
    const W = innerWidth, H = innerHeight;
    coach = document.createElement("div"); coach.className = "coach"; coach.setAttribute("role", "dialog"); coach.setAttribute("aria-label", "버튼 안내");
    let holes = "", rings = "", lines = "", tags = "";
    for (const c of COACH) {
      const el = document.querySelector(c.sel); if (!el) continue;
      const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > H) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let ax = cx, ay;   // 선이 시작되는 지점
      if (c.shape === "circle") {
        const R = Math.max(r.width, r.height) / 2 + 4;
        holes += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="#000"/>`;
        rings += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#fff" stroke-width="2.5"/>`;
        ay = c.place === "above" ? cy - R : cy + R;
      } else {
        const pad = c.shape === "pill" ? 4 : 0, rad = c.shape === "pill" ? (r.height + pad * 2) / 2 : 18;
        const x = r.left - pad, y = r.top - pad, w = r.width + pad * 2, h = r.height + pad * 2;
        holes += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(rad, h / 2)}" fill="#000"/>`;
        rings += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(rad, h / 2)}" fill="none" stroke="#fff" stroke-width="2.5"/>`;
        ay = c.place === "above" ? y : y + h;
      }
      const label = `<b>${c.t}</b><small>${c.s}</small>`;
      if (c.place === "inside") {
        tags += `<div class="ctag" style="left:${r.left + 12}px;bottom:${H - r.bottom + 12}px">${c.t}<small>${c.s}</small></div>`;
        continue;
      }
      const ty = c.place === "below" ? ay + c.dy : ay - c.dy;
      lines += `<line x1="${ax}" y1="${ay}" x2="${ax}" y2="${ty}" stroke="#fff" stroke-width="2"/>`;
      const side = c.align === "right" ? `right:${Math.max(8, W - ax - 22)}px` : `left:${Math.max(8, ax - 22)}px`;
      const vert = c.place === "below" ? `top:${ty}px` : `bottom:${H - ty}px`;
      tags += `<div class="ctag" style="${side};${vert}">${label.replace("<b>", "").replace("</b>", "")}</div>`;
    }
    coach.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><mask id="cm"><rect width="${W}" height="${H}" fill="#fff"/>${holes}</mask></defs>
      <rect width="${W}" height="${H}" fill="rgba(0,0,0,.66)" mask="url(#cm)"/>${rings}${lines}</svg>${tags}
      <button class="cdone" id="bCoachOk">알겠어요</button>`;
    coach.addEventListener("click", closeCoach);
    document.body.append(coach);
    $("bCoachOk").focus();
  });
}
function closeCoach(){ if (coach) { coach.remove(); coach = null } }
addEventListener("resize", () => { if (coach) showCoach() });

// ===== 이벤트 연결 =====
$("qf").addEventListener("submit", ask);
$("qi").addEventListener("input", grow);
$("qi").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if ($("qf").requestSubmit) $("qf").requestSubmit(); else ask({preventDefault(){}}) } });
$("cards").addEventListener("click", e => { const c = e.target.closest(".card[data-id], .cont[data-id]"); if (c) openGame(c.dataset.id) });
$("bHome").onclick = () => showHome();
$("bHint").onclick = () => { if (!cur) return; drawHints(); show("shHint") };
$("bAns").onclick = () => { if (!cur) return; if (done()) { const lc = local(cur.id); if (lc.truth) { finish(progOf(cur.id).solved); return } giveUp(); return } drawAns(); show("shAns") };
$("bRules").onclick = () => show("shRules");
$("bHomeRules").onclick = () => show("shRules");
$("bCoachAgain").onclick = () => { hide(); if (cur) setTimeout(showCoach, 300) };
$("scrim").onclick = hide;
$("retry").onclick = async () => { $("retry").hidden = true; $("bootMsg").textContent = "문제를 불러오는 중…"; await start() };
document.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) hide();
  if (e.target.id === "openHint") openHint();
  if (e.target.closest("#bZoom") || (e.target.closest("#pic") && !e.target.closest("button"))) openViewer();
});
$("bSubmit").onclick = submit;
$("bGive").onclick = giveUp;
$("bNext").onclick = () => { hide(); const i = PUZ.indexOf(cur); if (i < PUZ.length - 1) openGame(PUZ[i + 1].id) };
$("bToHome").onclick = () => showHome();
$("bReset").onclick = e => {   // 기기 ID를 새로 만들어 처음부터 다시 시작
  const b = e.currentTarget;
  if (b.dataset.armed) { device = newId(); saveDevice(); L = {...DEF_L, seenRules:true}; saveL(); PROG = {}; delete b.dataset.armed; b.textContent = "모든 기록 초기화"; start() }
  else { b.dataset.armed = 1; b.textContent = "한 번 더 누르면 초기화됩니다" }
};
document.addEventListener("keydown", e => { if (e.key === "Escape") { if (coach) closeCoach(); else if (viewer) closeViewer(); else hide() } });

// 브라우저/안드로이드 뒤로가기
addEventListener("popstate", () => {
  const m = location.hash.match(/^#p-(.+)$/);
  if (m) openGame(decodeURIComponent(m[1]), false); else showHome(false);
});
const Cap = window.Capacitor;
if (Cap && Cap.Plugins && Cap.Plugins.App) {
  Cap.Plugins.App.addListener("backButton", () => {
    if (coach) closeCoach(); else if (viewer) closeViewer(); else if (open) hide();
    else if (cur) showHome(); else Cap.Plugins.App.exitApp();
  });
}

async function start() {
  renderHome();
  await loadList();
  const m = location.hash.match(/^#p-(.+)$/), has = id => id && PUZ.some(p => p.id === id);
  if (m && has(decodeURIComponent(m[1]))) openGame(decodeURIComponent(m[1]), false);
  else if (has(L.curId) && !(progOf(L.curId).solved || progOf(L.curId).revealed)) openGame(L.curId);   // 풀던 문제로 바로 복귀
  else showHome(false);
  if (!L.seenRules && PUZ.length) { L.seenRules = true; saveL(); show("shRules") }
}
restoreStorage().then(start);
}
