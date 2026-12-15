// stage-audit: features/town/scenes/region/hideout-set-cutscenes.spec.ts
import type Phaser from 'phaser';
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../../shared/types/grid';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { hideSilhouette, showSilhouette } from '../../../../shared/lib/cutscene-stage/silhouette';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, STORY_LIGHT_DEPTH, type SceneLine } from '../../../story/scenes/story-staging';
import {
    ACT3_SQUARE_CAST,
    ACT3_SQUARE_LINES,
    BUYER_SHADOW,
    NIB_NICKNAME_CHOICE,
    nibAnimations,
    nibNameKey,
    stashAnimations,
    type NibNickname,
} from '../hub-world/act3-square-cutscenes';
import { cueLines } from '../hub-world/line-cues';
import { STASH_LABEL_KEYS, stashLabelCues, stashLabelRows } from '../../lib/stash-labels/stash-labels';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { RascalReport } from './region-story-handoff';
import { framing, markFrom, regionStoryKit, walkMs, type MarkOffset, type RegionStoryContext, type RegionStoryKit, type RegionStoryTold } from './region-story-staging';

/**
 * A3-3b "The stash" and A3-4a "Nib", told on Team Rascal's hideout set
 * (R85, doc 70 §14 item 7; `HideoutSetScene`, `public/maps/set-hideout.json`).
 * The square hands them over (`region-story-handoff.ts`), the set plays them
 * on arrival, records what they ask and their beat, and sends the player
 * back to the square. The lines are the square's (`ACT3_SQUARE_LINES.stash`
 * and `.nib`), so the story browser's Script tab still reads them there;
 * `playStash` and `playNib` are what the square tells over the `hideout`
 * painting while the set's own painting will not load.
 *
 * Both are by day, with no grade. The set's points (`set-hideout.json`'s
 * Stations layer) are where the scenes stand people: the door the pair come
 * in by, the three shelf labels and the Partner's cushion, and Nib's perch on
 * the top shelf. Where the painting version stood in for the camera with the
 * labels' panel, the set has a camera: it goes to each label as it is read,
 * and the panel (`ctx.stash`) is up beside it.
 *
 * Under reduced motion nobody walks and nothing pans: bodies are placed on
 * their marks and the camera cuts. A body whose sprite will not load is left
 * out; its lines still play. Nib (the ghost), Magnemite and the buyer's
 * shadow float (`footing: 'air'`); everyone else stands on the floor.
 */

/** The set's points the scenes stand their cast on. */
export type HideoutAnchor = 'spawn' | 'door' | 'label-latias' | 'label-canal' | 'label-whiscash' | 'cushion' | 'nib-perch';

/**
 * Where each of the four labels the narrator reads is on the set, in
 * `STASH_LABEL_KEYS` order: Latias's jar, Whiscash's shell, the music box,
 * and the Partner's cushion.
 */
export const STASH_LABEL_ANCHORS = ['label-latias', 'label-whiscash', 'label-canal', 'cushion'] as const satisfies readonly HideoutAnchor[];

/**
 * A3-3b's marks, as offsets from the set's points, held to its floor by
 * `hideout-set-cutscenes.spec.ts` (Nib and Magnemite float, so theirs are not):
 *
 * - `open`: the pair just inside the door; Sableye and Zangoose in front of
 *   the middle shelf, Nib floating by its own handwriting.
 * - `labels`: Sableye at Latias's jar, Zangoose at Whiscash's shell, while
 *   the camera reads along the shelves.
 * - `bell`: Sableye beside the Partner's cushion, where the bell is; Nib
 *   drifts over it; Zangoose back to the middle.
 * - `give`: Sableye at the Partner's side, handing it back.
 * - `why`: the gang together by the middle shelf, the pair a step closer.
 * - `magnemite`: in the doorway (`rascal-report` = report).
 */
