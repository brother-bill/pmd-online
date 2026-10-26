import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { createEntityStats } from '../dungeon/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../dungeon/turn-system/entity-types';
import { allowanceKit, applyKitToFighter, kitTotals, pieceBudget, rollKitPiece } from './colosseum-kit';
import type { KitPiece } from './colosseum-types';

const C = BALANCE.colosseum;

describe('rollKitPiece: many small, randomized pieces', () => {
    const rng = mulberry32(77);
    const pieces = Array.from({ length: 2000 }, (_, i) => rollKitPiece(rng, `p${i}`));

    it('spends exactly its rarity budget over 1–3 distinct affixes', () => {
        for (const p of pieces) {
            const [lo, hi] = C.pieceAffixes[p.rarity];
            expect(p.affixes.length).toBeGreaterThanOrEqual(lo);
            expect(p.affixes.length).toBeLessThanOrEqual(hi);
            expect(new Set(p.affixes.map(a => a.kind)).size).toBe(p.affixes.length);
            const points = p.affixes.reduce((s, a) => s + a.value / C.affixPerPoint[a.kind], 0);
            expect(points).toBeCloseTo(pieceBudget(p), 0);
            for (const a of p.affixes) {
                expect(a.value).toBeGreaterThan(0);
                expect(Math.round(a.value * 100)).toBeCloseTo(a.value * 100, 6);
                if (a.kind === 'typePct') expect(a.type).toBeTruthy();
            }
        }
    });

    it('rolls rarities near their weights, and every affix kind', () => {
        const share = (r: string) => pieces.filter(p => p.rarity === r).length / pieces.length;
        const total = C.pieceRarityWeights.common + C.pieceRarityWeights.uncommon + C.pieceRarityWeights.rare;
        expect(share('common')).toBeCloseTo(C.pieceRarityWeights.common / total, 1);
        expect(share('rare')).toBeCloseTo(C.pieceRarityWeights.rare / total, 1);
        const kinds = new Set(pieces.flatMap(p => p.affixes.map(a => a.kind)));
        expect(kinds.size).toBe(9);
    });

    it('is deterministic in its stream', () => {
        expect(rollKitPiece(mulberry32(5), 'a')).toEqual(rollKitPiece(mulberry32(5), 'a'));
    });

    it('keeps the strongest piece small: no single affix past 7 points', () => {
        for (const p of pieces) for (const a of p.affixes) expect(a.value).toBeLessThanOrEqual(7 * C.affixPerPoint[a.kind] + 1e-9);
    });
});

describe('kitTotals', () => {
    const piece = (affixes: KitPiece['affixes']): KitPiece => ({ id: 'x', rarity: 'rare', affixes });

    it('sums a side and caps every stat', () => {
        const t = kitTotals(
            [piece([{ kind: 'atkPct', value: 9 }]), piece([{ kind: 'atkPct', value: 9 }]), piece([{ kind: 'regenPct', value: 3 }])],
            5,
            5,
        );
        expect(t.atkPct).toBe(C.kitStatCapPct);
        expect(t.regenPct).toBe(C.kitRegenCapPct);
        expect(t.defPct).toBe(0);
    });

    it('resolves swarm against the opening head count', () => {
        // Four allies past `swarmFrom` at 0.25% each: 1%, under the cap.
        const swarm = [piece([{ kind: 'swarmPct', value: 0.25 }])];
        expect(kitTotals(swarm, C.swarmFrom, 1).atkPct).toBe(0);
        expect(kitTotals(swarm, C.swarmFrom + 4, 1).atkPct).toBe(1);
        expect(kitTotals(swarm, C.swarmFrom + 4, 1).spAtkPct).toBe(1);
    });

    it('applies titan only to a side well outnumbered', () => {
        const titan = [piece([{ kind: 'titanPct', value: 1.5 }])];
        expect(kitTotals(titan, 2, 10).hpPct).toBe(1.5);
        expect(kitTotals(titan, 6, 10).hpPct).toBe(0);
    });

    it('is empty for no kit', () => {
        expect(kitTotals(undefined, 3, 3)).toEqual({ atkPct: 0, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 0, regenPct: 0, typePct: {} });
    });
});

describe('applyKitToFighter', () => {
    function body(species: string): DungeonEntity {
        return { id: 'f', speciesName: species, stats: createEntityStats(species, 30) } as unknown as DungeonEntity;
    }

    it('turns percentages into combat bonuses and grows max HP in place', () => {
        const fighter = body('Machop');
        const { atk, maxHp } = fighter.stats;
        applyKitToFighter(fighter, { atkPct: 1.5, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 1.5, regenPct: 0, typePct: {} });
        expect(fighter.stats.combatBonuses?.atk).toBe(Math.round(atk * 0.015));
        expect(fighter.stats.maxHp).toBe(maxHp + Math.round(maxHp * 0.015));
        expect(fighter.stats.hp).toBe(fighter.stats.maxHp);
    });

    it('gives a type affix only to fighters of that type, under the same cap', () => {
        const machop = body('Machop');
        const pidgey = body('Pidgey');
        const totals = { atkPct: 1, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 0, regenPct: 0, typePct: { Fighting: 3 } };
        applyKitToFighter(machop, totals);
        applyKitToFighter(pidgey, totals);
        expect(machop.stats.combatBonuses?.atk).toBe(Math.round(machop.stats.atk * (C.kitStatCapPct / 100)));
        expect(pidgey.stats.combatBonuses?.atk ?? 0).toBe(Math.round(pidgey.stats.atk * 0.01));
    });
});

describe('applyKitToFighter with the kit stream: small kits are worth what they say', () => {
    function body(species: string): DungeonEntity {
        return { id: 'f', speciesName: species, stats: createEntityStats(species, 30) } as unknown as DungeonEntity;
    }
    const small = { atkPct: 0.36, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 0.45, regenPct: 0, typePct: {} };

    it('rounds a fraction of a stat point to nothing without it', () => {
        const fighter = body('Machop');
        expect((fighter.stats.atk * 0.36) / 100).toBeLessThan(0.5);
        applyKitToFighter(fighter, small);
        expect(fighter.stats.combatBonuses?.atk ?? 0).toBe(0);
    });

    it('rounds up with the odds of the fraction, so the mean is the exact bonus', () => {
        const rng = mulberry32(11);
        const n = 4000;
        let atk = 0;
        let hp = 0;
        let exactAtk = 0;
        let exactHp = 0;
        for (let i = 0; i < n; i++) {
            const fighter = body('Machop');
            exactAtk += (fighter.stats.atk * small.atkPct) / 100;
            exactHp += (fighter.stats.maxHp * small.hpPct) / 100;
            const maxHp = fighter.stats.maxHp;
            applyKitToFighter(fighter, small, rng);
            atk += fighter.stats.combatBonuses?.atk ?? 0;
            hp += fighter.stats.maxHp - maxHp;
        }
        expect(atk / exactAtk).toBeGreaterThan(0.9);
        expect(atk / exactAtk).toBeLessThan(1.1);
        expect(hp / exactHp).toBeGreaterThan(0.9);
        expect(hp / exactHp).toBeLessThan(1.1);
    });
});

describe('allowanceKit', () => {
    it('is what the book assumes a backer brings: nothing on bout 1, three average pieces later', () => {
        expect(allowanceKit(0)).toEqual([]);
        expect(allowanceKit(C.ladder.length - 1)).toHaveLength(C.kitSlots);
        const t = kitTotals(allowanceKit(5), 5, 5);
        expect(t.atkPct).toBeGreaterThan(0);
        expect(t.atkPct).toBeLessThan(C.kitStatCapPct);
    });
});
