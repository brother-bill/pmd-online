import { SCENE_PACK_LIMITS } from '@singularity/pmd-contracts';
import type {
    ScenePack,
    ScenePackAct,
    ScenePackBlock,
    ScenePackCondition,
    ScenePackDirection,
    ScenePackScene,
} from '@singularity/pmd-contracts';

/**
 * The pure stepper (doc 90 §2, PS-5): a scene pack in, one step at a time
 * out, with the sitting's memory (premises, flags, choices, scenes seen)
 * held here and nowhere else. No Phaser, no Angular, no save: the player
 * (`scene-pack-player.ts`) asks for the next step, shows it, and hands back
 * the answer to a choice. Everything here is discarded when the sitting
 * ends, so a pack has nothing to write to (doc 90 §1.5).
 *
 * What the stepper decides, so every player of a pack agrees:
 *
 * - **Order.** A sitting starts at `pack.start`. A scene's blocks play in
 *   order; a branch plays `then` or `otherwise`; a choice's replies play
 *   after it is answered. When a scene's blocks run out the next scene
 *   plays: the next one in its act, then the first of the next act. After
 *   the last scene of the last act the sitting is over. A `goto` jumps (and
 *   drops whatever was left of the scene it was in); an `end` stops.
 * - **The cap.** Every block taken counts, nested ones and `goto`s
 *   included. The block that would be one past
 *   `SCENE_PACK_LIMITS.playedBlocks` is not played: the sitting ends with
 *   `cap`, so a `goto` loop always ends.
 * - **Memory.** `{ set }` raises a flag and is never shown. A choice's
 *   answer is remembered under its id (asked again, the newer answer wins).
 *   A scene is seen from the moment it starts. Premises are fixed before
 *   the first block (`resolvePremises`).
 * - **Skips.** A choice whose `skipWhen` holds is not asked and records
 *   nothing; play goes on after it.
 */

/** Why a sitting ended. */
export type PackEndReason =
    /** An `end` block. */
    | 'end'
    /** The last scene of the last act ran out of blocks. */
    | 'finished'
    /** `SCENE_PACK_LIMITS.playedBlocks` blocks were played (a `goto` loop, most likely). */
    | 'cap'
    /** A `goto` or `start` named a scene the pack does not have (the validator refuses such a pack before it plays). */
    | 'broken';

/** What the player shows next. */
export type PackStep =
    /** A scene starts: put its stage up. */
    | { readonly kind: 'scene'; readonly act: ScenePackAct; readonly scene: ScenePackScene }
    | { readonly kind: 'line'; readonly block: Extract<ScenePackBlock, { kind: 'line' }> }
    /** A stage direction, never a `{ set }` (the stepper keeps those). */
    | { readonly kind: 'direction'; readonly block: Exclude<ScenePackDirection, { do: 'set' }> }
    /** A choice to ask: the player answers it with `PackRuntime.answer` before the next step. */
    | { readonly kind: 'choice'; readonly block: Extract<ScenePackBlock, { kind: 'choice' }> }
    | { readonly kind: 'end'; readonly reason: PackEndReason };

/** The sitting's memory, read-only: what a condition reads. */
export interface PackMemory {
    readonly premises: ReadonlyMap<string, string>;
    readonly flags: ReadonlySet<string>;
    readonly choices: ReadonlyMap<string, string>;
    readonly seen: ReadonlySet<string>;
}

/** Whether `condition` holds in `memory` (doc 90 §1.5). Pure. */
export function packConditionHolds(condition: ScenePackCondition, memory: PackMemory): boolean {
    if ('all' in condition) return condition.all.every(inner => packConditionHolds(inner, memory));
    if ('not' in condition) return !packConditionHolds(condition.not, memory);
    if ('flag' in condition) return memory.flags.has(condition.flag);
    if ('seen' in condition) return memory.seen.has(condition.seen);
    if ('premise' in condition) return memory.premises.get(condition.premise) === condition.is;
    return memory.choices.get(condition.choice) === condition.is;
}

/** Each premise's default answer, by premise id. */
export function premiseDefaults(pack: Pick<ScenePack, 'premises'>): Map<string, string> {
    return new Map(pack.premises.map(premise => [premise.id, premise.default]));
}

/**
 * The premises a sitting plays with: each premise's picked answer when it
 * is one of that premise's options, else its default. A pick for a premise
 * the pack does not ask is dropped.
 */
export function resolvePremises(pack: Pick<ScenePack, 'premises'>, picked: Readonly<Record<string, string>> = {}): Map<string, string> {
    const answers = premiseDefaults(pack);
    for (const premise of pack.premises) {
        const pick = Object.hasOwn(picked, premise.id) ? picked[premise.id] : undefined;
        if (pick !== undefined && premise.options.some(option => option.id === pick)) answers.set(premise.id, pick);
    }
    return answers;
}

