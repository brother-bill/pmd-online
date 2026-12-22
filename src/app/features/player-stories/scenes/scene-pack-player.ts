import type { ScenePack, ScenePackAct, ScenePackBlock, ScenePackDirection, ScenePackImageSlot, ScenePackScene } from '@singularity/pmd-contracts';
import type { StoryLine, StorySceneSkip, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PackRuntime, resolvePremises, type PackEndReason } from '../lib/pack-runtime';
import type { PackSpeech } from '../lib/pack-speech';

/**
 * The scene-pack player (doc 90 §2, PS-5): a pack's sitting from its
 * premises to its end, through the pure stepper (`pack-runtime.ts`), the
 * story box and a stage. It sits beside `KeeperStage` rather than on it:
 * the boss floor's executor keeps its own risks, and this one shares only
 * the primitives under both (`floor-staging.ts`'s `StagingHost` executor
 * and `shared/lib/cutscene-stage/`), through the stage it is handed.
 *
 * **It never writes the real save, by construction.** It holds no save,
 * story-state, progress or reward service, only what it is handed here: a
 * story box session, a stage that draws, and the words (`PackSpeech`, built
 * from one display read of the reader's cast and names). A choice's answer
 * goes into the sitting's memory and nowhere else.
 * `pack-player.no-save-writes.spec.ts` plays every converted scene through
 * it over a save that throws on any write.
 *
 * Lines that follow one another share one box batch, as a Keeper scene's
 * do (`sayBeats`), so the box never blinks between two sentences; a
 * direction, a choice or a new scene closes the batch first.
 */

/** A scene's stage as the player knows it: whatever draws it implements this. */
export interface PackStage {
    /**
     * Put a scene's stage up: the first scene's, or the next one's in place
     * of the last. Resolves once it is up, with the picture slot whose
     * picture this device does not hold, when the stage is such a picture
     * (doc 90 §6: the scene plays on around its words).
     */
    setScene(act: ScenePackAct, scene: ScenePackScene): Promise<{ readonly missingPicture: ScenePackImageSlot | null }>;
    /**
     * Play one stage direction. Never `set` (the stepper keeps it) and never
     * `prompt` (the player asks it in the box).
     */
    direct(block: Exclude<ScenePackDirection, { do: 'set' | 'prompt' }>): Promise<void>;
    /** A line is about to be said: who is talking, for the stage to turn its listeners (`TalkStaging`). Optional. */
    speaking?(line: StoryLine): void;
    /** Take everything down. Called once, in a `finally`, however the sitting ended. */
    strike(): Promise<void>;
}

export interface PackPlayerDeps {
    /** The story box: a session of its own, which the caller retires. */
    say(lines: StoryLine[]): Promise<StoryTextResult>;
    readonly stage: PackStage;
    readonly speech: PackSpeech;
    /** False once the sitting should stop (the scene under it shut down, the player left). Absent: always on. */
    isActive?(): boolean;
}

/** Where a sitting has got to: a scene starting or a choice being asked, after `step` blocks taken. */
export interface PackPartyPoint {
    /** The scene playing (the one starting, for a scene). */
    readonly scene: string;
    /** `PackRuntime.blocksPlayed` there: it only grows, the same on every client that played the same answers. */
    readonly step: number;
}

/**
 * A sitting played with the party (doc 90 §9, PS-12): what the party session
 * hooks into. Absent, the sitting is one player's alone.
 *
 * The host's hooks announce: `begin` the premises it settled, `reach` each
 * point as it gets there. A guest's hooks hold: `reach` waits until the
 * host's stream has got there, and resolves false when the guest stops
 * watching. Every client asks a party choice as a vote; a `local` choice
 * is each client's own, as it is played alone.
 */
export interface PackPartyHooks {
    /** The premises are settled and the first scene is next. */
    begin?(premises: ReadonlyMap<string, string>): void;
    /**
     * A scene is about to start or a choice to be asked, the box before it
     * closed. Resolves true to play on, false to stop the sitting here.
     */
    reach(point: PackPartyPoint): Promise<boolean>;
    /**
     * A party choice's vote: `line` is the box's line for it, which the hook
     * hands back with the vote's progress on it; `verdict` is the option
     * the party chose, an id of `block`'s options.
     */
    vote(
        block: Extract<ScenePackBlock, { kind: 'choice' }>,
        visit: number,
        line: StoryLine,
    ): { readonly line: StoryLine; readonly verdict: Promise<string> };
    /**
     * A guest's Stop watching, shown on every line of the box while the
     * guest reads (doc 90 §9.1). Pressing it closes the box; `left` says so
     * from then on. Absent (the host): the box offers nothing.
     */
    readonly leave?: StorySceneSkip;
    /** True once the guest stopped watching: the sitting ends at once, mid-batch included. */
    left?(): boolean;
}

