import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { Gate, GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { emptyUnlockState, evaluateUnlocks, lockReason } from './unlock';
import { REGIONS } from '../../../../shared/config/regions/regions.config';

function snapshot(patch: Partial<GateSnapshot> = {}): GateSnapshot {
    return { ...emptyGateSnapshot(), ...patch };
}

describe('evaluateUnlocks', () => {
    it('starts empty', () => {
        const empty = emptyUnlockState();
        expect(empty.regions.size).toBe(0);
        expect(empty.threads.size).toBe(0);
        expect(empty.dungeons.size).toBe(0);
    });

    /**
     * Region travel gates name other regions (doc 21 §2.4d), so a single
     * pass would make the answer depend on declaration order. The fixpoint
     * is what lets the table be edited freely.
     */
    it('resolves a chain of region arrivals in one call, whatever the order', () => {
        // Rank 8 satisfies the slow path of every region above the first, so
        // the chain resolves top to bottom in one evaluation.
        const state = evaluateUnlocks(snapshot({ rankTier: 10 }));
        expect(state.regions.size).toBe(REGIONS.length);
    });

    it('never takes anything away from the seed (doc 21 §3.5)', () => {
        const state = evaluateUnlocks(snapshot(), {
            regions: ['the-worlds-edge'],
            dungeons: ['silent-chasm', 'a-dungeon-that-no-longer-exists'],
        });
        expect(state.regions.has('the-worlds-edge')).toBe(true);
        expect(state.dungeons.has('silent-chasm')).toBe(true);
        // Even an id the registry has never heard of: the rule is "no player
        // is ever re-locked", and dropping an unknown id would be a silent
        // way to break it after a rename (doc 21 §3.2's hazard).
        expect(state.dungeons.has('a-dungeon-that-no-longer-exists')).toBe(true);
    });

    it('a seeded region opens its cluster, exactly as arriving would', () => {
        const seeded = evaluateUnlocks(snapshot(), { regions: ['the-sealed-coast'] });
        expect(seeded.dungeons.has('surrounded-sea')).toBe(true);
        expect(seeded.dungeons.has('northwind-field')).toBe(true);
    });

    it('opens a lateral route as its own thing', () => {
        const state = evaluateUnlocks(
            snapshot({ clearedCounts: { 'buried-relic': 1 } }),
            { regions: ['the-sealed-coast'] },
        );
        expect(state.threads.has('the-ruin-scholars')).toBe(true);
        expect(state.dungeons.has('aegis-cave-rock')).toBe(true);
    });
});

describe('lockReason', () => {
    it('is null for an open gate', () => {
        expect(lockReason({ kind: 'rank', tier: 1 }, snapshot())).toBeNull();
    });

    it('reports the first unmet clause of an `all`', () => {
        const gate: Gate = {
            kind: 'all',
            of: [
                { kind: 'cleared', dungeonId: 'tiny-woods' },
                { kind: 'rank', tier: 5 },
            ],
        };
        expect(lockReason(gate, snapshot())).toEqual({
            kind: 'cleared',
            dungeonId: 'tiny-woods',
            times: 1,
        });
        // …and moves on once that one is met.
        const withClear = snapshot({ clearedCounts: { 'tiny-woods': 1 } });
        expect(lockReason(gate, withClear)).toEqual({ kind: 'rank', tier: 5 });
    });

    /**
     * An `any` is doc 21 §4.1's slow path made structural, so its reason has
     * to say there IS another way — naming only the first branch would read
     * as the single road in, which is the exact failure the rule forbids.
     */
    it('marks the alternatives when the reason came from an `any`', () => {
        const gate: Gate = {
            kind: 'any',
            of: [{ kind: 'beat', beat: 'act3.the-road-north' }, { kind: 'rank', tier: 5 }],
        };
        expect(lockReason(gate, snapshot())).toEqual({
            kind: 'beat',
            beat: 'act3.the-road-north',
            alternatives: 2,
        });
    });

    it('carries the ids the UI needs to name a dungeon, a region and a tier', () => {
        expect(
            lockReason({ kind: 'region', regionId: 'the-northern-reach' }, snapshot()),
        ).toEqual({ kind: 'region', regionId: 'the-northern-reach' });
        expect(
            lockReason({ kind: 'cleared', dungeonId: 'buried-relic', times: 2 }, snapshot()),
        ).toEqual({ kind: 'cleared', dungeonId: 'buried-relic', times: 2 });
        expect(lockReason({ kind: 'token', tokenId: 'acorn', count: 3 }, snapshot())).toEqual({
            kind: 'token',
            tokenId: 'acorn',
            count: 3,
        });
    });
});
