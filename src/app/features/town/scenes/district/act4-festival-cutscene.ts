import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, floatLanterns, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';
import type { Act2LandingContext } from './act2-landing-cutscenes';

/**
 * A4-4a "Lantern Festival #2" (doc 71 §7): the last night, at Whiscash's
 * pond on the Landing, where Act 2's festival was. Every lantern pays
 * something off (`bidoof-savings`, the Kecleon dinner, `latias-home`,
 * Celebi, Enamorus's ribbon), the Partner's lantern is full this time
 * (`blank-lantern`), the hero's has a little dance drawn on it, and the town
 * says the Lamp oath together for the first time since Act 1.
 *
 * Staging gaps (doc 71 §15 item 8, recorded in item 20): the lantern wall's
 * closed vocabulary is not used (the lanterns are the authored set, said by
 * the narrator), and the oath is a narrated line, not the choral box with
 * every portrait in a row. Lanterns float with the festival helper.
 *
 * The descent opens the game day after (`ACT4_WALK_CLOCK`, doc 71 §16.3).
 */

export const ACT4_FESTIVAL_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    bidoof: { species: 'Bidoof', dexNo: 399 },
    sableye: { species: 'Sableye', dexNo: 302 },
    ogerpon: { species: 'Ogerpon', dexNo: 1017 },
    celebi: { species: 'Celebi', dexNo: 251 },
    ampharos: { species: 'Ampharos', dexNo: 181 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT4_FESTIVAL_DEX_NOS = Object.values(ACT4_FESTIVAL_CAST).map(member => member.dexNo);

const whiscash = sceneLine('whiscash');
const bidoof = sceneLine('bidoof');
const sableye = sceneLine('sableye');
const ogerpon = sceneLine('ogerpon');
const celebi = sceneLine('celebi');
const ampharos = sceneLine('ampharos');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');


export const ACT4_FESTIVAL_LINES = {
    open: [narrator('story.act4.festival.open.1'), whiscash('story.act4.festival.whiscash.1', 'Happy')],
    // `bidoof-savings` (A1-2): the gang's lantern.
    bidoofRefuse: [narrator('story.act4.festival.bidoof.refuse.0'), bidoof('story.act4.festival.bidoof.refuse.1', 'Joyous')],
    bidoofTake: [narrator('story.act4.festival.bidoof.take.0'), bidoof('story.act4.festival.bidoof.take.1', 'Happy')],
    town: [
        narrator('story.act4.festival.tyranitar.1'),
        narrator('story.act4.festival.zangoose.1'),
        narrator('story.act4.festival.rascal.0'),
        sableye('story.act4.festival.rascal.1'),
        narrator('story.act4.festival.whiscash.2'),
    ],
    // The Kecleon dinner (`act2.epilogue.kecleon-dinner`, doc 71 §19 item 4).
    kecleonDinner: [narrator('story.act4.festival.kecleon.dinner')],
    kecleonApart: [narrator('story.act4.festival.kecleon.apart')],
    // `latias-home` (A2-2b).
    latiasStay: [narrator('story.act4.festival.latias.stay')],
    latiasCome: [narrator('story.act4.festival.latias.come')],
    guests: [narrator('story.act4.festival.ogerpon.0'), ogerpon('story.act4.festival.ogerpon.1', 'Joyous'), narrator('story.act4.festival.lanturn.1')],
    celebi: [
        narrator('story.act4.festival.celebi.0'),
        celebi('story.act4.festival.celebi.1', 'Happy'),
        partner('story.act4.festival.celebi.2', 'Happy'),
        celebi('story.act4.festival.celebi.3'),
    ],
    jirachi: [narrator('story.act4.festival.jirachi.0'), partner('story.act4.festival.jirachi.1', 'Sad')],
    // The Partner's lantern is full (`blank-lantern`, written as promised).
    name: [narrator('story.act4.festival.lantern.name.0'), partner('story.act4.festival.lantern.name.1', 'Happy')],
    song: [narrator('story.act4.festival.lantern.song.0'), partner('story.act4.festival.lantern.song.1', 'Happy')],
    fit: [narrator('story.act4.festival.lantern.fit.0'), partner('story.act4.festival.lantern.fit.1', 'Happy')],
    ribbon: [narrator('story.act4.festival.ribbon.0')],
    hero: [narrator('story.act4.festival.hero.0')],
    // The Lamp oath, the town together, the first time since Act 1.
    oath: [ampharos('story.act4.festival.ampharos.1', 'Happy'), narrator('story.act4.festival.oath.0'), narrator('story.act4.festival.oath.1')],
    close: [narrator('story.act4.festival.close.0'), partner('story.act4.festival.close.1'), hero('story.act4.festival.close.2')],
} as const satisfies Record<string, readonly SceneLine[]>;

/** What the festival reads from the save. Each null when the choice was never made. */
export interface Act4FestivalMemory {
    savings: 'take' | 'refuse' | null;
    kecleonDinner: boolean;
    latias: 'stay' | 'come' | null;
    celebiMet: boolean;
    lantern: 'name' | 'song' | 'fit' | null;
    ribbon: boolean;
}

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT4_FESTIVAL_CAST, ctx.speciesName);
}

/** The lines this save hears, in order (pure: the scene and the spec read the same list). */
export function act4FestivalScript(memory: Act4FestivalMemory): (readonly SceneLine[])[] {
    const L = ACT4_FESTIVAL_LINES;
    return [
        memory.savings === 'take' ? L.bidoofTake : memory.savings === 'refuse' ? L.bidoofRefuse : [],
        L.town,
        memory.kecleonDinner ? L.kecleonDinner : L.kecleonApart,
        memory.latias === 'stay' ? L.latiasStay : memory.latias === 'come' ? L.latiasCome : [],
        L.guests,
        memory.celebiMet ? L.celebi : [],
        L.jirachi,
        memory.lantern ? L[memory.lantern] : L.fit,
        memory.ribbon ? L.ribbon : [],
        L.hero,
    ].filter(block => block.length > 0);
}

/** The scene, at the pond, at night. */
export async function playAct4Festival(ctx: Act2LandingContext, memory: Act4FestivalMemory): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_FESTIVAL_LINES;
    const still = ctx.reducedMotion();
    const light = lightScene(ctx.scene, 'night', { reducedMotion: still });
    const pond = ctx.stationAt('pond') ?? { x: ctx.playerSprite.x, y: ctx.playerSprite.y - 40 };
    ctx.playNightTheme?.();
    let lanterns: { destroy(): void } | null = null;
    try {
        await ctx.say(say(L.open));
        lanterns = floatLanterns(ctx.scene, { x: pond.x, y: pond.y + 10 }, { count: 14, spreadPx: 160, reducedMotion: still });
        for (const block of act4FestivalScript(memory)) await ctx.say(say(block));
        await ctx.say(say(L.oath));
        await ctx.say(say(L.close));
    } finally {
        lanterns?.destroy();
        light.destroy();
        ctx.restoreTheme?.();
        ctx.restoreCamera();
    }
}
