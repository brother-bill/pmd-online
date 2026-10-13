/**
 * Placeholder-ledger probe (job 611 — doc 31 §7, ticket W4).
 *
 * Two surfaces the unit tests cannot see, driven against a running app:
 *
 *   1. F3 → Asset gallery → Placeholders. The tab caption's count, the rows
 *      it renders, and the badge each row carries — read out of the DOM, not
 *      out of the service, so a template that never rendered them shows up.
 *   2. The Sudowoodo Wares counter's "no art yet" badge, per shelf.
 *
 *   node scripts/probe-placeholder-ledger.cjs [baseUrl]
 *
 * Not a spec: no assertions, just numbers. Playwright is a root workspace
 * dep, required by absolute path per the `verify` skill.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);

const BASE = process.argv[2] || 'http://127.0.0.1:4201';

async function boot(page) {
    await page.goto(BASE + '/?debug&title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 60000 });
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play/i }).click();
    await page.waitForTimeout(4000);
}

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', e => console.log('  ! pageerror:', e.message));
    await boot(page);

    // ── 1. the gallery tab ──
    await page.evaluate(() => window.__pmdTestApi.gallery.open('placeholders'));
    await page.waitForSelector('app-debug-asset-gallery .rows .row', { timeout: 20000 });
    const gallery = await page.evaluate(() => {
        const tab = [...document.querySelectorAll('app-debug-asset-gallery [role="tab"]')].find(t =>
            t.textContent.includes('Placeholders'),
        );
        const rows = [...document.querySelectorAll('app-debug-asset-gallery .rows .row')].map(r => ({
            key: r.querySelector('.key')?.textContent.trim(),
            geom: r.querySelector('.geom')?.textContent.trim(),
            badge: r.querySelector('.badge.todo')?.textContent.trim() ?? null,
        }));
        return {
            tabCaption: tab?.textContent.trim(),
            tabSelected: tab?.getAttribute('aria-selected'),
            status: document.querySelector('app-debug-asset-gallery .hint')?.textContent.trim(),
            listLabel: document
                .querySelector('app-debug-asset-gallery .rows')
                ?.getAttribute('aria-label'),
            rendered: rows.length,
            badged: rows.filter(r => r.badge).length,
            sample: rows.slice(0, 4),
            total: window.__pmdTestApi.gallery.list('placeholders').length,
        };
    });
    console.log('\nF3 → Asset gallery → Placeholders');
    console.log('  tab      :', gallery.tabCaption, `(aria-selected=${gallery.tabSelected})`);
    console.log('  status   :', gallery.status);
    console.log('  aria     :', gallery.listLabel);
    console.log('  service  :', gallery.total, 'rows');
    console.log('  rendered :', gallery.rendered, 'rows,', gallery.badged, 'with a source badge');
    for (const row of gallery.sample) {
        console.log(`    ${String(row.key).padEnd(24)} ${row.geom}  [${row.badge}]`);
    }
    // Selecting a row must not blank the preview or throw — there is no art.
    await page.locator('app-debug-asset-gallery .rows .row').first().click();
    await page.waitForTimeout(400);
    console.log(
        '  after click:',
        JSON.stringify(await page.evaluate(() => window.__pmdTestApi.gallery.state())),
    );
    await page.screenshot({ path: '/tmp/w4-gallery.png' });
    await page.evaluate(() => window.__pmdTestApi.gallery.close());

    // ── 2. the Wares counter ──
    await page.evaluate(() => window.__pmdTestApi.openHubStation('wareshop'));
    await page.waitForSelector('app-kecleon-shop-dialog .tab', { timeout: 20000 });
    const tabs = await page.locator('app-kecleon-shop-dialog .tab').count();
    console.log('\nSudowoodo Wares counter —', tabs, 'tabs');
    for (let i = 0; i < tabs; i++) {
        await page.locator('app-kecleon-shop-dialog .tab').nth(i).click();
        await page.waitForTimeout(250);
        const shelf = await page.evaluate(() => {
            const active = document.querySelector('app-kecleon-shop-dialog .tab.active');
            const rows = [...document.querySelectorAll('app-kecleon-shop-dialog .row')];
            return {
                tab: active?.textContent.trim(),
                rows: rows.length,
                noArt: rows.filter(r => r.querySelector('.no-art-mark')).length,
                sample: rows
                    .slice(0, 3)
                    .map(r => r.querySelector('.name')?.textContent.replace(/\s+/g, ' ').trim()),
            };
        });
        console.log(
            `  ${String(shelf.tab).padEnd(10)} ${String(shelf.rows).padStart(2)} rows, ` +
                `${shelf.noArt} badged — ${shelf.sample.join(' | ')}`,
        );
    }
    // Back to a shelf that HAS a badged row, so the shot shows the thing.
    await page.locator('app-kecleon-shop-dialog .tab').first().click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: '/tmp/w4-wares.png' });

    await browser.close();
})();
