/* أبجد: لعبة حرف وفئات. الواجهة والمنطق في ملف واحد، والمزامنة عبر Firebase Realtime Database
   (أو قاعدة وهمية داخل الذاكرة في وضع «التجربة بلا إنترنت»). */
"use strict";

/* ================= الثوابت (قواعد مؤقتة تُعدَّل بعد تحليل اللعبة المرجعية) ================= */
const CATS = ["إنسان", "حيوان", "نبات", "جماد", "دولة", "مدينة"];
const LETTERS = "ابتجحخدرزسشصعغفقكلمنهوي".split("");
const COUNTDOWN_MS = 3000;     // العد التنازلي قبل بدء الجولة
const GRACE_MS = 10000;        // مهلة الباقين بعد ضغط «خلصت»
const PTS_UNIQUE = 10;         // كلمة لم يكتبها غيرك
const PTS_SHARED = 5;          // كلمة كتبها غيرك أيضًا
const DURATIONS = [60, 90, 120];

/* ================= أدوات ================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  m: {}, get(k) { try { return localStorage.getItem(k) } catch (e) { return this.m[k] || null } },
  set(k, v) { this.m[k] = v; try { localStorage.setItem(k, v) } catch (e) {} }
};
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2200) }

/* تطبيع الكلمة: توحيد الهمزات والألف المقصورة والتاء المربوطة وحذف «ال» التعريف والتشكيل */
function norm(s) {
  s = String(s || "").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
  return s;
}
function core(s) { s = norm(s); if (s.length > 3 && s.startsWith("ال")) s = s.slice(2); return s }
function isValid(word, letter) {
  const c = core(word);
  return c.length >= 2 && c[0] === norm(letter);
}

/* احتساب جولة واحدة: answers = { uid: { c0..c5 } } → { uid: {pts:[..], valid:[..], total} } */
function scoreRound(answers, letter) {
  const out = {}; const uids = Object.keys(answers || {});
  uids.forEach((u) => (out[u] = { pts: [], valid: [], total: 0 }));
  CATS.forEach((_, i) => {
    const seen = {};
    uids.forEach((u) => { const w = (answers[u] || {})["c" + i]; if (w && isValid(w, letter)) { const k = core(w); seen[k] = (seen[k] || 0) + 1 } });
    uids.forEach((u) => {
      const w = (answers[u] || {})["c" + i]; const ok = !!(w && isValid(w, letter));
      const p = ok ? (seen[core(w)] === 1 ? PTS_UNIQUE : PTS_SHARED) : 0;
      out[u].pts.push(p); out[u].valid.push(ok); out[u].total += p;
    });
  });
  return out;
}

/* ================= قاعدة بيانات وهمية لوضع التجربة (نفس واجهة Firebase المستخدمة هنا) ================= */
class MockDB {
  constructor() { this.data = {}; this.ls = [] }
  _get(parts) { let o = this.data; for (const p of parts) { if (o == null || typeof o !== "object") return null; o = o[p] } return o === undefined ? null : o }
  _set(parts, v) {
    if (!parts.length) { this.data = v || {}; return }
    let o = this.data; for (let i = 0; i < parts.length - 1; i++) { if (typeof o[parts[i]] !== "object" || o[parts[i]] === null) o[parts[i]] = {}; o = o[parts[i]] }
    const k = parts[parts.length - 1]; if (v === null || v === undefined) delete o[k]; else o[k] = JSON.parse(JSON.stringify(v));
  }
  ref(path) { return new MockRef(this, String(path || "").split("/").filter(Boolean)) }
  _notify(parts) {
    this.ls.slice().forEach((l) => { const a = l.parts, n = Math.min(a.length, parts.length); if (a.slice(0, n).join("/") === parts.slice(0, n).join("/")) l.cb(new MockSnap(this._get(a))) });
  }
}
class MockSnap { constructor(v) { this.v = v === undefined ? null : JSON.parse(JSON.stringify(v)) } val() { return this.v } exists() { return this.v !== null } }
class MockRef {
  constructor(db, parts) { this.db = db; this.parts = parts }
  set(v) { this.db._set(this.parts, v); this.db._notify(this.parts); return Promise.resolve() }
  update(o) { Object.keys(o).forEach((k) => this.db._set(this.parts.concat(k.split("/")), o[k])); this.db._notify(this.parts); return Promise.resolve() }
  remove() { return this.set(null) }
  once() { return Promise.resolve(new MockSnap(this.db._get(this.parts))) }
  transaction(fn) { const cur = this.db._get(this.parts); const nv = fn(cur === undefined ? null : JSON.parse(JSON.stringify(cur))); if (nv !== undefined) { this.db._set(this.parts, nv); this.db._notify(this.parts) } return Promise.resolve({ committed: nv !== undefined }) }
  on(ev, cb) { const l = { parts: this.parts, cb }; this.db.ls.push(l); setTimeout(() => cb(new MockSnap(this.db._get(this.parts))), 0); return cb }
  off(ev, cb) { this.db.ls = this.db.ls.filter((l) => !(l.cb === cb && l.parts.join("/") === this.parts.join("/"))) }
}

