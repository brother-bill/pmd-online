/**
 * Contact sheets of every wall and floor swatch `SWATCH_FIT` still offers
 * (#4727, ticket T3: the grading pass). Evidence only.
 *
 * Reads the room shots `capture-home-3d-surfaces.cjs --section both` wrote
 * (default `dist/home-surfaces-woven`, one `<tileset>-both.png` a tileset)
 * and the grades in `src/app/shared/config/swatch-fit.config.ts`, and cuts
 * each kept surface out of its room: the back wall's face for a wall, the
 * back half of the floor for a floor (clear of the player, who stands at
 * its middle, and of the door). Every room shot shares one camera (the
 * stage camera's default framing on the empty tier-2 room, 900x421 clip),
 * so the two cuts are fixed rectangles. A kept surface whose shot is
 * missing fails the run.
 *
 * Writes, under OUT (default `docs/art/home-surfaces/kept`):
 *   sheet-wall-NN.jpg, sheet-floor-NN.jpg   `best` rows first, then `fine`,
 *                                           each in registry order.
 *
 *   node scripts/home-surfaces-kept-sheets.cjs [--shots <dir>] [--out <dir>]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);

const args = { shots: path.resolve(__dirname, '../dist/home-surfaces-woven'), out: path.resolve(__dirname, '../docs/art/home-surfaces/kept') };
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--shots') args.shots = path.resolve(process.argv[++i]);
    else if (process.argv[i] === '--out') args.out = path.resolve(process.argv[++i]);
}

/** The cuts, in the 900x421 room shot's pixels. */
const CUTS = {
    wall: { x: 165, y: 86, w: 555, h: 80 },
    floor: { x: 178, y: 172, w: 534, h: 96 },
};
const COLUMNS = { wall: 2, floor: 3 };
const PER_SHEET = { wall: 24, floor: 24 };

const source = fs.readFileSync(path.resolve(__dirname, '../src/app/shared/config/swatch-fit.config.ts'), 'utf8');
const rows = [...source.matchAll(/^ {4}(\w+): \{ wall: '(\w+)', floor: '(\w+)' \},/gm)].map(m => ({
    tileset: m[1],
    wall: m[2],
    floor: m[3],
}));
if (rows.length === 0) throw new Error('no SWATCH_FIT rows read');

(async () => {
    fs.mkdirSync(args.out, { recursive: true });
    for (const old of fs.readdirSync(args.out).filter(f => /^sheet-(wall|floor)-\d+\.jpg$/.test(f))) {
        fs.rmSync(path.join(args.out, old));
    }
    const browser = await chromium.launch();
    for (const section of ['wall', 'floor']) {
        const kept = [...rows.filter(r => r[section] === 'best'), ...rows.filter(r => r[section] === 'fine')];
        const cut = CUTS[section];
        const cols = COLUMNS[section];
        const page = await browser.newPage({ viewport: { width: cols * (cut.w + 8) + 8, height: 600 } });
        for (let s = 0; s * PER_SHEET[section] < kept.length; s++) {
            const chunk = kept.slice(s * PER_SHEET[section], (s + 1) * PER_SHEET[section]);
            const cards = chunk.map(r => {
                const file = path.join(args.shots, `${r.tileset}-both.png`);
                if (!fs.existsSync(file)) throw new Error(`no room shot for ${r.tileset} (${file})`);
                const b64 = fs.readFileSync(file).toString('base64');
                const color = r[section] === 'best' ? '#ffd76a' : '#9a9';
                return `<figure style="margin:0;background:#2a2a36;padding:4px">
 <div style="width:${cut.w}px;height:${cut.h}px;background:url(data:image/png;base64,${b64}) -${cut.x}px -${cut.y}px no-repeat;image-rendering:pixelated"></div>
 <figcaption style="padding-top:3px"><b>${r.tileset}</b> <span style="color:${color}">${r[section]}</span></figcaption>
</figure>`;
            });
            const total = Math.ceil(kept.length / PER_SHEET[section]);
            const html = `<html><body style="margin:0;background:#1b1b24;color:#eee;font:12px sans-serif">
<div style="padding:6px 8px">#4727 kept: every offered ${section} swatch in the woven 3D room (${kept.length}), sheet ${s + 1} of ${total}</div>
<div style="display:grid;grid-template-columns:repeat(${cols}, ${cut.w + 8}px);padding:0 4px 4px">${cards.join('')}</div></body></html>`;
            await page.setContent(html, { waitUntil: 'load' });
            await page.screenshot({
                path: path.join(args.out, `sheet-${section}-${String(s + 1).padStart(2, '0')}.jpg`),
                fullPage: true,
                type: 'jpeg',
                quality: 80,
            });
        }
        await page.close();
        console.log(`${section}: ${kept.length} kept on ${Math.ceil(kept.length / PER_SHEET[section])} sheet(s)`);
    }
    await browser.close();
})().catch(e => {
    console.error(e);
    process.exit(1);
});