export interface PackRuntimeOptions {
    /** Premise answers by id; the defaults fill the rest (`resolvePremises`). */
    readonly premises?: Readonly<Record<string, string>>;
    /** Blocks a sitting may play. Defaults to `SCENE_PACK_LIMITS.playedBlocks`; a spec lowers it. */
    readonly cap?: number;
}

interface Frame {
    readonly blocks: readonly ScenePackBlock[];
    index: number;
}

/** One sitting of one pack. */
export class PackRuntime {
    private readonly premises: Map<string, string>;
    private readonly flags = new Set<string>();
    private readonly choices = new Map<string, string>();
    private readonly seen = new Set<string>();
    private readonly cap: number;
    /** Scenes in play order, with their act. */
    private readonly order: readonly { readonly act: ScenePackAct; readonly scene: ScenePackScene }[];
    private frames: Frame[] = [];
    /** Where in `order` the scene playing now is; -1 before the first step. */
    private position = -1;
    private played = 0;
    private pending: Extract<ScenePackBlock, { kind: 'choice' }> | null = null;
    private ended: PackEndReason | null = null;

    constructor(private readonly pack: ScenePack, opts: PackRuntimeOptions = {}) {
        this.premises = resolvePremises(pack, opts.premises);
        this.cap = opts.cap ?? SCENE_PACK_LIMITS.playedBlocks;
        this.order = pack.acts.flatMap(act => act.scenes.map(scene => ({ act, scene })));
    }

    /** What the sitting remembers now. A live view: it changes as play goes on. */
    get memory(): PackMemory {
        return { premises: this.premises, flags: this.flags, choices: this.choices, seen: this.seen };
    }

    /** Blocks played so far, nested ones and `goto`s included. */
    get blocksPlayed(): number {
        return this.played;
    }

    /** Why the sitting ended, or null while it goes on. */
    get endReason(): PackEndReason | null {
        return this.ended;
    }

    /** The choice waiting for `answer`, or null. */
    get waitingChoice(): Extract<ScenePackBlock, { kind: 'choice' }> | null {
        return this.pending;
    }

    /**
     * The next step. After a `choice` step, `answer` it first; asking for
     * the next step with a choice unanswered throws. After an `end` step
     * every call answers the same `end`.
     */
    next(): PackStep {
        if (this.ended) return { kind: 'end', reason: this.ended };
        if (this.pending) throw new Error(`PackRuntime: choice "${this.pending.id}" is waiting for an answer`);
        if (this.position < 0) return this.enter(this.pack.start.act, this.pack.start.scene);
        for (;;) {
            const frame = this.frames.at(-1);
            if (!frame) {
                // The scene ran out: the next one in order, or the sitting is over.
                const following = this.order[this.position + 1];
                if (!following) return this.finish('finished');
                return this.enterAt(this.position + 1);
            }
            if (frame.index >= frame.blocks.length) {
                this.frames.pop();
                continue;
            }
            if (this.played >= this.cap) return this.finish('cap');
            const block = frame.blocks[frame.index++]!;
            this.played += 1;
            switch (block.kind) {
                case 'line':
                    return { kind: 'line', block };
                case 'direction':
                    if (block.do === 'set') {
                        this.flags.add(block.flag);
                        continue;
                    }
                    return { kind: 'direction', block };
                case 'branch': {
                    const taken = packConditionHolds(block.when, this.memory) ? block.then : (block.otherwise ?? []);
                    if (taken.length > 0) this.frames.push({ blocks: taken, index: 0 });
                    continue;
                }
                case 'choice':
                    if (block.skipWhen && packConditionHolds(block.skipWhen, this.memory)) continue;
                    this.pending = block;
                    return { kind: 'choice', block };
                case 'goto':
                    return this.enter(block.act, block.scene);
                case 'end':
                    return this.finish('end');
            }
        }
    }

    /**
     * Answer the waiting choice. An option the choice does not offer reads
     * as its first (as a story box closed unanswered does). The answer is
     * remembered and its replies play next. Returns the option recorded.
     */
    answer(optionId: string): string {
        const choice = this.pending;
        if (!choice) throw new Error('PackRuntime: no choice is waiting for an answer');
        this.pending = null;
        const option = choice.options.find(candidate => candidate.id === optionId) ?? choice.options[0]!;
        this.choices.set(choice.id, option.id);
        if (option.replies.length > 0) this.frames.push({ blocks: option.replies, index: 0 });
        return option.id;
    }

    private enter(actId: string, sceneId: string): PackStep {
        const at = this.order.findIndex(entry => entry.act.id === actId && entry.scene.id === sceneId);
        if (at < 0) return this.finish('broken');
        return this.enterAt(at);
    }

    private enterAt(at: number): PackStep {
        const { act, scene } = this.order[at]!;
        this.position = at;
        this.frames = scene.blocks.length > 0 ? [{ blocks: scene.blocks, index: 0 }] : [];
        this.seen.add(scene.id);
        return { kind: 'scene', act, scene };
    }

    private finish(reason: PackEndReason): PackStep {
        this.ended = reason;
        this.frames = [];
        this.pending = null;
        return { kind: 'end', reason };
    }
}