/* ================= الحالة العامة ================= */
let DB = null, ONLINE = false, offset = 0;
const me = { id: store.get("ab_id") || ("u" + Math.random().toString(36).slice(2, 10)), name: store.get("ab_name") || "" };
store.set("ab_id", me.id);
let code = null, room = {}, offs = [], tick = null, view = "", bots = [];
const now = () => Date.now() + offset;

function fbReady() { const c = window.ABJAD_FIREBASE || {}; return !!(c.apiKey && c.databaseURL && window.firebase) }
function initFirebase() {
  if (!fbReady()) return false;
  try {
    if (!firebase.apps.length) firebase.initializeApp(window.ABJAD_FIREBASE);
    DB = firebase.database(); ONLINE = true;
    DB.ref(".info/serverTimeOffset").on("value", (s) => { offset = s.val() || 0 });
    return true;
  } catch (e) { console.error(e); return false }
}
const R = (p) => DB.ref("rooms/" + code + (p ? "/" + p : ""));
function watch(path, cb) { const r = R(path); const f = r.on("value", (s) => cb(s.val())); offs.push(() => r.off("value", f)) }
function unwatchAll() { offs.forEach((f) => f()); offs = []; clearInterval(tick); tick = null; bots.forEach(clearTimeout); bots = [] }

/* ================= الشاشات ================= */
const app = $("#app");
function logo() { return `<div class="brand"><div class="mark">أ</div><div><b>أبجد</b></div></div>` }
function setView(v, html) { view = v; app.innerHTML = html }

function home() {
  unwatchAll(); code = null; room = {};
  const can = fbReady();
  const q = new URLSearchParams(location.search).get("room") || "";
  setView("home", `
    ${logo()}
    <p class="tag">حرف عشوائي وست فئات. اكتب كلمات تبدأ بالحرف قبل انتهاء الوقت، والكلمة التي لا يكتبها غيرك تساوي نقاطًا أكثر.</p>
    <div class="card">
      <label class="small mut">اسمك</label>
      <input id="nm" maxlength="14" autocomplete="off" placeholder="مثال: سارة" value="${esc(me.name)}">
      <button class="btn sun" id="mk" ${can ? "" : "disabled"}>إنشاء غرفة</button>
      <div class="sep">أو ادخل بالرمز</div>
      <div class="row"><input id="cd" inputmode="numeric" maxlength="4" placeholder="رمز من ٤ أرقام" value="${esc(q)}" style="direction:ltr;text-align:center"><button class="btn fix" id="jn" style="width:auto" ${can ? "" : "disabled"}>دخول</button></div>
      ${can ? "" : `<p class="small mut">اللعب عبر الإنترنت غير مفعّل بعد. يمكنك تجربة اللعبة الآن مع لاعبين آليين.</p>`}
    </div>
    <button class="btn ghost" id="demo">تجربة بلا إنترنت (مع لاعبين آليين)</button>`);
  const nm = () => { const v = $("#nm").value.trim(); if (!v) { toast("اكتب اسمك أولًا"); $("#nm").focus(); return null } me.name = v; store.set("ab_name", v); return v };
  $("#mk").onclick = () => { if (nm()) createRoom() };
  $("#jn").onclick = () => { if (!nm()) return; const c = $("#cd").value.trim(); if (!/^\d{4}$/.test(c)) return toast("الرمز أربعة أرقام"); joinRoom(c) };
  $("#demo").onclick = () => { if (nm()) startDemo() };
}

