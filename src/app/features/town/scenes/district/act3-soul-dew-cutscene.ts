// stage-audit: features/town/scenes/district/district-cutscene-ground.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, sceneLine, sceneThought, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { CAFE_MARKS, type CafeVisitorContext } from './act2-cafe-cutscene';

/**
 * A3-3c "The Soul Dew" (doc 70 §6, trimmable): the team carries the Soul Dew
 * home to the café, the morning after the stash. It reads `latias-home`
 * (doc 68 §2.9): `stay`, and Latias is at her table with the second cup
 * poured and Latios in the chair this time; `come`, and the siblings arrive
 * together, arguing about who carries it. Chansey files Form 9-L.
 *
 * Both siblings are SEEN (owner R4, 2026-11-28: "need to see them both, the
 * dialogues are not enough"): Latias at Spinda's counter where A2-2a sat
 * her, Latios by the lawn table beside it, the party in front of the
 * counter as in A2-2a, and Chansey walks up with her form. On `stay` (and
 * on a save from before the choice) the siblings are already seated when
 * the camera arrives; on `come` they glide in together from the path
 * north-west of the café, fading into view as their kind does, and turn on
 * each other mid-argument. Talk staging
 * (`talk-staging.ts`) turns each speaker to the one they answer and keeps
 * them clear of the box. With no sprite (a failed load, no café on the
 * map) the lines play as dialogue alone.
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

/**
 * Where the scene stands its cast, from Spinda's post (the café's counter),
 * world px. Latias at her A2-2a seat by the counter, and Latios by the lawn
 * table south-west of her: the counter's ground is too narrow for two of
 * their size side by side, and a sprite's width apart (48px) they read as
 * two (owner R4). The hero and the Partner on A2-2a's marks in front of the
 * counter; Chansey between Latios and the hero. Every mark is the grounds'
 * ground (`district-cutscene-ground.spec.ts`).
 */
export const SOUL_DEW_MARKS = {
    latias: CAFE_MARKS.latias,
    latios: { x: -88, y: 28 },
    hero: CAFE_MARKS.hero,
    partner: CAFE_MARKS.partner,
    chansey: { x: -52, y: 44 },
} as const satisfies Record<string, StagePoint>;

/**
 * Where each arrival starts, from Spinda's post: on `come`, the siblings on
 * the path north-west of the café; Chansey on the path south-west of the
 * party, so she walks up without crossing anyone. Each fades in as it walks
 * from there to its mark.
 */
export const SOUL_DEW_ENTRANCES = {
    latias: { x: -80, y: -44 },
    latios: { x: -104, y: -44 },
    chansey: { x: -76, y: 96 },
} as const satisfies Record<string, StagePoint>;

/** A mark or an entrance from Spinda's post. */
export function soulDewPoint(post: StagePoint, at: StagePoint): StagePoint {
    return { x: post.x + at.x, y: post.y + at.y };
}

