#!/usr/bin/env node
/**
 * Fetch everything the film draws into `film-cache/`, and write the
 * `film-cache/manifest.json` the page reads. Idempotent: a file already in
 * the cache is not fetched again (`--refresh` refetches the manifests).
 *
 *   node scripts/title-film/assets.mjs
 *   node scripts/title-film/assets.mjs --fonts   # the faces only: enough for render.mjs --logo
 *
 * Sources: the game's CDN (sprites, portraits, paintings, district maps,
 * tilesets, items, particles, UI), the game's own font, the gameplay clips
 * `scripts/title-capture/` filmed (extracted to JPEG frames), and the
 * registry numbers that capture recorded (`capture/numbers.json`) — so a
 * count on screen is the count the wiki shows, never a typed one.
 */

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { APP_DIR, CACHE_DIR, CAPTURE_DIR, CDN, ffmpegBin, run } from './lib.mjs';
import { liveSquareV5Files } from '../lib/square-v5-live.mjs';

const refresh = process.argv.includes('--refresh');
/**
 * The wordmark (render.mjs --logo, and from it the boot wordmark) draws
 * nothing but type, so it needs the faces and none of the gameplay capture
 * the full fetch requires.
 */
const fontsOnly = process.argv.includes('--fonts');
const require = createRequire(join(APP_DIR, 'package.json'));
const { Dex } = require('@pkmn/dex');

// ---------------------------------------------------------------- cast

/** Who the film needs, and which of their animations. */
const PARTNERS = [
    'Bulbasaur', 'Charmander', 'Squirtle', 'Pikachu', 'Vulpix', 'Meowth', 'Psyduck', 'Machop', 'Cubone', 'Eevee',
    'Chikorita', 'Cyndaquil', 'Totodile', 'Treecko', 'Torchic', 'Mudkip', 'Skitty', 'Turtwig', 'Chimchar', 'Piplup',
    'Munchlax', 'Riolu', 'Shinx', 'Phanpy', 'Snivy', 'Tepig', 'Oshawott', 'Axew', 'Fennekin', 'Froakie',
];
/** The town: guildmaster, shopkeepers, the Square's regulars. */
const TOWNSFOLK = [
    'Ampharos', 'Kecleon', 'Kangaskhan', 'Persian', 'Chansey', 'Wobbuffet', 'Pelipper', 'Marowak', 'Whiscash',
    'Spinda', 'Bellossom', 'Manaphy', 'Xatu', 'Chimecho', 'Loudred', 'Electivire', 'Bidoof', 'Diglett', 'Wigglytuff',
    'Chatot', 'Alakazam', 'Lucario', 'Gardevoir', 'Dragonite', 'Gengar', 'Jirachi',
    // the title's fliers (2026-10-03): species whose Walk IS a flight cycle
    'Wingull', 'Butterfree', 'Swablu', 'Togekiss',
    // the Lati twins' pass over the title (crowd-data.js FLYERS)
    'Latias', 'Latios',
];
/** Bosses that get a close-up (roar, shout portrait, attack). */
const STARS = ['Rayquaza', 'Groudon', 'Kyogre', 'Dialga', 'Palkia', 'Giratina', 'Mewtwo', 'Lugia', 'Ho-Oh', 'Arceus', 'Darkrai', 'Zapdos', 'Articuno', 'Moltres', 'Mew', 'Celebi', 'Deoxys', 'Pecharunt'];

/** Square v5's own cast (2026-10-23): the wares-stall keeper and the sleeper under the tree (`sleeper` in the contract). */
const V5_CAST = ['Sudowoodo', 'Snorlax'];

const BASE_ANIMS = ['Walk', 'Idle'];
const HERO_ANIMS = ['Walk', 'Idle', 'Attack', 'Hop', 'Pose', 'Shoot', 'Charge', 'Sleep', 'Hurt', 'Strike', 'Swing'];

const PORTRAIT_EMOTIONS = {
    hero: ['Normal', 'Happy', 'Determined', 'Joyous', 'Inspired', 'Surprised', 'Worried', 'Shouting', 'Teary-Eyed'],
    boss: ['Normal', 'Shouting', 'Angry', 'Determined'],
    base: ['Normal', 'Happy'],
};

