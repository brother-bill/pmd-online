import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { Gate, GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { TOWN_FEATURES, isFeatureRemembered } from './town-features';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';

function snapshot(patch: Partial<GateSnapshot> = {}): GateSnapshot {
    return { ...emptyGateSnapshot(), ...patch };
}

/** Every dungeonId/rank a gate references, recursively. */
function walkGates(gate: Gate, visit: (g: Gate) => void): void {
    visit(gate);
    if (gate.kind === 'all' || gate.kind === 'any') {
        for (const g of gate.of) walkGates(g, visit);
    }
}

/** A snapshot that satisfies one gate directly (leaf-wise, for anchors). */
function satisfying(gate: Gate): GateSnapshot {
    const beats = new Set<string>();
    const clearedCounts: Record<string, number> = {};
    const tokens: Record<string, number> = {};
    const keys = new Set<string>();
    const regions = new Set<string>();
    const choices: Record<string, string> = {};
    let rankTier = 1;
    walkGates(gate, g => {
        if (g.kind === 'beat') beats.add(g.beat);
        if (g.kind === 'cleared') clearedCounts[g.dungeonId] = g.times ?? 1;
        if (g.kind === 'token') tokens[g.tokenId] = g.count;
        if (g.kind === 'key') keys.add(g.keyId);
        if (g.kind === 'region') regions.add(g.regionId);
        if (g.kind === 'choice') choices[g.choiceId] = g.is;
        if (g.kind === 'rank') rankTier = Math.max(rankTier, g.tier);
    });
    return snapshot({ beats, clearedCounts, tokens, keys, regions, choices, rankTier });
}

describe('TOWN_FEATURES', () => {
    it('covers the eight features with unique ids, beats, keyBases and stations', () => {
        expect(TOWN_FEATURES.map(f => f.id).sort()).toEqual(
            ['chat', 'dojo', 'oldwell', 'plot', 'pond', 'post', 'restaurant', 'yard'],
        );
        const uniq = (values: (string | undefined)[]) =>
            new Set(values.filter(Boolean)).size === values.filter(Boolean).length;
        expect(uniq(TOWN_FEATURES.map(f => f.beat))).toBe(true);
        expect(uniq(TOWN_FEATURES.map(f => f.keyBase))).toBe(true);
        expect(uniq(TOWN_FEATURES.map(f => f.station))).toBe(true);
        for (const f of TOWN_FEATURES) {
            // `square.<id>`, or the `-intro` beat its shipped first scene
            // writes (chat's badge, Pelipper's introduction); that each one
            // HAS a writer is `town-beat-writers.spec.ts`'s job.
            expect(f.beat).toMatch(new RegExp(`^square\\.${f.id}(-intro)?$`));
            expect(f.keyBase).toBe(`story.square.${f.id}`);
            if (f.id === 'chat' || f.id === 'oldwell') expect(f.station).toBeUndefined();
            else expect(f.station).toBe(f.id);
        }
    });

    it('references only real dungeon ids and reachable rank tiers', () => {
        const maxTier = Math.max(...RANK_TIERS.map(t => t.tier));
        for (const f of TOWN_FEATURES) {
            for (const gate of [f.unlock, f.slowPath]) {
                walkGates(gate, g => {
                    if (g.kind === 'cleared') {
                        expect(getDungeonById(g.dungeonId), g.dungeonId).toBeDefined();
                        // No repeat-clear anchors until clear COUNTS persist
                        expect(g.times ?? 1).toBe(1);
                    }
                    if (g.kind === 'rank') {
                        expect(g.tier).toBeGreaterThan(1);
                        expect(g.tier).toBeLessThanOrEqual(maxTier);
                    }
                });
            }
        }
    });

    it('every feature is forgotten on a fresh save', () => {
        for (const f of TOWN_FEATURES) {
            expect(isFeatureRemembered(f, snapshot()), f.id).toBe(false);
        }
    });

    it('each anchor gate remembers exactly its feature', () => {
        for (const f of TOWN_FEATURES) {
            const anchored = satisfying(f.unlock);
            expect(isFeatureRemembered(f, anchored), f.id).toBe(true);
        }
    });

    it('the slow path also remembers (chore-lock rule: never only one road)', () => {
        for (const f of TOWN_FEATURES) {
            expect(isFeatureRemembered(f, satisfying(f.slowPath)), f.id).toBe(true);
        }
    });

    it('opens the café on the first dungeon cleared after the Charter (doc 45 D3)', () => {
        const cafe = TOWN_FEATURES.find(f => f.id === 'restaurant')!;
        const cleared = { 'tiny-woods': 1 };
        const charter = new Set(['square.charter']);
        expect(isFeatureRemembered(cafe, snapshot({ beats: charter, clearedCounts: cleared }))).toBe(true);
        // Either half alone is not enough on the anchor…
        expect(isFeatureRemembered(cafe, snapshot({ beats: charter }))).toBe(false);
        expect(isFeatureRemembered(cafe, snapshot({ clearedCounts: cleared }))).toBe(false);
        // …and Bronze rank is the slow path, with nothing cleared at all.
        expect(isFeatureRemembered(cafe, snapshot({ rankTier: 2 }))).toBe(true);
    });

    it('the dojo row is its door: Act 1 finished OR Silver rank (owner 2026-09-28)', () => {
        const dojo = TOWN_FEATURES.find(f => f.id === 'dojo')!;
        const lugia = new Set(['act1.lugia']);
        expect(isFeatureRemembered(dojo, snapshot({ rankTier: 2 }))).toBe(false);
        expect(isFeatureRemembered(dojo, snapshot({ beats: lugia }))).toBe(true);
        expect(isFeatureRemembered(dojo, snapshot({ rankTier: 3 }))).toBe(true);
        expect(isFeatureRemembered(dojo, snapshot({ beats: lugia, rankTier: 3 }))).toBe(true);
        // The row it replaced — charter + Mt. Blaze, Gold — opens nothing now
        const oldAnchor = snapshot({
            beats: new Set(['square.charter']),
            clearedCounts: { 'mt-blaze': 1 },
            rankTier: 2,
        });
        expect(isFeatureRemembered(dojo, oldAnchor)).toBe(false);
    });

    it('the pond row is its door: first graypatch + Tiny Woods OR Bronze rank', () => {
        const pond = TOWN_FEATURES.find(f => f.id === 'pond')!;
        const graypatch = new Set(['act1.first-graypatch']);
        const woods = { 'tiny-woods': 1 };
        expect(isFeatureRemembered(pond, snapshot({ clearedCounts: woods }))).toBe(false);
        expect(isFeatureRemembered(pond, snapshot({ beats: graypatch }))).toBe(false);
        expect(
            isFeatureRemembered(pond, snapshot({ beats: graypatch, clearedCounts: woods })),
        ).toBe(true);
        expect(isFeatureRemembered(pond, snapshot({ rankTier: 2 }))).toBe(true);
        // The row it replaced — charter + Frosty Forest, Silver — opens nothing now
        const oldAnchor = snapshot({
            beats: new Set(['square.charter']),
            clearedCounts: { 'frosty-forest': 1 },
        });
        expect(isFeatureRemembered(pond, oldAnchor)).toBe(false);
    });

    it('a remembered feature stays remembered when its gate would now fail', () => {
        for (const f of TOWN_FEATURES) {
            // Only the grandfather beat — no anchor, no rank, nothing cleared
            const grandfathered = snapshot({ beats: new Set([f.beat]) });
            expect(isFeatureRemembered(f, grandfathered), f.id).toBe(true);
        }
    });
});
