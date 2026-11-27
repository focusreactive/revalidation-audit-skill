// Screenshots of the viewer in several states, for whoever changes its code. Prints every
// console error and page error it sees, so a broken render shows up without opening a browser.
//
//   node dev/shoot.cjs <out dir> '[{"name":"code","url":"http://127.0.0.1:4800/#view=code","w":1400,"h":900}]'
//
// Needs playwright-core and a Chromium: PLAYWRIGHT_CORE is the module path when it is not
// installed here, CHROMIUM the browser binary when Playwright's own download is not wanted.
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const out = process.argv[2];
  const shots = JSON.parse(process.argv[3]);
  for (const s of shots) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, colorScheme: s.scheme ?? "dark" });
    page.on("console", (m) => m.type() === "error" && console.log(`${s.name}: console error: ${m.text()}`));
    page.on("pageerror", (e) => console.log(`${s.name}: page error: ${e.message}`));
    await page.goto(s.url);
    await page.waitForSelector("table.m", { timeout: 5000 }).catch(() => console.log(`${s.name}: no table rendered`));
    if (s.scroll) await page.evaluate(([x, y]) => { const el = document.querySelector(".scroll"); el.scrollLeft = x; el.scrollTop = y; }, s.scroll);
    if (s.hover) await page.hover(s.hover).catch(() => {});
    if (s.select) await page.selectOption(s.select[0], s.select[1]).catch((e) => console.log(`${s.name}: ${e.message}`));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${s.name}.png` });
    await page.close();
  }
  await browser.close();
})();
