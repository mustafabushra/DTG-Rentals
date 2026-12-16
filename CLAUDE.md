# DTG Rentals — ملاحظات ثابتة للتطوير

## تخطيط الآيفون (التطبيق المفتوح من الشاشة الرئيسية) — لا تغيّره
تم ضبطه وتأكيده على الآيفون (ديسمبر 2026). الآيفون يعطي التطبيق مساحة أقصر من الشاشة،
والجزء اللي تحتها يرسمه النظام بلون خلفية الصفحة — التطبيق ما يقدر يرسم فيه.
- `app/+html.tsx`: `#root` بـ `position: fixed; inset: 0`. **لا تمدّه بارتفاع الشاشة** (جربناها: تقص الشريط السفلي).
- `app/+html.tsx`: سكربت يحسب `window.__dtgBottomGap` (الفرق بين الشاشة والمساحة المعطاة).
- `WebBottomBar` و `WebSidebar` و `AiOrb`: الحشوة السفلية = `insets.bottom - gap`، والـ gap يُقرأ **دايماً** من `useBottomGap()` (يتحدّث مع تغيّر المساحة/الرجوع للتطبيق). لا تقرأ `window.__dtgBottomGap` مباشرة وقت الرسم: الآيفون يغيّر المساحة بعد الفتح، والقيمة القديمة ترفع الشريط.
- `app/_layout.tsx`: لون `html/body` = لون اللي فوقه: القائمة مفتوحة ← `chromeRaised`، صفحة فيها الشريط السفلي ← `card`، غير كذا ← `background`.

## قواعد عامة
- التواريخ ممكن تكون ناقصة في البيانات: أي `.split/.slice/.localeCompare` على تاريخ لازم `(x ?? '')`.
- الأخطاء عند المستخدمين تنسجّل في `orgs/{org}/errorLogs` — ارجع لها قبل التخمين.
- PDF على الويب يُعرض بـ `components/features/PdfPages.tsx` (pdf.js في `public/pdfjs/`)، مو iframe.
- اختبارات القواعد (`rules-tests/`) تشتغل في CI قبل نشر `firestore.rules`.
- محتوى الملفات ما ينحفظ داخل سجل المرفق: دائماً في `fileChunks` (`saveChunks`) والمرفق فيه `chunks` بس. الصور: `uri` = نسخة مصغّرة، والكاملة في `fileChunks` (`fullChunks`). السبب: كانت 93% من حجم التحميل عند فتح التطبيق.
- سجل الإجراءات ينحمّل منه آخر 300 عند الفتح (`AUDIT_INITIAL`)، والكامل من صفحة السجل (`loadAllAuditLogs`).
- ويدجت الآيفون (Scriptable): المصدر `widget/DTG-Widget.js`، وبعد أي تعديل شغّل `python3 widget/build.py` (يبني `public/widget/DTG.scriptable`). صفحة التركيب: `/widget/`.
- `components/ai/AiOrb.tsx` فيه `return null` مبكر (حوالي سطر 326): **أي hook جديد (useRef/useState/useEffect) لازم ينحط فوقه** مع باقي الـ hooks. hook تحته = التطبيق كله يطلع "حدث خطأ غير متوقع" عند الفتح (صارت 16 ديسمبر 2026).
