{
// ===== 서버 설정 =====
// anon 키는 공개용 키입니다. 정답과 OpenAI 키는 서버(Edge Function)에만 있습니다.
const API = "https://jewiralxeamuitlyrpfw.supabase.co/functions/v1/turtle-soup";
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impld2lyYWx4ZWFtdWl0bHlycGZ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyNDM0NzQsImV4cCI6MjEwNzgxOTQ3NH0.zT_co7BMMh3Q1iDrWAU8YjtH7bbhFfWYHUpFhKhHFmA";

const LABEL = {YES:"네, 그렇습니다.",NO:"아니오, 그렇지 않습니다.",MAYBE:"그럴 수도 있습니다.",IRRELEVANT:"중요하지 않습니다.",INVALID:"예/아니오로 답할 수 있는 질문으로 물어봐 주세요."};
const $ = id => document.getElementById(id);
const store = {
  get(k, d){ try{ const v = JSON.parse(localStorage.getItem(k)); return v ?? d }catch(e){ return d } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
};

// 기기 ID: 처음 실행할 때 한 번 만들어 저장합니다.
let device = store.get("ts_device", null);
if (!device) { device = (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16))); store.set("ts_device", device); }

// 로컬 상태: 현재 문제, 문제별 힌트 열람 수/힌트 내용/별/진실
let L = store.get("ts_local", {cur:0, seenRules:false, p:{}});
const local = id => (L.p[id] ||= {hints:0, hintText:[], stars:0, truth:""});
const saveL = () => store.set("ts_local", L);

let PUZ = store.get("ts_puzzles", []);   // 마지막으로 받은 문제 목록(오프라인 표시용)
let PROG = {};                            // 서버 진행 상황
let LIMIT = {MAX_Q:20, MAX_TRY:3};
let LOG = [];                             // 현재 문제의 문답 기록
let busy = false, booted = false;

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

const P = () => PUZ[L.cur];
const prog = () => PROG[P().id] || {used:0, tries:0, solved:false, revealed:false};
const done = () => prog().solved || prog().revealed;
const starsFor = (used, hints) => used <= 10 && hints === 0 ? 3 : used <= 16 && hints <= 1 ? 2 : 1;

