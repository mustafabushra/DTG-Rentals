const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const dev of ['Galaxy S9+', 'Pixel 5']) {
    for (const path of ['/', '/login']) {
      const ctx = await b.newContext({ ...devices[dev], locale: 'ar-SA' });
      const p = await ctx.newPage(); const errs = [];
      p.on('pageerror', e => errs.push('PAGEERR ' + e.message.slice(0, 300) + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' ').slice(0, 200)));
      p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 250)); });
      await p.goto('https://dtg-rentals.web.app' + path, { waitUntil: 'networkidle' }).catch(e => errs.push('NAV ' + e.message));
      await p.waitForTimeout(9000);
      const txt = (await p.evaluate(() => document.body.innerText)).slice(0, 160).replace(/\n/g, ' | ');
      console.log('MT', dev, path, '::', txt); errs.slice(0, 6).forEach(e => console.log('MT   ', e));
      await ctx.close();
    }
  }
  await b.close();
})();
