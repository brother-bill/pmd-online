import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { audioExtension, pickPlayableSource, type AudioSupport } from './playable-source';
import { UI_SFX_ASSETS, queueUiSfx } from '../../config/ui-sfx.config';

/**
 * PMD-ONLINE-11: every UI blip was Ogg, Safari on iOS before 18.4 decodes no
 * Ogg, and Phaser's loader, finding no URL the device could play, left the
 * key out of the cache. The devices below are Phaser's `device.audio` flags
 * as `canPlayType` sets them on each.
 */
const IOS_18_1: AudioSupport = { ogg: false, opus: false, mp3: true, wav: true, m4a: true, aac: true, webm: false };
const CHROME: AudioSupport = { ogg: true, opus: true, mp3: true, wav: true, m4a: true, aac: true, webm: true };
const NOTHING: AudioSupport = {};

/**
 * Phaser's own picker, `AudioFile.getAudioURL`: the function its loader
 * calls on every `load.audio`. The suite runs on a Phaser test double, so
 * the installed Phaser's source module is required directly (as
 * `tween-clock.spec.ts` does), and a Phaser bump that changes how it picks a
 * source fails here.
 */
const vendor = createRequire(join(process.cwd(), 'node_modules/phaser/package.json'));
const { getAudioURL } = vendor('./src/loader/filetypes/AudioFile.js') as {
    getAudioURL(game: unknown, urls: string | string[]): { url: string } | null;
};

/** What Phaser's loader fetches for `urls` on a device with `audio`, or null for nothing. */
function phaserPicks(urls: string[], audio: AudioSupport): string | null {
    return getAudioURL({ device: { audio } }, urls)?.url ?? null;
}

/** What `queueUiSfx` hands the preloader's loader, per key. */
function queuedSources(): Record<string, string[]> {
    const queued: Record<string, string[]> = {};
    queueUiSfx(
        { audio: (key, url) => (queued[key] = Array.isArray(url) ? url : [url]) },
        path => `https://cdn.test/${path}`,
    );
    return queued;
}

describe('playable-source — a sound loads in a format the device plays', () => {
    it('keys a URL by its extension, as Phaser does', () => {
        expect(audioExtension('https://cdn.test/sound/menu/Select.ogg')).toBe('ogg');
        expect(audioExtension('https://cdn.test/sound/menu/Select.MP3?v=2')).toBe('mp3');
        expect(audioExtension('https://cdn.test/sound/menu/Select')).toBe('');
    });

    it('takes the first source the device can play, and none when it plays none', () => {
        const sources = ['a/x.ogg', 'a/x.mp3'];
        expect(pickPlayableSource(sources, CHROME)).toBe('a/x.ogg');
        expect(pickPlayableSource(sources, IOS_18_1)).toBe('a/x.mp3');
        expect(pickPlayableSource(sources, NOTHING)).toBeNull();
        expect(pickPlayableSource(['a/x.ogg'], IOS_18_1)).toBeNull();
    });

    it('gives every UI blip a source iOS before 18.4 plays, after an Ogg every other browser keeps', () => {
        for (const [key, sources] of Object.entries(UI_SFX_ASSETS)) {
            expect(audioExtension(sources[0]), key).toBe('ogg');
            expect(pickPlayableSource(sources, IOS_18_1), key).toMatch(/\.mp3$/);
            expect(pickPlayableSource(sources, CHROME), key).toBe(sources[0]);
        }
    });

    it("hands the preloader's loader every source, and Phaser's loader picks the playable one", () => {
        const queued = queuedSources();
        expect(Object.keys(queued).sort()).toEqual(Object.keys(UI_SFX_ASSETS).sort());
        for (const [key, urls] of Object.entries(queued)) {
            const ogg = urls[0];
            const mp3 = urls[1];
            expect(ogg, key).toMatch(/^https:\/\/cdn\.test\/sound\/menu\/\w+\.ogg$/);
            expect(mp3, key).toBe(ogg.replace(/\.ogg$/, '.mp3'));
            // The bug: the Ogg alone gave iOS nothing to load.
            expect(phaserPicks([ogg], IOS_18_1), key).toBeNull();
            // The fix, through Phaser's own picker.
            expect(phaserPicks(urls, IOS_18_1), key).toBe(mp3);
            expect(phaserPicks(urls, CHROME), key).toBe(ogg);
            // And this module agrees with it, for the late load.
            expect(pickPlayableSource(urls, IOS_18_1), key).toBe(phaserPicks(urls, IOS_18_1));
            expect(pickPlayableSource(urls, CHROME), key).toBe(phaserPicks(urls, CHROME));
        }
    });
});