const MAPS = [
    'feature/hub-world/5327.png',
    'feature/district/north-v3.png',
    'feature/district/south.png',
    'feature/district/canyon.png',
    'feature/district/forest.png',
    'feature/district/snow-above.png',
    'feature/district/peak.png',
    'feature/district/cliff.png',
    'feature/district/garden.png',
    'feature/district/spring.png',
    'feature/district/hut.png',
    'feature/district/cavestop.png',
    ...[1, 2, 3, 4, 5, 6].map(n => `feature/main-menu/${n}.png`),
];

const ITEMS = [
    'Apple_Red', 'Gummi_Gold', 'Gummi_Gold_2', 'Seed_Brown', 'Seed_Red', 'Seed_Green', 'Seed_Blue', 'Seed_Yellow',
    'Orb_Blue', 'Orb_Red', 'Orb_Yellow', 'Orb_Green', 'Orb_Purple', 'Orb_Pink', 'Money_Yellow', 'Stick_White',
    'Rock_Gray', 'Scarf_Green', 'Scarf_Pink', 'Specs_Yellow', 'Specs_Red', 'Band_Gray', 'Machine_Blue', 'Key_Brown',
    'Medicine_Red', 'Medicine_Yellow', 'Herb_Green', 'Bow_Pink', 'Stone_Purple', 'Stone_Blue', 'Stone_Red',
    'Stone_Yellow', 'Bottle_Purple', 'Thorn_Yellow',
];

/**
 * Square v5 (feature/hub-world/square-v5/, owner 2026-10-23): the contract
 * and every sheet it names — the ground, the y-sorted objects, the plants
 * that sway, the lit windows, the water. The title loop (v-town-v5-title)
 * builds the square from these the way the game does.
 */
const SQUARE_V5 = 'feature/hub-world/square-v5';

const UI = ['ui/menu-border/MenuBorder-0.png', 'ui/Cursor.png', 'objects/Stairs_Down.None.png', 'objects/Stairs_Down.None.json'];

// ---------------------------------------------------------------- fetch

async function fetchTo(path, { json = false, optional = true } = {}) {
    const file = join(CACHE_DIR, 'cdn', path);
    if (existsSync(file) && !(refresh && path.endsWith('manifest.json'))) {
        return json ? JSON.parse(readFileSync(file, 'utf-8')) : file;
    }
    const res = await fetch(`${CDN}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res.ok) {
        if (optional) return null;
        throw new Error(`${res.status} ${path}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    return json ? JSON.parse(buf.toString('utf-8')) : file;
}

/** Run `fn` over `items` with `n` in flight. */
async function pool(items, n, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: n }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i], i);
            }
        }),
    );
    return out;
}

const dex4 = name => {
    const s = Dex.species.get(name);
    if (!s?.exists) return null;
    return String(s.num).padStart(4, '0');
};

/**
 * Non-default coats the film draws, as `Name@variant` manifest entries: the
 * purple Kecleon who keeps the TM counter beside his brother
 * (square-stations.ts `tmshop`, npcVariant '0001').
 */
const VARIANT_SPRITES = [['Kecleon', '0001']];

async function species(name, anims, variantId = null) {
    const id = dex4(name);
    if (!id) {
        console.warn(`  ? no dex number for ${name}`);
        return null;
    }
    const m = await fetchTo(`sprites/${id}/manifest.json`, { json: true });
    if (!m) return null;
    const variant = m.variants?.[variantId ?? m.default_variant ?? '0000'];
    if (!variant) return null;
    const vpath = variant.metadata?.path ?? '0000';
    const out = { name, dex: Number(id), anims: {} };
    for (const anim of anims) {
        const a = variant.animations?.[anim];
        if (!a) continue;
        const png = await fetchTo(`sprites/${id}/${vpath}/${anim}-Anim.png`);
        const atlas = await fetchTo(`sprites/${id}/${vpath}/${anim}-Anim.json`, { json: true });
        if (!png || !atlas) continue;
        const frames = atlas.frames;
        const dirs = [];
        for (let d = 0; d < 8; d++) {
            const row = [];
            for (let f = 0; f < a.frame_count; f++) {
                const key = `${anim}-Anim_${String(d).padStart(3, '0')}_${String(f).padStart(3, '0')}.png`;
                const fr = frames[key];
                if (!fr) break;
                row.push([fr.frame.x, fr.frame.y, fr.spriteSourceSize.x, fr.spriteSourceSize.y, fr.frame.w, fr.frame.h]);
            }
            if (row.length) dirs.push(row);
        }
        if (!dirs.length) continue;
        out.anims[anim] = {
            url: `/cache/cdn/sprites/${id}/${vpath}/${anim}-Anim.png`,
            fw: a.frame_width,
            fh: a.frame_height,
            durations: a.durations,
            dirs,
        };
    }
    return Object.keys(out.anims).length ? out : null;
}

