import type {
    StoryLine,
    StoryTextResult,
} from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryScript, StorySpeakerInfo } from './story-script';

/**
 * The reward scene (owner brief 2026-10-13): whoever a job was for steps up
 * and thanks the team in their own voice, then hands the rewards over one at
 * a time — each one taken with confirm and answered with a ding — and the
 * last one lands with a jingle and a sparkle.
 *
 * This file is the SEQUENCE, with every Phaser and Angular dependency behind
 * `RewardSceneContext`, so the order of beats is unit-tested without a game.
 * `RewardSceneService` is the one entry point that builds the context; a
 * caller never plays this directly.
 *
 * The scene is presentation. What it shows was (or is, through `grant`)
 * paid by the caller's own authoritative path — the board's `settleClaim`
 * still writes the money, the RP and the item grants, exactly once.
 */

/** One keyed line a thanker says (`StoryScript.as`, doc 14 §3). */
export interface RewardSceneLine {
    key: string;
    /** Portrait emotion; a thank-you defaults to 'Happy'. */
    emotion?: string;
    params?: Record<string, string>;
}

/** A Pokémon who steps up to say thank you. */
export interface RewardSceneThanker {
    /** Species name as the registries spell it ('Whismur'). */
    species: string;
    lines: RewardSceneLine[];
}

/** One reward the handout offers, in the order it is offered. */
export type RewardSceneReward =
    | { kind: 'item'; itemId: string; count?: number }
    | { kind: 'money'; amount: number }
    | { kind: 'rp'; amount: number };

export interface RewardSceneSpec {
    /** One or more, staged side by side and heard in this order. */
    thankers: RewardSceneThanker[];
    /**
     * Lines read once the thankers have arrived, before they speak — a story
     * quest's outro (doc 05 §3), which tells what the job came to. Already
     * prose: those outros predate the keyed pipeline and are shown exactly
     * as the board showed them.
     */
    narration?: (string | StoryLine)[];
    /** Offered one at a time; zero rewards is a thank-you with no handout. */
    rewards: RewardSceneReward[];
    /**
     * The authoritative grant, for a caller that has not made it already.
     * Called exactly once, after the thanks and before the first reward is
     * offered, so nothing is shown as handed over that was not paid.
     * Resolving `false` means it was refused (already paid elsewhere) and
     * the handout is skipped. The board does NOT pass one — its claim pays
     * before the scene, behind its own double-press guard.
     */
    grant?: () => Promise<boolean | void>;
    /**
     * A Skip for a run of scenes (the square's arrival, doc 82 §8): offered
     * in every box of this scene. Pressed, it ends this scene's lines where
     * they are (no more handout, no flourish) and the caller plays no more
     * scenes of its batch. `grant` is still made: a skip skips the show,
     * never the payment.
     */
    skip?: RewardSceneSkip;
}

/** The Skip a batch of reward scenes shares (`RewardSceneSpec.skip`). */
export interface RewardSceneSkip {
    /** True once the player pressed Skip in any scene of the batch. */
    skipped(): boolean;
    skip(): void;
}

/** A batch's Skip: one per run of scenes, shared by each scene's spec. */
export function rewardSceneSkip(): RewardSceneSkip {
    let skipped = false;
    return {
        skipped: () => skipped,
        skip: () => {
            skipped = true;
        },
    };
}

/** What `playRewardScene` reports back (specs read it; callers may). */
export interface RewardSceneOutcome {
    /** False only when `grant` refused. */
    granted: boolean;
    /** The rewards the player took, in the order they took them. */
    accepted: RewardSceneReward[];
}

/** The stage, when there is a map to stage on (null → dialogue only). */
export interface RewardSceneStaging {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** The receiving player, whom the thankers face and the sparkles leave. */
    playerSprite: StagePoint & { displayHeight?: number };
}

/** Everything the sequence needs from outside. */
export interface RewardSceneContext {
    script: StoryScript;
    /** Show lines and resolve when the last is advanced (StorySayService). */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Keep the story box open across `work` (StorySayService.hold). */
    hold<T>(work: () => Promise<T>): Promise<T>;
    /** Portrait + display name for a species (i18n species name). */
    speaker(species: string): StorySpeakerInfo;
    /** Item display name (the registry's, like every other item param). */
    itemName(itemId: string): string;
    staging: RewardSceneStaging | null;
    /** The player's reduced-motion setting (`UiSettingsService`). */
    reducedMotion: boolean;
    /** A reward was taken; `last` is the final one (jingle, not ding). */
    chime(last: boolean): void;
}

