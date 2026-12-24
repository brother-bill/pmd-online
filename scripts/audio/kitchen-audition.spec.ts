/**
 * The kitchen's audition page, offline: which clips each sound gets, and
 * that the page stands alone, plays at the game's volume and has real,
 * named buttons. What it sounds like is the owner's ear.
 * Run: `pnpm run test:dir scripts/audio/kitchen-audition.spec.ts`.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    KITCHEN_SFX,
    kitchenSfxKey,
    type KitchenSfx,
} from '../../src/app/features/restaurant/config/kitchen-sfx.config.ts';
import {
    auditionHtml,
    auditionSounds,
    GAME_MASTER_VOLUME,
    KITCHEN_CANDIDATES,
    type AuditionSource,
} from './kitchen-audition.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDS = Object.keys(KITCHEN_SFX) as KitchenSfx[];
const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const base64 = (text: string) => Buffer.from(text).toString('base64');

/** Every owned sound there, and only the chop's take made. */
const SOURCE: AuditionSource = {
    owned: key => Promise.resolve(bytes(key)),
    take: key => (key === 'sound/battle/EVT_Kitchen_Chop.mp3' ? bytes('the new chop') : null),
};

test('a replaced sound has at most two owned candidates, a kept one none, and the story bell is never one', () => {
    for (const id of IDS) {
        const candidates = KITCHEN_CANDIDATES[id] ?? [];
        if (KITCHEN_SFX[id].shipped) assert.deepEqual(candidates, [], id);
        assert.ok(candidates.length <= 2, id);
        assert.ok(!candidates.includes(kitchenSfxKey(id)), `${id} offers what it already plays`);
        assert.ok(!candidates.includes('EVT_Story_Bell'), id);
    }
});

test("each sound has today's, its candidates and its new take, in that order", async () => {
    const sounds = await auditionSounds(SOURCE);
    assert.deepEqual(
        sounds.map(sound => sound.id),
        IDS,
    );
    const chop = sounds[0];
    assert.deepEqual(
        chop.clips.map(clip => [clip.label, clip.key]),
        [
            ['Current sound', 'DUN_Cut'],
            ['Owned candidate 1', 'DUN_Slash'],
            ['Owned candidate 2', 'DUN_Karate_Chop'],
            ['New take', 'EVT_Kitchen_Chop'],
        ],
    );
    const happy = sounds.find(sound => sound.id === 'customerHappy');
    assert.deepEqual(
        happy?.clips.map(clip => clip.label),
        ['Current sound'],
    );
});

test('the page holds every sound itself and asks the network for nothing', async () => {
    const html = auditionHtml(await auditionSounds(SOURCE));
    for (const id of IDS) assert.ok(html.includes(`>${base64(kitchenSfxKey(id))}</script>`), id);
    assert.ok(html.includes(`>${base64('the new chop')}</script>`));
    assert.doesNotMatch(html, /https?:|\ssrc=|<link|fetch\(|@import|url\(/);
});

test('every clip is a labeled button at its row volume, and only the chop repeats', async () => {
    const sounds = await auditionSounds(SOURCE);
    const html = auditionHtml(sounds);
    const buttons = html.match(/<button [^>]*>/g) ?? [];
    const playable = sounds.flatMap(sound => sound.clips.filter(clip => 'mp3' in clip.audio));
    const plays = buttons.filter(button => button.includes('aria-label="Play '));
    assert.equal(plays.length, playable.length);
    const names = buttons.map(button => /aria-label="([^"]+)"/.exec(button)?.[1]);
    assert.equal(new Set(names).size, buttons.length, 'two buttons share a name');
    for (const button of buttons) {
        assert.match(button, /type="button"/);
        const id = /data-clip="(\w+)-\d"/.exec(button)?.[1] as KitchenSfx;
        assert.ok(button.includes(`data-volume="${KITCHEN_SFX[id].volume}"`), button);
        if (button.includes('data-repeat')) assert.ok(id === 'chop' && button.includes('"250"'));
    }
    assert.equal(buttons.filter(button => button.includes('data-repeat')).length, 4);
});

test('a take not made yet, or a sound that could not be read, is said on the page', async () => {
    const html = auditionHtml(
        await auditionSounds({
            owned: key =>
                key === 'DUN_Surf' ? Promise.reject(new Error('HTTP 503 <x>')) : SOURCE.owned(key),
            take: () => null,
        }),
    );
    assert.equal(html.match(/<strong>Not made yet\.<\/strong>/g)?.length, 7);
    assert.ok(html.includes('Could not be read: HTTP 503 &lt;x&gt;'));
});

test("the page starts at the game's own master volume", () => {
    const settings = readFileSync(
        join(APP_ROOT, 'src/app/core/services/audio-settings/audio-settings.service.ts'),
        'utf8',
    );
    assert.equal(Number(/const DEFAULT_MASTER = ([\d.]+);/.exec(settings)?.[1]), GAME_MASTER_VOLUME);
});