async function portraits(name, emotions) {
    const id = dex4(name);
    if (!id) return null;
    const m = await fetchTo(`portraits/${id}/manifest.json`, { json: true });
    const path = m?.variants?.['0000']?.path ?? '0000';
    const got = {};
    for (const e of emotions) {
        const f = await fetchTo(`portraits/${id}/${path}/${e}.png`);
        if (f) got[e] = `/cache/cdn/portraits/${id}/${path}/${encodeURIComponent(e)}.png`;
    }
    return Object.keys(got).length ? got : null;
}

// ---------------------------------------------------------------- clips

/** Every clip title-capture filmed, as JPEG frames at its own 30 fps. */
async function clips() {
    const out = {};
    if (!existsSync(CAPTURE_DIR)) {
        console.warn(`  no captures in ${CAPTURE_DIR} — run scripts/title-capture first; the film draws no gameplay without them`);
        return out;
    }
    for (const f of readdirSync(CAPTURE_DIR).filter(f => f.endsWith('.mp4')).sort()) {
        const name = f.replace(/\.mp4$/, '');
        const dir = join(CACHE_DIR, 'clips', name);
        const src = join(CAPTURE_DIR, f);
        const stamp = join(dir, '.source');
        const sig = `${statSync(src).size}:${statSync(src).mtimeMs}`;
        if (!existsSync(stamp) || readFileSync(stamp, 'utf-8') !== sig) {
            mkdirSync(dir, { recursive: true });
            await run(ffmpegBin(), ['-v', 'error', '-y', '-i', src, '-vf', 'fps=30', '-q:v', '3', join(dir, '%05d.jpg')]);
            writeFileSync(stamp, sig);
        }
        const frames = readdirSync(dir).filter(x => x.endsWith('.jpg')).length;
        // `cast-matte.mjs`'s cut-outs of this clip's Pokémon, while they are of this very capture.
        const castStamp = join(CACHE_DIR, 'clips', `${name}-cast`, '.source');
        const cast = existsSync(castStamp) && readFileSync(castStamp, 'utf-8') === sig;
        out[name] = { dir: `/cache/clips/${name}`, frames, fps: 30, ...(cast ? { cast: true } : {}) };
        console.log(`  clip ${name}: ${frames} frames`);
    }
    return out;
}

// ---------------------------------------------------------------- fonts

