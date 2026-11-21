// stage-audit: features/town/scenes/hub-world/tutorial-party-plea-cutscene.spec.ts
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import {
    stageDirection,
    type CutsceneAnimationDecl,
    type CutsceneStage,
    type StageActor,
    type StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../../shared/types/grid';
import { tutorialCast } from '../../../story/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../story/config/tutorial-lines';
import type { StoryScript } from '../../../story/lib/story-script';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * The plea, with a party in town (audit row 21 of the cutscene staging audit
 * 2026-11-20). The lost child's plea is the beach's (`BeachIntroScene`), and
 * the tutorial is solo, so a player who walks into the square with company
 * while the tutorial is still owed is told so once, by the parent.
 *
 * Played inside `HubWorldScene.runStoryScene`, so the walker is held. The
 * parent (`tutorialCast().parent`, Smeargle) walks in from the gate road to
 * the walker, the two turn to each other, a "…" pops over the parent, it says
 * its line, and it walks back out the way it came and is struck. The camera
 * stays on the walker, so the parent walks into frame.
 *
 * Under reduced motion nobody walks: the parent is set down beside the walker
 * and struck after its line. A parent whose sprite does not load leaves the
 * line to play alone. The parent is struck however the scene ends.
 *
 * Once per square visit: `HubWorldScene.tutorialPartyDeferred` is the guard,
 * and it is set before this plays.
 */

/**
 * Where the parent comes in, and how close it comes. `enter` is from the
 * square's gate (`waypoint('gate')`): the mark Team Alakazam walk in from
 * (`playTeamAlakazamAgain`). `standOffPx` is how far short of the walker the
 * parent stops, along its way in. Map px.
 */
export const TUTORIAL_PARTY_PLEA_MARKS = {
    enter: { dx: 0, dy: 24 },
    standOffPx: 24,
} as const;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm. */
export const TUTORIAL_PARTY_PLEA_DEX_NOS: readonly number[] = [tutorialCast().parent.dexNo];

/** What the scene loads before it stages (`runStoryScene`'s declaration): the parent's idle and walk. */
export function tutorialPartyPleaAnimations(): CutsceneAnimationDecl {
    return [{ species: tutorialCast().parent.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/** What the scene needs from the square. */
export interface TutorialPartyPleaContext {
    stage: Pick<CutsceneStage, 'spawn' | 'place' | 'remove'>;
    director: {
        emote(target: { x: number; y: number; displayHeight?: number }, glyph: string, holdMs?: number): Promise<void>;
    };
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** A named point on the live map (`HubWorldScene.storyWaypoint`). */
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
    /** The walker, where the parent comes to. */
    playerSprite: StagePoint;
    /** Turn the walker (`HubWorldPlayer.face`). */
    facePlayer(direction: Direction8): void;
    reducedMotion(): boolean;
}

/** `standOffPx` short of `to`, on the line from `from`; `from` itself when it is already that close. */
function standOff(from: StagePoint, to: StagePoint, px: number): StagePoint {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    if (distance <= px) return { x: from.x, y: from.y };
    const t = (distance - px) / distance;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/** A walk, never awaited past its own length plus the beat deadline (`bounded`). */
function walk(actor: StageActor, to: StagePoint): Promise<void | undefined> {
    const from = actor.position;
    const ms = (Math.hypot(to.x - from.x, to.y - from.y) / actor.walkSpeed) * 1000;
    return bounded(actor.walkTo(to), BALANCE.cutsceneBeatDeadlineMs + ms);
}

/** The parent tells a party player the tutorial is solo. */
export async function playTutorialPartyPlea(ctx: TutorialPartyPleaContext): Promise<void> {
    const { stage, director, script } = ctx;
    const parent = tutorialCast().parent;
    const speaker = script.as({ ...parent, name: ctx.speciesName(parent.species) });
    const still = ctx.reducedMotion();
    const walker = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    const { enter, standOffPx } = TUTORIAL_PARTY_PLEA_MARKS;
    let actor: StageActor | null = null;
    try {
        actor = await stage.spawn(parent.species, ctx.waypoint('gate', enter.dx, enter.dy), { facing: 'down', depth: 40 });
        if (actor) {
            const way = actor.position;
            const mark = standOff(way, walker, standOffPx);
            if (still) stage.place(actor, mark);
            else await walk(actor, mark);
            actor.faceToward(walker);
            ctx.facePlayer(stageDirection(actor.position.x - walker.x, actor.position.y - walker.y));
            await bounded(director.emote(actor.sprite, '…', 900));
            await ctx.say([speaker(TUTORIAL_LINES.partyDeferral.parent)]);
            // Back out the way it came, then gone.
            if (!still) await walk(actor, way);
        } else {
            await ctx.say([speaker(TUTORIAL_LINES.partyDeferral.parent)]);
        }
    } finally {
        if (actor) stage.remove(actor);
    }
}
