import {
    EndSeededAttemptRequestSchema,
    SEEDED_LOG_ACTION_OPS,
    SEEDED_LOG_DIRECTIONS,
    SEEDED_LOG_YES_NO_OPS,
    SeededInputLogSchema,
    readSeededInputLog,
    type SeededInputLog,
    type SeededLogEntry,
} from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { DIR_ORDER } from '../../../../shared/lib/grid/grid-util';
import { BAZAAR_STALLS } from '../../config/secret-bazaar.config';
import type { EntityAction, EntityActionType } from '../turn-system/entity-types';
import type { PlayerInput, PlayerYesNoPrompt } from '../turn-system/player-input';
import { SeededInputRecorder, seededLogEntryOf } from './seeded-input-recorder';

/**
 * A recorded seeded attempt's input log (doc 87 §5.3, SR-6): what the
 * engine's accepted commands become, how floors and reloads are marked, and
 * that the log round-trips through the route's own schema.
 */

const KEY = '7d4c4a7e-9a0b-4c6d-8f7e-1a2b3c4d5e6f'; // gitleaks:allow (a test attemptKey uuid)

function entries(log: SeededInputLog): readonly SeededLogEntry[] {
    const read = readSeededInputLog(log);
    if (!read.ok) throw new Error(read.error);
    return read.entries;
}

const action = (a: EntityAction): PlayerInput => ({ kind: 'action', action: a });

/** One of every action the leader's prompt hands over, each field the log keeps used. */
const ACTIONS: Readonly<Record<EntityActionType, EntityAction>> = {
    move: { type: 'move', direction: 'up-left', targetPosition: { x: 4, y: 5 } },
    attack: { type: 'attack', direction: 'down', moveName: 'Ember', confused: true },
    useItem: { type: 'useItem', itemKey: 'elixir', targetId: 'ally-1', targetMove: 'Ember' },
    throwItem: { type: 'throwItem', direction: 'left', itemKey: 'gravelerock', targetPosition: { x: 2, y: 5 } },
    giveItem: { type: 'giveItem', itemKey: 'power_band', targetId: 'ally-1' },
    placeItem: { type: 'placeItem', itemKey: 'apple_red' },
    takeItem: { type: 'takeItem', itemKey: 'ignored', targetId: 'ally-1' },
    sellItem: { type: 'sellItem', itemKey: 'oran_berry' },
    wait: { type: 'wait' },
    megaEvolve: { type: 'megaEvolve' },
    fish: { type: 'fish' },
    comeAshore: { type: 'comeAshore' },
    useMove: { type: 'useMove', direction: 'right', moveName: 'Teleport' },
    breakWall: { type: 'breakWall', targetPosition: { x: 9, y: 9 } },
};

describe('seededLogEntryOf: what an accepted command keeps', () => {
    it('keeps what each action chose, and only that', () => {
        expect(Object.fromEntries(Object.entries(ACTIONS).map(([type, a]) => [type, seededLogEntryOf(action(a))]))).toEqual({
            // A step keeps its direction; the tile it lands on follows from it.
            move: { kind: 'action', type: 'move', direction: 'up-left' },
            attack: { kind: 'action', type: 'attack', direction: 'down', name: 'Ember', confused: true },
            useItem: { kind: 'action', type: 'useItem', name: 'elixir', target: 'ally-1', targetMove: 'Ember' },
            throwItem: { kind: 'action', type: 'throwItem', direction: 'left', name: 'gravelerock', at: { x: 2, y: 5 } },
            giveItem: { kind: 'action', type: 'giveItem', name: 'power_band', target: 'ally-1' },
            // No op for a Place in the contracts' table yet: not kept.
            placeItem: null,
            // The holder's own item comes back, whatever key the menu named.
            takeItem: { kind: 'action', type: 'takeItem', target: 'ally-1' },
            sellItem: { kind: 'action', type: 'sellItem', name: 'oran_berry' },
            wait: { kind: 'action', type: 'wait' },
            megaEvolve: { kind: 'action', type: 'megaEvolve' },
            // A seeded run never offers Fish: not kept.
            fish: null,
            // No op for Unstuck's last step in the contracts' table yet: not kept.
            comeAshore: null,
            useMove: { kind: 'action', type: 'useMove', direction: 'right', name: 'Teleport' },
            breakWall: { kind: 'action', type: 'breakWall', at: { x: 9, y: 9 } },
        });
    });

    it('hears no MP world tick: nobody chose it', () => {
        expect(seededLogEntryOf(action({ type: 'wait', synthetic: true }))).toBeNull();
    });

    it('passes a prompt\'s answer through as it was given', () => {
        const choice: PlayerInput = { kind: 'choice', prompt: 'checkout', answer: 'steal' };
        expect(seededLogEntryOf(choice)).toEqual(choice);
    });

    it('writes a Secret Bazaar answer: the stall and the offer taken there, or none', () => {
        const bought: PlayerInput = { kind: 'choice', prompt: 'bazaar', stall: 'wares', offer: 'buy:oran_berry' };
        const left: PlayerInput = { kind: 'choice', prompt: 'bazaar', stall: 'heal', offer: null };
        expect(seededLogEntryOf(bought)).toEqual(bought);
        expect(seededLogEntryOf(left)).toEqual(left);
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        recorder.hear(action({ type: 'move', direction: 'right' }));
        recorder.hear(bought);
        recorder.hear(left);
        const log = recorder.log();
        expect(log.names).toEqual(['buy:oran_berry']);
        expect(log.stream).toBe('#1s2Z2.0Z0-');
        const wire = EndSeededAttemptRequestSchema.parse(JSON.parse(JSON.stringify({ floor: 1, turns: 1, outcome: 'fainted', log })));
        expect(wire.log && entries(wire.log)).toEqual([
            { kind: 'floor', floor: 1 },
            { kind: 'action', type: 'move', direction: 'right' },
            bought,
            left,
        ]);
    });

    it('has a token for every stall the Secret Bazaar keeps', () => {
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        const visits = BAZAAR_STALLS.map(({ key }): PlayerInput => ({ kind: 'choice', prompt: 'bazaar', stall: key, offer: null }));
        for (const visit of visits) recorder.hear(visit);
        expect(entries(recorder.log()).slice(1)).toEqual(visits);
    });

    it('writes a Trawl pick: the item kept, or none', () => {
        const kept: PlayerInput = { kind: 'choice', prompt: 'trawl', keep: 'oran_berry' };
        const none: PlayerInput = { kind: 'choice', prompt: 'trawl', keep: null };
        expect(seededLogEntryOf(kept)).toEqual(kept);
        expect(seededLogEntryOf(none)).toEqual(none);
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        recorder.hear(kept);
        recorder.hear(none);
        recorder.hear(action({ type: 'move', direction: 'right' }));
        expect(recorder.log().stream).toBe('#1T.0T-s2');
        expect(SeededInputLogSchema.safeParse(recorder.log()).success).toBe(true);
    });

    it('speaks the log\'s vocabulary: every action type, direction and prompt has its token', () => {
        // Place (Discord 2026-12-17) has no op yet: its op is a
        // `@singularity/pmd-contracts` change, and the recorder drops it
        // until then. Fish needs none, because a seeded run never offers it
        // (doc 27 §2.3). Nothing else may join them.
        const unlogged: readonly EntityActionType[] = ['placeItem', 'fish', 'comeAshore'];
        expect(Object.keys(ACTIONS).filter(type => !unlogged.includes(type as EntityActionType)).sort())
            .toEqual(Object.keys(SEEDED_LOG_ACTION_OPS).sort());
        expect([...DIR_ORDER].sort()).toEqual([...SEEDED_LOG_DIRECTIONS].sort());
        const prompts: readonly PlayerYesNoPrompt[] = ['stairs', 'hidden-stairs', 'sealed-stairs', 'leave-mission', 'delivery', 'ally-revive', 'shop-sell'];
        expect(prompts.filter(prompt => !(prompt in SEEDED_LOG_YES_NO_OPS))).toEqual([]);
    });
});

