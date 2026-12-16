import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { castLines, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { cueLines } from '../hub-world/line-cues';

/**
 * A2-2a, "A legendary customer" (doc 68 §2.4), at Spinda's Café in the
 * Guild Grounds (the café's keeper is Spinda in the game; the doc's
 * "Marowak" predates doc 45, decided by the builder, doc 68 §8). Latias is
 * sitting at the café's counter beside Spinda, in plain sight, with the
 * party in front of it (owner R3), and Spinda cannot get
 * over having a legendary for a customer. She asks the team about her
 * brother, who flew up the Northern Range when its top went gray and has not
 * come back, and asks them to meet her at Pitfall Valley.
 *
 * She is SEEN, by the owner's call (2026-11-06): players know Latias by her
 * sprite, and the old invisible-voice staging only confused them. With no
 * sprite (a failed load, no café on the map) the lines play as dialogue alone.
 */

export const CAFE_VISITOR_BEAT = 'act2.cafe-visitor';
export const CAFE_STATION = 'restaurant';

export const ACT2_CAFE_CAST = {
    spinda: { species: 'Spinda', dexNo: 327 },
    latias: { species: 'Latias', dexNo: 380 },
} as const satisfies Record<string, SceneCastMember>;

/**
 * Where the scene stands its cast, from Spinda's post (the café's counter),
 * world px (owner R3, 2026-11-27: Latias sat out at the lawn table, the
 * camera panned there from the south entrance with the party off screen,
 * and her portrait covered her). Latias at the counter, just west of
 * Spinda; the hero and the Partner in front of it, the hero nearer her.
 * One tight group, so the box and its face cover none of it, and every mark
 * is the grounds' ground (`district-cutscene-ground.spec.ts`).
 */
export const CAFE_MARKS = {
    latias: { x: -40, y: 6 },
    hero: { x: -16, y: 38 },
    partner: { x: 8, y: 50 },
} as const satisfies Record<string, StagePoint>;

/** A mark of `CAFE_MARKS` from Spinda's post. */
export function cafeMark(post: StagePoint, who: keyof typeof CAFE_MARKS): StagePoint {
    const at = CAFE_MARKS[who];
    return { x: post.x + at.x, y: post.y + at.y };
}

export const ACT2_CAFE_DEX_NOS = Object.values(ACT2_CAFE_CAST).map(member => member.dexNo);

const spinda = sceneLine('spinda');
const latias = sceneLine('latias');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_CAFE_LINES = {
    open: [
        narrator('story.act2.cafe.open.1'),
        spinda('story.act2.cafe.spinda.1', 'Joyous'),
        spinda('story.act2.cafe.spinda.2'),
        latias('story.act2.cafe.latias.1', 'Happy'),
        // Owner playtest 2026-11-29: the hero's little dance, first seen (doc 71 §23).
        // It comes back at the Kecleon dinner and the grief talk, and Calyrex says what it is.
        narrator('story.act2.cafe.dance.0'),
        partner('story.act2.cafe.dance.1', 'Surprised'),
        hero('story.act2.cafe.dance.2'),
    ],
    ask: [
        latias('story.act2.cafe.latias.2'),
        partner('story.act2.cafe.partner.1'),
        latias('story.act2.cafe.latias.3', 'Worried'),
        latias('story.act2.cafe.latias.4', 'Sad'),
        hero('story.act2.cafe.hero.1'),
        latias('story.act2.cafe.latias.5', 'Determined'),
        latias('story.act2.cafe.latias.6'),
    ],
    after: [spinda('story.act2.cafe.spinda.3', 'Happy'), partner('story.act2.cafe.partner.2', 'Determined')],
} as const satisfies Record<string, readonly SceneLine[]>;

/** The café's own staging, shared with A3-3c (`act3-soul-dew-cutscene.ts`). */
export interface Act2CafeContext {
    scene: Phaser.Scene;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Spinda's post, the café's door. */
    cafeAt(): StagePoint | null;
    restoreCamera(): void;
}

/** What A2-2a and A3-3c add: a stage to stand their cast and the party on. */
export interface CafeVisitorContext extends Act2CafeContext {
    stage: CutsceneStage;
    /** The walker hides while the party is staged as actors (the scene's runner shows it again). */
    setPlayerVisible?(visible: boolean): void;
    /** The player's Reduce motion (the scene's own reading); absent, the device's (`prefersReducedMotion`). */
    reducedMotion?(): boolean;
}

/** Where in `ACT2_CAFE_LINES.open` the hero's feet do the little dance ("your feet do a small two-step wiggle"). */
export const CAFE_DANCE_LINE = ACT2_CAFE_LINES.open.findIndex(line => line.key === 'story.act2.cafe.dance.0');

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`): Latias
 * sits, turns and flies off over the trees, and the hero and the Partner
 * stand and turn to whoever speaks. Idle, with Walk for the flight and as
 * `setIdle`'s fallback; the hero also does the little dance
 * (`LITTLE_DANCE_ANIMATIONS`).
 */
export function cafeVisitorAnimations(script: StoryScript): CutsceneAnimationDecl {
    const bySpecies = new Map<string, Set<string>>();
    const need = (species: string, names: readonly string[]) => {
        const set = bySpecies.get(species) ?? new Set<string>();
        for (const name of names) set.add(name);
        bySpecies.set(species, set);
    };
    need(ACT2_CAFE_CAST.latias.species, CUTSCENE_WALK_ANIMATIONS);
    need(script.cast.partner.species, CUTSCENE_WALK_ANIMATIONS);
    need(script.cast.hero.species, [...CUTSCENE_WALK_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS]);
    return [...bySpecies].map(([species, animations]) => ({ species, animations: [...animations] }));
}

export async function playCafeVisitor(ctx: CafeVisitorContext): Promise<void> {
    const say = castLines(ctx.script, ACT2_CAFE_CAST, ctx.speciesName);
    const L = ACT2_CAFE_LINES;
    const post = ctx.cafeAt();
    const { stage, script } = ctx;
    try {
        // Depth 40 = the town NPC layer, above the map's "Above Player" tiles.
        const [guest, hero, partner] = post
            ? await Promise.all([
                bounded(stage.spawn(ACT2_CAFE_CAST.latias.species, cafeMark(post, 'latias'), { facing: 'right', depth: 40 })),
                bounded(stage.spawn(script.cast.hero.species, cafeMark(post, 'hero'), {
                    facing: 'up',
                    variant: spriteVariantFor(script.cast.hero),
                })),
                bounded(stage.spawn(script.cast.partner.species, cafeMark(post, 'partner'), {
                    facing: 'up',
                    variant: spriteVariantFor(script.cast.partner),
                })),
            ])
            : [null, null, null];
        // The party stands at the counter as actors; the walker waits where it arrived.
        if (hero) ctx.setPlayerVisible?.(false);
        if (post) await ctx.director.panTo(cafeView(post), 500);
        // The honey cake, and the hero's feet: the little dance, first seen (doc 71 §23).
        const reducedMotion = ctx.reducedMotion?.();
        await ctx.say(
            cueLines(say(L.open), {
                [CAFE_DANCE_LINE]: () => {
                    if (hero) void ctx.director.dance(hero, { facing: 'up', ...(reducedMotion !== undefined ? { reducedMotion } : {}) });
                },
            }),
        );
        if (guest) await bounded(ctx.director.emote(guest.sprite, '♪'));
        await ctx.say(say(L.ask));
        if (guest) {
            // Up and away over the café's roof.
            await bounded(Promise.all([
                guest.walkTo({ x: guest.sprite.x, y: guest.sprite.y - 72 }, 140),
                guest.fadeTo(0, 500),
            ]));
            stage.remove(guest);
        }
        await ctx.say(say(L.after));
        for (const actor of [hero, partner]) if (actor) stage.remove(actor);
    } finally {
        ctx.setPlayerVisible?.(true);
        ctx.restoreCamera();
    }
}

/** The middle of the group: Spinda, Latias and the party. */
export function cafeView(post: StagePoint): StagePoint {
    const marks = [post, ...Object.keys(CAFE_MARKS).map(who => cafeMark(post, who as keyof typeof CAFE_MARKS))];
    const xs = marks.map(at => at.x);
    const ys = marks.map(at => at.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
