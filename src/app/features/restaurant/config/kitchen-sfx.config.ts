import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import type { UiSfxKey, UiSfxLoader } from '../../../shared/config/ui-sfx.config';
import { battleSfxSources } from '../../../shared/config/sfx-sources.config';
import type { AudioSources } from '../../../shared/lib/audio/playable-source';

/**
 * The café kitchen's ten sounds (doc 45 §5.4): chop, sizzle, boil bubble,
 * pour, plate clink, wash, the order bell, a customer's happy / cross
 * chirp, and the doneness tick of a timed dish crossing into its next band
 * (2026-11-06, the same rip's `DUN_Metronome`).
 *
 * STAND-INS, by the owner's call (#873, 2026-09-27): every one is an
 * existing one-shot from the CDN's PMDO sound rip under `sound/battle/`
 * (each key checked with a HEAD request before it went in), so nothing was
 * uploaded; the owner revisits the audio later, and a swap is one row here.
 * Attribution: `public/asset-attribution/audio.json`.
 *
 * Each row's `key` is the file's own name, which is also its key in Phaser's
 * (game-global) audio cache — the key `BattleSfxService` loads it under, so a
 * sound a dungeon already fetched is not fetched twice. `RestaurantScene`
 * queues them (`queueKitchenSfx`); they play through `LibSoundFxService`
 * like the UI blips, so the player's SFX setting is the volume authority,
 * and each row's level is one of `UI_SFX_VOLUME`'s — no second mixer.
 */
export const KITCHEN_SFX = {
    /** One knife stroke on the board. */
    chop: { key: 'DUN_Cut', volume: UI_SFX_VOLUME.textConfirm },
    /** A pan starts frying. */
    sizzle: { key: 'DUN_Ember', volume: UI_SFX_VOLUME.menuNav },
    /** A pot starts boiling. */
    boilBubble: { key: 'DUN_Bubble', volume: UI_SFX_VOLUME.menuNav },
    /** A pot or pan emptied onto a plate; a bottle off the juice press. */
    pour: { key: 'DUN_Water_Sport', volume: UI_SFX_VOLUME.menuNav },
    /** A plate off or onto the rack, or dirty ones bussed off a table. */
    plateClink: { key: 'EVT_CH02_Item_Place', volume: UI_SFX_VOLUME.menuNav },
    /** A plate washed at the sink. */
    wash: { key: '_UNK_DUN_Splash', volume: UI_SFX_VOLUME.textConfirm },
    /** An order taken, or the call bell rung. */
    orderBell: { key: 'EVT_Assembly_Bell', volume: UI_SFX_VOLUME.textConfirm },
    /** A dish served to its customer. */
    customerHappy: { key: '_UNK_DUN_Twinkle', volume: UI_SFX_VOLUME.menuNav },
    /** A customer gone cross, or storming off. */
    customerCross: { key: 'EVT_Emote_Complain_2', volume: UI_SFX_VOLUME.menuNav },
    /** A timed dish (a steak) crossing into its next doneness band: rare, medium, well done — and burnt. */
    doneness: { key: 'DUN_Metronome', volume: UI_SFX_VOLUME.textConfirm },
} as const satisfies Record<string, { key: string; volume: number }>;

/** A kitchen sound by what it is (`chop`, `orderBell` …). */
export type KitchenSfx = keyof typeof KITCHEN_SFX;

/** The audio-cache key a kitchen sound plays under. */
export type KitchenSfxKey = (typeof KITCHEN_SFX)[KitchenSfx]['key'];

/** Every key the café may hand `LibSoundFxService`: the UI blips and the kitchen's own. */
export type KitchenSoundKey = UiSfxKey | KitchenSfxKey;

/**
 * Where a kitchen sound's files live on the CDN: the `sound/battle` Ogg, then
 * its MP3 twin for a browser without Ogg (`battleSfxSources`, the same pair
 * `BattleSfxService` loads under the same cache key).
 */
export function kitchenSfxSources(key: KitchenSfxKey): AudioSources {
    return battleSfxSources(key);
}

/** Is `key` one of the kitchen's sounds (for the sound provider's dev check)? */
export function isKitchenSfxKey(key: string): key is KitchenSfxKey {
    return Object.values(KITCHEN_SFX).some(row => row.key === key);
}

/**
 * Queue every kitchen sound the audio cache does not already hold (a dungeon's
 * `BattleSfxService` may have fetched one). Called from the café scene's
 * preload, which is the only scene that plays them.
 */
export function queueKitchenSfx(
    load: UiSfxLoader,
    resolveUrl: (path: string) => string,
    cached: (key: string) => boolean,
): void {
    for (const { key } of Object.values(KITCHEN_SFX)) {
        if (!cached(key)) load.audio(key, kitchenSfxSources(key).map(path => resolveUrl(path)));
    }
}