async function fonts() {
    const dir = join(CACHE_DIR, 'fonts');
    mkdirSync(dir, { recursive: true });
    // The game's own face (CC BY-SA 3.0, public/fonts/README.md): the
    // restricted PKMN-Mystery-Dungeon.ttf the 2026-10-03 films used was
    // removed from the repo on 2026-10-13 and must not come back in a frame.
    copyFileSync(join(APP_DIR, 'public', 'fonts', 'pokemon-mystery-dungeon', 'pokemon-mystery-dungeon.otf'), join(dir, 'pokemon-mystery-dungeon.otf'));
    // Bricolage Grotesque (SIL OFL 1.1) — the display face for the film's
    // headlines. Fetched from the google/fonts repository, never committed.
    // All SIL OFL 1.1, from the google/fonts repository, never committed:
    // Bricolage Grotesque (display sans), Fraunces (soft variable serif),
    // Instrument Serif (editorial serif, roman + italic).
    const FONTS = {
        'BricolageGrotesque.ttf': 'ofl/bricolagegrotesque/BricolageGrotesque%5Bopsz,wdth,wght%5D.ttf',
        'Fraunces.ttf': 'ofl/fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf',
        'Fraunces-Italic.ttf': 'ofl/fraunces/Fraunces-Italic%5BSOFT,WONK,opsz,wght%5D.ttf',
        'InstrumentSerif-Regular.ttf': 'ofl/instrumentserif/InstrumentSerif-Regular.ttf',
        'InstrumentSerif-Italic.ttf': 'ofl/instrumentserif/InstrumentSerif-Italic.ttf',
    };
    for (const [name, path] of Object.entries(FONTS)) {
        const file = join(dir, name);
        if (existsSync(file)) continue;
        const res = await fetch(`https://github.com/google/fonts/raw/main/${path}`);
        if (!res.ok) throw new Error(`font fetch ${res.status} ${name}`);
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
}

// ---------------------------------------------------------------- main

async function main() {
    mkdirSync(CACHE_DIR, { recursive: true });
    if (fontsOnly) {
        await fonts();
        console.log(`fonts in ${join(CACHE_DIR, 'fonts')}`);
        return;
    }
    const numbersFile = join(CAPTURE_DIR, 'numbers.json');
    if (!existsSync(numbersFile)) throw new Error(`${numbersFile} missing — run "capture.mjs numbers" in scripts/title-capture`);
    const numbers = JSON.parse(readFileSync(numbersFile, 'utf-8'));

    console.log('fonts');
    await fonts();

    const bossNames = [...new Set(numbers.dungeonList.map(d => d.boss))];
    const heroes = new Set([...PARTNERS, ...STARS]);
    const cast = [...new Set([...PARTNERS, ...TOWNSFOLK, ...STARS, ...bossNames, ...V5_CAST])];
    console.log(`sprites: ${cast.length} species`);
    const sprites = {};
    await pool(cast, 12, async name => {
        const s = await species(name, heroes.has(name) || V5_CAST.includes(name) ? HERO_ANIMS : BASE_ANIMS);
        if (s) sprites[name] = s;
        else console.warn(`  - no sprite for ${name}`);
    });
    for (const [name, v] of VARIANT_SPRITES) {
        const s = await species(name, BASE_ANIMS, v);
        if (s) sprites[`${name}@${v}`] = { ...s, name: `${name}@${v}` };
        else console.warn(`  - no sprite for ${name}@${v}`);
    }

    console.log('portraits');
    const faces = {};
    await pool(cast, 12, async name => {
        const kind = PARTNERS.includes(name) ? 'hero' : STARS.includes(name) || bossNames.includes(name) ? 'boss' : 'base';
        const p = await portraits(name, PORTRAIT_EMOTIONS[kind]);
        if (p) faces[name] = p;
    });

    console.log('paintings, maps, ui, items');
    await pool([...MAPS, ...UI], 8, p => fetchTo(p));
    const items = (await pool(ITEMS, 8, async t => ((await fetchTo(`item/${t}.None.png`)) ? t : null))).filter(Boolean);

    console.log('square v5');
    // The contract is authored in the repo (src/testing/fixtures/square-v5.json)
    // and uploaded to the CDN with a deploy, so between deploys the repo's is
    // the square the game on main draws. The film takes the repo's whenever
    // the two differ; its sheets still come from the CDN (a sheet the repo's
    // contract names that is not there yet fails below, by name).
    // The live contract is the hashed name its manifest gives (#7222); a
    // hashed file never changes, so the disk cache may keep it.
    const cdnV5 = await fetchTo(`${SQUARE_V5}/${(await liveSquareV5Files(CDN)).contract}`, { json: true, optional: true });
    const repoV5File = join(APP_DIR, 'src', 'testing', 'fixtures', 'square-v5.json');
    const repoV5 = existsSync(repoV5File) ? JSON.parse(readFileSync(repoV5File, 'utf-8')) : null;
    const sameContract = repoV5 && cdnV5 && JSON.stringify(repoV5) === JSON.stringify(cdnV5);
    const v5 = repoV5 ?? cdnV5;
    if (repoV5 && !sameContract) {
        const changed = cdnV5 ? Object.keys({ ...repoV5, ...cdnV5 }).filter(k => JSON.stringify(repoV5[k]) !== JSON.stringify(cdnV5[k])) : ['(no contract on the CDN)'];
        console.log(`  the repo's contract differs from the CDN's (${changed.join(', ')}): using the repo's`);
    }
    if (v5) {
        const files = [
            ...Object.values(v5.layers ?? {}),
            ...(v5.objects ?? []).map(o => o.sheet),
            ...(v5.windows ?? []).map(w => w.sheet),
            ...(v5.plants ?? []).map(p => p.sheet),
            ...(v5.anims ?? []).flatMap(a => [a.sheet, a.mask].filter(Boolean)),
        ];
        const missing = (await pool([...new Set(files)], 8, f => fetchTo(`${SQUARE_V5}/${f}`))).filter(f => !f).length;
        if (missing) throw new Error(`square v5: ${missing} sheets missing on the CDN`);
    }

    console.log('tilesets');
    const tilesets = {};
    await pool([...new Set(numbers.dungeonList.map(d => d.tileset))], 10, async name => {
        const png = await fetchTo(`tilesets/${name}/dungeon-atlas.png`);
        const json = await fetchTo(`tilesets/${name}/dungeon-atlas.json`, { json: true });
        if (!png || !json) return;
        const frames = {};
        const list = Array.isArray(json.frames) ? json.frames.map(f => [f.filename, f]) : Object.entries(json.frames);
        for (const [key, fr] of list) {
            const m = /^tileset_0_(wall|floor|secondary)_(\d+)$/.exec(key);
            if (m) frames[`${m[1]}_${m[2]}`] = [fr.frame.x, fr.frame.y, fr.frame.w, fr.frame.h];
        }
        tilesets[name] = { url: `/cache/cdn/tilesets/${name}/dungeon-atlas.png`, frames };
    });

    console.log('particles');
    const pm = await fetchTo('particle/manifest.json', { json: true });
    const wanted = ['Thunderbolt', 'Flamethrower', 'Hydro_Pump', 'Solar_Beam', 'Psychic', 'Shadow_Ball', 'Hyper_Beam', 'Ice_Beam', 'Dragon_Pulse', 'Aura_Sphere', 'Moonblast', 'Absorb', 'Thunder', 'Fire_Blast', 'Blizzard', 'Energy_Ball', 'Dark_Pulse', 'Flash_Cannon', 'Sparkle', 'Star'];
    const particles = {};
    const plist = pm?.particles ?? [];
    for (const w of wanted) {
        const entry = plist.find(p => p.name === w) ?? plist.find(p => p.name?.startsWith(w));
        if (!entry) continue;
        const img = await fetchTo(`particle/${entry.image ?? `${entry.key}.png`}`);
        if (!img) continue;
        particles[w] = {
            url: `/cache/cdn/particle/${entry.image ?? `${entry.key}.png`}`,
            fw: entry.frame_width,
            fh: entry.frame_height,
            perRow: entry.frames_per_row,
            w: entry.width,
            h: entry.height,
        };
    }

    console.log('objects');
    // The game's object sheets (stairs, signs, campfire, statues, the
    // mission board…): a grid of frame_width × frame_height cells.
    const om = await fetchTo('objects/manifest.json', { json: true });
    const objectList = Array.isArray(om) ? om : (om?.objects ?? om?.sheets ?? []);
    const objects = {};
    await pool(objectList, 8, async o => {
        if (!o?.key) return;
        const img = await fetchTo(`objects/${o.image ?? `${o.key}.png`}`);
        if (!img) return;
        objects[o.key] = {
            url: `/cache/cdn/objects/${o.image ?? `${o.key}.png`}`,
            w: o.width,
            h: o.height,
            fw: o.frame_width,
            fh: o.frame_height,
            perRow: o.frames_per_row,
            rows: o.row_directions?.length ?? 1,
        };
    });

    console.log('clips');
    const clipList = await clips();

    const manifest = {
        numbers: { ...numbers, dungeonList: undefined },
        dungeons: numbers.dungeonList.map(d => ({ ...d, dex: dex4(d.boss) ? Number(dex4(d.boss)) : null })),
        partners: PARTNERS,
        townsfolk: TOWNSFOLK,
        stars: STARS,
        sprites,
        portraits: faces,
        items: items.map(t => `/cache/cdn/item/${t}.None.png`),
        maps: Object.fromEntries(MAPS.map(p => [p, `/cache/cdn/${p}`])),
        tilesets,
        particles,
        objects,
        clips: clipList,
        squareV5: v5 ? { base: `/cache/cdn/${SQUARE_V5}/`, contract: v5 } : null,
    };
    writeFileSync(join(CACHE_DIR, 'manifest.json'), JSON.stringify(manifest));
    console.log(
        `manifest: ${Object.keys(sprites).length} sprites, ${Object.keys(faces).length} portrait sets, ` +
            `${Object.keys(tilesets).length} tilesets, ${Object.keys(particles).length} particles, ${Object.keys(clipList).length} clips`,
    );
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
