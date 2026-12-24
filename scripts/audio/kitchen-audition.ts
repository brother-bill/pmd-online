/**
 * The café kitchen's audition page (ticket #6477, doc 45 §5.4): one HTML file
 * that plays each kitchen sound as it is today, the rip's sounds that could
 * replace it, and its new take, so the owner hears every new sound beside the
 * old one before any row of `KITCHEN_SFX` ships.
 *
 *   pnpm run generate:story-sound -- --audition ~/kitchen.html
 *
 * The page stands alone: every sound is inside it as an MP3, so it can be
 * sent to a phone and opened with no server and no network. It plays through
 * Web Audio at the row's `volume` times the master volume, as the game does,
 * and the chop can be repeated every `KITCHEN_SFX_GAP_MS`, as a held chop is.
 *
 * Where the sounds come from: today's and the candidates from the asset tree
 * (`ASSET_BASE_URL`), as the MP3 the game loads, or for a rip sound the game
 * does not use yet, from its Ogg, encoded by `encode-mp3.ts`; the new take
 * from the folder `generate-story-sound.ts` masters into. A take not made yet
 * is said to be missing on the page, never left out in silence.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
    KITCHEN_SFX,
    KITCHEN_SFX_GAP_MS,
    kitchenSfxKey,
    type KitchenSfx,
} from '../../src/app/features/restaurant/config/kitchen-sfx.config.ts';
import { battleSfxPath } from '../../src/app/shared/config/sfx-paths.config.ts';
import { assetBase } from '../assets/asset-base.ts';
import { encodeMp3 } from './encode-mp3.ts';
import { STORY_SOUND_BRIEFS } from './story-sound-briefs.ts';

/** A new player's master volume (`DEFAULT_MASTER` in `audio-settings.service.ts`; their SFX slider starts at 100%). */
export const GAME_MASTER_VOLUME = 0.3;

/** What each sound is called on the page, and when the game plays it. */
const KITCHEN_SOUNDS: Readonly<Record<KitchenSfx, { name: string; when: string }>> = {
    chop: { name: 'Chop', when: 'One knife stroke on the board.' },
    sizzle: { name: 'Sizzle', when: 'A pan starts frying, or a steak goes on the stove.' },
    boilBubble: { name: 'Boil', when: 'A pot starts boiling.' },
    pour: { name: 'Pour', when: 'A pot or pan is emptied onto a plate, or a juice bottle comes off the press.' },
    plateClink: { name: 'Plate clink', when: 'A plate goes on or off the rack, or a table is cleared.' },
    wash: { name: 'Wash', when: 'A plate is washed at the sink.' },
    orderBell: { name: 'Order bell', when: 'An order is taken, or the call bell is rung.' },
    customerHappy: { name: 'Happy customer', when: 'A dish is served to its customer.' },
    customerCross: { name: 'Cross customer', when: 'A customer gets cross, or storms off.' },
    doneness: { name: 'Doneness tick', when: 'A steak reaches its next doneness.' },
};

/**
 * Sounds the game's CDN already has that could replace a stand-in, two at
 * most each (doc 45 §5.4): picked by name from the PMDO rip's
 * `Content/Sound/Battle`, unheard, which is what the page is for. A kept
 * sound has none. Never `EVT_Story_Bell`: it is the story's one bell.
 */
export const KITCHEN_CANDIDATES: Readonly<Partial<Record<KitchenSfx, readonly string[]>>> = {
    chop: ['DUN_Slash', 'DUN_Karate_Chop'],
    sizzle: ['DUN_Heat_Wave', '_UNK_DUN_Spray_Soft'],
    boilBubble: ['DUN_BubbleBeam', 'DUN_Bubble_2'],
    pour: ['DUN_Water_Gun', '_UNK_DUN_Water_Drop'],
    plateClink: ['_UNK_DUN_Clank', 'EVT_CH05_Waterfall_Gem_Click'],
    wash: ['DUN_Surf', 'EVT_CH05_Hot_Spring_Splash'],
    orderBell: ['DUN_Heal_Bell', 'EVT_Minigame_Correct'],
};

/** One sound the page plays: its MP3, or why there is none. */
export interface AuditionClip {
    readonly label: string;
    /** The `sound/battle` key. */
    readonly key: string;
    readonly audio: { readonly mp3: Uint8Array } | { readonly missing: string };
}

export interface AuditionSound {
    readonly id: KitchenSfx;
    readonly name: string;
    readonly when: string;
    readonly volume: number;
    /** Repeat it this often: the chop alone. */
    readonly repeatMs?: number;
    readonly clips: readonly AuditionClip[];
}

