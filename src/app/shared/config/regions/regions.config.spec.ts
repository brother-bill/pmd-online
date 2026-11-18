import { DUNGEON_REGISTRY, getDungeonById } from '../dungeon-registry';
import {
    DUNGEON_GATES,
    REGIONS,
    THREADS,
    allPlacements,
    dungeonIdsInRegion,
    placementFor,
    threadsInRegion,
} from './regions.config';
import type { Gate, GateSnapshot } from '../../lib/progression-gate/gate';
import { emptyGateSnapshot, evaluateGate } from '../../lib/progression-gate/gate';
import { evaluateUnlocks } from '../../../features/story/lib/progression/unlock';
import { PIT_ID } from '../pit-config';
import { RAID_ID } from '../raid-config';

/** Every `Gate` node in a tree, so a rule can be checked over all of them. */
function walk(gate: Gate): Gate[] {
    return gate.kind === 'all' || gate.kind === 'any'
        ? [gate, ...gate.of.flatMap(walk)]
        : [gate];
}

const EVERY_GATE: Gate[] = [
    ...REGIONS.map(r => r.travel),
    ...THREADS.map(t => t.gate),
    ...[...allPlacements().values()].map(p => p.gate),
].flatMap(walk);

describe('the progression web (doc 21 §2)', () => {
    describe('the region table', () => {
        it('tiles the whole registry, once each', () => {
            const seen = new Map<number, string>();
            for (const region of REGIONS) {
                const [first, last] = region.dungeons;
                expect(first).toBeLessThanOrEqual(last);
                for (let i = first; i <= last; i++) {
                    expect(seen.get(i)).toBeUndefined();
                    seen.set(i, region.id);
                }
            }
            // No hole and no overlap: every dungeon is in exactly one region.
            expect(seen.size).toBe(DUNGEON_REGISTRY.length);
            for (const def of DUNGEON_REGISTRY) {
                expect(seen.get(def.index)).toBe(placementFor(def.id)!.regionId);
            }
        });

        it('holds 6–15 dungeons per region, over 8–10 regions (doc 21 §2.2)', () => {
            expect(REGIONS.length).toBeGreaterThanOrEqual(8);
            expect(REGIONS.length).toBeLessThanOrEqual(10);
            for (const region of REGIONS) {
                const count = dungeonIdsInRegion(region.id).length;
                expect(count, region.id).toBeGreaterThanOrEqual(6);
                expect(count, region.id).toBeLessThanOrEqual(15);
            }
        });

        it('has unique ids and a travel gate that names only real regions', () => {
            const ids = new Set(REGIONS.map(r => r.id));
            expect(ids.size).toBe(REGIONS.length);
            for (const node of EVERY_GATE) {
                if (node.kind === 'region') expect(ids.has(node.regionId)).toBe(true);
            }
        });

        it('names only real dungeons in every `cleared` gate', () => {
            for (const node of EVERY_GATE) {
                if (node.kind === 'cleared') {
                    expect(getDungeonById(node.dungeonId), node.dungeonId).toBeDefined();
                }
            }
        });

        it('starts somewhere: exactly one region needs nothing to reach', () => {
            const roots = REGIONS.filter(
                r => r.travel.kind === 'all' && r.travel.of.length === 0,
            );
            expect(roots.map(r => r.id)).toEqual(['the-hometown-wilds']);
        });
    });

    describe('lateral routes (doc 21 §2.3)', () => {
        it('names real dungeons, in its own region, claimed by nobody else', () => {
            const claimed = new Set<string>();
            for (const thread of THREADS) {
                expect(REGIONS.some(r => r.id === thread.regionId), thread.id).toBe(true);
                for (const id of thread.dungeonIds) {
                    expect(getDungeonById(id), id).toBeDefined();
                    expect(claimed.has(id), id).toBe(false);
                    claimed.add(id);
                    const placement = placementFor(id)!;
                    expect(placement.regionId, id).toBe(thread.regionId);
                    expect(placement.threadId, id).toBe(thread.id);
                    expect(placement.role, id).toBe(thread.role);
                }
            }
        });

        it('gives every region at least one way sideways (doc 21 §1 cause 7)', () => {
            for (const region of REGIONS) {
                expect(threadsInRegion(region.id).length, region.id).toBeGreaterThan(0);
            }
        });

        /**
         * Doc 13 §4, kept with teeth: the spine must complete with zero side
         * threads finished. A spine dungeon whose gate named a thread's
         * dungeon would make that thread mandatory, quietly.
         *
         * `uproar-forest` is the deliberate near-miss the rule exists to
         * catch: it DOES require the Loyal Three's three dungeons — which is
         * why those three are the thread's members and Ogerpon is spine, not
         * the other way round. So the rule is stated as "no spine gate names
         * a dungeon that is in a thread", and the Loyal Three are exempt by
         * being listed here, in the open, rather than by the rule being
         * loosened for everyone.
         */
        it('never lets a spine dungeon require a thread dungeon', () => {
            const inThread = new Set(THREADS.flatMap(t => [...t.dungeonIds]));
            const KNOWN_EXCEPTIONS = new Set(['uproar-forest']);
            for (const [dungeonId, placement] of allPlacements()) {
                if (placement.role !== 'spine') continue;
                if (KNOWN_EXCEPTIONS.has(dungeonId)) continue;
                for (const node of walk(placement.gate)) {
                    if (node.kind === 'cleared') {
                        expect(inThread.has(node.dungeonId), `${dungeonId} → ${node.dungeonId}`)
                            .toBe(false);
                    }
                }
            }
        });
    });

    describe('the pit and the weekly raid keep out of it (doc 21 §3.1)', () => {
        it('has no placement, so nothing can gate them by accident', () => {
            expect(placementFor(PIT_ID)).toBeUndefined();
            expect(placementFor(RAID_ID)).toBeUndefined();
            expect(DUNGEON_GATES[PIT_ID]).toBeUndefined();
            expect(DUNGEON_GATES[RAID_ID]).toBeUndefined();
        });

        it('leaves the pit positional: the registry is still 1..104, contiguous', () => {
            // pit-config indexes DUNGEON_REGISTRY by position (doc 21 §3.1),
            // and doc 21 §3.3 keeps that invariant — the web adds a table
            // beside the registry, it never reorders it.
            DUNGEON_REGISTRY.forEach((def, i) => expect(def.index).toBe(i + 1));
        });
    });

    /**
     * The guard that matters most. Acts 2–3 are unwritten, clear counts are
     * not persisted and tokens/keys do not exist (doc 21 M-E/M-J), so it is
     * very easy to author a beautiful gate that no player can ever open.
     *
     * This plays the whole web out from a brand-new save the way a player
     * would — clear everything that is open, re-evaluate, repeat — with NO
     * beats, NO tokens, NO keys and NO rank at all, and asserts every one of
     * the 104 doors eventually opens.
     */
    describe('reachability from a fresh save', () => {
        function playOut(snapshotPatch: Partial<GateSnapshot> = {}): {
            cleared: Set<string>;
            rounds: number;
        } {
            const cleared = new Set<string>();
            let rounds = 0;
            for (; rounds < DUNGEON_REGISTRY.length + 2; rounds++) {
                const clearedCounts: Record<string, number> = {};
                for (const id of cleared) clearedCounts[id] = 1;
                const state = evaluateUnlocks({
                    ...emptyGateSnapshot(),
                    ...snapshotPatch,
                    clearedCounts,
                });
                const fresh = [...state.dungeons].filter(id => !cleared.has(id));
                if (fresh.length === 0) break;
                for (const id of fresh) cleared.add(id);
            }
            return { cleared, rounds };
        }

        it('opens all 104 with no beats, no tokens, no keys and rank 1', () => {
            const { cleared } = playOut();
            const missing = DUNGEON_REGISTRY.filter(d => !cleared.has(d.id)).map(d => d.id);
            expect(missing).toEqual([]);
        });

        it('opens exactly one door on turn one', () => {
            const state = evaluateUnlocks(emptyGateSnapshot());
            expect([...state.dungeons]).toEqual(['tiny-woods']);
        });

        it('opens the Hometown Wilds as a cluster once Tiny Woods falls', () => {
            const state = evaluateUnlocks({
                ...emptyGateSnapshot(),
                clearedCounts: { 'tiny-woods': 1 },
            });
            // Doc 21 §2.5: 3–8 doors at a time, not one.
            expect(state.dungeons.size).toBeGreaterThanOrEqual(3);
            expect(state.dungeons.has('frosty-forest')).toBe(true);
            expect(state.dungeons.has('buried-relic')).toBe(true);
            // …and nothing from a region you have not travelled to.
            expect(state.dungeons.has('surrounded-sea')).toBe(false);
        });

        /**
         * Doc 21 §2.4a's worked example, as behaviour: any TWO of Kyogre,
         * Groudon and Deoxys, in either order, and the sky sends for you.
         */
        it('opens Sky Tower on any two of the three, never on one', () => {
            // Arrival is carried as the SEED, not as a snapshot field — the
            // evaluator recomputes `snapshot.regions` from the seed by
            // fixpoint, so seeding is the only way to say "already there".
            const open = (...ids: string[]) =>
                evaluateUnlocks(
                    {
                        ...emptyGateSnapshot(),
                        clearedCounts: Object.fromEntries(ids.map(id => [id, 1])),
                    },
                    { regions: ['the-sealed-coast', 'the-spine-of-the-sky'] },
                ).dungeons.has('sky-tower');
            expect(open('stormy-sea')).toBe(false);
            expect(open('magma-cavern')).toBe(false);
            expect(open('meteor-cave')).toBe(false);
            expect(open('stormy-sea', 'magma-cavern')).toBe(true);
            expect(open('magma-cavern', 'meteor-cave')).toBe(true);
            expect(open('stormy-sea', 'meteor-cave')).toBe(true);
        });

        /**
         * Doc 21 §4.1's slow path, proven rather than asserted: a player who
         * has cleared NOTHING but has ranked up still has somewhere to go.
         * This is doc 21 §1's consequence 7 — "failure is a dead end" — and
         * the whole reason every travel gate is an `any`.
         */
        it('lets rank alone open a road when the spine is a wall', () => {
            const stuck = evaluateUnlocks(emptyGateSnapshot());
            const ranked = evaluateUnlocks({ ...emptyGateSnapshot(), rankTier: 3 });
            expect(ranked.dungeons.size).toBeGreaterThan(stuck.dungeons.size);
            expect(ranked.regions.has('the-sealed-coast')).toBe(true);
        });
    });

    /**
     * Gate kinds whose inputs this build cannot produce yet: clear COUNTS
     * above 1 (doc 21 M-E), tokens and key items (M-E), and story beats for
     * acts that are not written (M-J). None of them may be the ONLY way
     * through a door — the reachability test above would catch a hard lock,
     * but this says WHY in one line when it happens.
     */
    describe('no door depends on a mechanism that does not exist yet', () => {
        const UNSHIPPED = (gate: Gate): boolean =>
            gate.kind === 'token' ||
            gate.kind === 'key' ||
            gate.kind === 'choice' ||
            (gate.kind === 'cleared' && (gate.times ?? 1) > 1) ||
            // Only Act 1 and the town's own `square.*` beats are written.
            (gate.kind === 'beat' &&
                !gate.beat.startsWith('act1.') &&
                !gate.beat.startsWith('square.'));

        /** True when `gate` can pass with every unshipped leaf forced false. */
        function satisfiableToday(gate: Gate): boolean {
            if (gate.kind === 'all') return gate.of.every(satisfiableToday);
            if (gate.kind === 'any') return gate.of.some(satisfiableToday);
            return !UNSHIPPED(gate);
        }

        it('keeps every region reachable', () => {
            for (const region of REGIONS) {
                expect(satisfiableToday(region.travel), region.id).toBe(true);
            }
        });

        it('keeps every lateral route reachable', () => {
            for (const thread of THREADS) {
                expect(satisfiableToday(thread.gate), thread.id).toBe(true);
            }
        });

        it('keeps every dungeon reachable', () => {
            for (const [id, placement] of allPlacements()) {
                expect(satisfiableToday(placement.gate), id).toBe(true);
            }
        });

        /** Every token leaf in a gate: nothing in the game grants one. */
        function tokenLeaves(gate: Gate): Gate[] {
            if (gate.kind === 'all' || gate.kind === 'any') return gate.of.flatMap(tokenLeaves);
            return gate.kind === 'token' ? [gate] : [];
        }

        it('asks for no token anywhere, since no token is ever granted', () => {
            for (const region of REGIONS) expect(tokenLeaves(region.travel), region.id).toEqual([]);
            for (const thread of THREADS) expect(tokenLeaves(thread.gate), thread.id).toEqual([]);
            for (const [id, placement] of allPlacements()) expect(tokenLeaves(placement.gate), id).toEqual([]);
        });

        it("opens the Northern Reach on Act 3's road north alone", () => {
            const reach = REGIONS.find(region => region.id === 'the-northern-reach');
            const snapshot: GateSnapshot = { ...emptyGateSnapshot(), beats: new Set(['act3.the-road-north']) };
            expect(reach && evaluateGate(reach.travel, snapshot)).toBe(true);
            expect(reach && evaluateGate(reach.travel, emptyGateSnapshot())).toBe(false);
        });
    });
});