describe('SeededInputRecorder: a run\'s log', () => {
    it('round-trips a played run through the end route\'s schema', () => {
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        for (let i = 0; i < 6; i++) recorder.hear(action({ type: 'move', direction: 'right' }));
        recorder.hear(action({ type: 'attack', direction: 'right', moveName: 'Ember' }));
        recorder.hear({ kind: 'choice', prompt: 'learn-move', forget: 'Tackle' });
        recorder.hear(action(ACTIONS.useItem));
        recorder.hear({ kind: 'choice', prompt: 'full-bag', drop: null });
        recorder.hear({ kind: 'choice', prompt: 'stairs', answer: true });
        recorder.arrive(2, false);
        recorder.hear(action(ACTIONS.throwItem));

        const log = recorder.log();
        expect(log.stream).toBe('#1s2*6a2.0L.1u.2>3^0B-S1#2t6.4@2,5');
        const wire = EndSeededAttemptRequestSchema.parse(JSON.parse(JSON.stringify({ floor: 2, turns: 12, outcome: 'fainted', log })));
        expect(wire.log && entries(wire.log)).toEqual(entries(log));
        expect(entries(log)).toHaveLength(14);
    });

    it('marks a floor once, however often its arrival is heard', () => {
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        recorder.arrive(1, false);
        expect(recorder.log().stream).toBe('#1');
    });

    it('marks a reload: the floor\'s kept copy reopened, the first try\'s commands gone, and an r', () => {
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(1, false);
        recorder.hear(action({ type: 'wait' }));
        recorder.arrive(2, false);
        const keptOnArrival = recorder.log();
        recorder.hear(action({ type: 'move', direction: 'down' }));

        // The page reloads: a new recorder, the floor played again.
        const resumed = new SeededInputRecorder(KEY);
        resumed.arrive(2, true, JSON.parse(JSON.stringify(keptOnArrival)));
        resumed.hear(action({ type: 'move', direction: 'up' }));
        expect(resumed.log().stream).toBe('#1w#2rs4');
    });

    it('marks a gap when a resume finds no copy of its floor', () => {
        const none = new SeededInputRecorder(KEY);
        none.arrive(5, true, null);
        expect(none.log().stream).toBe('~#5r');

        const behind = new SeededInputRecorder(KEY);
        behind.arrive(5, true, { v: 1, names: [], stream: '#1w#2', truncated: false });
        expect(behind.log().stream).toBe('#1w#2~#5r');

        const mangled = new SeededInputRecorder(KEY);
        mangled.arrive(5, true, { v: 1, stream: 42 });
        expect(mangled.log().stream).toBe('~#5r');
    });

    it('marks a gap when a log starts past the first floor', () => {
        const recorder = new SeededInputRecorder(KEY);
        recorder.arrive(3, false);
        expect(recorder.log().stream).toBe('~#3');
        expect(SeededInputLogSchema.safeParse(recorder.log()).success).toBe(true);
    });
});