/** Where a clip's MP3 is read from; throws with the reason when it cannot be. */
export interface AuditionSource {
    /** A sound the game's CDN carries. */
    readonly owned: (key: string) => Promise<Uint8Array>;
    /** A new take's mastered file, or null when it has not been made. */
    readonly take: (cdnKey: string) => Uint8Array | null;
}

/** Every kitchen sound with its clips, in the table's order: today's, the candidates, the new take. */
export async function auditionSounds(source: AuditionSource): Promise<AuditionSound[]> {
    const owned = async (label: string, key: string): Promise<AuditionClip> => {
        try {
            return { label, key, audio: { mp3: await source.owned(key) } };
        } catch (error) {
            const missing = error instanceof Error ? error.message : String(error);
            return { label, key, audio: { missing: `Could not be read: ${missing}` } };
        }
    };
    return Promise.all(
        (Object.keys(KITCHEN_SFX) as KitchenSfx[]).map(async id => {
            const row = KITCHEN_SFX[id];
            const clips = [owned('Current sound', kitchenSfxKey(id))];
            for (const [i, key] of (KITCHEN_CANDIDATES[id] ?? []).entries())
                clips.push(owned(`Owned candidate ${i + 1}`, key));
            const brief = STORY_SOUND_BRIEFS.find(each => each.id === id);
            if (brief && !row.shipped) {
                const mp3 = source.take(brief.key);
                const audio = mp3 ? { mp3 } : { missing: 'Not made yet.' };
                clips.push(Promise.resolve({ label: 'New take', key: row.key, audio }));
            }
            return {
                id,
                ...KITCHEN_SOUNDS[id],
                volume: row.volume,
                ...(id === 'chop' ? { repeatMs: KITCHEN_SFX_GAP_MS } : {}),
                clips: await Promise.all(clips),
            };
        }),
    );
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** The page's own script: decodes a clip on its first press and plays it at the game's volume. */
const PLAYER = `
const context = new AudioContext();
const master = document.getElementById('master');
const shown = document.getElementById('master-value');
const problem = document.getElementById('problem');
const buffers = new Map();
let repeating = null;

function showMaster() { shown.textContent = master.value + '%'; }
master.addEventListener('input', showMaster);
showMaster();

function decoded(button) {
    const id = button.dataset.clip;
    if (!buffers.has(id)) {
        const text = atob(document.getElementById(id).textContent);
        const bytes = Uint8Array.from(text, char => char.charCodeAt(0));
        buffers.set(id, context.decodeAudioData(bytes.buffer));
    }
    return buffers.get(id);
}

function start(button, buffer) {
    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = Number(button.dataset.volume) * Number(master.value) / 100;
    source.buffer = buffer;
    source.connect(gain).connect(context.destination);
    source.start();
}

function stopRepeating() {
    if (!repeating) return;
    clearInterval(repeating.timer);
    repeating.button.setAttribute('aria-pressed', 'false');
    repeating = null;
}

async function press(button) {
    const again = repeating && repeating.button === button;
    stopRepeating();
    if (again) return;
    const every = Number(button.dataset.repeat);
    const mine = { button, timer: 0 };
    if (every) {
        repeating = mine;
        button.setAttribute('aria-pressed', 'true');
    }
    try {
        await context.resume();
        const buffer = await decoded(button);
        problem.textContent = '';
        if (every && repeating !== mine) return;
        start(button, buffer);
        if (every) mine.timer = setInterval(() => start(button, buffer), every);
    } catch (error) {
        if (repeating === mine) stopRepeating();
        problem.textContent = 'This browser could not play that sound: ' + error;
    }
}

for (const button of document.querySelectorAll('button')) {
    button.addEventListener('click', () => press(button));
}
`;

const STYLE = `
:root { color-scheme: light dark; }
body { font: 1rem/1.5 system-ui, sans-serif; max-width: 48rem; margin: 0 auto; padding: 1rem; }
section { border-top: 1px solid; padding: 0.5rem 0 1rem; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.75rem; margin: 0.75rem 0; }
li > span { flex-basis: 100%; }
button { font: inherit; min-height: 2.75rem; padding: 0.25rem 1rem; }
button[aria-pressed="true"] { font-weight: bold; text-decoration: underline; }
:focus-visible { outline: 3px solid; outline-offset: 2px; }
input[type="range"] { width: min(20rem, 100%); min-height: 2.75rem; display: block; }
code { overflow-wrap: anywhere; }
`;

function clipHtml(sound: AuditionSound, clip: AuditionClip, id: string): string {
    const what = `<span>${escapeHtml(clip.label)} <code>${escapeHtml(clip.key)}</code></span>`;
    if ('missing' in clip.audio)
        return `<li>${what} <strong>${escapeHtml(clip.audio.missing)}</strong></li>`;
    const name = escapeHtml(`${sound.name}, ${clip.label.toLowerCase()}`);
    const data = `type="button" data-clip="${id}" data-volume="${sound.volume}"`;
    const repeat = sound.repeatMs
        ? ` <button ${data} data-repeat="${sound.repeatMs}" aria-pressed="false" aria-label="Repeat every ${sound.repeatMs} ms: ${name}">Repeat every ${sound.repeatMs} ms</button>`
        : '';
    const mp3 = Buffer.from(clip.audio.mp3).toString('base64');
    return `<li>${what} <button ${data} aria-label="Play ${name}">Play</button>${repeat}<script type="text/plain" id="${id}">${mp3}</script></li>`;
}

/** The whole page: one section a sound, one Play button a clip, everything it needs inside it. */
export function auditionHtml(sounds: readonly AuditionSound[]): string {
    const sections = sounds.map(sound => {
        const clips = sound.clips.map((clip, i) => clipHtml(sound, clip, `${sound.id}-${i}`));
        return `<section aria-labelledby="${sound.id}">
<h2 id="${sound.id}">${escapeHtml(sound.name)}</h2>
<p>${escapeHtml(sound.when)} ${
            sound.clips.some(clip => clip.label === 'New take')
                ? 'To be replaced.'
                : 'Not being replaced.'
        } Volume in the game: ${sound.volume}.</p>
<ul>
${clips.join('\n')}
</ul>
</section>`;
    });
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kitchen sounds: audition</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Kitchen sounds: audition</h1>
<p>Each sound plays at the volume the café plays it at. Nothing here is in the game until you approve it.</p>
<label for="master">Master volume, <span id="master-value"></span> (a new player's is ${Math.round(
        GAME_MASTER_VOLUME * 100,
    )}%)</label>
