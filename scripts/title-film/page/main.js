/**
 * Boot: read the manifest and film.json, build the chosen cut, preload what
 * it draws, and hand `window.film` to the renderer.
 */

import { Film, clamp, ease, noise } from './engine.js';
import { CUTS } from './cuts.js';
import { Logo } from './kit.js';

/** Every face the film may use, loaded before the first frame (a late font is a jump). */
async function loadFonts() {
    await Promise.all([
        document.fonts.load('800 100px Display'),
        document.fonts.load('32px Pixel'),
        document.fonts.load('400 100px Fraunces'),
        document.fonts.load('italic 400 100px Fraunces'),
        document.fonts.load('400 100px "Instrument Serif"'),
        document.fonts.load('italic 400 100px "Instrument Serif"'),
    ]);
    await document.fonts.ready;
}

/**
 * Round-2 variations live one per file, `variants/<key>.js`, exporting
 * `intro(M, cut)` (the 19 s film) and `title(M, cut)` (the title screen
 * idling, for review). Cuts `v-<key>` and `v-<key>-title` load them.
 */
async function loadVariant(cutName) {
    const m = /^v-([a-z0-9-]+?)(-title)?$/.exec(cutName);
    if (!m) return undefined;
    const mod = await import(`./variants/${m[1]}.js`);
    return m[2] ? mod.title : mod.intro;
}

async function boot() {
    const params = new URL(location.href).searchParams;
    if (params.has('logo')) return bootLogo(params.get('logo'));
    const cutName = params.get('cut') ?? 'intro';
    const [M, F] = await Promise.all([
        fetch('/cache/manifest.json').then(r => r.json()),
        fetch('/film.json').then(r => r.json()),
    ]);
    const cut = F.cuts[cutName];
    const make = CUTS[cutName] ?? (await loadVariant(cutName));
    if (!cut || !make) throw new Error(`unknown cut ${cutName}`);

    await loadFonts();

    const stage = document.getElementById('stage');
    const film = new Film(stage, { duration: cut.duration, fps: F.fps });
    const { scenes, impacts = [], preload = [], vignette = true } = await make(M, cut);
    // A variant whose last frame must match the title screen pixel for
    // pixel turns the global vignette off.
    if (!vignette) document.getElementById('vignette').style.display = 'none';
    for (const s of scenes) film.add(s);
    await film.preload(preload);

    const flash = document.getElementById('flash');
    const white = document.getElementById('white');
    const seek = film.seek.bind(film);

    // Global camera: impacts shake the whole stage and may flash it.
    film.seek = async t => {
        let sx = 0;
        let sy = 0;
        let rot = 0;
        let fl = 0;
        for (const im of impacts) {
            const a = t - im.t;
            if (a < 0 || a > 1.2) continue;
            const k = Math.exp(-a * (im.decay ?? 7)) * (im.amp ?? 18);
            sx += noise(a * 38, im.t * 13) * k;
            sy += noise(a * 41, im.t * 7 + 3) * k;
            rot += noise(a * 30, im.t * 5 + 9) * k * 0.03;
            if (im.flash) fl = Math.max(fl, (1 - clamp(a / (im.flashDur ?? 0.25))) * im.flash);
        }
        stage.style.transform = `translate(${sx}px, ${sy}px) rotate(${rot}deg)`;
        flash.style.opacity = String(ease.outQuad(fl));
        const end = cut.ending;
        white.style.opacity = end ? String(ease.inOutSine(clamp((t - end.from) / (cut.duration - 0.05 - end.from)))) : '0';
        await seek(t);
    };

    window.film = film;
    // Build every scene once up front, so a worker that starts mid-film
    // pays the same build cost (and gets the same DOM) as one from zero.
    for (const s of film.scenes) {
        await s.build?.(s.root, film, s);
        s.built = true;
        s.root.style.visibility = 'hidden';
    }
    await film.seek(0);
    window.filmReady = true;
}

/**
 * The wordmark alone, settled, on a transparent page — what the title screen
 * draws (render.mjs --logo). The page is 1400×760 with the mark's 1200×560
 * box at (100, 100), so the crown star and the ribbon tails are inside it
 * and the mark's centre is the image's centre.
 */
async function bootLogo(variant) {
    await loadFonts();
    for (const id of ['vignette', 'flash', 'white']) document.getElementById(id).remove();
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const stage = document.getElementById('stage');
    Object.assign(stage.style, { background: 'transparent', width: '1400px', height: '760px' });
    if (variant && variant !== '1') {
        // A variant's own mark: `wordmark(stage)` draws it settled, centred
        // in the 1400×760 page, on a transparent background.
        // A mark is type alone, so a cache with fonts and no manifest
        // (`assets.mjs --fonts`) is enough to cut one.
        const M = await fetch('/cache/manifest.json').then(r => (r.ok ? r.json() : {}));
        const mod = await import(`./variants/${variant}.js`);
        await mod.wordmark(stage, M);
    } else {
        const logo = new Logo(stage);
        logo.update(0, { x: 700, y: 380, s: 1, settled: true });
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.filmReady = true;
}

boot().catch(e => {
    console.error(e?.stack ?? String(e));
    window.filmError = String(e);
});