async function createRoom() {
  if (!ONLINE && !initFirebase()) return toast("الاتصال غير متاح الآن");
  for (let i = 0; i < 12; i++) {
    const c = String(Math.floor(1000 + Math.random() * 9000));
    const snap = await DB.ref("rooms/" + c).once("value");
    if (snap.exists()) continue;
    code = c;
    try {
      await R().set({ createdAt: firebase.database.ServerValue.TIMESTAMP, host: me.id, settings: { dur: 90 }, players: { [me.id]: { name: me.name } }, state: { status: "lobby", n: 0 } });
    } catch (e) { return toast("تعذّر إنشاء الغرفة") }
    return enterRoom();
  }
  toast("حاول مرة أخرى");
}
async function joinRoom(c) {
  if (!ONLINE && !initFirebase()) return toast("الاتصال غير متاح الآن");
  code = c;
  const snap = await R().once("value");
  if (!snap.exists()) { code = null; return toast("لا توجد غرفة بهذا الرمز") }
  const v = snap.val(); if (Object.keys(v.players || {}).length >= 12 && !(v.players || {})[me.id]) { code = null; return toast("الغرفة ممتلئة") }
  await R("players/" + me.id).set({ name: me.name });
  enterRoom();
}
function enterRoom() {
  lastKey = "";
  history.replaceState(null, "", "?room=" + code);
  unwatchAll();
  watch("", (v) => { if (!v) return; room = v; route() });
}

/* تجربة بلا إنترنت: قاعدة وهمية ولاعبان آليان */
function startDemo() {
  unwatchAll(); DB = new MockDB(); ONLINE = false; offset = 0; code = "0000";
  DB.ref("rooms/0000").set({ createdAt: Date.now(), host: me.id, settings: { dur: 60 }, state: { status: "lobby", n: 0 },
    players: { [me.id]: { name: me.name }, bot1: { name: "نور" }, bot2: { name: "سالم" } } });
  enterRoom();
}
const BANK = [
  ["إنسان", "محمد أحمد علي حسن حسين خالد سعد سالم سلمان عمر عبدالله ياسر جاسم جابر باسم بدر ناصر نايف فهد فيصل ماجد مروان منصور مريم سارة سلمى نور ليلى لينا هدى هند جميلة زينب رنا دانة بدور تالا"],
  ["حيوان", "أسد أرنب أفعى ثعلب ثور جمل جاموس حصان حمار حمامة خروف خنزير دب دجاجة ذئب ذبابة رخمة زرافة سمكة سلحفاة سنجاب صقر ضفدع ضبع عصفور عقرب غزال غراب فيل فأر فهد قرد قطة كلب كنغر لقلق نمر نسر نحلة نملة هدهد وعل يمامة"],
  ["نبات", "تفاح تمر توت جزر جرجير حمص خيار خس خوخ دراق رمان رز زيتون زعتر سبانخ سفرجل شمام شعير صبار طماطم عنب عدس فراولة فجل فلفل قمح قرنبيط كرز كمثرى كوسا ليمون لوز ملفوف موز مشمش نعناع نخل ورد وردة يقطين ياسمين باذنجان بطيخ بصل برتقال بامية بنجر"],
  ["جماد", "باب بيت بطانية بالون جدار جرس جوال حقيبة حذاء حبل خاتم خزانة دفتر دلو ساعة سيارة سرير سكين شباك صندوق صحن طاولة طبق عجلة عصا علبة قلم قدر قفل كرسي كتاب كوب كاس لمبة لوح مفتاح مقص مرآة مسطرة نافذة نظارة هاتف وسادة ورقة"],
  ["دولة", "الأردن الإمارات أمريكا إيطاليا إسبانيا ألمانيا إيران إندونيسيا البحرين بريطانيا باكستان بلجيكا البرازيل تونس تركيا تايلند جيبوتي الجزائر الدنمارك روسيا رومانيا سوريا السعودية السودان سويسرا الصين العراق عمان فرنسا فلسطين قطر كندا الكويت كوبا لبنان ليبيا مصر المغرب موريتانيا نيجيريا النرويج الهند هولندا اليابان اليمن اليونان"],
  ["مدينة", "أبها أبوظبي أمستردام باريس بغداد برلين بيروت بكين تبوك تونس جدة جنيف حلب حائل حمص دبي دمشق الدوحة الرباط الرياض روما سيدني سيول صنعاء صور طرابلس طوكيو عمان عدن غزة فاس القاهرة القطيف الكويت لندن لشبونة مكة مسقط المدينة المنامة مدريد نيويورك الناصرية هافانا وهران ينبع"]
].map((x) => x[1].split(" "));
function runBots(st) {
  if (ONLINE || !st || st.status !== "play") return;
  ["bot1", "bot2"].forEach((b, k) => {
    const dur = (room.settings && room.settings.dur) || 60, delay = (COUNTDOWN_MS + dur * 1000 * (0.45 + Math.random() * 0.35));
    bots.push(setTimeout(() => {
      const a = { done: true };
      CATS.forEach((_, i) => { if (Math.random() < 0.8) { const ws = BANK[i].filter((w) => isValid(w, st.letter)); if (ws.length) a["c" + i] = ws[Math.floor(Math.random() * ws.length)] } });
      R("answers/" + st.n + "/" + b).set(a);
      if (k === 0 && Math.random() < 0.7) pressDone(st.n, b);
    }, delay));
  });
}

