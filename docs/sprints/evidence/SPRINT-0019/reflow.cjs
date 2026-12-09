// Run from the repository root with Chrome and Playwright WebKit installed.
// Reads the staging hub in fresh contexts. No checkout or publisher credentials.
const { chromium, webkit } = require(process.cwd() + '/node_modules/playwright');
const assert = require('node:assert/strict');
const url = 'https://staging.docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub';
(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
    try {
      for (const width of [320, 390]) {
        const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        const response = await page.goto(url);
        assert.equal(response.status(), 200);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        for (const scale of [100, 200]) {
          const result = await page.evaluate(scale => {
            document.documentElement.style.fontSize = scale + '%';
            const buttons = [...document.querySelectorAll('[data-ig-kind=button]')];
            const tiles = [...document.querySelectorAll('[data-ig-kind=tile]')];
            return {
              width: document.documentElement.scrollWidth,
              viewport: innerWidth,
              buttons: buttons.length,
              tiles: tiles.length,
              columns: new Set(tiles.map(t => t.offsetLeft)).size,
              targetSize: [...buttons, ...tiles].every(t => t.offsetHeight >= 44 && t.offsetWidth >= 44),
              contained: [...buttons, ...tiles].every(t => t.scrollWidth <= t.clientWidth + 1)
            };
          }, scale);
          console.log(JSON.stringify({ engine: engine.name(), width, scale, ...result }));
          assert.equal(result.width, width);
          assert.equal(result.viewport, width);
          assert.equal(result.buttons, 2);
          assert.equal(result.tiles, 9);
          assert.equal(result.columns, scale === 100 ? 2 : 1);
          assert(result.targetSize && result.contained);
        }
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
