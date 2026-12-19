# أبجد

لعبة جماعية: حرف عشوائي وست فئات (إنسان، حيوان، نبات، جماد، دولة، مدينة). موقع ثابت (HTML/CSS/JS) و Firebase Realtime Database للمزامنة.

## الملفات
- `index.html`, `style.css`, `app.js`: اللعبة كاملة.
- `firebase-config.js`: إعدادات Firebase (قيم عامة). فارغة حاليًا، وبدونها تعمل «التجربة بلا إنترنت» فقط.
- `database.rules.json`: قواعد Realtime Database (تُلصق في لوحة Firebase).
- `_headers`: منع تخزين الملفات مؤقتًا في Cloudflare Pages.

## الإعداد
1. أنشئ مشروع Firebase وفعّل Realtime Database، والصق `database.rules.json` في تبويب Rules.
2. سجّل تطبيق ويب وانسخ القيم إلى `firebase-config.js` (مع `databaseURL`).
3. اربط المستودع بمشروع Cloudflare Pages (بلا أمر بناء، والمجلد الجذر)، وأضف النطاق `abjad.shamlsites.com`.
4. تسجيل الدخول: في Firebase → Authentication → Sign-in method فعّل `Google`. وفي Settings → Authorized domains أضف `abjad.shamlsites.com` (و`abjad-f55.pages.dev` للتجربة). بدون هذا يعمل الضيف فقط.
5. بعد أي تعديل على `database.rules.json` انشره من تبويب Rules في Realtime Database.

## الدخول
- شاشة الدخول: قوقل أو ضيف. من يصل برابط غرفة لأول مرة يدخل كضيف مباشرة. من سجّل بقوقل يتخطى الشاشة ويُحفظ اسمه (على الجهاز وفي `users/{uid}/name`). الضيف يكتب اسمه في كل زيارة.

## الخط
شعار «أبجد» صورة (`img/wordmark.png`) مرسومة بخط ثمانية، ولم يُضمَّن ملف الخط في الموقع لأن ترخيصه يمنع إتاحته للتنزيل عبر الويب. لاستخدامه في النصوص راسل ask@thmanyah.com لرخصة ويب.

## القواعد الحالية (مؤقتة)
- كلمة لم يكتبها غيرك: 10 نقاط. كلمة مشتركة: 5 نقاط. كلمة لا تبدأ بالحرف: 0.
- بعد ضغط «خلصت» تبدأ مهلة 10 ثوانٍ للباقين.
- مدة الجولة: 60 أو 90 أو 120 ثانية يختارها المضيف.
- لا يوجد قاموس للتحقق من صحة الكلمات في هذه النسخة.
