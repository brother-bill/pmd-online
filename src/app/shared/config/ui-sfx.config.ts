import type { AudioSources } from '../lib/audio/playable-source';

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
} as const;

/**
 * THE UI blip audio keys, each with the sources it loads.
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
 * Each key names its Ogg first and an MP3 of the same sound second
 * (PMD-ONLINE-11, 2026-12-02): Safari on iOS before 18.4 decodes no Ogg, so
 * an iPhone loaded none of these and had no UI sound. Phaser loads the first
 * source the device can play (`playable-source.ts`), so every other browser
 * still fetches the Ogg. The MP3s wait on the owner's upload
 * (`PENDING_UPLOAD`, `cdn-upload/README.md`); until then an iPhone's request
 * for one is a 404, which the boot does not wait on (`isMissingFile`), and
 * it stays as quiet as it was.
 *
 * Scene-specific one-shots (fanfares, battle SFX) do NOT belong here; they
 * are loaded by the scene that owns them.
 */
export const UI_SFX_ASSETS = {
    /** Selection/navigation blip. */
    menuSelect: ['sound/menu/Select.ogg', 'sound/menu/Select.mp3'],
    /** Confirm blip. */
    menuConfirm: ['sound/menu/Confirm.ogg', 'sound/menu/Confirm.mp3'],
    /** Back/cancel blip. */
    menuCancel: ['sound/menu/Cancel.ogg', 'sound/menu/Cancel.mp3'],
    /** Older alias of `menuConfirm`, still played by the main menu and quiz. */
    menuClick: ['sound/menu/Confirm.ogg', 'sound/menu/Confirm.mp3'],
    /** Per-character blip of the story text crawl. */
    textSpeak: ['sound/menu/Speak.ogg', 'sound/menu/Speak.mp3'],
} as const satisfies Record<string, AudioSources>;

/** Every key the UI is allowed to ask `LibSoundFxService` to play. */
export type UiSfxKey = keyof typeof UI_SFX_ASSETS;

/**
 * The minimal slice of a Phaser loader `queueUiSfx` needs (keeps it
 * testable). Several URLs are sources in order of preference, and Phaser
 * loads the first one the device can play.
 */
export interface UiSfxLoader {
    audio(key: string, url: string | string[]): unknown;
}

/**
 * Queue every UI blip into the game-global audio cache. Call this from the
 * preloader and nowhere else — a second call site is how one scene ends up
 * with a key another scene lacks.
 */
export function queueUiSfx(load: UiSfxLoader, resolveUrl: (path: string) => string): void {
    for (const [key, sources] of Object.entries(UI_SFX_ASSETS)) {
        load.audio(key, sources.map(path => resolveUrl(path)));
    }
}