export interface PackPlayOptions {
    /**
     * Premise answers by id (a party host's, or the editor's preview), or
     * `'ask'`: each premise is asked in the box before the first scene, and
     * one closed unanswered keeps its default. Absent: every default.
     */
    readonly premises?: Readonly<Record<string, string>> | 'ask';
    /** The play cap (`SCENE_PACK_LIMITS.playedBlocks` by default); a spec lowers it. */
    readonly cap?: number;
    /** Play it with the party (doc 90 §9): absent, alone. */
    readonly party?: PackPartyHooks;
}

/** How a sitting ended, and what it remembered (for a spec, or a party's report). */
export interface PackPlayResult {
    /** The stepper's reason, or `left` when the sitting was stopped from outside. */
    readonly reason: PackEndReason | 'left';
    readonly blocksPlayed: number;
    readonly premises: ReadonlyMap<string, string>;
    readonly choices: ReadonlyMap<string, string>;
}

export class ScenePackPlayer {
    constructor(private readonly deps: PackPlayerDeps) {}

    async play(pack: ScenePack, opts: PackPlayOptions = {}): Promise<PackPlayResult> {
        const { stage, speech } = this.deps;
        const party = opts.party;
        const active = () => this.deps.isActive?.() !== false && !party?.left?.();
        const premises = opts.premises === 'ask' ? await this.askPremises(pack, active) : resolvePremises(pack, opts.premises);
        const runtime = new PackRuntime(pack, { premises: Object.fromEntries(premises), cap: opts.cap });
        /** Times each choice has been asked, for a party vote's id: a looped choice is a new vote. */
        const visits = new Map<string, number>();
        let sceneId = pack.start.scene;
        const reach = async (scene: string): Promise<boolean> => !party || (await party.reach({ scene, step: runtime.blocksPlayed }));
        if (party && active()) party.begin?.(premises);
        let batch: StoryLine[] = [];
        const flush = async () => {
            if (batch.length === 0) return;
            const lines = batch;
            batch = [];
            await this.deps.say(lines);
        };
        let reason: PackEndReason | 'left' = 'left';
        try {
            while (active()) {
                const step = runtime.next();
                if (step.kind === 'end') {
                    await flush();
                    reason = step.reason;
                    break;
                }
                if (step.kind === 'line') {
                    const line = speech.line(step.block);
                    stage.speaking?.(line);
                    batch.push(line);
                    continue;
                }
                await flush();
                if (!active()) break;
                if (step.kind === 'scene') {
                    sceneId = step.scene.id;
                    if (!(await reach(sceneId)) || !active()) break;
                    const { missingPicture } = await stage.setScene(step.act, step.scene);
                    if (missingPicture && active()) await this.deps.say(speech.pictureMissing(missingPicture.alt));
                } else if (step.kind === 'choice') {
                    if (!(await reach(sceneId)) || !active()) break;
                    const line = speech.choice(step.block);
                    stage.speaking?.(line);
                    if (party && !step.block.local) {
                        const visit = (visits.get(step.block.id) ?? 0) + 1;
                        visits.set(step.block.id, visit);
                        const vote = party.vote(step.block, visit, line);
                        // The box first: a guest who stops watching there leaves before the verdict.
                        await this.deps.say([vote.line]);
                        if (!active()) break;
                        const option = await vote.verdict;
                        if (!active()) break;
                        runtime.answer(option);
                    } else {
                        const picked = await this.deps.say([line]);
                        if (!active()) break;
                        runtime.answer(picked[step.block.id] ?? '');
                    }
                } else if (step.block.do === 'prompt') {
                    await this.deps.say([speech.prompt(step.block)]);
                } else {
                    await stage.direct(step.block);
                }
            }
        } finally {
            await stage.strike();
        }
        const memory = runtime.memory;
        return { reason, blocksPlayed: runtime.blocksPlayed, premises: new Map(memory.premises), choices: new Map(memory.choices) };
    }

    /** Ask each premise in the box, in order; one closed unanswered (or the sitting stopped) keeps its default. */
    private async askPremises(pack: ScenePack, active: () => boolean): Promise<Map<string, string>> {
        const picked: Record<string, string> = {};
        for (const premise of pack.premises) {
            if (!active()) break;
            const result = await this.deps.say([this.deps.speech.premise(premise)]);
            const answer = result[premise.id];
            if (answer !== undefined) picked[premise.id] = answer;
        }
        return resolvePremises(pack, picked);
    }
}