<input type="range" id="master" min="0" max="100" step="5" value="${Math.round(
        GAME_MASTER_VOLUME * 100,
    )}">
<p id="problem" role="alert"></p>
${sections.join('\n')}
</main>
<script>${PLAYER}</script>
</body>
</html>
`;
}

/** A sound off the asset tree as an MP3: the one the game loads, else its Ogg from the rip, encoded. */
async function ownedMp3(base: string, key: string, work: string): Promise<Uint8Array> {
    const get = (path: string) =>
        fetch(`${base}/${path}`, { signal: AbortSignal.timeout(20_000) });
    const mp3 = await get(battleSfxPath(key));
    if (mp3.ok) return new Uint8Array(await mp3.arrayBuffer());
    if (mp3.status !== 404) throw new Error(`${key}: HTTP ${mp3.status}`);
    const ogg = await get(`sound/battle/${key}.ogg`);
    if (!ogg.ok) throw new Error(`${key}: no MP3, and its Ogg answers HTTP ${ogg.status}`);
    const source = join(work, `${key}.ogg`);
    const output = join(work, `${key}.mp3`);
    writeFileSync(source, Buffer.from(await ogg.arrayBuffer()));
    const { problems } = encodeMp3(source, output);
    if (problems.length) throw new Error(`${key}: ${problems.join('; ')}`);
    return readFileSync(output);
}

/** Write the page to `file`, with the new takes mastered into `takes`. */
export async function writeAudition(file: string, takes: string): Promise<void> {
    const base = assetBase({ script: 'generate-story-sound' });
    const work = mkdtempSync(join(tmpdir(), 'kitchen-audition-'));
    try {
        const sounds = await auditionSounds({
            owned: key => ownedMp3(base, key, work),
            take: cdnKey => {
                const path = join(takes, cdnKey);
                return existsSync(path) ? readFileSync(path) : null;
            },
        });
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, auditionHtml(sounds));
        for (const sound of sounds) {
            for (const { label, key, audio } of sound.clips) {
                if (!('missing' in audio)) continue;
                console.error(`✗ ${sound.name}, ${label.toLowerCase()} (${key}): ${audio.missing}`);
                // A take still to be made is expected; a sound that could not be read is not.
                if (label !== 'New take') process.exitCode = 1;
            }
        }
        console.log(`Audition page: ${file}`);
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}