/** The middle of the group: Spinda, the siblings, the party and Chansey. */
export function soulDewView(post: StagePoint): StagePoint {
    const marks = [post, ...Object.values(SOUL_DEW_MARKS).map(at => soulDewPoint(post, at))];
    const xs = marks.map(at => at.x);
    const ys = marks.map(at => at.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** How fast the siblings glide in and Chansey walks up, world px/s. */
const SIBLING_GLIDE_PX_PER_SEC = 96;
const CHANSEY_WALK_PX_PER_SEC = 72;
/** How long an arrival takes to fade into view. */
const ARRIVAL_FADE_MS = 600;

const latias = sceneLine('latias');
const latios = sceneLine('latios');
const chansey = sceneLine('chansey');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const heroThinks = sceneThought('hero');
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
    /**
     * Owner playtest 2026-11-29 (point 71: "What was the importance of the
     * soul dew"): what it is to the two of them (his keepsake, left with her
     * when he flew north), why the buyer wanted it (what is held has a hold;
     * A3-3b's "everyone who'd miss it forgets they would"), what Team Rascal
     * saved by stealing it first, and the Partner's bell from the same shelves.
     */
    why: [
        latias('story.act3.soul-dew.why.1', 'Teary-Eyed'),
        partner('story.act3.soul-dew.why.2', 'Worried'),
        latios('story.act3.soul-dew.why.3'),
        hero('story.act3.soul-dew.why.4'),
        latias('story.act3.soul-dew.why.5', 'Teary-Eyed'),
        latios('story.act3.soul-dew.why.6', 'Sad'),
        heroThinks('story.act3.soul-dew.why.7'),
        partner('story.act3.soul-dew.why.8', 'Sad'),
    ],
    form: [
        chansey('story.act3.soul-dew.chansey.1', 'Happy'),
        partner('story.act3.soul-dew.partner.1', 'Happy'),
        // The investigators' guess, said out loud (owner 2026-11-29), which A3-3d confirms.
        partner('story.act3.soul-dew.partner.2', 'Determined'),
    ],
} as const satisfies Record<string, readonly SceneLine[]>;

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`): the
 * siblings, Chansey, the hero and the Partner stand, walk and turn to
 * whoever speaks. Idle, with Walk for the arrivals and as `setIdle`'s
 * fallback.
 */
export function soulDewAnimations(script: StoryScript): CutsceneAnimationDecl {
    const species = new Set([
        ...Object.values(ACT3_SOUL_DEW_CAST).map(member => member.species),
        script.cast.hero.species,
        script.cast.partner.species,
    ]);
    return [...species].map(name => ({ species: name, animations: CUTSCENE_WALK_ANIMATIONS }));
}

/** The scene at Spinda's counter: the café's own context, as A2-2a's. */
export async function playSoulDew(ctx: CafeVisitorContext, opts: { latiasHome: 'stay' | 'come' | null }): Promise<void> {
    const say: (table: readonly SceneLine[]) => StoryLine[] = castLines(ctx.script, ACT3_SOUL_DEW_CAST, ctx.speciesName);
    const L = ACT3_SOUL_DEW_LINES;
    const { stage, script } = ctx;
    const come = opts.latiasHome === 'come';
    const post = ctx.cafeAt();
    const mark = (who: keyof typeof SOUL_DEW_MARKS): StagePoint | null => (post ? soulDewPoint(post, SOUL_DEW_MARKS[who]) : null);
    const entrance = (who: keyof typeof SOUL_DEW_ENTRANCES): StagePoint | null =>
        post ? soulDewPoint(post, SOUL_DEW_ENTRANCES[who]) : null;
    const cast: StageActor[] = [];
    /** `hidden`: out of sight from its first frame, until it arrives (`arrive`). */
    const spawn = async (species: string, at: StagePoint | null, spawnOpts: Parameters<typeof stage.spawn>[2], hidden = false) => {
        if (!at) return null;
        const actor = (await bounded(stage.spawn(species, at, spawnOpts))) ?? null;
        if (!actor) return null;
        // Before any frame draws it: a sibling loaded first never waits in view for the rest.
        if (hidden) actor.setAlpha(0);
        cast.push(actor);
        return actor;
    };
    /** Fade in while walking from where it was spawned to its mark. */
    const arrive = (actor: StageActor | null, to: StagePoint | null, speed: number) =>
        actor && to ? bounded(Promise.all([actor.walkTo(to, speed), actor.fadeTo(1, ARRIVAL_FADE_MS)])) : Promise.resolve();
    try {
        const [latiasActor, latiosActor, heroActor] = await Promise.all([
            // On `come` the siblings are not here yet: out of sight until they glide in.
            spawn(ACT3_SOUL_DEW_CAST.latias.species, come ? entrance('latias') : mark('latias'), { facing: come ? 'down' : 'right' }, come),
            spawn(ACT3_SOUL_DEW_CAST.latios.species, come ? entrance('latios') : mark('latios'), { facing: come ? 'down' : 'right' }, come),
            spawn(script.cast.hero.species, mark('hero'), { facing: 'up', variant: spriteVariantFor(script.cast.hero) }),
            spawn(script.cast.partner.species, mark('partner'), { facing: 'up', variant: spriteVariantFor(script.cast.partner) }),
        ]);
        // The party stands at the counter as actors; the walker waits where it arrived.
        if (heroActor) ctx.setPlayerVisible?.(false);
        if (post) await ctx.director.panTo(soulDewView(post), 500);
        await ctx.say(say(L.open));

        if (come) {
            // They arrive together, still arguing: gliding down while the narration says so.
            const [arrival, ...argument] = L.come;
            const landing = Promise.all([
                arrive(latiasActor, mark('latias'), SIBLING_GLIDE_PX_PER_SEC),
                arrive(latiosActor, mark('latios'), SIBLING_GLIDE_PX_PER_SEC),
            ]);
            await ctx.say(say([arrival]));
            await landing;
            if (latiasActor && latiosActor) {
                latiasActor.faceToward(latiosActor.position);
                latiosActor.faceToward(latiasActor.position);
                await bounded(Promise.all([
                    ctx.director.emote(latiasActor.sprite, '💢'),
                    ctx.director.emote(latiosActor.sprite, '💢'),
                ]));
            }
            await ctx.say(say(argument));
        } else {
            const [seated, ...reunion] = L.stay;
            await ctx.say(say([seated]));
            // She sees what the team is carrying.
            if (latiasActor) await bounded(ctx.director.emote(latiasActor.sprite, '!'));
            await ctx.say(say(reunion));
        }

        // The Soul Dew back on the table.
        if (post) await ctx.director.sparkle({ x: post.x + 18, y: post.y + 10 }, 6, 12, 700);
        // What it is to them, and what nearly happened to it: Latias turns to the party, Latios to her.
        if (latiasActor && heroActor) latiasActor.faceToward(heroActor.position);
        if (latiosActor && latiasActor) latiosActor.faceToward(latiasActor.position);
        await ctx.say(say(L.why));
        // Chansey, with Form 9-L.
        const nurse = await spawn(ACT3_SOUL_DEW_CAST.chansey.species, entrance('chansey'), { facing: 'right' }, true);
        if (nurse) {
            await arrive(nurse, mark('chansey'), CHANSEY_WALK_PX_PER_SEC);
            if (latiasActor) nurse.faceToward(latiasActor.position);
        }
        await ctx.say(say(L.form));
    } finally {
        for (const actor of cast) stage.remove(actor);
        ctx.setPlayerVisible?.(true);
        ctx.restoreCamera();
    }
}
