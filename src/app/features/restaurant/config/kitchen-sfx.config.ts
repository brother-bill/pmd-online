import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import type { UiSfxKey, UiSfxLoader } from '../../../shared/config/ui-sfx.config';
import { battleSfxPath } from '../../../shared/config/sfx-paths.config';

/**
 * The café kitchen's ten sounds (doc 45 §5.4, ticket #6477): chop, sizzle,
 * boil bubble, pour, plate clink, wash, the order bell, a customer's happy /
 * cross chirp, and the doneness tick of a timed dish crossing into its next
 * band.
 *
 * All ten started as one-shots from the CDN's PMDO sound rip under
 * `sound/battle/` (#873, 2026-09-27). The owner's call on 2026-12-22: seven
 * get a sound of their own, short and like a real kitchen, and three (happy,
 * cross, the doneness tick) keep the rip's. **The owner hears every new sound
 * beside the old one before any row ships**: `pnpm run generate:story-sound
 * -- --audition <file>` writes the page that plays them.
 *
 * A row works like `STORY_SFX`'s (`story-sound.config.ts`). Its `key` is a
 * `sound/battle` file. Until that file is on the CDN and approved the row
 * says `shipped: false` and plays its `standIn`, the rip's sound it always
 * played; `kitchenSfxKey` answers which of the two that is, and everything
 * that loads or plays a kitchen sound asks it, so an unshipped key is never
 * requested. Shipping one is: make it (`pnpm run generate:story-sound`,
 * from the row's line in `scripts/audio/story-sound-briefs.ts`), audition
 * it, upload it, set `shipped: true` and drop the `standIn`, add the key to
 * `battle-sfx-keys.ts`, and add its row to
 * `public/asset-attribution/audio.json`. Shipping an owned candidate instead
 * is the same with that candidate's key (doc 45 §5.4 lists them).
 *
 * The key a sound plays under is also its key in Phaser's (game-global) audio
 * cache, the one `BattleSfxService` loads it under, so a sound a dungeon
 * already fetched is not fetched twice. `RestaurantScene` queues them
 * (`queueKitchenSfx`); they play through `LibSoundFxService` like the UI
 * blips, so the player's SFX setting is the volume authority, and each row's
 * level is one of `UI_SFX_VOLUME`'s, with no second mixer.
 *
 * Mastering, for every new sound: the story one-shots' (stereo, 44.1 kHz,
 * the head trimmed to the first audible sample, about -12 LUFS with peaks
 * under -3 dBTP). The stand-ins measure from about -9 LUFS (the chop) to -18
 * (the plate clink), so a new sound can come out louder or quieter than the
 * one it replaces at the same `volume`: the audition plays both at it.
 *
 * ART BRIEFS (one ElevenLabs sound-effect generation each; the prompt is a
 * place to start, the description is the brief). All seven are natural
 * recordings of a real kitchen, close and dry: never a game blip, never
 * music, never a voice.
 *
 * - **Chop** (`EVT_Kitchen_Chop`). One knife stroke on the board. Request
 *   0.5 s (ElevenLabs' minimum), keep at most 0.25 s: a held chop repeats
 *   every `KITCHEN_SFX_GAP_MS`, and a longer one would pile up on itself.
 *   Prompt: "single quick knife chop through a crisp vegetable onto a wooden
 *   cutting board, short dry knock, close, no reverb, no music".
 * - **Sizzle** (`EVT_Kitchen_Sizzle`). A pan starts frying, or a steak goes
 *   straight on the stove. 1.5 s. Prompt: "food dropped into a hot oiled pan,
 *   sharp sizzle that settles quickly and fades, close, no voices, no music".
 * - **Boil** (`EVT_Kitchen_Boil`). A pot starts boiling. 1.5 s. Prompt:
 *   "small pot coming to a gentle boil, a few round low bubbles, soft, fading
 *   out, no music".
 * - **Pour** (`EVT_Kitchen_Pour`). A pot or pan emptied onto a plate, and a
 *   juice bottle too, so nothing in it may say "soup". 1.2 s. Prompt: "short
 *   pour of liquid into a dish, smooth and wet, ending in a soft plop, close,
 *   no music".
 * - **Plate clink** (`EVT_Kitchen_Plate_Clink`). A plate off or onto the
 *   rack. Request 0.5 s, keep at most 0.4 s. Prompt: "one ceramic plate set
 *   down on another, single light clink, close, no reverb, no music".
 * - **Wash** (`EVT_Kitchen_Wash`). A plate washed at the sink. 0.8 s. Prompt:
 *   "hands swishing a plate through soapy water in a sink, one short soft
 *   splash, close, no music".
 * - **The order bell** (`EVT_Kitchen_Order_Bell`). An order taken, or the
 *   call bell rung. 1.2 s. A counter's service bell, never a hand bell: that
 *   is the story's one bell (`STORY_SFX.bell`), which must never ring here.
 *   Prompt: "single tap on a small counter service bell, one bright ding,
 *   quick decay, no reverb, no music".
 */
