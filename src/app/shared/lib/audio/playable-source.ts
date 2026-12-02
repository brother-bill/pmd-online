/**
 * Which of a sound's sources this browser can decode (PMD-ONLINE-11, iOS).
 *
 * The CDN's sound rip is Ogg Vorbis, and Safari on iOS before 18.4 decodes
 * no Ogg at all: `canPlayType('audio/ogg; codecs="vorbis"')` answers `""`
 * and `decodeAudioData` rejects the bytes. (Safari 17.4 added the Vorbis
 * CODEC, but only inside WebM; the Ogg container came with 18.4.) Phaser's
 * loader then finds no playable URL, warns "No audio URLs for … can play on
 * this device", and never puts the key in the cache, so an iPhone on iOS 17
 * or 18.1 had no UI sound at all.
 *
 * So a sound can name more than one source, in order, and the first one the
 * device can play is the one fetched: Phaser's own rule
 * (`AudioFile.getAudioURL`: the URL's extension looked up in
 * `game.device.audio`, whose flags come from `canPlayType`). The Ogg stays
 * FIRST, so every browser that plays it today keeps fetching exactly what it
 * fetched before, and the MP3 after it is what iOS falls back to. MP3, not
 * AAC: every browser decodes it, including Chromium builds and Linux
 * Firefox, which ship no AAC decoder.
 *
 * `pickPlayableSource` is that rule for code that fetches a sound itself
 * (`UiSfxService`'s late load, `MusicService`'s `<audio>` element) and so
 * must not ask for a file the device cannot decode.
 */

/** The device's audio flags, keyed by extension: Phaser's `game.device.audio`. */
export type AudioSupport = Readonly<Partial<Record<string, boolean>>>;

/** One sound's sources, in order of preference: the first playable one wins. */
export type AudioSources = readonly [string, ...string[]];

/** The extension Phaser keys a URL by (`Select.ogg?v=2` → `ogg`), lower case; `''` when it has none. */
export function audioExtension(url: string): string {
    const match = /\.([a-zA-Z0-9]+)($|\?)/.exec(url);
    return match ? match[1].toLowerCase() : '';
}

/**
 * The first of `sources` the device can play, as Phaser's loader picks it,
 * or `null` when it can play none of them.
 */
export function pickPlayableSource(sources: readonly string[], support: AudioSupport): string | null {
    for (const url of sources) {
        if (url.startsWith('blob:') || url.startsWith('data:')) return url;
        if (support[audioExtension(url)]) return url;
    }
    return null;
}

/** The slice of an `HTMLMediaElement` that says which formats it plays. */
export interface MediaTypeProbe {
    canPlayType(type: string): string;
}

/**
 * The same flags as Phaser's `game.device.audio`, read from a media element
 * the way Phaser's `Device.Audio` reads them (`canPlayType`, `"no"` taken as
 * `""`), for code that plays a sound through an `<audio>` element of its own
 * (`MusicService`) rather than through Phaser's loader.
 */
export function mediaAudioSupport(probe: MediaTypeProbe): AudioSupport {
    const can = (...types: string[]): boolean =>
        types.some(type => probe.canPlayType(`audio/${type}`).replace(/^no$/, '') !== '');
    return {
        ogg: can('ogg; codecs="vorbis"'),
        opus: can('ogg; codecs="opus"', 'opus'),
        mp3: can('mpeg'),
        wav: can('wav'),
        m4a: can('x-m4a'),
        aac: can('aac'),
        flac: can('flac', 'x-flac'),
        webm: can('webm; codecs="vorbis"'),
    };
}