/* ================= التوجيه بحسب حالة الغرفة ================= */
let lastKey = "";
function route() {
  const st = room.state || { status: "lobby", n: 0 };
  const key = st.status + ":" + st.n;
  if (key !== lastKey || (st.status === "lobby" && view !== "lobby")) {
    lastKey = key; clearInterval(tick); tick = null;
    if (st.status === "lobby") return lobby();
    if (st.status === "play") { runBots(st); return play(st) }
    if (st.status === "result") return result(st);
  } else {
    if (st.status === "lobby") lobbyUpdate(); else if (st.status === "play") playUpdate(st); else if (st.status === "result") resultUpdate(st);
  }
}
const players = () => room.players || {};
const isHost = () => room.host === me.id;
const pname = (u) => esc((players()[u] || {}).name || "لاعب");

/* ---- غرفة الانتظار ---- */
function lobby() {
  setView("lobby", `
    ${logo()}
    <div class="card"><div class="small mut" style="text-align:center">رمز الغرفة</div><div class="code">${esc(code)}</div>
      ${ONLINE ? `<button class="btn ghost" id="sh">مشاركة رابط الغرفة</button>` : ""}</div>
    <div class="card"><div class="small mut">اللاعبون (<span id="pc">0</span>)</div><div class="chips" id="pl"></div></div>
    <div class="card ${isHost() ? "" : "hide"}" id="hs"><label class="small mut">مدة الجولة</label>
      <select id="dur">${DURATIONS.map((d) => `<option value="${d}">${d} ثانية</option>`).join("")}</select></div>
    <div class="sticky"><button class="btn sun" id="st"></button></div>
    <button class="btn ghost" id="lv">خروج</button>`);
  $("#dur").value = (room.settings && room.settings.dur) || 90;
  $("#dur").onchange = (e) => R("settings/dur").set(+e.target.value);
  $("#st").onclick = () => startRound();
  $("#lv").onclick = leave;
  const sh = $("#sh"); if (sh) sh.onclick = shareRoom;
  lobbyUpdate();
}
function lobbyUpdate() {
  const ids = Object.keys(players());
  $("#pc").textContent = ids.length;
  $("#pl").innerHTML = ids.map((u) => `<span class="chip ${u === me.id ? "me" : ""} ${u === room.host ? "host" : ""}">${pname(u)}</span>`).join("");
  const b = $("#st"); if (!b) return;
  if (isHost()) { b.textContent = ids.length < 2 ? "بانتظار لاعب آخر على الأقل" : "ابدأ الجولة"; b.disabled = ids.length < 2 }
  else { b.textContent = "بانتظار المضيف ليبدأ…"; b.disabled = true }
}
async function shareRoom() {
  const url = location.origin + location.pathname + "?room=" + code, text = "تعال العب أبجد معي! رمز الغرفة " + code;
  try { if (navigator.share) { await navigator.share({ text, url }); return } } catch (e) { if (e && e.name === "AbortError") return }
  try { await navigator.clipboard.writeText(text + "\n" + url); toast("تم نسخ الرابط") } catch (e) { prompt("انسخ الرابط:", url) }
}
function leave() { try { if (code && room.players && room.players[me.id] && !isHost()) R("players/" + me.id).remove() } catch (e) {} history.replaceState(null, "", location.pathname); lastKey = ""; home() }