export const STASH_SET_MARKS = {
    open: {
        hero: { from: 'door', by: { dx: -12, dy: 0 } },
        partner: { from: 'door', by: { dx: 12, dy: 0 } },
        sableye: { from: 'label-canal', by: { dx: 36, dy: 14 } },
        zangoose: { from: 'label-canal', by: { dx: 64, dy: 16 } },
        nib: { from: 'label-canal', by: { dx: 0, dy: -22 } },
    },
    labels: {
        sableye: { from: 'label-latias', by: { dx: 14, dy: 12 } },
        zangoose: { from: 'label-whiscash', by: { dx: 0, dy: 12 } },
    },
    bell: {
        sableye: { from: 'cushion', by: { dx: 0, dy: 0 } },
        nib: { from: 'cushion', by: { dx: 20, dy: -30 } },
        zangoose: { from: 'label-canal', by: { dx: 84, dy: 16 } },
    },
    give: {
        sableye: { from: 'door', by: { dx: 38, dy: -2 } },
    },
    why: {
        zangoose: { from: 'label-canal', by: { dx: 46, dy: 16 } },
        sableye: { from: 'label-canal', by: { dx: 72, dy: 16 } },
        nib: { from: 'label-canal', by: { dx: 58, dy: -10 } },
        partner: { from: 'spawn', by: { dx: -24, dy: 10 } },
        hero: { from: 'spawn', by: { dx: 2, dy: 10 } },
    },
    magnemite: { from: 'door', by: { dx: 0, dy: 14 } },
} as const satisfies Record<string, Record<string, SetMark> | SetMark>;

/**
 * A3-4a's marks, as A3-3b's: Nib on its perch on the top shelf, Sableye and
 * Zangoose below it looking up, the pair in from the door, and on `sit` the
 * Partner on the floor under the shelf. The buyer's shadow is between the
 * far shelves on the right, in the gray.
 */
export const NIB_SET_MARKS = {
    nameless: { from: 'nib-perch', by: { dx: 0, dy: 0 } },
    sableye: { from: 'nib-perch', by: { dx: -8, dy: 166 } },
    zangoose: { from: 'nib-perch', by: { dx: 22, dy: 168 } },
    partner: { from: 'spawn', by: { dx: -24, dy: 6 } },
    hero: { from: 'spawn', by: { dx: 2, dy: 6 } },
    sit: { from: 'label-canal', by: { dx: -8, dy: 0 } },
    shadow: { from: 'label-whiscash', by: { dx: 78, dy: -28 } },
} as const satisfies Record<string, SetMark>;

/** A mark: an offset from one of the set's points. */
export interface SetMark {
    from: HideoutAnchor;
    by: MarkOffset;
}

/** A mark on the set, or null when the set has no such point. */
export function setMark(anchor: (name: HideoutAnchor) => StagePoint | null, mark: SetMark): StagePoint | null {
    const at = anchor(mark.from);
    return at ? markFrom(at, mark.by) : null;
}

/** The graypatch A3-4a opens on: a gray over the set that comes up, holds and goes (the painting's `flare`). */
export const HIDEOUT_GRAYPATCH = { color: 0x9a9a9a, peak: 0.35, inMs: 600, holdMs: 1200, outMs: 900 } as const;

/** What A3-3b loads before its first beat: everyone walks (the square's own declaration). */
export function stashSetAnimations(script: StoryScript): CutsceneAnimationDecl {
    return stashAnimations(script);
}

/** What A3-4a loads: the Partner walks to the shelf; the rest stand, turn and float (the square's own declaration). */
export function nibSetAnimations(script: StoryScript): CutsceneAnimationDecl {
    return nibAnimations(script);
}

/** The lines of a block, with the scene's cast; a script made `with` params says them (`{{nib}}`). */
function linesOf(ctx: RegionStoryContext, script: StoryScript = ctx.script): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(script, ACT3_SQUARE_CAST, ctx.speciesName);
}

/** Put the camera on the view that takes in every point there is; nothing when there is none. */
async function lookOver(kit: RegionStoryKit, points: readonly (StagePoint | null | undefined)[], ms: number): Promise<void> {
    const there = points.filter((at): at is StagePoint => !!at);
    if (there.length > 0) await kit.look(framing(there), ms);
}

/** Turn a body to face a point, when both are there. */
function turnTo(actor: StageActor | null, at: StagePoint | null | undefined): void {
    if (actor && at) actor.faceToward(at);
}

/** Walk a body to a mark and face a way once there; nothing for a body or a mark that is not there. */
async function moveTo(kit: RegionStoryKit, actor: StageActor | null, to: StagePoint | null, facing: Direction8): Promise<void> {
    if (!actor || !to) return;
    await kit.move(actor, to);
    actor.face(facing);
}

