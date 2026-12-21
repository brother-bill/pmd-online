/**
 * THE canonical UI blip volumes. Menus, dialogs, and the story text
 * crawl all mix at these levels — a new component must reference this
 * table, never restate the number (0.33 used to be pasted across six
 * files, drifting was only a typo away).
 */
export const UI_SFX_VOLUME = {
    /** Selection/navigation blip (menuSelect) in menus and dialog roving nav. */
    menuNav: 0.33,
    /** Per-character text-crawl speak blip. */
    textSpeak: 0.17,
    /** Choice-pick confirmation blip. */
    textConfirm: 0.25,
    /** One pen stroke of the Vow page (`vowPen`), a stroke per written letter. */
    vowPen: 0.2,
} as const;

/** A UI sound made for this game, named before its file is on the CDN. */
export interface UiSoundRow {
    /** The CDN key the file goes up under. */
    readonly file: string;
    /** False until `file` is on the CDN: the game plays `standIn` and never asks for `file`. */
    readonly shipped: boolean;
    /** A key already on the CDN that plays until the row ships. */
    readonly standIn: string;
}

/**
 * The pen of the Vow page (doc 68 §3.4, doc 70's Open items, "The Vow pen's
 * sound"): a stroke per letter as the player's answer is written into the
 * Team Log. Until it ships it shares the text crawl's blip, the way
 * `menuClick` shares `menuConfirm`'s file.
 *
 * The brief: a nib on paper, a short dry scratch per stroke, under 120 ms,
 * no music and no tone. It plays once per stroke, so it must not tire on a
 * twenty-letter answer.
 *
 * Made 2026-12-21 and waiting in `cdn-upload/` for the owner's upload. It is
 * an original sound: one ElevenLabs sound-effect take (eleven_text_to_sound_v3,
 * 5 s, prompt "fountain pen nib on paper, a few short dry scratches with
 * pauses between, close-mic, quiet room, no music"), a run of about thirty
 * strokes of 65 to 115 ms. The file is the stroke at 2.512 s: 95 ms of the
 * take with a 3 ms fade in and a 20 ms fade out. Of the strokes, it has the
 * lowest zero-crossing rate (about 1.8 kHz), so it is the least hiss and the
 * most paper. One constant gain (+20.1 dB, no limiter) sets it 2 dB under
 * `textSpeak`'s RMS (-23.3 against -21.3 dB; a scratch is all noise and
 * sounds louder than a tone at the same RMS), with its peak at -7.0 dBTP.
 * Integrated LUFS means nothing for a sound this short, so RMS is the
 * measure here. Encoded with `scripts/audio/encode-mp3.ts`: 3,384 bytes,
 * 4,190 samples, sha256
 * `1f67087523e724fe41034ef04b8c535d88b1b2e5dd9e221048b332aa1ef7a1bc`.
 *
 * Shipping it: upload `cdn-upload/sound/menu/VowPen.mp3` to the same key,
 * flip `shipped` to `true`, add the key to `scripts/assets/cdn-keys.json`
 * (`pnpm run audit:asset-refs -- --write`) and add its row to
 * `public/asset-attribution/audio.json`.
 */
export const VOW_PEN_SOUND: UiSoundRow = {
    file: 'sound/menu/VowPen.mp3',
    shipped: false,
    standIn: 'sound/menu/Speak.mp3',
};

/** The file a UI sound plays today: its own once shipped, else its stand-in. */
export function uiSoundFile(row: UiSoundRow): string {
    return row.shipped ? row.file : row.standIn;
}

/**
 * THE UI blip audio keys, each with the asset it loads.
 *
 * Phaser's audio cache is per GAME, not per scene, so this table is queued
 * once by the preloader and every later scene can play every key. Loading a
 * UI blip inside one scene's `preload()` instead is what silenced hub
 * dialogue: `textSpeak` lived only in the dungeon's preload, so the story
 * text crawl blipped during a boss fight and nowhere else. The failure is
 * invisible — Phaser throws "Audio key not found in cache" and
 * LibSoundFxService swallows it (sound must never crash the typewriter) —
 * which is why it survived until a playtest noticed the quiet.
 *
 * Every game sound is one MP3 (2026-12-02). The CDN's rip was Ogg Vorbis,
 * which Safari on iOS before 18.4 cannot decode, so an iPhone had no UI
 * sound at all (PMD-ONLINE-11). For a day each blip named its Ogg and then
 * an MP3 of it, and the owner asked for one format: every browser the game
 * supports decodes MP3. A new sound is encoded with
 * `scripts/audio/encode-mp3.ts`, which keeps the LAME gapless header that
 * trims the encoder's delay (`cdn-upload/README.md` has the numbers). A boot
 * file that answers 404 is left out at once rather than retried
 * (`isMissingFile`).
 *
 * Scene-specific one-shots (fanfares, battle SFX) do NOT belong here; they
 * are loaded by the scene that owns them.
 */
export const UI_SFX_ASSETS = {
    /** Selection/navigation blip. */
    menuSelect: 'sound/menu/Select.mp3',
    /** Confirm blip. */
    menuConfirm: 'sound/menu/Confirm.mp3',
    /** Back/cancel blip. */
    menuCancel: 'sound/menu/Cancel.mp3',
    /** Older alias of `menuConfirm`, still played by the main menu and quiz. */
    menuClick: 'sound/menu/Confirm.mp3',
    /** Per-character blip of the story text crawl. */
    textSpeak: 'sound/menu/Speak.mp3',
    /** The pen of the Vow page (doc 68 §3.4): its own nib once shipped, the text crawl's blip until then (`VOW_PEN_SOUND`). */
    vowPen: uiSoundFile(VOW_PEN_SOUND),
} as const satisfies Record<string, string>;

/** Every key the UI is allowed to ask `LibSoundFxService` to play. */
export type UiSfxKey = keyof typeof UI_SFX_ASSETS;

/** The minimal slice of a Phaser loader `queueUiSfx` needs (keeps it testable). */
export interface UiSfxLoader {
    audio(key: string, url: string): unknown;
}

/**
 * Queue every UI blip into the game-global audio cache. Call this from the
 * preloader and nowhere else — a second call site is how one scene ends up
 * with a key another scene lacks.
 */
export function queueUiSfx(load: UiSfxLoader, resolveUrl: (path: string) => string): void {
    for (const [key, path] of Object.entries(UI_SFX_ASSETS)) {
        load.audio(key, resolveUrl(path));
    }
}