/* ---- بدء جولة ---- */
function pickLetter() {
  const used = (room.state && room.state.used) || [];
  let pool = LETTERS.filter((l) => !used.includes(l)); if (!pool.length) pool = LETTERS;
  return pool[Math.floor(Math.random() * pool.length)];
}
function startRound() {
  if (!isHost()) return;
  const n = ((room.state && room.state.n) || 0) + 1, letter = pickLetter(), dur = (room.settings && room.settings.dur) || 90, t = now();
  const used = (((room.state && room.state.used) || []).concat(letter)).slice(-LETTERS.length);
  R().update({ state: { status: "play", n, letter, startAt: t + COUNTDOWN_MS, endsAt: t + COUNTDOWN_MS + dur * 1000, grace: null, used }, ["letters/" + n]: letter });
}

/* ---- الجولة ---- */
let drafts = {}, saveT = null, flushed = null, startedLocal = null;
function play(st) {
  drafts = {}; flushed = null; startedLocal = st.n;
  setView("play", `
    <div class="topbar"><div class="letter" id="lt">${esc(st.letter)}</div>
      <div class="timer"><div class="small mut">الوقت المتبقي</div><div class="tnum" id="tn">--</div><div class="tbar" id="tb"><i id="ti"></i></div></div></div>
    <div class="banner hide" id="bn"></div>
    <div class="fields" id="fs">${CATS.map((c, i) => `<div class="fld" id="f${i}"><label><span>${c}</span><span class="mut" id="h${i}"></span></label>
      <input id="i${i}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="${i < CATS.length - 1 ? "next" : "done"}" disabled placeholder="كلمة تبدأ بحرف ${esc(st.letter)}"></div>`).join("")}</div>
    <div class="sticky"><button class="btn sun" id="dn" disabled>خلصت!</button></div>
    <div class="count" id="ct"><b id="cn"></b></div>`);
  CATS.forEach((_, i) => {
    const inp = $("#i" + i);
    inp.addEventListener("input", () => { drafts["c" + i] = inp.value; mark(i, st.letter); scheduleSave(st.n) });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const nx = $("#i" + (i + 1)); if (nx) nx.focus(); else inp.blur() } });
  });
  $("#dn").onclick = () => pressDone(st.n, me.id);
  clearInterval(tick); tick = setInterval(() => playUpdate(room.state), 200); playUpdate(st);
}
function mark(i, letter) {
  const v = (drafts["c" + i] || "").trim(), f = $("#f" + i); if (!f) return;
  f.classList.toggle("ok", !!v && isValid(v, letter)); f.classList.toggle("bad", !!v && !isValid(v, letter));
  $("#h" + i).textContent = v && !isValid(v, letter) ? "لا يبدأ بالحرف" : "";
}
function effEnd(st) { return st.grace ? Math.min(st.endsAt, st.grace.endsAt) : st.endsAt }
function playUpdate(st) {
  if (view !== "play" || !st || st.status !== "play") return;
  const t = now(), start = st.startAt, end = effEnd(st), pre = t < start, over = t >= end;
  const ct = $("#ct"); if (ct) { ct.classList.toggle("hide", !pre); if (pre) $("#cn").textContent = Math.max(1, Math.ceil((start - t) / 1000)) }
  const left = Math.max(0, Math.ceil((end - Math.max(t, start)) / 1000)), total = (st.endsAt - st.startAt) / 1000;
  $("#tn").textContent = left; $("#ti").style.width = Math.max(0, Math.min(100, (end - Math.max(t, start)) / (st.endsAt - st.startAt) * 100)) + "%";
  $("#tb").classList.toggle("low", left <= 10);
  const mineDone = !!((room.answers && room.answers[st.n] && room.answers[st.n][me.id] || {}).done);
  const locked = pre || over || mineDone;
  CATS.forEach((_, i) => { const inp = $("#i" + i); if (inp) { inp.disabled = locked; if (!pre && !locked && i === 0 && !inp.dataset.fx) { inp.dataset.fx = 1; inp.focus() } } });
  $("#dn").disabled = locked;
  const bn = $("#bn");
  if (st.grace && !over) { bn.classList.remove("hide"); bn.textContent = (st.grace.by === me.id ? "أنهيت إجاباتك. " : pname2(st.grace.by) + " خلّص! ") + "باقي " + left + " ث" }
  else bn.classList.add("hide");
  if (over) { if (flushed !== st.n) { flushed = st.n; finalFlush(st.n); scheduleResult(st) } $("#tn").textContent = "0"; bn.classList.remove("hide"); bn.textContent = "انتهى الوقت… نحسب النتائج" }
}
const pname2 = (u) => (players()[u] || {}).name || "لاعب";
function scheduleSave(n) { clearTimeout(saveT); saveT = setTimeout(() => saveDraft(n), 500) }
function saveDraft(n, done) {
  const o = {}; CATS.forEach((_, i) => { const v = (drafts["c" + i] || "").trim().slice(0, 30); o["c" + i] = v || null });
  if (done) o.done = true;
  return R("answers/" + n + "/" + me.id).update(o);
}
function finalFlush(n) { clearTimeout(saveT); CATS.forEach((_, i) => { const inp = $("#i" + i); if (inp) drafts["c" + i] = inp.value }); return saveDraft(n, true) }
function pressDone(n, uid) {
  if (uid === me.id) { CATS.forEach((_, i) => { const inp = $("#i" + i); if (inp) drafts["c" + i] = inp.value }); saveDraft(n, true) }
  R("state").transaction((s) => { if (s && s.status === "play" && s.n === n && !s.grace) { s.grace = { by: uid, endsAt: Math.min(s.endsAt, now() + GRACE_MS) }; return s } return undefined });
}
function scheduleResult(st) {
  setTimeout(() => R("state").transaction((s) => { if (s && s.status === "play" && s.n === st.n) { s.status = "result"; return s } return undefined }), 1500 + Math.random() * 1500);
}

/* ---- النتائج ---- */
function result(st) {
  setView("result", `
    <div class="topbar"><div class="letter" style="width:70px;height:70px;font-size:46px">${esc(st.letter)}</div><div><h2>نتائج الجولة ${st.n}</h2><div class="small mut" id="sub"></div></div></div>
    <div class="card board"><h3 style="color:var(--sun)">الترتيب العام</h3><div class="res" id="bd"></div></div>
    <div id="cs" class="fields"></div>
    <div class="sticky"><button class="btn sun" id="nx"></button></div>
    <button class="btn ghost" id="lv">خروج</button>`);
  $("#nx").onclick = () => startRound(); $("#lv").onclick = leave;
  resultUpdate(st);
}
function resultUpdate(st) {
  if (view !== "result" || !st) return;
  const ans = room.answers || {}, letters = room.letters || {};
  const per = {}, totals = {}; Object.keys(players()).forEach((u) => (totals[u] = 0));
  Object.keys(letters).forEach((n) => { per[n] = scoreRound(ans[n] || {}, letters[n]); Object.keys(per[n]).forEach((u) => { totals[u] = (totals[u] || 0) + per[n][u].total }) });
  const cur = per[st.n] || {}, ids = Object.keys(players());
  const order = ids.slice().sort((a, b) => (totals[b] || 0) - (totals[a] || 0));
  const medals = ["🥇", "🥈", "🥉"];
  $("#bd").innerHTML = order.map((u, i) => `<div class="rr ${u === me.id ? "me" : ""}"><span class="medal">${medals[i] || ""}</span><span class="w">${pname(u)}</span><span class="small mut">+${(cur[u] || {}).total || 0}</span><span class="p">${totals[u] || 0}</span></div>`).join("");
  $("#cs").innerHTML = CATS.map((c, i) => `<div class="card cat"><h3>${c}</h3><div class="res">${ids.slice().sort((a, b) => (((cur[b] || {}).pts || [])[i] || 0) - (((cur[a] || {}).pts || [])[i] || 0)).map((u) => {
    const w = ((ans[st.n] || {})[u] || {})["c" + i], p = ((cur[u] || {}).pts || [])[i] || 0, cl = p === PTS_UNIQUE ? "u" : p === PTS_SHARED ? "s" : "z";
    return `<div class="rr ${cl} ${u === me.id ? "me" : ""}"><span class="n">${pname(u)}</span><span class="w">${w ? esc(w) : "—"}</span><span class="p">${p ? "+" + p : (w ? "✗" : "0")}</span></div>`
  }).join("")}</div></div>`).join("");
  $("#sub").textContent = "كلمة لم يكتبها غيرك: " + PTS_UNIQUE + " نقاط · كلمة مشتركة: " + PTS_SHARED + " نقاط";
  const nx = $("#nx"); nx.textContent = isHost() ? "جولة جديدة" : "بانتظار المضيف…"; nx.disabled = !isHost();
}

/* ================= الإقلاع ================= */
initFirebase();
window.__ab = { get DB() { return DB }, norm, core, isValid, scoreRound, CATS, startDemo, MockDB, get room() { return room }, get state() { return room.state }, startRound, home };
home();
