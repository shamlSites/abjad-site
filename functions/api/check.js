/* فحص الكلمات بالذكاء الاصطناعي (Cloudflare Pages Function).
   المفتاح يُقرأ من السر GEMINI_API_KEY ولا يظهر للاعبين.
   الطلب:  POST /api/check  {letter, items:[{c:"حيوان", w:"بقرة"}, ...]}
   الرد:   {ok:true, bad:[فهارس الكلمات المرفوضة]}  أو {ok:false, bad:[]} عند أي عطل (يُسامَح اللاعب). */
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestPost({ request, env }) {
  let body; try { body = await request.json() } catch (e) { return json({ ok: false, bad: [] }, 400) }
  const letter = String(body.letter || "").slice(0, 2);
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 80).map((x) => ({ c: String((x && x.c) || "").slice(0, 20), w: String((x && x.w) || "").slice(0, 30) }));
  if (!letter || !items.length) return json({ ok: true, bad: [] });
  if (!env.GEMINI_API_KEY) return json({ ok: false, bad: [], why: "no key" });

  const list = items.map((x, i) => `${i}. [${x.c}] ${x.w}`).join("\n");
  const prompt = `أنت حَكَم في لعبة عربية اسمها «أبجد» (مثل حيوان نبات جماد). الحرف المطلوب: «${letter}».
لكل سطر فئة بين قوسين ثم كلمة كتبها لاعب. ارفض الكلمة فقط إذا كانت واضحة الخطأ:
- ليست من الفئة المذكورة (مثل «باب» في فئة حيوان).
- كلام بلا معنى أو حروف عشوائية أو تكرار حرف.
- لا تبدأ بالحرف المطلوب (بعد إهمال «ال» التعريف والتشكيل وتوحيد الهمزات).
اقبل الكلمة إذا كانت صحيحة وموجودة فعلًا في الفئة: الفصحى والعامية الشائعة، وأسماء الأشخاص العربية والأجنبية، وأخطاء الإملاء الخفيفة.
ارفض الكلمة المخترعة: إذا لم تعرف أنها اسم حقيقي في هذه الفئة وكانت تبدو مصطنعة أو مركّبة أو مختلقة (مثل «شكرستان» مدينة)، فارفضها. لا تقبل كلمة لمجرد أنها تبدو شبيهة باسم مكان.
التسامح عند الشك لأسماء الأشخاص فقط، وكذلك للقرى الصغيرة الحقيقية المعروفة محليًا.
فئة «جماد» واسعة: تقبل أي شيء غير حي (أدوات، أثاث، مواد، عملات مثل «روبية»، أطعمة ومشروبات، ملابس، سيارات، أجهزة، أماكن وأشياء عامة). لا ترفض كلمة جماد حقيقية لمجرد أنها غير مألوفة.
اقبل الكلمات المعرّبة والأجنبية الشائعة بأي إملاء عربي معقول (مثل «ربية» أو «روبية»، «كمبيوتر» أو «كومبيوتر»)، ولا ترفض كلمة صحيحة بسبب خطأ في الإملاء أو حذف حرف مد.
فئة «مدينة / قرية» تقبل المدن والقرى والبلدات الحقيقية. فئة «دولة» تقبل الدول فقط. فئة «اسم» تقبل أسماء الأشخاص.
القائمة:
${list}
أجب بـ JSON فقط بهذا الشكل: {"bad":[أرقام الأسطر المرفوضة]}`;

  const errs = [];
  for (const model of MODELS) {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: ctl.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: "application/json" } })
      });
      clearTimeout(t);
      if (!r.ok) { let m = ""; try { m = ((await r.json()).error || {}).message || "" } catch (e) {} errs.push(model + " " + r.status + " " + m.slice(0, 160).replace(env.GEMINI_API_KEY, "***")); continue }
      const j = await r.json(), txt = (((j.candidates || [])[0] || {}).content || {}).parts;
      const out = JSON.parse((txt || []).map((p) => p.text || "").join("") || "{}");
      const bad = (Array.isArray(out.bad) ? out.bad : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < items.length);
      return json({ ok: true, bad: Array.from(new Set(bad)) });
    } catch (e) { errs.push(model + " " + String(e && e.message || e).slice(0, 100)) }
  }
  return json({ ok: false, bad: [], why: errs });
}
