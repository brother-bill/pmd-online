/**
 * The story's own one-shots for Acts 3 and 4 (doc 70 §14 item 18, doc 71
 * §15 items 10 and 18, ticket #6495): the bell, the "name returned"
 * stinger, and the moments the playouts' sound tables (doc 70 §11, doc 71
 * §12) put on one line rather than under a whole scene. The places' loops
 * are the other half, in `ambience-registry.ts` (held by a beat's score row,
 * `story-score.config.ts`, or a Keeper scene's `ambience`).
 *
 * A row is a `sound/battle` key, played through `BattleSfxService` like
 * every cutscene cue (`battleSfxPath`: `sound/battle/<key>.mp3`). Until its
 * file is on the CDN it says `shipped: false`, and then it plays its
 * `standIn` (a sound already on the CDN) or nothing at all: an unshipped key
 * is never asked for, so nothing 404s. Shipping one is: make it
 * (`pnpm run generate:story-sound`, which generates, masters and encodes
 * every unshipped row of this file and `ambience-registry.ts` into
 * `cdn-upload/`; its table is `scripts/audio/story-sound-briefs.ts`),
 * upload it, flip `shipped` (`generate:story-sound -- --status` names the
 * rows the CDN answers for), add the key to `battle-sfx-keys.ts`
 * (`scripts/audio/list-battle-sfx-keys.ts` finds it once it answers 200),
 * and add its row to `public/asset-attribution/audio.json`.
 *
 * Every row below has shipped since 2026-12-20: the owner generated the
 * five ElevenLabs one-shots with that command and uploaded them with the
 * sourced bell, so none keeps a stand-in. THE bell played the guild's
 * assembly bell and the name stinger `_UNK_DUN_Twinkle` until then.
 *
 * Mastering, for every row: stereo, 44.1 kHz, the head trimmed to the first
 * audible sample (the cue fires on its line), about -12 LUFS integrated and
 * peaks under -3 dBTP, the loudness of the cutscene cues around them
 * (`EVT_CH01_Transition`), so `volume` 1 sits beside them. No music, no
 * voices that say words.
 *
 * ART BRIEFS (one ElevenLabs sound-effect generation each, unless the row
 * says "sourced"; the prompt is a place to start, the description is the
 * brief):
 *
 * - **The bell** (`EVT_Story_Bell`, sourced; doc 14 §6, doc 71 §15 item
 *   10). THE bell: the small hand bell the Partner kept, which rings exactly
 *   once in the campaign's story, as the hero's light leaves the Chasm
 *   (A4-5d), and is heard again only as itself coming home, from the hill
 *   path at the Return (A4-6c). A single strike of a small brass hand bell,
 *   held still after the strike so it rings out on its own: clear, warm,
 *   a little thin, close to the ear, 3-4 s to silence, no room echo beyond
 *   a short natural tail. Never a church bell, a chime bar or a shop bell
 *   (the stand-in was the guild's assembly bell, which the café and the town
 *   bells keep, `TOWN_BELL_SFX`). Doc 14 calls it the one new sound worth
 *   sourcing: a recording (a licensed or CC0 hand-bell take) is preferred
 *   over a generation; a generation's prompt: "single strike of a small
 *   brass hand bell, held still, clear warm ring decaying naturally, close
 *   and intimate, no reverb, no music". SOURCED 2026-12-19: the single
 *   strike of a 15 cm bell from "striking a Bell (15cm large)", stephan,
 *   PDSounds record 517, public domain, on Wikimedia Commons (the excerpt
 *   and why that strike: `HAND_BELL` in `story-sound-briefs.ts`). 4.6 s,
 *   -25.6 LUFS at -3.0 dBTP: a struck bell is nearly all peak, so the
 *   ceiling holds it about 5 dB under the stand-in at the strike. On the
 *   CDN since 2026-12-20.
 * - **The name returned** (`EVT_Name_Returned`; doc 71 A4-7a, doc 14 §6).
 *   "The nameplate's last ▯ goes, letter by letter, and the name rings: a
 *   small chime of the UI." A short bright two- or three-note glint, rising,
 *   like a letter set back in place: glassy, soft, 0.8-1.2 s, never a
 *   fanfare and never the bell above. Prompt: "small bright UI chime,
 *   two rising glassy notes, soft sparkle tail, gentle and warm, short".
 * - **The crossing's kitchen** (`EVT_Crossing_Kitchen`; doc 71 A4-1b, "a
 *   kettle, a chair creak, a laugh, then nothing"). The hero's own kitchen,
 *   remembered over black: a kettle starting to sing on a stove, a wooden
 *   chair creaking as somebody sits back, one warm short laugh from the next
 *   room (no words), then it stops dead, as if a door shut on it. 5-6 s, the
 *   last second silent. Prompt: "cozy kitchen, kettle starting to whistle
 *   softly, wooden chair creaks, a short warm laugh in the next room, then
 *   sudden silence".
 * - **The lamp catching** (`EVT_Lamp_Catch`; doc 71 A4-2a, "cliff wind, a
 *   lamp catching"). Lampent lights Lastlight's lamp: a soft whoomp of an
 *   oil lamp's wick taking flame, a glass chimney's faint ring, the flame
 *   settling into a low flutter. 1.5-2 s. Prompt: "old oil lamp wick
 *   catching fire, soft whoomp, faint glass ring, gentle flame flutter".
 * - **A wooden mask** (`EVT_Mask_Clack`; doc 71 A4-3a, "a wooden mask's
 *   clack", and the Loyal Three's masks left on the ground). A carved
 *   wooden mask set down hard on stone or knocked against a branch: one
 *   dry hollow clack and a smaller bounce. Under 1 s. Prompt: "hollow carved
 *   wooden mask clacks onto stone, dry wooden knock, one small bounce".
 * - **Everything lifting** (`EVT_Rising_Rush`; doc 71 A4-5c, the unbinding,
 *   "a rising rush of air"). Every hanging thing in the hoard let go at
 *   once and drifting up: a long soft rush of air rising in pitch and
 *   swelling over 3-4 s, a shimmer of loose things in it (cloth, paper,
 *   small chains going slack), opening out at the top and fading. Never a
 *   whoosh hit, never an explosion: it plays under "Don't Ever Forget…".
 *   Prompt: "soft rising rush of wind sweeping upward, rustling cloth and
 *   paper lifting, gentle shimmer, swelling then fading, calm and airy".
 */
