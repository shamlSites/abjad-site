/* أبجد: لعبة حرف وفئات. الواجهة والمنطق في ملف واحد، والمزامنة عبر Firebase Realtime Database
   (أو قاعدة وهمية داخل الذاكرة في وضع «التجربة بلا إنترنت»). */
"use strict";

/* ================= الثوابت (قواعد مؤقتة تُعدَّل بعد تحليل اللعبة المرجعية) ================= */
const CATS = ["اسم", "حيوان", "نبات", "جماد", "مدينة / قرية", "دولة"];
const LETTERS = "ابتجحخدرزسشصعغفقكلمنهوي".split("");
const COUNTDOWN_MS = 3000;     // العد التنازلي قبل بدء الجولة
const GRACE_DEFAULT = 10;      // مهلة الباقين (بالثواني) بعد أول ضغط على «خلصت»، ويختارها المضيف
const GRACES = [0, 5, 10, 15, 20, 30];
const PTS_UNIQUE = 10;         // كلمة لم يكتبها غيرك
const PTS_SHARED = 5;          // كلمة كتبها غيرك أيضًا
const DURATIONS = [60, 90, 120];
const graceMs = () => (room.settings && room.settings.grace != null ? +room.settings.grace : GRACE_DEFAULT) * 1000;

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
function scoreRound(answers, letter, bad) {
  const okw = (w, i) => !!(w && isValid(w, letter) && !(bad && bad.has(i + "|" + core(w))));
  const out = {}; const uids = Object.keys(answers || {});
  uids.forEach((u) => (out[u] = { pts: [], valid: [], total: 0 }));
  CATS.forEach((_, i) => {
    const seen = {};
    uids.forEach((u) => { const w = (answers[u] || {})["c" + i]; if (okw(w, i)) { const k = core(w); seen[k] = (seen[k] || 0) + 1 } });
    uids.forEach((u) => {
      const w = (answers[u] || {})["c" + i]; const ok = okw(w, i);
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
const sess = { m: {}, get(k) { try { return sessionStorage.getItem(k) } catch (e) { return this.m[k] || null } }, set(k, v) { this.m[k] = v; try { sessionStorage.setItem(k, v) } catch (e) {} } };
const guestId = store.get("ab_id") || ("u" + Math.random().toString(36).slice(2, 10)); store.set("ab_id", guestId);
const me = { id: guestId, name: "", google: false };
let AUTH = null;
function setUser(u) {
  if (u) { me.id = u.uid; me.google = true; me.gmail = u.displayName || ""; me.name = store.get("ab_gname_" + u.uid) || "" }
  else { me.id = guestId; me.google = false; me.gmail = ""; me.name = sess.get("ab_name") || "" }
}
function saveName(v) {
  me.name = v;
  if (me.google) { store.set("ab_gname_" + me.id, v); try { DB && DB.ref("users/" + me.id + "/name").set(v).catch(() => {}) } catch (e) {} }
  else sess.set("ab_name", v);
}
async function pullSavedName() { // اسم محفوظ على حساب قوقل من جهاز آخر (إن سمحت القواعد)
  if (!me.google || me.name || !DB || !ONLINE) return;
  try { const sn = await DB.ref("users/" + me.id + "/name").once("value"); const v = sn.val(); if (v) { me.name = v; store.set("ab_gname_" + me.id, v); if (view === "home" || view === "invite") home() } } catch (e) {}
}
let code = null, room = {}, offs = [], tick = null, view = "", bots = [];
const now = () => Date.now() + offset;

function fbReady() { const c = window.ABJAD_FIREBASE || {}; return !!(c.apiKey && c.databaseURL && window.firebase) }
function initFirebase() {
  if (!fbReady()) return false;
  try {
    if (!firebase.apps.length) firebase.initializeApp(window.ABJAD_FIREBASE);
    DB = firebase.database(); ONLINE = true;
    try { AUTH = firebase.auth ? firebase.auth() : null } catch (e) { AUTH = null }
    DB.ref(".info/serverTimeOffset").on("value", (s) => { offset = s.val() || 0 });
    return true;
  } catch (e) { console.error(e); return false }
}
const R = (p) => DB.ref("rooms/" + code + (p ? "/" + p : ""));
function watch(path, cb) { const r = R(path); const f = r.on("value", (s) => cb(s.val())); offs.push(() => r.off("value", f)) }
function unwatchAll() { offs.forEach((f) => f()); offs = []; clearInterval(tick); tick = null; bots.forEach(clearTimeout); bots = [] }

/* ================= الشاشات ================= */
const app = $("#app");
function logo() { return `<a class="brand" href="/"><div class="mark">أ</div><img class="wm" src="/img/wordmark.png" alt="أبجد"></a>` }
function foot() { return `<div class="foot"><a href="/how/">طريقة اللعب</a><i>·</i><a href="/terms/">شروط الخدمة</a><i>·</i><a href="/privacy/">سياسة الخصوصية</a><i>·</i><a href="https://shamlsites.com" target="_blank" rel="noopener">موقع آخر من أعمالنا</a></div>` }
function setView(v, html) {
  view = v; app.innerHTML = html;
  if ((v === "play" || v === "result") && code && room.host === me.id) { const b = document.createElement("button"); b.className = "menu-btn fab"; b.id = "mn"; b.setAttribute("aria-label", "القائمة"); b.textContent = "☰"; b.onclick = hostMenu; app.appendChild(b) }
}

function invite(q) {
  unwatchAll(); code = null; room = {};
  setView("invite", `
    ${logo()}
    <p class="tag">دعاك أحدهم للعب في الغرفة <b>${esc(q)}</b>. اكتب اسمك وادخل مباشرة.</p>
    <div class="card">
      <label class="small mut">اسمك</label>
      <input id="nm" maxlength="14" autocomplete="off" placeholder="مثال: سارة" value="${esc(me.name)}">
      <button class="btn sun" id="go">دخول الغرفة</button>
      <p class="small mut" style="text-align:center"><a href="#" id="oth">غرفة أخرى أو إنشاء غرفة</a></p>
    </div>
    ${foot()}`);
  const go = async () => { const v = ($("#nm").value || "").trim(); if (!v) { toast("اكتب اسمك أولًا"); return $("#nm").focus() } saveName(v); $("#go").disabled = true; await joinRoom(q); if (!code) { $("#go").disabled = false; history.replaceState(null, "", location.pathname); home() } };
  $("#go").onclick = go;
  $("#nm").onkeydown = (e) => { if (e.key === "Enter") go() };
  $("#oth").onclick = (e) => { e.preventDefault(); history.replaceState(null, "", location.pathname); home() };
  pullSavedName();
  if (me.name && !inviteTried) { inviteTried = true; go() }
}
let inviteTried = false;

function home() {
  const q0 = new URLSearchParams(location.search).get("room") || "";
  if (/^\d{4}$/.test(q0) && fbReady()) return invite(q0);
  unwatchAll(); code = null; room = {};
  const can = fbReady();
  const q = q0;
  const known = me.google && me.name;
  setView("home", `
    ${logo()}
    <p class="tag">حرف عشوائي وست فئات. اكتب كلمات تبدأ بالحرف قبل انتهاء الوقت، والكلمة التي لا يكتبها غيرك تساوي نقاطًا أكثر.</p>
    ${me.google ? `<div class="acct"><span>مسجّل بحساب قوقل${me.gmail ? " · " + esc(me.gmail) : ""}</span><a href="#" id="so">خروج</a></div>` : ""}
    <div class="card">
      ${known ? `<div id="gr" class="greet">أهلًا، <b>${esc(me.name)}</b> <a href="#" id="ch">تغيير</a></div>` : ""}
      <div id="nmw" class="${known ? "hide" : ""}"><label class="small mut">اسمك</label>
      <input id="nm" maxlength="14" autocomplete="off" placeholder="مثال: سارة" value="${esc(me.name)}"></div>
      <button class="btn sun" id="mk" ${can ? "" : "disabled"}>إنشاء غرفة</button>
      <div class="sep">أو ادخل بالرمز</div>
      <div class="row"><input id="cd" inputmode="numeric" maxlength="4" placeholder="رمز من ٤ أرقام" value="${esc(q)}" style="direction:ltr;text-align:center"><button class="btn fix" id="jn" style="width:auto" ${can ? "" : "disabled"}>دخول</button></div>
      ${can ? "" : `<p class="small mut">اللعب عبر الإنترنت غير مفعّل بعد. يمكنك تجربة اللعبة الآن مع لاعبين آليين.</p>`}
    </div>
    <button class="btn ghost" id="demo">تجربة بلا إنترنت (مع لاعبين آليين)</button>
    ${foot()}`);
  const nm = () => { const v = ($("#nm").value || "").trim(); if (!v) { $("#nmw").classList.remove("hide"); toast("اكتب اسمك أولًا"); $("#nm").focus(); return null } if (v !== me.name || me.google) saveName(v); return v };
  $("#mk").onclick = () => { if (nm()) createRoom() };
  $("#jn").onclick = () => { if (!nm()) return; const c = $("#cd").value.trim(); if (!/^\d{4}$/.test(c)) return toast("الرمز أربعة أرقام"); joinRoom(c) };
  $("#demo").onclick = () => { if (nm()) startDemo() };
  const ch = $("#ch"); if (ch) ch.onclick = (e) => { e.preventDefault(); $("#gr").classList.add("hide"); $("#nmw").classList.remove("hide"); $("#nm").focus() };
  const so = $("#so"); if (so) so.onclick = async (e) => { e.preventDefault(); try { await AUTH.signOut() } catch (er) {} };
  pullSavedName();
}

function login() {
  unwatchAll(); code = null; room = {};
  const q = new URLSearchParams(location.search).get("room");
  setView("login", `
    ${logo()}
    <p class="tag">${q ? "دعاك أحدهم للعب في الغرفة <b>" + esc(q) + "</b>. " : ""}سجّل دخولك بقوقل ليحفظ الموقع اسمك، أو تابع كضيف.</p>
    <div class="card">
      <button class="btn sun" id="gg"><span class="gl">G</span> المتابعة بحساب قوقل</button>
      <div class="sep">أو</div>
      <button class="btn ghost" id="gs">المتابعة كضيف</button>
      <p class="small mut">كضيف تكتب اسمك في كل مرة. بحساب قوقل نحفظ اسمك فتدخل أسرع. لا نرسل أي رسائل ولا ننشر شيئًا باسمك.</p>
    </div>
    ${foot()}`);
  $("#gs").onclick = () => { sess.set("ab_guest", "1"); setUser(null); home() };
  $("#gg").onclick = signInGoogle;
}
async function signInGoogle() {
  if (!AUTH) return toast("تسجيل الدخول غير متاح الآن");
  const prov = new firebase.auth.GoogleAuthProvider();
  try { await AUTH.signInWithPopup(prov) }
  catch (e) {
    const c = (e && e.code) || "";
    if (c === "auth/popup-blocked" || c === "auth/operation-not-supported-in-this-environment") { try { return await AUTH.signInWithRedirect(prov) } catch (e2) { return toast("تعذّر فتح نافذة قوقل") } }
    if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request") return;
    if (c === "auth/operation-not-allowed") return toast("تسجيل قوقل غير مفعّل بعد، تابع كضيف الآن");
    if (c === "auth/unauthorized-domain") return toast("هذا النطاق غير مصرّح به لتسجيل قوقل بعد");
    toast("تعذّر تسجيل الدخول (" + (c || "خطأ") + ")");
  }
}

async function createRoom() {
  if (!ONLINE && !initFirebase()) return toast("الاتصال غير متاح الآن");
  for (let i = 0; i < 12; i++) {
    const c = String(Math.floor(1000 + Math.random() * 9000));
    const snap = await DB.ref("rooms/" + c).once("value");
    if (snap.exists()) continue;
    code = c;
    try {
      await R().set({ createdAt: firebase.database.ServerValue.TIMESTAMP, host: me.id, settings: { dur: 90, grace: GRACE_DEFAULT }, players: { [me.id]: { name: me.name } }, state: { status: "lobby", n: 0 } });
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
  lastKey = ""; lastMedals = { g: [], s: [] }; animRound = 0;
  history.replaceState(null, "", "?room=" + code);
  unwatchAll();
  watch("", (v) => { if (!v) return; room = v; route() });
}

/* تجربة بلا إنترنت: قاعدة وهمية ولاعبان آليان */
function startDemo() {
  unwatchAll(); DB = new MockDB(); ONLINE = false; offset = 0; code = "0000";
  DB.ref("rooms/0000").set({ createdAt: Date.now(), host: me.id, settings: { dur: 60, grace: GRACE_DEFAULT }, state: { status: "lobby", n: 0 },
    players: { [me.id]: { name: me.name }, bot1: { name: "نور" }, bot2: { name: "سالم" } } });
  enterRoom();
}
const BANK = [
  ["إنسان", "محمد أحمد علي حسن حسين خالد سعد سالم سلمان عمر عبدالله ياسر جاسم جابر باسم بدر ناصر نايف فهد فيصل ماجد مروان منصور مريم سارة سلمى نور ليلى لينا هدى هند جميلة زينب رنا دانة بدور تالا"],
  ["حيوان", "أسد أرنب أفعى ثعلب ثور جمل جاموس حصان حمار حمامة خروف خنزير دب دجاجة ذئب ذبابة رخمة زرافة سمكة سلحفاة سنجاب صقر ضفدع ضبع عصفور عقرب غزال غراب فيل فأر فهد قرد قطة كلب كنغر لقلق نمر نسر نحلة نملة هدهد وعل يمامة"],
  ["نبات", "تفاح تمر توت جزر جرجير حمص خيار خس خوخ دراق رمان رز زيتون زعتر سبانخ سفرجل شمام شعير صبار طماطم عنب عدس فراولة فجل فلفل قمح قرنبيط كرز كمثرى كوسا ليمون لوز ملفوف موز مشمش نعناع نخل ورد وردة يقطين ياسمين باذنجان بطيخ بصل برتقال بامية بنجر"],
  ["جماد", "باب بيت بطانية بالون جدار جرس جوال حقيبة حذاء حبل خاتم خزانة دفتر دلو ساعة سيارة سرير سكين شباك صندوق صحن طاولة طبق عجلة عصا علبة قلم قدر قفل كرسي كتاب كوب كاس لمبة لوح مفتاح مقص مرآة مسطرة نافذة نظارة هاتف وسادة ورقة"],
  ["مدينة", "أبها أبوظبي أمستردام باريس بغداد برلين بيروت بكين تبوك تونس جدة جنيف حلب حائل حمص دبي دمشق الدوحة الرباط الرياض روما سيدني سيول صنعاء صور طرابلس طوكيو عمان عدن غزة فاس القاهرة القطيف الكويت لندن لشبونة مكة مسقط المدينة المنامة مدريد نيويورك الناصرية هافانا وهران ينبع"],
  ["دولة", "الأردن الإمارات أمريكا إيطاليا إسبانيا ألمانيا إيران إندونيسيا البحرين بريطانيا باكستان بلجيكا البرازيل تونس تركيا تايلند جيبوتي الجزائر الدنمارك روسيا رومانيا سوريا السعودية السودان سويسرا الصين العراق عمان فرنسا فلسطين قطر كندا الكويت كوبا لبنان ليبيا مصر المغرب موريتانيا نيجيريا النرويج الهند هولندا اليابان اليمن اليونان"]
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
  if (ONLINE && code && room.players && !room.players[me.id] && room.host !== me.id) {
    unwatchAll(); code = null; room = {}; lastKey = ""; history.replaceState(null, "", location.pathname); toast("أزالك المضيف من الغرفة"); return home();
  }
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
    <div class="card" style="position:relative">${isHost() ? `<button class="menu-btn" id="mn" aria-label="القائمة">☰</button>` : ""}<div class="small mut" style="text-align:center">رمز الغرفة</div><div class="code">${esc(code)}</div>
      ${ONLINE ? `<div class="qr" id="qr"></div><div class="small mut" style="text-align:center">امسح الرمز بكاميرا الجوال للدخول مباشرة</div><button class="btn ghost" id="sh">مشاركة رابط الغرفة</button>` : ""}</div>
    <div class="card"><div class="small mut">اللاعبون (<span id="pc">0</span>)</div><div class="chips" id="pl"></div></div>
    <div class="card ${isHost() ? "" : "hide"}" id="hs"><label class="small mut">مدة الجولة</label>
      <select id="dur">${DURATIONS.map((d) => `<option value="${d}">${d} ثانية</option>`).join("")}</select>
      <label class="small mut">مهلة التسليم بعد أول من يضغط «خلصت»</label>
      <select id="gr2">${GRACES.map((g) => `<option value="${g}">${g ? g + " ثانية" : "بلا مهلة (فورًا)"}</option>`).join("")}</select></div>
    <div class="sticky"><button class="btn sun" id="st"></button></div>
    <button class="btn ghost" id="lv">خروج</button>`);
  $("#dur").value = (room.settings && room.settings.dur) || 90;
  $("#dur").onchange = (e) => R("settings/dur").set(+e.target.value);
  $("#gr2").value = room.settings && room.settings.grace != null ? room.settings.grace : GRACE_DEFAULT;
  $("#gr2").onchange = (e) => R("settings/grace").set(+e.target.value);
  const qb = $("#qr"); if (qb && window.qrSvg) { try { qb.innerHTML = window.qrSvg(roomUrl()) } catch (e) { qb.remove() } }
  shownChips = new Set();
  $("#st").onclick = () => startRound();
  $("#lv").onclick = leave;
  const sh = $("#sh"); if (sh) sh.onclick = shareRoom;
  const mn = $("#mn"); if (mn) mn.onclick = hostMenu;
  lobbyUpdate();
}
let shownChips = new Set();
const roomUrl = () => location.origin + location.pathname + "?room=" + code;
function lobbyUpdate() {
  const ids = Object.keys(players());
  $("#pc").textContent = ids.length;
  $("#pl").innerHTML = ids.map((u) => `<span class="chip ${u === me.id ? "me" : ""} ${u === room.host ? "host" : ""} ${shownChips.has(u) ? "" : "new"}">${pname(u)}</span>`).join("");
  ids.forEach((u) => shownChips.add(u));
  const gs = $("#gr2"); if (gs && room.settings && room.settings.grace != null && document.activeElement !== gs) gs.value = room.settings.grace;
  const ds = $("#dur"); if (ds && room.settings && room.settings.dur && document.activeElement !== ds) ds.value = room.settings.dur;
  const b = $("#st"); if (!b) return;
  if (isHost()) { b.textContent = ids.length < 2 ? "بانتظار لاعب آخر على الأقل" : "ابدأ الجولة"; b.disabled = ids.length < 2 }
  else { b.textContent = "بانتظار المضيف ليبدأ…"; b.disabled = true }
}
function hostMenu() {
  const old = $("#hm"); if (old) return old.remove();
  const d = document.createElement("div"); d.id = "hm"; d.className = "hmenu";
  const others = Object.keys(players()).filter((u) => u !== me.id);
  d.innerHTML = `<div class="hrow"><span>رمز الغرفة <b style="direction:ltr;display:inline-block">${esc(code)}</b></span><a href="#" id="hc">نسخ</a></div>
    <div class="small mut" style="margin-top:8px">إزالة لاعب</div>
    ${others.length ? others.map((u) => `<div class="hrow"><span>${pname(u)}</span><a href="#" class="hk" data-u="${esc(u)}">إزالة</a></div>`).join("") : `<div class="small mut">لا يوجد لاعبون آخرون</div>`}`;
  const mb = $("#mn"); if (mb.classList.contains("fab")) d.classList.add("fixed"); mb.parentNode.appendChild(d);
  $("#hc").onclick = async (e) => { e.preventDefault(); try { await navigator.clipboard.writeText(code); toast("تم نسخ الرمز") } catch (er) { toast("الرمز " + code) } };
  d.querySelectorAll(".hk").forEach((a) => a.onclick = (e) => { e.preventDefault(); const u = a.dataset.u; if (confirm("إزالة " + ((players()[u] || {}).name || "اللاعب") + " من الغرفة؟")) { R("players/" + u).remove(); d.remove() } });
}
async function shareRoom() {
  const url = roomUrl(), text = "تعال العب أبجد معي! رمز الغرفة " + code;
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
  const t = now(), start = st.startAt, end = effEnd(st), pre = t < start;
  const ansN = (room.answers && room.answers[st.n]) || {}, ids = Object.keys(players());
  const allDone = !pre && ids.length > 1 && ids.every((u) => (ansN[u] || {}).done);   // الكل ضغط «خلصت»: ننتقل للنتائج فورًا
  const over = t >= end || allDone;
  const ct = $("#ct"); if (ct) { ct.classList.toggle("hide", !pre); if (pre) bump($("#cn"), Math.max(1, Math.ceil((start - t) / 1000))) }
  const left = Math.max(0, Math.ceil((end - Math.max(t, start)) / 1000)), total = (st.endsAt - st.startAt) / 1000;
  $("#tn").textContent = left; $("#ti").style.width = Math.max(0, Math.min(100, (end - Math.max(t, start)) / (st.endsAt - st.startAt) * 100)) + "%";
  $("#tb").classList.toggle("low", left <= 10); $("#tn").classList.toggle("low", left <= 10 && !pre);
  const mineDone = !!((room.answers && room.answers[st.n] && room.answers[st.n][me.id] || {}).done);
  const locked = pre || over || mineDone;
  CATS.forEach((_, i) => { const inp = $("#i" + i); if (inp) { inp.disabled = locked; if (!pre && !locked && i === 0 && !inp.dataset.fx) { inp.dataset.fx = 1; inp.focus() } } });
  $("#dn").disabled = locked;
  const bn = $("#bn");
  if (st.grace && !over) { bn.classList.remove("hide"); bn.textContent = (st.grace.by === me.id ? "أنهيت إجاباتك. " : pname2(st.grace.by) + " خلّص! ") + "باقي " + left + " ث" }
  else bn.classList.add("hide");
  if (over) { if (flushed !== st.n) { flushed = st.n; finalFlush(st.n); scheduleResult(st, allDone) } $("#tn").textContent = "0"; bn.classList.remove("hide"); bn.textContent = allDone ? "الكل خلّص! نحسب النتائج" : "انتهى الوقت… نحسب النتائج" }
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
  const gm = graceMs();
  R("state").transaction((s) => { if (s && s.status === "play" && s.n === n && !s.grace) { s.grace = { by: uid, endsAt: Math.min(s.endsAt, now() + gm) }; return s } return undefined });
}
function scheduleResult(st, fast) {
  setTimeout(() => R("state").transaction((s) => { if (s && s.status === "play" && s.n === st.n) { s.status = "result"; return s } return undefined }), fast ? 300 + Math.random() * 500 : 1500 + Math.random() * 1500);
}

/* ---- النتائج ---- */
const badSet = (n) => new Set(((room.verdicts || {})[n] || {}).bad || []);
const verdictDone = (n) => !!((room.verdicts || {})[n] || {}).done;
let gaveUp = 0;
/* فحص الكلمات بالذكاء الاصطناعي: لاعب واحد فقط (من يسبق بالحجز) يرسل الكلمات ويكتب الحكم للجميع */
async function runCheck(st) {
  if (!ONLINE) return;
  const n = st.n;
  try {
    const res = await R("verdicts/" + n).transaction((v) => (v ? undefined : { by: me.id, done: false }));
    if (!res || !res.committed) return;
    const ans = (await R("answers/" + n).once("value")).val() || {}, items = [], keys = [];
    Object.keys(ans).forEach((u) => CATS.forEach((c, i) => { const w = ans[u]["c" + i]; if (w && isValid(w, st.letter)) { const k = i + "|" + core(w); if (!keys.includes(k)) { keys.push(k); items.push({ c, w }) } } }));
    let bad = [];
    try {
      if (items.length) {
        const r = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ letter: st.letter, items }) });
        const j = await r.json(); if (j && j.ok) bad = j.bad.map((ix) => keys[ix]).filter(Boolean);
      }
    } catch (e) {}
    await R("verdicts/" + n).set({ by: me.id, done: true, bad });
  } catch (e) { console.error(e) }
}
function result(st) {
  setView("result", `
    <div class="topbar"><div class="letter" style="width:70px;height:70px;font-size:46px">${esc(st.letter)}</div><div><h2>نتائج الجولة ${st.n}</h2><div class="small mut" id="sub"></div></div></div>
    <div class="chk hide" id="chk"><span class="sp"></span>جارٍ فحص الكلمات بالذكاء الاصطناعي…</div>
    <div class="tw" id="tw"><table id="tb"></table></div>
    <div class="lg"><span><b class="gu">+${PTS_UNIQUE}</b> كلمة لم يكتبها غيرك</span><span><b class="gs">+${PTS_SHARED}</b> كلمة مشتركة</span><span><b>✗</b> كلمة مرفوضة</span></div>
    <div class="small mut">اسحب الجدول يمينًا ويسارًا لرؤية كل الفئات.</div>
    <div class="sticky"><button class="btn sun" id="nx"></button></div>
    <button class="btn ghost" id="lv">خروج</button>`);
  $("#nx").onclick = () => startRound(); $("#lv").onclick = leave;
  if (ONLINE) { setTimeout(() => runCheck(st), 400); setTimeout(() => { gaveUp = st.n; if (view === "result" && room.state && room.state.n === st.n) resultUpdate(room.state) }, 9000) }
  resultUpdate(st);
}
let lastMedals = { g: [], s: [] }, animRound = 0;
function bump(el, v) { if (!el || el.textContent === String(v)) return; el.textContent = v; el.style.animation = "none"; void el.offsetWidth; el.style.animation = "" }
function countTo(el, from, to, ms) { const t0 = performance.now(); (function f(t) { if (!el.isConnected) return; const k = Math.min(1, (t - t0) / ms); el.textContent = Math.round(from + (to - from) * k); if (k < 1) requestAnimationFrame(f) })(t0) }
function fly(fromEl, toEl, html, cls, done) {
  if (!fromEl || !toEl || !fromEl.isConnected || !toEl.isConnected) return done && done();
  const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect(), c = document.createElement("div");
  c.className = "fly " + cls; c.innerHTML = html; c.style.left = a.left + a.width / 2 + "px"; c.style.top = a.top + a.height / 2 + "px"; document.body.appendChild(c);
  requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transform = `translate(calc(-50% + ${b.left - a.left + (b.width - a.width) / 2}px), calc(-50% + ${b.top - a.top + (b.height - a.height) / 2}px)) scale(1.25)` }));
  setTimeout(() => { c.remove(); done && done() }, 900);
}
function resultUpdate(st) {
  if (view !== "result" || !st) return;
  const waiting = ONLINE && !verdictDone(st.n) && gaveUp !== st.n;
  $("#chk").classList.toggle("hide", !waiting); $("#tw").classList.toggle("hide", waiting);
  if (waiting) { $("#nx").disabled = true; $("#nx").textContent = "نفحص الكلمات…"; return }
  const ans = room.answers || {}, letters = room.letters || {};
  const per = {}, totals = {}; Object.keys(players()).forEach((u) => (totals[u] = 0));
  Object.keys(letters).forEach((n) => { per[n] = scoreRound(ans[n] || {}, letters[n], badSet(n)); Object.keys(per[n]).forEach((u) => { totals[u] = (totals[u] || 0) + per[n][u].total }) });
  const cur = per[st.n] || {}, ids = Object.keys(players()), rt = (u) => (cur[u] || {}).total || 0;
  // الترتيب بحسب نقاط هذه الجولة فقط (والتعادل بالرصيد الكلي)
  const order = ids.slice().sort((a, b) => rt(b) - rt(a) || (totals[b] || 0) - (totals[a] || 0));
  // القلادات: ذهبية لأعلى نقاط في الجولة، فضية للتي تليها
  const tops = Array.from(new Set(order.map(rt).filter((v) => v > 0))).sort((a, b) => b - a);
  const medals = { g: order.filter((u) => tops[0] != null && rt(u) === tops[0]), s: order.filter((u) => tops[1] != null && rt(u) === tops[1]) };
  const first = animRound !== st.n, prev = lastMedals, MJ = { g: "🥇", s: "🥈" };
  const moves = [];
  if (first) ["g", "s"].forEach((t) => medals[t].forEach((u) => { if (prev[t].length && !prev[t].includes(u) && ids.includes(prev[t][0])) moves.push({ t, u, from: prev[t][0] }) }));
  const hidden = new Set(moves.map((m) => m.t + m.u)), isNew = (t, u) => first && !prev[t].length && medals[t].includes(u);
  const cell = (u, i) => {
    const w = ((ans[st.n] || {})[u] || {})["c" + i], p = (((cur[u] || {}).pts) || [])[i] || 0, cl = p === PTS_UNIQUE ? "u" : p === PTS_SHARED ? "s" : "z";
    return `<td class="c ${cl}"><span class="w">${w ? esc(w) : "—"}</span><span class="p">${p ? "+" + p : (w ? (isValid(w, st.letter) ? "✗ مرفوضة" : "✗") : "0")}</span></td>`;
  };
  const med = (u) => ["g", "s"].filter((t) => medals[t].includes(u)).map((t) => `<span class="md ${isNew(t, u) ? "pop" : ""}" id="md-${t}-${esc(u)}" ${hidden.has(t + u) ? 'style="visibility:hidden"' : ""}>${MJ[t]}</span>`).join("");
  $("#tw").classList.toggle("anim", first);
  $("#tb").innerHTML = `<thead><tr><th>اللاعب</th>${CATS.map((c) => `<th>${c}</th>`).join("")}<th>مجموع الجولة</th><th>الرصيد الكلي</th></tr></thead><tbody>` +
    order.map((u) => `<tr class="${u === me.id ? "me" : ""}"><th><span class="ms" id="ms-${esc(u)}">${med(u)}</span>${pname(u)}</th>${CATS.map((_, k) => cell(u, k)).join("")}<td class="tt r" id="rt-${esc(u)}">${rt(u)}</td><td class="tt" id="bt-${esc(u)}">${first ? (totals[u] || 0) - rt(u) : totals[u] || 0}</td></tr>`).join("") + `</tbody>`;
  $("#sub").textContent = ids.length + " لاعبين · الجولة " + st.n;
  const nx = $("#nx"); nx.textContent = isHost() ? "جولة جديدة" : "بانتظار المضيف…"; nx.disabled = !isHost();
  lastMedals = { g: medals.g.slice(), s: medals.s.slice() };
  if (!first) return;
  animRound = st.n;
  // 1) الأرقام تنتقل من مجموع الجولة إلى الرصيد الكلي
  setTimeout(() => order.forEach((u, i) => {
    const r = $("#rt-" + u), bt = $("#bt-" + u), v = rt(u), tot = totals[u] || 0; if (!r || !bt) return;
    if (!v) { bt.textContent = tot; return }
    setTimeout(() => fly(r, bt, "+" + v, "num", () => { countTo(bt, tot - v, tot, 600); bt.classList.add("hit"); setTimeout(() => bt.classList.remove("hit"), 900) }), i * 120);
  }), 700);
  // 2) القلادة تنتقل من حاملها السابق إلى الجديد
  moves.forEach((m, i) => setTimeout(() => {
    const src = $("#ms-" + m.from), dst = $("#md-" + m.t + "-" + m.u);
    fly(src, dst, MJ[m.t], "medalfly", () => { if (dst && dst.isConnected) { dst.style.visibility = ""; dst.classList.add("pop") } });
  }, 2100 + i * 250));
}

/* ================= الإقلاع ================= */
initFirebase();
window.__ab = { get DB() { return DB }, norm, core, isValid, scoreRound, CATS, startDemo, MockDB, get room() { return room }, get state() { return room.state }, startRound, home, login };
(async function boot() {
  const link = new URLSearchParams(location.search).get("room");
  const seen = store.get("ab_seen"); store.set("ab_seen", "1");
  let user = null;
  if (AUTH) {
    user = await new Promise((res) => { let done = false; const t = setTimeout(() => { if (!done) { done = true; res(null) } }, 3500);
      const off = AUTH.onAuthStateChanged((u) => { if (done) return; done = true; clearTimeout(t); off(); res(u) }) });
  }
  setUser(user);
  if (user || !AUTH || sess.get("ab_guest")) home();
  else if (link && !seen) { sess.set("ab_guest", "1"); home() }   // أول زيارة عبر رابط غرفة: يُعامل كضيف مباشرة
  else login();
  if (AUTH) AUTH.onAuthStateChanged((u) => {
    if (u && !me.google) { setUser(u); if (view === "login" || view === "home") home(); else pullSavedName() }
    else if (!u && me.google) { setUser(null); sess.set("ab_guest", ""); if (view === "home") login() }
  });
})();
