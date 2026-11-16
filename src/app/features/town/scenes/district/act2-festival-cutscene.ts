import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, floatLanterns, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';
import type { Act2LandingContext } from './act2-landing-cutscenes';

/**
 * A2-4b "The Lantern Festival" (doc 68 §2.6): the evening of Jirachi's day
 * 4, on Whiscash's pond at the Landing. The town floats lanterns with the
 * name of something forgotten written on each; Jirachi floats a blank one
 * and will not say why; so does the Partner, and asks the hero what it
 * should hold (`blank-lantern`). Celebi, if met, watches from the edge of
 * the pond and is gone before anyone can talk to it.
 *
 * The lanterns are the festival scene helper (`floatLanterns`, story
 * staging), floated from the pond pier. The town's own lanterns are the
 * narrator's first (`town`), then the crowd on the pier says one line each
 * about theirs (`crowd`, doc 68 §2.6: "every NPC in town has a lantern
 * line"), each in its own voice (doc 60's tics). The crowd speaks here
 * rather than in the hub chatter: the festival is one evening at the
 * Landing, and the square's station keepers are not standing on the pier
 * to say an overhead line.
 */

export const ACT2_FESTIVAL_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    manaphy: { species: 'Manaphy', dexNo: 490 },
    jirachi: { species: 'Jirachi', dexNo: 385 },
    // The crowd on the pier (doc 60 §4 and §5), one lantern line each.
    kecleon: { species: 'Kecleon', dexNo: 352 },
    tmshop: { species: 'Kecleon', dexNo: 352 },
    persian: { species: 'Persian', dexNo: 53 },
    chansey: { species: 'Chansey', dexNo: 113 },
    kangaskhan: { species: 'Kangaskhan', dexNo: 115 },
    wobbuffet: { species: 'Wobbuffet', dexNo: 202 },
    chime: { species: 'Chimecho', dexNo: 358, name: 'Chime' },
    pelipper: { species: 'Pelipper', dexNo: 279 },
    marowak: { species: 'Marowak', dexNo: 105 },
    munchlax: { species: 'Munchlax', dexNo: 446 },
    ampharos: { species: 'Ampharos', dexNo: 181 },
    pachirisu: { species: 'Pachirisu', dexNo: 417 },
    smeargle: { species: 'Smeargle', dexNo: 235 },
    sudowoodo: { species: 'Sudowoodo', dexNo: 185 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_FESTIVAL_DEX_NOS = Object.values(ACT2_FESTIVAL_CAST).map(member => member.dexNo);

/** What the Partner's blank lantern should hold (doc 13 §8, kept as written). */
export const BLANK_LANTERN_CHOICE = {
    id: 'blank-lantern',
    promptKey: 'story.act2.festival.lantern.ask',
    options: ['name', 'song', 'fit'] as const,
} as const;
export type BlankLantern = (typeof BLANK_LANTERN_CHOICE.options)[number];

const whiscash = sceneLine('whiscash');
const manaphy = sceneLine('manaphy');
const jirachi = sceneLine('jirachi');
const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

export const ACT2_FESTIVAL_LINES = {
    open: [narrator('story.act2.festival.open.1'), whiscash('story.act2.festival.whiscash.1', 'Happy')],
    town: [
        narrator('story.act2.festival.town.1'),
        narrator('story.act2.festival.town.2'),
        manaphy('story.act2.festival.manaphy.1', 'Joyous'),
    ],
    crowd: [
        narrator('story.act2.festival.crowd.open.1'),
        sceneLine('kecleon')('story.act2.festival.crowd.kecleon.1'),
        sceneLine('tmshop')('story.act2.festival.crowd.tmshop.1'),
        sceneLine('persian')('story.act2.festival.crowd.persian.1'),
        sceneLine('chansey')('story.act2.festival.crowd.chansey.1', 'Happy'),
        sceneLine('kangaskhan')('story.act2.festival.crowd.kangaskhan.1'),
        sceneLine('wobbuffet')('story.act2.festival.crowd.wobbuffet.1'),
        sceneLine('chime')('story.act2.festival.crowd.chime.1', 'Happy'),
        sceneLine('pelipper')('story.act2.festival.crowd.pelipper.1'),
        sceneLine('marowak')('story.act2.festival.crowd.marowak.1'),
        sceneLine('munchlax')('story.act2.festival.crowd.munchlax.1', 'Happy'),
        sceneLine('ampharos')('story.act2.festival.crowd.ampharos.1', 'Sad'),
        sceneLine('pachirisu')('story.act2.festival.crowd.pachirisu.1', 'Joyous'),
        sceneLine('smeargle')('story.act2.festival.crowd.smeargle.1'),
        sceneLine('sudowoodo')('story.act2.festival.crowd.sudowoodo.1'),
    ],
    jirachi: [
        jirachi('story.act2.festival.jirachi.1'),
        narrator('story.act2.festival.jirachi.2'),
        partner('story.act2.festival.partner.1', 'Sad'),
    ],
    name: [partner('story.act2.festival.lantern.name.1')],
    song: [partner('story.act2.festival.lantern.song.1', 'Happy')],
    fit: [partner('story.act2.festival.lantern.fit.1')],
    celebi: [narrator('story.act2.festival.celebi.1'), partner('story.act2.festival.celebi.2', 'Surprised')],
    close: [narrator('story.act2.festival.close.1'), jirachi('story.act2.festival.jirachi.3', 'Happy')],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_FESTIVAL_CAST, ctx.speciesName);
}

/** The scene. Resolves with the `blank-lantern` answer, null when the box closed unanswered. */
export async function playLanternFestival(
    ctx: Act2LandingContext,
    opts: { celebiMet: boolean },
): Promise<BlankLantern | null> {
    const say = linesFor(ctx);
    const L = ACT2_FESTIVAL_LINES;
    const still = ctx.reducedMotion();
    const light = lightScene(ctx.scene, 'night', { reducedMotion: still });
    const pond = ctx.stationAt('pond') ?? { x: ctx.playerSprite.x, y: ctx.playerSprite.y - 40 };
    ctx.playNightTheme?.();
    let lanterns: { destroy(): void } | null = null;
    try {
        await ctx.say(say(L.open));
        lanterns = floatLanterns(ctx.scene, { x: pond.x, y: pond.y + 10 }, { count: 9, spreadPx: 140, reducedMotion: still });
        await ctx.say(say(L.town));
        await ctx.say(say(L.crowd));
        await ctx.say(say(L.jirachi));
        const result = await ctx.say([
            ctx.script.choice(
                BLANK_LANTERN_CHOICE.id,
                BLANK_LANTERN_CHOICE.promptKey,
                [...BLANK_LANTERN_CHOICE.options],
                ctx.script.cast.partner,
            ),
        ]);
        const picked = result[BLANK_LANTERN_CHOICE.id];
        const answer = (BLANK_LANTERN_CHOICE.options as readonly string[]).includes(picked ?? '')
            ? (picked as BlankLantern)
            : null;
        if (answer) await ctx.say(say(L[answer]));
        // The Partner's lantern goes out with the others.
        const theirs = floatLanterns(ctx.scene, { x: pond.x, y: pond.y + 16 }, { count: 1, reducedMotion: still });
        const previous = lanterns;
        lanterns = { destroy: () => { previous.destroy(); theirs.destroy(); } };
        if (opts.celebiMet) await ctx.say(say(L.celebi));
        await ctx.say(say(L.close));
        return answer;
    } finally {
        lanterns?.destroy();
        light.destroy();
        ctx.restoreTheme?.();
        ctx.restoreCamera();
    }
}