/** Stage layout, in world px around the receiving player. */
const STAGING = {
    /** How far in front of (below) the player the thankers stand. */
    standOff: 40,
    /** Gap between two thankers standing side by side. */
    spacing: 34,
    /** How far behind their mark they walk in from (and back out to). */
    approach: 56,
    walkPxPerSec: 80,
    fadeMs: 280,
    /**
     * A dungeon's stage pins the thankers here. An outdoor map's sorts them by
     * their feet with everything else standing there (`StageFooting`).
     */
    depth: 40,
} as const;

/** What the scene asks of its cast (`CutsceneStage.ensureLoaded`). */
export function rewardSceneAnimations(spec: Pick<RewardSceneSpec, 'thankers'>): CutsceneAnimationDecl {
    return [...new Set(spec.thankers.map(thanker => thanker.species))].map(species => ({
        species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * Where `count` thankers stand: one row in front of the player, centred on
 * them. Marks are relative to the player's LIVE position, so the scene plays
 * wherever the player happens to be (the board, a district, a road).
 */
export function thankerMarks(player: StagePoint, count: number): StagePoint[] {
    const left = player.x - ((count - 1) * STAGING.spacing) / 2;
    return Array.from({ length: count }, (_, i) => ({
        x: left + i * STAGING.spacing,
        y: player.y + STAGING.standOff,
    }));
}

/**
 * The line that offers one reward. Narration, not a speaker's line: the
 * giver is named in it, so a screen reader hears who is handing it over.
 */
export function handoutLine(
    script: StoryScript,
    reward: RewardSceneReward,
    giver: string | null,
    itemName: (itemId: string) => string,
): StoryLine {
    const withGiver = giver !== null;
    const params: Record<string, string> = withGiver ? { giver } : {};
    switch (reward.kind) {
        case 'item': {
            const count = reward.count ?? 1;
            const item = itemName(reward.itemId);
            if (count > 1) {
                return {
                    text: script.t(
                        withGiver ? 'story.reward.handout.items' : 'story.reward.handout_anon.items',
                        { ...params, item, count: String(count) },
                    ),
                };
            }
            return {
                text: script.t(
                    withGiver ? 'story.reward.handout.item' : 'story.reward.handout_anon.item',
                    { ...params, item },
                ),
            };
        }
        case 'money':
            return {
                text: script.t(
                    withGiver ? 'story.reward.handout.money' : 'story.reward.handout_anon.money',
                    { ...params, amount: String(reward.amount) },
                ),
            };
        case 'rp':
            return {
                text: script.t(
                    withGiver ? 'story.reward.handout.rp' : 'story.reward.handout_anon.rp',
                    { ...params, amount: String(reward.amount) },
                ),
            };
    }
}

/**
 * Play one reward scene, start to finish:
 *
 * 1. the thankers walk up and face the player (no walk under reduced motion),
 * 2. the narration, if any,
 * 3. each thanker says their lines, in order, in their own voice,
 * 4. `grant`, once, if the caller passed one,
 * 5. the handout — one reward per confirm, a ding (and a few sparkles) per
 *    reward taken, inside ONE held story box so it does not blink between,
 * 6. the flourish after the last: the jingle, a flash and a bigger sparkle
 *    (the jingle alone under reduced motion),
 * 7. the thankers walk off.
 *
 * Staging failures degrade to dialogue: a species whose sprite will not load
 * still speaks, it just is not seen.
 */
export async function playRewardScene(
    ctx: RewardSceneContext,
    spec: RewardSceneSpec,
): Promise<RewardSceneOutcome> {
    const { staging, reducedMotion } = ctx;
    const speakers = spec.thankers.map(thanker => ctx.speaker(thanker.species));
    const actors = staging ? await stageThankers(staging, spec.thankers, reducedMotion) : [];

    // A happy note over everyone who made it on, together — one beat, not N
    if (staging && !reducedMotion && actors.length > 0) {
        await Promise.all(actors.map(actor => staging.director.emote(actor.sprite, '♪', 420)));
    }

    // One batch, so the box swaps speaker rather than closing between them
    const thanks = spec.thankers.flatMap((thanker, i) => {
        const speak = ctx.script.as(speakers[i]);
        return thanker.lines.map(line => speak(line.key, line.emotion ?? 'Happy', line.params));
    });
    const opening = [...(spec.narration ?? []), ...thanks];
    if (opening.length > 0 && !spec.skip?.skipped()) await ctx.say(opening);

    const outcome: RewardSceneOutcome = { granted: true, accepted: [] };
    if (spec.grant && (await spec.grant()) === false) {
        outcome.granted = false;
        await leave(staging, actors, reducedMotion);
        return outcome;
    }

    outcome.accepted = await playHandout(ctx, spec.rewards, speakers[0]?.name ?? null, spec.skip);
    await leave(staging, actors, reducedMotion);
    return outcome;
}

/**
 * Steps 5 and 6 on their own: the handout and its flourish, for a scene that
 * stages its own thank-you around them (the tutorial rescue's reunion,
 * `tutorial-thanks-cutscene.ts`). Every reward scene hands over through
 * this, so a ding, a held box and a jingle mean the same thing everywhere.
 * Resolves with the rewards taken, in order. A `skip` pressed mid-handout
 * ends it there: the reward on screen is not counted as taken, and there
 * is no flourish.
 */
export async function playHandout(
    ctx: RewardSceneContext,
    rewards: readonly RewardSceneReward[],
    giver: string | null,
    skip?: Pick<RewardSceneSkip, 'skipped'>,
): Promise<RewardSceneReward[]> {
    const { staging, reducedMotion } = ctx;
    const accepted: RewardSceneReward[] = [];
    await ctx.hold(async () => {
        for (const [i, reward] of rewards.entries()) {
            if (skip?.skipped()) return;
            await ctx.say([handoutLine(ctx.script, reward, giver, ctx.itemName)]);
            if (skip?.skipped()) return;
            const last = i === rewards.length - 1;
            accepted.push(reward);
            ctx.chime(last);
            // Not awaited: the next reward is offered while these fade
            if (staging && !reducedMotion && !last) {
                void staging.director.sparkle(staging.playerSprite);
            }
        }
    });

    if (staging && !reducedMotion && accepted.length > 0 && !skip?.skipped()) {
        await Promise.all([
            staging.director.flashWhite(1, 160),
            staging.director.sparkle(staging.playerSprite, 12, 30, 720),
        ]);
    }
    return accepted;
}

/**
 * Spawn the thankers behind their marks and walk them up (in parallel), or
 * stand them straight on their marks under reduced motion. A slot whose
 * sprite failed to load is dropped — it still speaks.
 */
async function stageThankers(
    staging: RewardSceneStaging,
    thankers: RewardSceneThanker[],
    reducedMotion: boolean,
): Promise<StageActor[]> {
    const player = staging.playerSprite;
    const marks = thankerMarks(player, thankers.length);
    const spawned = await Promise.all(
        thankers.map((thanker, i) =>
            staging.stage.spawn(
                thanker.species,
                reducedMotion ? marks[i] : { x: marks[i].x, y: marks[i].y + STAGING.approach },
                { facing: 'up', depth: STAGING.depth, walkSpeed: STAGING.walkPxPerSec },
            ),
        ),
    );
    const actors = spawned.filter((actor): actor is StageActor => actor !== null);
    if (!reducedMotion) {
        await Promise.all(
            spawned.map(async (actor, i) => {
                if (!actor) return;
                actor.setAlpha(0);
                await Promise.all([actor.fadeTo(1, STAGING.fadeMs), actor.walkTo(marks[i])]);
            }),
        );
    }
    for (const actor of actors) actor.faceToward(player);
    return actors;
}

/** Walk the thankers back the way they came, fading; or just strike them. */
async function leave(
    staging: RewardSceneStaging | null,
    actors: StageActor[],
    reducedMotion: boolean,
): Promise<void> {
    if (!staging || actors.length === 0) return;
    if (!reducedMotion) {
        await Promise.all(
            actors.map(actor => {
                const from = actor.position;
                return Promise.all([
                    actor.walkTo({ x: from.x, y: from.y + STAGING.approach }),
                    actor.fadeTo(0, (STAGING.approach / STAGING.walkPxPerSec) * 1000),
                ]);
            }),
        );
    }
    for (const actor of actors) staging.stage.remove(actor);
}
