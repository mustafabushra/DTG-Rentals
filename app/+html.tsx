/**
 * +html.tsx — Expo Web HTML root.
 * Sets dir="rtl" so all browser defaults (text direction, scrollbars,
 * flex start/end, writing-mode) are RTL without any CSS overrides.
 */
import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

const ICON = '/assets/assets/images/icon.39a1b62defb82f9452ac85736b10ac99.png';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />

        {/* ── Viewport: prevents zoom on input focus on iOS ── */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover, maximum-scale=1, user-scalable=no"
        />

        {/* ── PWA / Manifest ── */}
        <link rel="manifest" href="/manifest.json" />

        {/* ── Theme colors ── */}
        <meta name="theme-color" content="#0F2A47" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0F2A47" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#0F2A47" />
        <meta name="msapplication-navbutton-color" content="#0F2A47" />
        <meta name="msapplication-TileColor" content="#0F2A47" />
        <meta name="msapplication-TileImage" content={ICON} />

        {/* ── iOS PWA ── */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="DTG Rentals" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="format-detection" content="telephone=no" />

        {/* Apple touch icons (all required sizes for iOS) */}
        <link rel="apple-touch-icon" href={ICON} />
        <link rel="apple-touch-icon" sizes="57x57"   href={ICON} />
        <link rel="apple-touch-icon" sizes="60x60"   href={ICON} />
        <link rel="apple-touch-icon" sizes="72x72"   href={ICON} />
        <link rel="apple-touch-icon" sizes="76x76"   href={ICON} />
        <link rel="apple-touch-icon" sizes="114x114" href={ICON} />
        <link rel="apple-touch-icon" sizes="120x120" href={ICON} />
        <link rel="apple-touch-icon" sizes="144x144" href={ICON} />
        <link rel="apple-touch-icon" sizes="152x152" href={ICON} />
        <link rel="apple-touch-icon" sizes="180x180" href={ICON} />

        {/* iOS Splash screens — key sizes for common iPhones */}
        <link rel="apple-touch-startup-image" href={ICON} />

        {/* Favicon */}
        <link rel="icon" type="image/x-icon" href="/favicon.ico" />
        <link rel="icon" type="image/png"    href={ICON} sizes="32x32" />
        <link rel="shortcut icon"            href="/favicon.ico" />

        {/* ── Google Search Console Verification ── */}
        <meta name="google-site-verification" content="F1WsWXgt7IaiN7a8oOClgDjobiAO7NR7-GSZhofjYTQ" />

        {/* ── SEO ── */}
        <meta name="description"   content="نظام إدارة العقارات والإيجارات — DTG Rentals" />
        <meta name="keywords"      content="عقارات, إيجار, عقود, مستأجرين, إدارة عقارات" />
        <meta name="author"        content="DTG" />
        <meta name="robots"        content="noindex, nofollow" />

        {/* ── Open Graph ── */}
        <meta property="og:type"        content="website" />
        <meta property="og:url"         content="https://dtg-rentals.web.app/" />
        <meta property="og:title"       content="DTG Rentals — إدارة العقارات" />
        <meta property="og:description" content="نظام متكامل لإدارة العقارات والإيجارات والعقود والمستأجرين" />
        <meta property="og:image"       content={`https://dtg-rentals.web.app${ICON}`} />
        <meta property="og:locale"      content="ar_SA" />
        <meta property="og:site_name"   content="DTG Rentals" />

        {/* ── Twitter Card ── */}
        <meta name="twitter:card"        content="summary" />
        <meta name="twitter:title"       content="DTG Rentals" />
        <meta name="twitter:description" content="نظام إدارة العقارات والإيجارات" />
        <meta name="twitter:image"       content={`https://dtg-rentals.web.app${ICON}`} />

        {/* ── خط النظام: IBM Plex Sans Arabic (خط منصات) ── */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@300;400;500;600;700&display=swap"
        />

        {/* ── Styles ── */}
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: `
          /* Load Ionicons from CDN — same file as @expo/vector-icons@15.1.1 */
          @font-face {
            font-family: 'Ionicons';
            src: url('https://unpkg.com/@expo/vector-icons@15.1.1/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf') format('truetype');
            font-weight: normal;
            font-style: normal;
            font-display: swap;
          }

          /* خط النظام لكل النصوص والحقول. #root يرفع الأولوية فوق أصناف
             react-native-web الافتراضية، والأيقونات تحتفظ بخطها لأن
             fontFamily عندها نمط مباشر (inline) يتقدّم على هذه القاعدة. */
          html, body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; background: #F3F4F6; }
          #root [dir], #root input, #root textarea, #root select, #root button {
            font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif;
          }

          /* Safe area: Dynamic Island + notch support */
          html {
            height: -webkit-fill-available;
            height: 100%;
          }
          body {
            height: 100%;
            height: 100dvh;
            /* border-box: الحشوة (النوتش وشريط الآيفون) من ضمن الارتفاع، فما ينقص شي من تحت */
            box-sizing: border-box;
            margin: 0;
            /* بدون حشوة: كل صفحة تحسب النوتش وشريط الآيفون بنفسها (useSafeAreaInsets)،
               وإلا تتكرر المسافة فوق وتحت */
            padding: 0;
            overflow: hidden;
            /* Disable pull-to-refresh on iOS Safari */
            overscroll-behavior-y: none;
            -webkit-overflow-scrolling: touch;
            /* Prevent text size adjust on orientation change */
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
            /* Disable double-tap zoom */
            touch-action: manipulation;
          }
          /* Expo root div — مثبّت على حواف الشاشة كاملة.
             الآيفون من الشاشة الرئيسية: 100% و 100dvh يطلعون أقصر من الشاشة بارتفاع شريط الساعة،
             فيرتفع الشريط السفلي ويبان فراغ تحته. position:fixed + inset:0 = الشاشة كلها بالضبط */
          #root, [data-reactroot] {
            position: fixed;
            top: 0; right: 0; bottom: 0; left: 0;
            display: flex;
            flex-direction: column;
            padding: 0;
          }
          /* Remove any bottom space React Navigation tab bar leaves on web */
          [class*="tabBar"], [aria-label="Tab bar"] {
            display: none !important;
            height: 0 !important;
          }
          /* Smooth scrolling for web */
          * { scroll-behavior: smooth; }
          /* Remove tap highlight on mobile */
          * { -webkit-tap-highlight-color: transparent; }
          /* Input zoom prevention — already locked by viewport but belt+suspenders */
          input, select, textarea { font-size: 16px !important; }
        `}} />

        {/* ── إسكات سجلات الكونسول في النسخة المنشورة: ما نطبع بيانات أو تفاصيل داخلية لأي أحد يفتح أدوات المطوّر ── */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){try{
            var h=location.hostname, dbg=false; try{dbg=localStorage.getItem('dtg_debug')==='1'}catch(e){}
            if(h!=='localhost'&&h!=='127.0.0.1'&&!dbg){var n=function(){};console.log=n;console.info=n;console.debug=n;console.trace=n;}
          }catch(e){}})();
        `}} />

        {/* ── الآيفون من الشاشة الرئيسية: أحياناً يعطي التطبيق مساحة أقصر من الشاشة، والجزء اللي تحت
             يرسمه النظام بلون خلفية الصفحة. نقيس الفرق عشان الشريط السفلي ما يضيف مسافة زيادة ── */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){
            function fit(){
              var gap = 0;
              var standalone = window.navigator.standalone === true;
              if (standalone && screen && screen.height) {
                var portrait = window.innerHeight >= window.innerWidth;
                var full = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width);
                gap = Math.max(0, full - window.innerHeight);
              }
              window.__dtgBottomGap = gap;
            }
            window.__dtgFit = fit;
            fit();
            window.addEventListener('resize', fit);
          })();
        `}} />

        {/* ── Service Worker registration ── */}
        <script dangerouslySetInnerHTML={{ __html: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', function() {
              navigator.serviceWorker.register('/sw.js', { scope: '/' })
                .then(function(reg) {
                  reg.addEventListener('updatefound', function() {
                    var newWorker = reg.installing;
                    if (newWorker) {
                      newWorker.addEventListener('statechange', function() {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                          newWorker.postMessage({ type: 'SKIP_WAITING' });
                        }
                      });
                    }
                  });
                })
                .catch(function(err) { console.warn('SW registration failed:', err); });
            });
          }
        `}} />
      </head>
      <body>
        {/* ── شاشة الافتتاح: تظهر من أول جزء من الثانية (قبل ما ينزل كود التطبيق)، مثل التطبيقات الحقيقية،
             وتختفي بتلاشي ناعم أول ما يجهز التطبيق (window.__dtgHideBoot من app/_layout.tsx) ── */}
        <div id="dtg-boot" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `
          <style id="dtg-boot-bg">html,body{background:#021C36!important}</style>
          <style>
            #dtg-boot{position:fixed;inset:0;z-index:2147483000;background:#021C36;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;transition:opacity .35s ease, transform .35s ease;}
            #dtg-boot.out{opacity:0;transform:scale(1.04);pointer-events:none}
            #dtg-boot img{width:min(62vw,300px);height:auto;animation:dtgBootIn .6s cubic-bezier(.2,.8,.2,1) both}
            #dtg-boot .bar{width:120px;height:3px;border-radius:3px;background:rgba(212,188,138,.18);overflow:hidden;animation:dtgBootIn .6s .15s both}
            #dtg-boot .bar i{display:block;width:40%;height:100%;border-radius:3px;background:#D4BC8A;animation:dtgBootBar 1.1s ease-in-out infinite}
            @keyframes dtgBootIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
            @keyframes dtgBootBar{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
            @media (prefers-reduced-motion: reduce){#dtg-boot img,#dtg-boot .bar,#dtg-boot .bar i{animation:none}}
          </style>
          <img src="/boot-logo.png" alt="" width="540" height="180" />
          <div class="bar"><i></i></div>
        ` }} />
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){
            var done=false;
            window.__dtgHideBoot=function(){
              if(done)return;done=true;
              var bg=document.getElementById('dtg-boot-bg');
              var el=document.getElementById('dtg-boot');if(!el){if(bg)bg.remove();return;}
              setTimeout(function(){if(bg)bg.remove();},380);
              el.classList.add('out');setTimeout(function(){el.remove();},380);
            };
            setTimeout(function(){if(window.__dtgBooted)window.__dtgHideBoot();},10000);
            // التطبيق ما اشتغل (صفحة قديمة محفوظة تطلب ملف انشال بعد تحديث): نمسح المحفوظ ونعيد الفتح مرة وحدة.
            // ما يلمس تسجيل الدخول ولا البيانات — الكاش بس.
            var tried=false;
            function recover(){
              if(window.__dtgBooted||tried||navigator.onLine===false)return;tried=true;
              var last=0;try{last=+sessionStorage.getItem('dtg-recover')||0;}catch(e){}
              if(Date.now()-last<60000){
                window.__dtgHideBoot();
                var d=document.createElement('div');d.setAttribute('style','position:fixed;inset:0;z-index:2147483001;background:#021C36;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px;font-size:17px');
                d.innerHTML='<div>التطبيق ما فتح. تأكد من النت وجرّب مرة ثانية.</div><button style="background:#D4BC8A;color:#021C36;border:0;border-radius:10px;padding:12px 28px;font:inherit;font-weight:700">افتح من جديد</button>';
                d.querySelector('button').onclick=function(){try{sessionStorage.removeItem('dtg-recover');}catch(e){}location.reload();};
                document.body.appendChild(d);return;
              }
              try{sessionStorage.setItem('dtg-recover',String(Date.now()));}catch(e){}
              var go=function(){location.reload();};
              if(window.caches)caches.keys().then(function(k){return Promise.all(k.map(function(x){return caches.delete(x);}));}).then(go,go);else go();
            }
            window.addEventListener('error',function(e){
              var src=(e.target&&e.target.src)||e.filename||'';
              if(/\\/_expo\\/static\\/js\\/web\\/entry-/.test(src))recover();
            },true);
            window.addEventListener('load',function(){setTimeout(recover,8000);});
          })();
        ` }} />
        {/* Static landing page — visible to crawlers before JS loads, hidden once React mounts */}
        <div id="dtg-static-landing" dangerouslySetInnerHTML={{ __html: `
          <style>
            #dtg-static-landing{font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;background:#F9FAFB;color:#161616;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 20px;text-align:center;box-sizing:border-box;}
            #dtg-static-landing h1{color:#0F2A47;font-size:2.2em;font-weight:700;margin:0 0 12px;}
            #dtg-static-landing p{font-size:1.05em;max-width:600px;line-height:1.8;margin:0 0 28px;color:#384250;}
            #dtg-static-landing .features{display:flex;flex-wrap:wrap;gap:16px;justify-content:center;max-width:720px;margin-bottom:32px;}
            #dtg-static-landing .feat{background:#FFFFFF;border:1px solid #D2D6DB;border-radius:16px;padding:16px 20px;min-width:180px;max-width:220px;font-size:.9em;line-height:1.6;color:#384250;}
            #dtg-static-landing .feat strong{color:#161616;display:block;margin-bottom:4px;}
            #dtg-static-landing a.btn{background:#0F2A47;color:#FFFFFF;padding:10px 32px;border-radius:4px;text-decoration:none;font-weight:600;font-size:1em;display:inline-block;margin-bottom:24px;}
            #dtg-static-landing .links a{color:#0F2A47;margin:0 10px;font-size:.85em;text-decoration:none;}
          </style>
          <h1>DTG Rentals</h1>
          <p>منصة إدارة العقارات والإيجارات الذكية — نظام متكامل يساعد ملاك العقارات وشركات الإدارة على تتبع العقود والمدفوعات والمستأجرين في مكان واحد.</p>
          <div class="features">
            <div class="feat"><strong>إدارة العقارات</strong>إدارة كاملة للعقارات والوحدات السكنية والتجارية</div>
            <div class="feat"><strong>عقود الإيجار</strong>إنشاء العقود وتجديدها وتتبع حالتها بسهولة</div>
            <div class="feat"><strong>الدفعات والإيرادات</strong>تتبع المدفوعات والمتأخرات وتقارير الإيرادات</div>
            <div class="feat"><strong>إدارة المستأجرين</strong>ملفات شاملة لكل مستأجر مع سجل كامل للتعاملات</div>
            <div class="feat"><strong>Google Calendar</strong>مزامنة تلقائية للمواعيد والتذكيرات</div>
            <div class="feat"><strong>التقارير المالية</strong>تقارير تفصيلية وإحصائيات لاتخاذ القرارات</div>
          </div>
          <a class="btn" href="/login">تسجيل الدخول</a>
          <div class="links">
            <a href="/about">عن التطبيق</a>
            <a href="/privacy-policy">سياسة الخصوصية</a>
            <a href="/terms-of-service">شروط الخدمة</a>
          </div>
        ` }} />
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){var el=document.getElementById('dtg-static-landing');if(el)el.style.display='none';})();
        ` }} />
        {children}
      </body>
    </html>
  );
}