export interface StorySfxRow {
    /** The `sound/battle` key the generated file goes up under. */
    readonly key: string;
    /** False until `key` is on the CDN: the row plays `standIn`, or nothing. */
    readonly shipped: boolean;
    /** A key already on the CDN that plays until the row ships (none: silence). */
    readonly standIn?: string;
}

export const STORY_SFX = {
    /** A4-5d, as the hero's light leaves the Chasm (Pecharunt's parting); A4-6c, from the hill path at the Return. */
    bell: {
        key: 'EVT_Story_Bell',
        shipped: true,
    },
    /** A4-7a, as everyone says "Nib." and the name rings (`playNames`). */
    nameReturned: {
        key: 'EVT_Name_Returned',
        shipped: true,
    },
    /** A4-1b, Calyrex's crossing, as the black comes down on the remembered kitchen. */
    crossingKitchen: {
        key: 'EVT_Crossing_Kitchen',
        shipped: true,
    },
    /** A4-2a, as Lampent lights Lastlight's lamp (`playLastlight`). */
    lampCatch: {
        key: 'EVT_Lamp_Catch',
        shipped: true,
    },
    /** A4-3a, Ogerpon's peek (the mask in the bush); A4-2b to A4-2d, each Loyal Three's mask left on the ground. */
    maskClack: {
        key: 'EVT_Mask_Clack',
        shipped: true,
    },
    /** A4-5c, the unbinding, as every chain lets go. */
    risingRush: {
        key: 'EVT_Rising_Rush',
        shipped: true,
    },
} as const satisfies Record<string, StorySfxRow>;

export type StorySfxId = keyof typeof STORY_SFX;

/**
 * Every bell in town that is not THE bell: Bronzong's waystation bell at
 * evening and Chime's two chimes on the Long Walk, and Saltlight's
 * lighthouse bell.
 * Doc 70 §11: those are the only bells that ring before the end, and none
 * of them is the Partner's, so they keep the guild's assembly bell, which
 * `STORY_SFX.bell` no longer shares (it shipped its own ring on 2026-12-20).
 */
export const TOWN_BELL_SFX = 'EVT_Assembly_Bell';

/** The key a story sound plays under today: its own once shipped, else its stand-in, else null (silence). */
export function storySfxKey(id: StorySfxId, rows: Readonly<Record<StorySfxId, StorySfxRow>> = STORY_SFX): string | null {
    const row = rows[id];
    if (row.shipped) return row.key;
    return row.standIn ?? null;
}

/**
 * A story sound as a scene's `{ sfx }` direction: one direction when it has
 * something to play, none while it is silent, so a script spreads it in
 * (`...storySfxCue('maskClack')`) and an unshipped sound leaves no step.
 */
export function storySfxCue(id: StorySfxId, rows?: Readonly<Record<StorySfxId, StorySfxRow>>): { sfx: string }[] {
    const key = storySfxKey(id, rows);
    return key ? [{ sfx: key }] : [];
}
