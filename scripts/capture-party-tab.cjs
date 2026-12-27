/**
 * The party panel's collapse tab at rest, pressed and after a tap, on an
 * upright touch phone: which state is on (`:hover`, `:active`, `:focus`,
 * `aria-expanded`), the fill it draws and the icon's contrast on it over a
 * white floor. Then the same with a mouse and the keyboard on a laptop.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/capture-party-tab.cjs http://localhost:4201 <out dir> after
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const [, , BASE = 'http://localhost:4201', OUT = '/tmp/party-tab', PREFIX = 'after'] = process.argv;
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const TAB = '.side-collapse';

const read = page => page.evaluate(selector => {
    const el = document.querySelector(selector);
    const style = getComputedStyle(el);
    const parse = text => (text.match(/[\d.]+/g) ?? []).map(Number);
    const over = ([r, g, b, a = 1], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
    const light = rgb => {
        const [r, g, b] = rgb.map(c => c / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // A gradient's stops are each measured; the worst is what counts.
    const stops = style.backgroundImage === 'none' ? [style.backgroundColor] : style.backgroundImage.match(/rgba?\([^)]+\)/g);
    const icon = parse(getComputedStyle(el.querySelector('app-hud-icon')).color).slice(0, 3);
    const ratios = stops.map(stop => {
        const [a, b] = [light(over(parse(stop), [255, 255, 255])), light(icon)];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    return {
        hover: el.matches(':hover'), active: el.matches(':active'), focus: el.matches(':focus'), expanded: el.getAttribute('aria-expanded'),
        fill: stops.join(' '), edge: style.borderTopColor, contrast: Math.round(Math.min(...ratios) * 10) / 10,
        ring: style.outlineStyle !== 'none' ? `${style.outlineWidth} ${style.outlineColor}` : 'none',
    };
}, TAB);

const rest = page => page.evaluate(async () => {
    for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
});

async function floor(browser, options) {
    const context = await browser.newContext({ baseURL: BASE, ...options });
    const page = await context.newPage();
    await bootToHub(page, { beats: BEATS });
    await enterDungeon(page, 'frosty-forest', { seed: 3114 });
    await page.locator(TAB).waitFor({ state: 'visible', timeout: 30_000 });
    await rest(page);
    return page;
}

async function shot(page, name) {
    const box = await page.locator(TAB).boundingBox();
    const clip = { x: Math.max(0, box.x - 60), y: Math.max(0, box.y - 20), width: 110, height: 70 };
    await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}.png`), clip });
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const phone = await floor(browser, { viewport: { width: 393, height: 873 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
        const say = async (page, name) => {
            await rest(page);
            console.log(name.padEnd(22), JSON.stringify(await read(page)));
            await shot(page, name.replace(/\W+/g, '-'));
        };
        await say(phone, 'touch rest');
        const box = await phone.locator(TAB).boundingBox();
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const cdp = await phone.context().newCDPSession(phone);
        // An emulated finger never reports `:active`, so the browser is told to draw it.
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: TAB });
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active', 'hover'] });
        await say(phone, 'touch pressed');
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
        await phone.touchscreen.tap(point.x, point.y);
        // The browser hands the tapped tab its hover, and keeps it there.
        await phone.waitForFunction(selector => document.querySelector(selector).matches(':hover:not(:active)'), TAB, { timeout: 5000 });
        await say(phone, 'touch after a tap');
        await phone.context().close();

        const desk = await floor(browser, { viewport: { width: 1366, height: 768 } });
        await desk.mouse.move(700, 420);
        await say(desk, 'mouse rest');
        await desk.locator(TAB).hover();
        await say(desk, 'mouse hover');
        await desk.mouse.down();
        await say(desk, 'mouse pressed');
        await desk.mouse.up();
        await desk.mouse.move(700, 420);
        await say(desk, 'mouse after a click');
        await desk.locator(TAB).focus();
        await say(desk, 'keyboard focus');
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
