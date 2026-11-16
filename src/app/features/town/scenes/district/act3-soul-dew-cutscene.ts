import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, sceneLine, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';
import type { Act2CafeContext } from './act2-cafe-cutscene';

/**
 * A3-3c "The Soul Dew" (doc 70 §6, trimmable): the team carries the Soul Dew
 * home to the café, the morning after the stash. It reads `latias-home`
 * (doc 68 §2.9): `stay`, and Latias is at her table with the second cup
 * poured and Latios in the chair this time; `come`, and the siblings arrive
 * together, arguing about who carries it. Chansey files Form 9-L.
 *
 * Found at the café, never pushed (the square nudges). Every line is a key in
 * `ACT3_SOUL_DEW_LINES` (the Script tab imports it).
 */
export const SOUL_DEW_BEAT = 'act3.soul-dew';

export const ACT3_SOUL_DEW_CAST = {
    latias: { species: 'Latias', dexNo: 380 },
    latios: { species: 'Latios', dexNo: 381 },
    chansey: { species: 'Chansey', dexNo: 113 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT3_SOUL_DEW_DEX_NOS = Object.values(ACT3_SOUL_DEW_CAST).map(member => member.dexNo);

const latias = sceneLine('latias');
const latios = sceneLine('latios');
const chansey = sceneLine('chansey');
const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

export const ACT3_SOUL_DEW_LINES = {
    open: [narrator('story.act3.soul-dew.open.1')],
    stay: [
        narrator('story.act3.soul-dew.stay.0'),
        latias('story.act3.soul-dew.stay.1', 'Joyous'),
        latios('story.act3.soul-dew.stay.2'),
        latios('story.act3.soul-dew.stay.3', 'Happy'),
    ],
    come: [
        narrator('story.act3.soul-dew.come.0'),
        latias('story.act3.soul-dew.come.1', 'Determined'),
        latios('story.act3.soul-dew.come.2', 'Angry'),
    ],
    form: [chansey('story.act3.soul-dew.chansey.1', 'Happy'), partner('story.act3.soul-dew.partner.1', 'Happy')],
} as const satisfies Record<string, readonly SceneLine[]>;

/** The scene at Spinda's door: the café's own context, as A2-2a's. */
export async function playSoulDew(ctx: Act2CafeContext, opts: { latiasHome: 'stay' | 'come' | null }): Promise<void> {
    const say: (table: readonly SceneLine[]) => StoryLine[] = castLines(ctx.script, ACT3_SOUL_DEW_CAST, ctx.speciesName);
    const L = ACT3_SOUL_DEW_LINES;
    const door = ctx.cafeAt();
    try {
        if (door) await ctx.director.panTo(door, 500);
        await ctx.say(say(L.open));
        await ctx.say(say(opts.latiasHome === 'come' ? L.come : L.stay));
        if (door) await ctx.director.sparkle({ x: door.x + 18, y: door.y + 10 }, 6, 12, 700);
        await ctx.say(say(L.form));
    } finally {
        ctx.restoreCamera();
    }
}