/**
 * A3-3b on the hideout set. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way (the cast and the labels' panel),
 * and the walker stands where the hero stood.
 */
export async function playStashOnSet(ctx: RegionStoryContext, opts: { rascalReport: RascalReport | null }): Promise<boolean> {
    const say = linesOf(ctx);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT3_SQUARE_LINES.stash;
    const M = STASH_SET_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: HideoutAnchor) => ctx.anchor(name);
    const mark = (at: SetMark) => setMark(anchor, at);
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(stashSetAnimations(ctx.script)));
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const at = {
            hero: mark(M.open.hero),
            partner: mark(M.open.partner),
            sableye: mark(M.open.sableye),
            zangoose: mark(M.open.zangoose),
            nib: mark(M.open.nib),
        };
        const [heroActor, partner, sableye, zangoose, nib] = await Promise.all([
            at.hero ? kit.stand(heroMember.species, at.hero, { facing: 'up', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            at.partner ? kit.stand(partnerMember.species, at.partner, { facing: 'up', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            at.sableye ? kit.stand(ACT3_SQUARE_CAST.sableye.species, at.sableye, { facing: 'right', footing: 'ground' }) : null,
            at.zangoose ? kit.stand(ACT3_SQUARE_CAST.zangoose.species, at.zangoose, { facing: 'right', footing: 'ground' }) : null,
            at.nib ? kit.stand(ACT3_SQUARE_CAST.nib.species, at.nib, { facing: 'down', footing: 'air' }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        // In by the door behind the old mill: the whole room in view.
        await lookOver(kit, Object.values(at), 600);
        await tell(L.open);

        // The gang shows the labels; the camera reads along the shelves with
        // the narrator, the panel up beside it (doc 70 §14 item 7).
        await Promise.all([
            moveTo(kit, sableye, mark(M.labels.sableye), 'up'),
            moveTo(kit, zangoose, mark(M.labels.zangoose), 'up'),
        ]);
        ctx.stash?.show(stashLabelRows(partnerMember));
        const readAt: Record<number, () => void> = {};
        for (const [i, line] of L.labels.entries()) {
            const label = STASH_LABEL_ANCHORS[(STASH_LABEL_KEYS as readonly string[]).indexOf(line.key)];
            const point = label ? anchor(label) : null;
            if (point) readAt[i] = () => void kit.look(point, 500);
        }
        await ctx.say(cueLines(cueLines(say(L.labels), stashLabelCues(ctx.stash, L.labels)), readAt));
        ctx.stash?.hide();

        // Over to the cushion and the bell on it; Nib drifts above it; Zangoose back to the middle.
        const bellAt = mark(M.bell.sableye);
        const walk = sableye && bellAt ? walkMs(sableye.position, bellAt) : 900;
        await Promise.all([
            bellAt ? lookOver(kit, [bellAt, at.partner, at.hero], walk) : Promise.resolve(),
            moveTo(kit, sableye, bellAt, 'right'),
            moveTo(kit, nib, mark(M.bell.nib), 'down'),
            moveTo(kit, zangoose, mark(M.bell.zangoose), 'right'),
        ]);
        if (bellAt) {
            heroActor?.faceToward(bellAt);
            partner?.faceToward(bellAt);
        }
        await tell(L.bell.slice(0, 2));
        // "(holding the bell a moment too long; it is very shiny)", then over to the Partner.
        await tell(L.bell.slice(2, 3));
        await moveTo(kit, sableye, mark(M.give.sableye), 'left');
        partner?.faceToward(sableye?.position ?? partner.position);
        if (partner) void bounded(ctx.director.emote(partner.sprite, '!', 600));
        await tell(L.bell.slice(3));

        // "You stole it": the pair steps closer; the gang stands together.
        const why = {
            zangoose: mark(M.why.zangoose),
            sableye: mark(M.why.sableye),
            nib: mark(M.why.nib),
            partner: mark(M.why.partner),
            hero: mark(M.why.hero),
        };
        await Promise.all([
            lookOver(kit, Object.values(why), 700),
            moveTo(kit, zangoose, why.zangoose, 'right'),
            moveTo(kit, sableye, why.sableye, 'right'),
            moveTo(kit, nib, why.nib, 'right'),
            moveTo(kit, partner, why.partner, 'left'),
            moveTo(kit, heroActor, why.hero, 'left'),
        ]);
        await tell(L.why);
        await tell(L.slips);

        // `rascal-report` = report: Magnemite in the doorway, and everyone turns to it.
        if (opts.rascalReport === 'report') {
            const door = mark(M.magnemite);
            const magnemite = door ? await kit.stand(ACT3_SQUARE_CAST.magnemite.species, door, { facing: 'up', footing: 'air' }) : null;
            for (const actor of [heroActor, partner, sableye, zangoose]) turnTo(actor, door);
            await tell(L.report.slice(0, 1));
            turnTo(sableye, magnemite?.position);
            await tell(L.report.slice(1));
            for (const actor of [heroActor, partner]) turnTo(actor, sableye?.position);
        }
        await tell(L.decided);

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        ctx.stash?.hide();
        kit.strike();
        if (standAt) ctx.standPlayer(standAt, 'up');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * The gray A3-4a opens on, over the whole view and under the story box
 * (`STORY_LIGHT_DEPTH`): up, held, and gone, timed on the director's clock.
 * Under reduced motion it steps up and down with no fade. Returns the part,
 * for the scene's `finally`.
 */
function graypatch(ctx: RegionStoryContext, still: boolean): { wash: Promise<void>; part: Phaser.GameObjects.Rectangle } {
    const camera = ctx.scene.cameras.main;
    const G = HIDEOUT_GRAYPATCH;
    const part = ctx.scene.add
        .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, G.color)
        .setScrollFactor(0)
        .setDepth(STORY_LIGHT_DEPTH)
        .setAlpha(0);
    const to = async (alpha: number, ms: number): Promise<void> => {
        if (still) {
            part.setAlpha(alpha);
            return;
        }
        ctx.scene.tweens.add({ targets: part, alpha, duration: ms, ease: 'Sine.easeInOut' });
        await bounded(ctx.director.wait(ms));
    };
    const wash = (async () => {
        await to(G.peak, G.inMs);
        await bounded(ctx.director.wait(G.holdMs));
        await to(0, G.outMs);
    })();
    return { wash, part };
}

/**
 * A3-4a on the hideout set: the morning after Chime, in the graypatch's gray,
 * with Nib on the top shelf and the gang and the pair below it. One comedy
 * beat, then none (doc 13 §12 rule 7): Sableye's shout pops a 💢, the
 * buyer's shadow shows between the far shelves and is gone, Nib looks along
 * the shelves at its own labels (the panel, for that line), the Partner
 * walks over and sits under it, and Nib tries the name on with a ♪.
 *
 * Resolves with the nickname as the choice to record (`nib-nickname`;
 * `keepsake` when the box closed without one, the warm one), the camera
 * faded to black for the way home; throws whatever a beat threw, and then
 * nothing is recorded. Strikes its set in `finally` either way.
 */
export async function playNibOnSet(ctx: RegionStoryContext): Promise<RegionStoryTold> {
    const say = linesOf(ctx);
    const L = ACT3_SQUARE_LINES.nib;
    const M = NIB_SET_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: HideoutAnchor) => ctx.anchor(name);
    const mark = (at: SetMark) => setMark(anchor, at);
    const emote = (actor: StageActor | null, glyph: string) => {
        if (actor) void bounded(ctx.director.emote(actor.sprite, glyph, 700));
    };
    let hero: StageActor | null = null;
    let gray: Phaser.GameObjects.Rectangle | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(nibSetAnimations(ctx.script)));
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const at = {
            nameless: mark(M.nameless),
            sableye: mark(M.sableye),
            zangoose: mark(M.zangoose),
            partner: mark(M.partner),
            hero: mark(M.hero),
        };
        const [nameless, sableye, zangoose, partner, heroActor] = await Promise.all([
            at.nameless ? kit.stand(ACT3_SQUARE_CAST.nameless.species, at.nameless, { facing: 'down', footing: 'air' }) : null,
            at.sableye ? kit.stand(ACT3_SQUARE_CAST.sableye.species, at.sableye, { facing: 'up-left', footing: 'ground' }) : null,
            at.zangoose ? kit.stand(ACT3_SQUARE_CAST.zangoose.species, at.zangoose, { facing: 'up-left', footing: 'ground' }) : null,
            at.partner ? kit.stand(partnerMember.species, at.partner, { facing: 'left', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            at.hero ? kit.stand(heroMember.species, at.hero, { facing: 'left', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        await lookOver(kit, Object.values(at), 600);
        await ctx.say(say(L.open));

        // The gray comes up over the shelves, and between the far ones on the
        // right a peach-shaped shadow, a giggle, and gone.
        const patch = graypatch(ctx, kit.still);
        gray = patch.part;
        void patch.wash;
        const shadowAt = mark(M.shadow);
        const shadow = shadowAt ? await kit.stand(BUYER_SHADOW.species, shadowAt, { facing: 'left', footing: 'air' }) : null;
        if (shadow) void showSilhouette(ctx.scene.tweens, shadow.sprite, { still: kit.still, groundShadow: shadow.shadow });
        await ctx.say(
            cueLines(say(L.shadow), {
                1: () => {
                    if (shadow) void hideSilhouette(ctx.scene.tweens, shadow.sprite, { still: kit.still });
                    emote(heroActor, '!');
                },
            }),
        );
        if (!kit.still) await bounded(ctx.director.wait(BALANCE.storySilhouette.fadeOutMs));
        // Gone for good: off the stage now, and out of the cast the strike takes down.
        const castAt = shadow ? kit.cast.indexOf(shadow) : -1;
        if (shadow && castAt >= 0) {
            kit.cast.splice(castAt, 1);
            ctx.stage.remove(shadow);
        }

        await ctx.say(
            cueLines(say(L.shelf), {
                0: () => emote(sableye, '💢'),
                1: () => emote(nameless, '…'),
                2: () => emote(sableye, '!'),
                // The Partner reaches for the name, and it is not there.
                3: () => emote(partner, '!'),
                4: () => emote(heroActor, '…'),
                5: () => {
                    zangoose?.face('left');
                    emote(zangoose, '…');
                },
                // "looking along the shelves, at every label in its own handwriting": the labels' panel, for that line.
                7: () => {
                    nameless?.face('right');
                    ctx.stash?.show(stashLabelRows(partnerMember));
                },
                8: () => {
                    ctx.stash?.hide();
                    nameless?.face('down');
                    emote(nameless, '…');
                },
            }),
        );
        // What happened, from the ones it happened to; ▯▯▯ looks down at them for its last word.
        await ctx.say(
            cueLines(say(L.taken), {
                0: () => {
                    zangoose?.face('right');
                    emote(zangoose, '…');
                },
                1: () => sableye?.face('right'),
                2: () => emote(heroActor, '…'),
                3: () => nameless?.face('down'),
            }),
        );

        // "sits down on the floor next to the shelf, and says nothing".
        zangoose?.face('up-left');
        await Promise.all([ctx.say(say(L.sit)), moveTo(kit, partner, mark(M.sit), 'up')]);
        sableye?.face('up');
        const member = ACT3_SQUARE_CAST.sableye;
        const result = await ctx.say([
            ctx.script.choice(
                NIB_NICKNAME_CHOICE.id,
                NIB_NICKNAME_CHOICE.prompt,
                [...NIB_NICKNAME_CHOICE.options],
                { species: member.species, dexNo: member.dexNo, name: ctx.speciesName(member.species) },
                'Happy',
            ),
        ]);
        const picked = result[NIB_NICKNAME_CHOICE.id];
        const nickname: NibNickname = picked === 'tag' || picked === 'hey-you' ? picked : 'keepsake';
        if (nickname === 'hey-you') await ctx.say(cueLines(say(L.heyYou), { 0: () => emote(sableye, '♪') }));
        // ▯▯▯ tries it on: `{{nib}}` is the nickname from here.
        const named = linesOf(ctx, ctx.script.with({ nib: ctx.script.t(nibNameKey(nickname)) }));
        await ctx.say(cueLines(named(L.tried), { 0: () => emote(nameless, '♪') }));
        await ctx.say(say(L.after));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return { choice: { id: NIB_NICKNAME_CHOICE.id, value: nickname } };
    } finally {
        const standAt = hero?.position;
        ctx.stash?.hide();
        if (gray) {
            ctx.scene.tweens.killTweensOf(gray);
            gray.destroy();
        }
        kit.strike();
        if (standAt) ctx.standPlayer(standAt, 'up');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