function render() {
  const main = document.querySelector("main");
  if (!PUZ.length) { main.hidden = true; $("boot").hidden = false; return }
  main.hidden = false; $("boot").hidden = true;
  if (L.cur >= PUZ.length) L.cur = 0;
  const p = P(), pr = prog();
  $("pic").innerHTML = p.art || "";               // 서버에 저장된 문제 그림(SVG)
  $("diff").textContent = p.diff;
  $("num").textContent = `${L.cur + 1} / ${PUZ.length}`;
  $("title").textContent = p.title;
  $("sit").textContent = p.situation;
  const left = LIMIT.MAX_Q - pr.used;
  $("status").textContent = pr.solved ? "해결 완료" : pr.revealed ? "진실 확인함" : `남은 질문 ${left}`;

  const log = $("log"); log.innerHTML = "";
  if (!LOG.length) { const e = document.createElement("div"); e.className = "empty"; e.textContent = "첫 질문을 해 보세요. 사람, 장소, 이유를 하나씩 좁혀 가면 좋아요."; log.append(e) }
  LOG.forEach(x => {
    const q = document.createElement("div"); q.className = "q"; q.textContent = x.question; log.append(q);
    const a = document.createElement("div"); a.className = "a " + (x.answer || "wait");
    a.innerHTML = "<i></i><span></span>";
    a.querySelector("span").textContent = x.answer ? (LABEL[x.answer] || x.message) : "사회자가 생각하는 중…";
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
    store.set("ts_puzzles", PUZ); note("");
  } catch (e) {
    note(e.message);
    if (!PUZ.length) { $("bootMsg").textContent = e.message; $("retry").hidden = false }
  }
}
async function loadLog() {
  if (!PUZ.length) return;
  const id = P().id;
  try {
    const d = await call("log", {puzzle: id});
    if (P().id !== id) return;
    LOG = d.log; if (d.progress) PROG[id] = d.progress;
  } catch (e) { LOG = []; note(e.message) }
  render();
}

async function ask(e) {
  e.preventDefault();
  const q = $("qi").value.trim();
  if (!q || busy || done()) return;
  busy = true; $("qi").value = ""; grow();
  const id = P().id, item = {question: q, answer: null};
  LOG.push(item); render(); scrollEnd();
  try {
    const d = await call("ask", {puzzle: id, question: q});
    item.answer = d.answer;
    PROG[id] = {...(PROG[id] || {used:0, tries:0, solved:false, revealed:false}), used: d.used};
  } catch (err) {
    LOG.splice(LOG.indexOf(item), 1);
    $("qi").value = q; grow();       // 실패하면 질문을 되돌려 놓습니다
    note(err.message);
  }
  busy = false; render(); scrollEnd();
}
function grow(){ const t = $("qi"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 120) + "px" }

// ===== 시트(아래에서 올라오는 창) =====
let open = null;
function show(id){ if (open) open.classList.remove("on"); open = $(id); open.classList.add("on"); $("scrim").classList.add("on") }
function hide(){ if (open) open.classList.remove("on"); open = null; $("scrim").classList.remove("on") }

function drawList() {
  $("listBox").innerHTML = PUZ.map((p, i) => {
    const pr = PROG[p.id], lc = L.p[p.id];
    const t = pr && pr.solved ? "★".repeat((lc && lc.stars) || 1) : pr && pr.revealed ? "진실 확인" : pr && pr.used ? "진행 중" : "";
    const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    return `<button class="row${i === L.cur ? " cur" : ""}" data-i="${i}"><div class="t"><b>${esc(p.title)}</b><span>${esc(p.diff)}</span></div><div class="st">${t}</div></button>`;
  }).join("");
}
function drawHints() {
  const p = P(), lc = local(p.id), box = $("hintBox"); box.innerHTML = "";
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
  const p = P(), lc = local(p.id), b = $("openHint"); b.disabled = true; b.textContent = "여는 중…";
  try { const d = await call("hint", {puzzle: p.id, index: lc.hints}); lc.hintText[lc.hints] = d.hint; lc.hints++; saveL() }
  catch (e) { b.disabled = false; b.textContent = e.message + " (다시 탭)"; return }
  drawHints();
}
function drawAns() {
  const pr = prog(); $("left").textContent = LIMIT.MAX_TRY - pr.tries;
  $("bSubmit").disabled = done() || pr.tries >= LIMIT.MAX_TRY;
}
async function submit() {
  const g = $("ai").value.trim(); const p = P();
  if (!g || done()) return;
  const b = $("bSubmit"), res = $("res"); b.disabled = true; b.textContent = "채점 중…"; res.hidden = true;
  try {
    const d = await call("judge", {puzzle: p.id, guess: g});
    PROG[p.id] = {...prog(), tries: d.tries, solved: d.correct};
    if (d.correct) {
      const lc = local(p.id); lc.stars = starsFor(prog().used, lc.hints); lc.truth = d.truth; saveL();
      b.textContent = "제출하기"; finish(true); return;
    }
    res.hidden = false;
    res.innerHTML = `<b>아직 진실에 닿지 않았어요.</b><div style="color:var(--sub);font-size:14px">핵심 포인트 ${d.total}개 중 ${d.matched}개를 맞혔습니다.${d.left <= 0 ? " 기회를 모두 사용했어요." : ""}</div><div class="dots">${d.dots.map(h => `<i class="${h ? "on" : ""}"></i>`).join("")}</div>`;
  } catch (e) { res.hidden = false; res.textContent = e.message }
  b.textContent = "제출하기"; drawAns(); render();
}
async function giveUp() {
  const p = P();
  try { const d = await call("reveal", {puzzle: p.id}); local(p.id).truth = d.truth; saveL(); PROG[p.id] = {...prog(), revealed: true} }
  catch (e) { const r = $("res"); r.hidden = false; r.textContent = e.message; return }
  hide(); setTimeout(() => finish(false), 150);
}
function finish(win) {
  const p = P(), lc = local(p.id);
  $("doneT").textContent = win ? "사건 해결" : "사건의 진실";
  $("stars").textContent = win ? "★".repeat(lc.stars) + "☆".repeat(3 - lc.stars) : "";
  $("truth").textContent = lc.truth || "";
  $("bNext").textContent = L.cur < PUZ.length - 1 ? "다음 문제" : "문제 목록";
  render(); show("shDone");
}
async function go(i) {
  L.cur = i; saveL(); LOG = []; $("ai").value = ""; $("res").hidden = true; note("");
  render(); window.scrollTo(0, 0); await loadLog();
}

// ===== 이벤트 연결 =====
$("qf").addEventListener("submit", ask);
$("qi").addEventListener("input", grow);
$("qi").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if ($("qf").requestSubmit) $("qf").requestSubmit(); else ask({preventDefault(){}}) } });
$("bList").onclick = () => { if (!PUZ.length) return; drawList(); show("shList") };
$("bHint").onclick = () => { if (!PUZ.length) return; drawHints(); show("shHint") };
$("bAns").onclick = () => { if (!PUZ.length) return; const pr = prog(); if (done()) { const lc = local(P().id); if (lc.truth) { finish(pr.solved); return } giveUp(); return } drawAns(); show("shAns") };
$("bRules").onclick = () => show("shRules");
$("scrim").onclick = hide;
$("retry").onclick = async () => { $("retry").hidden = true; $("bootMsg").textContent = "문제를 불러오는 중…"; await start() };
document.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) hide();
  const r = e.target.closest(".row[data-i]"); if (r) { hide(); go(+r.dataset.i) }
  if (e.target.id === "openHint") openHint();
});
$("bSubmit").onclick = submit;
$("bGive").onclick = giveUp;
$("bNext").onclick = () => { hide(); if (L.cur < PUZ.length - 1) go(L.cur + 1); else { drawList(); setTimeout(() => show("shList"), 150) } };
$("bReset").onclick = e => {   // 기기 ID를 새로 만들어 처음부터 다시 시작
  const b = e.currentTarget;
  if (b.dataset.armed) { device = crypto.randomUUID(); store.set("ts_device", device); L = {cur:0, seenRules:true, p:{}}; saveL(); delete b.dataset.armed; b.textContent = "모든 기록 초기화"; hide(); start() }
  else { b.dataset.armed = 1; b.textContent = "한 번 더 누르면 초기화됩니다" }
};

// 안드로이드 뒤로가기: 열린 창이 있으면 닫고, 없으면 앱 종료
const Cap = window.Capacitor;
if (Cap && Cap.Plugins && Cap.Plugins.App) {
  Cap.Plugins.App.addListener("backButton", () => { if (open) hide(); else Cap.Plugins.App.exitApp() });
}

async function start() {
  render();
  await loadList();
  render();
  await loadLog();
  if (!L.seenRules && PUZ.length) { L.seenRules = true; saveL(); show("shRules") }
}
start();
}
