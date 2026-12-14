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
    /**
     * The pen of the Vow page (doc 68 §3.4): a stroke per letter as the
     * player's answer is written into the Team Log. A STAND-IN until the real
     * file ships, sharing the text crawl's blip the way `menuClick` shares
     * `menuConfirm`'s file. The brief for the real sound (#6495, which owns
     * the ElevenLabs generation): a nib on paper, a short dry scratch per
     * stroke, under 120ms, no music and no tone. It plays once per stroke,
     * so it must not tire on a twenty-letter answer.
     */
    vowPen: 'sound/menu/Speak.mp3',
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
