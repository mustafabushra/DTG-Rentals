const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=' + __dirname + '/q.wav','--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage(); p.on('console', m => console.log('PAGE', m.text().slice(0,200)));
  await p.goto('http://localhost:8799/test.html');
  const r = await p.evaluate(async (key) => {
    const log = []; const t0 = performance.now(); const T = () => ((performance.now()-t0)/1000).toFixed(2);
    const mic = await LT.openMic();
    return await new Promise(res => {
      let u='', m='', turns=0;
      const lv = LT.startLive(key, 'أنت سند مساعد عقارات. رد بلهجة سعودية بجملة قصيرة.', mic, 'Orus', {
        onState: s => log.push(T()+' '+s), onUserText: t => { u=t; }, onModelText: t => { m=t; },
        onTurnDone: (uu, mm) => { turns++; log.push(T()+' turn u='+uu.length+' m='+mm.length); if (turns>=2) { lv.stop(); res({log, u:u.length, m:m.length}); } },
        onClose: r => { log.push(T()+' close '+r); res({log}); },
      }, '(رحّب بكلمتين)');
      setTimeout(() => { lv.stop(); res({log, timeout:true, u:u.length, m:m.length}); }, 25000);
    });
  }, process.env.K);
  console.log('LTRES', JSON.stringify(r)); await b.close();
})().catch(e => { console.log('LTERR', String(e).slice(0,300)); process.exit(0); });