export const KITCHEN_SFX = {
    /** One knife stroke on the board. */
    chop: {
        key: 'EVT_Kitchen_Chop',
        shipped: false,
        standIn: 'DUN_Cut',
        volume: UI_SFX_VOLUME.textConfirm,
    },
    /** A pan starts frying. */
    sizzle: {
        key: 'EVT_Kitchen_Sizzle',
        shipped: false,
        standIn: 'DUN_Ember',
        volume: UI_SFX_VOLUME.menuNav,
    },
    /** A pot starts boiling. */
    boilBubble: {
        key: 'EVT_Kitchen_Boil',
        shipped: false,
        standIn: 'DUN_Bubble',
        volume: UI_SFX_VOLUME.menuNav,
    },
    /** A pot or pan emptied onto a plate; a bottle off the juice press. */
    pour: {
        key: 'EVT_Kitchen_Pour',
        shipped: false,
        standIn: 'DUN_Water_Sport',
        volume: UI_SFX_VOLUME.menuNav,
    },
    /** A plate off or onto the rack, or dirty ones bussed off a table. */
    plateClink: {
        key: 'EVT_Kitchen_Plate_Clink',
        shipped: false,
        standIn: 'EVT_CH02_Item_Place',
        volume: UI_SFX_VOLUME.menuNav,
    },
    /** A plate washed at the sink. */
    wash: {
        key: 'EVT_Kitchen_Wash',
        shipped: false,
        standIn: '_UNK_DUN_Splash',
        volume: UI_SFX_VOLUME.textConfirm,
    },
    /** An order taken, or the call bell rung. */
    orderBell: {
        key: 'EVT_Kitchen_Order_Bell',
        shipped: false,
        standIn: 'EVT_Assembly_Bell',
        volume: UI_SFX_VOLUME.textConfirm,
    },
    /** A dish served to its customer. Kept (owner, 2026-12-22). */
    customerHappy: { key: '_UNK_DUN_Twinkle', shipped: true, volume: UI_SFX_VOLUME.menuNav },
    /** A customer gone cross, or storming off. Kept (owner, 2026-12-22). */
    customerCross: { key: 'EVT_Emote_Complain_2', shipped: true, volume: UI_SFX_VOLUME.menuNav }, // gitleaks:allow (a sound file's name)
    /** A timed dish (a steak) crossing into its next doneness band: rare, medium, well done, burnt. Kept (owner, 2026-12-22). */
    doneness: { key: 'DUN_Metronome', shipped: true, volume: UI_SFX_VOLUME.textConfirm },
} as const satisfies Record<string, KitchenSfxRowOf<string>>;

/** One kitchen sound: its own file once shipped, and until then the stand-in it must name (never silence). */
type KitchenSfxRowOf<Key extends string> = { readonly key: Key; readonly volume: number } & (
    | { readonly shipped: true; readonly standIn?: undefined }
    | { readonly shipped: false; readonly standIn: Key }
);

/** A kitchen sound by what it is (`chop`, `orderBell` …). */
export type KitchenSfx = keyof typeof KITCHEN_SFX;

type KitchenSfxTable = (typeof KITCHEN_SFX)[KitchenSfx];

/** Every key the table names: a sound's own, or its stand-in's. */
export type KitchenSfxKey =
    | KitchenSfxTable['key']
    | Extract<KitchenSfxTable, { shipped: false }>['standIn'];

export type KitchenSfxRow = KitchenSfxRowOf<KitchenSfxKey>;

/** The whole table's shape: what a spec hands the functions below to try a row shipped. */
export type KitchenSfxRows = Readonly<Record<KitchenSfx, KitchenSfxRow>>;

/** Every key the café may hand `LibSoundFxService`: the UI blips and the kitchen's own. */
export type KitchenSoundKey = UiSfxKey | KitchenSfxKey;

/**
 * A kitchen sound plays at most this often (`FxLayer`). Held chopping rises
 * every tick, and this is what turns it into a rhythm, so it is also the
 * longest a chop may last.
 */
export const KITCHEN_SFX_GAP_MS = 250;

/** The key a kitchen sound plays under today: its own once shipped, else its stand-in's. */
export function kitchenSfxKey(sfx: KitchenSfx, rows: KitchenSfxRows = KITCHEN_SFX): KitchenSfxKey {
    const row = rows[sfx];
    return row.shipped ? row.key : row.standIn;
}

function playingKeys(rows: KitchenSfxRows): KitchenSfxKey[] {
    return (Object.keys(rows) as KitchenSfx[]).map(sfx => kitchenSfxKey(sfx, rows));
}

/**
 * Where a kitchen sound's file lives on the CDN: its `sound/battle` MP3
 * (`battleSfxPath`, the file `BattleSfxService` loads under the same cache key).
 */
export function kitchenSfxPath(key: KitchenSfxKey): string {
    return battleSfxPath(key);
}

/** Does a kitchen sound play under `key` today (for the sound provider's dev check)? An unshipped row's own key does not. */
export function isKitchenSfxKey(key: string, rows: KitchenSfxRows = KITCHEN_SFX): key is KitchenSfxKey {
    return playingKeys(rows).some(playing => playing === key);
}

/**
 * Queue every kitchen sound, under the key it plays today, that the audio
 * cache does not already hold (a dungeon's `BattleSfxService` may have
 * fetched one). Called from the café scene's
 * preload, which is the only scene that plays them.
 */
export function queueKitchenSfx(
    load: UiSfxLoader,
    resolveUrl: (path: string) => string,
    cached: (key: string) => boolean,
    rows: KitchenSfxRows = KITCHEN_SFX,
): void {
    for (const key of playingKeys(rows)) {
        if (!cached(key)) load.audio(key, resolveUrl(kitchenSfxPath(key)));
    }
}
