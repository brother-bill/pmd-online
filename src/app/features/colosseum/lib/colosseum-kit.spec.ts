import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../../dungeon/lib/turn-system/entity-types';
import { getPMDMove } from '../../../shared/lib/pokemon-data';
import { pitMoveUsable } from './colosseum-generator';
import {
    KIT_TEMPLATES,
    OFFERED_KIT_TEMPLATES,
    applyKitToFighter,
    kitTotals,
    makePiece,
    pieceSignature,
    rollKitPiece,
    rollOffer,
    uniqueSignatures,
} from './colosseum-kit';
import { armySpoilsOffer, armyStallOffer, type ArmyReceipt } from './colosseum-army-receipt';
import type { KitPiece, KitRarity } from './colosseum-types';

const C = BALANCE.colosseum;

describe('rollKitPiece: pieces that change the fight', () => {
    const rng = mulberry32(77);
    const pieces = Array.from({ length: 4000 }, (_, i) => rollKitPiece(rng, `p${i}`));

    it('rolls every offered template, and every piece is self-describing (name, text, icon)', () => {
        expect(new Set(pieces.map(p => p.template))).toEqual(new Set(OFFERED_KIT_TEMPLATES.map(t => t.id)));
        for (const p of pieces) {
            expect(p.name).toMatch(/^story\.colosseum\.piece\./);
            expect(p.text).toMatch(/^story\.colosseum\.piece\./);
            expect(p.icon).toMatch(/^kit-/);
            expect(p.affixes.length + (p.effects?.length ?? 0)).toBeGreaterThan(0);
        }
    });

    it('rolls rarities near their weights, and a rarity means something', () => {
        const w = C.pieceRarityWeights;
        const total = w.common + w.uncommon + w.rare + w.legendary;
        const share = (r: string) => pieces.filter(p => p.rarity === r).length / pieces.length;
        expect(share('common')).toBeCloseTo(w.common / total, 1);
        expect(share('legendary')).toBeGreaterThan(0.01);
        // Commons are plain numbers; game changers are rare or legendary.
        for (const p of pieces.filter(x => x.rarity === 'common')) expect(p.effects ?? []).toEqual([]);
        for (const kind of ['revive', 'reinforce', 'evolve', 'tera', 'weather'] as const) {
            for (const p of pieces.filter(x => x.effects?.some(e => e.kind === kind))) expect(['rare', 'legendary']).toContain(p.rarity);
        }
    });

    it('makes the plain numbers noticeable: several percent and up, more with rarity', () => {
        const plainStat = (r: KitRarity) => pieces.filter(p => p.rarity === r && p.template === 'muscleBand').map(p => p.affixes[0]!.value);
        expect(Math.min(...plainStat('common'))).toBeGreaterThanOrEqual(5);
        expect(Math.min(...plainStat('rare'))).toBeGreaterThan(Math.max(...plainStat('uncommon')));
        expect(Math.min(...plainStat('uncommon'))).toBeGreaterThan(Math.max(...plainStat('common')));
    });

    it('never offers the Giant\'s Belt, and a kit that holds one keeps it (doc 64 §9.4, #6467)', () => {
        // An army bout is N v N: nobody is ever outnumbered two to one.
        expect(OFFERED_KIT_TEMPLATES.map(t => t.id)).not.toContain('giantsBelt');
        expect(KIT_TEMPLATES.map(t => t.id)).toContain('giantsBelt');
        for (const rarity of ['common', 'uncommon', 'rare'] as const) {
            const prng = mulberry32(11);
            for (let i = 0; i < 300; i++) expect(rollKitPiece(prng, `g${i}`, rarity).template).not.toBe('giantsBelt');
        }
        const held = makePiece('kept', 'giantsBelt', 'common', { value: C.pieceRolls.titan.common[0] });
        expect(held?.affixes).toEqual([{ kind: 'titanPct', value: C.pieceRolls.titan.common[0] }]);
    });

    it('is deterministic in its stream', () => {
        expect(rollKitPiece(mulberry32(5), 'a')).toEqual(rollKitPiece(mulberry32(5), 'a'));
    });

    it('teaches only moves the pit can use', () => {
        for (const move of C.tutorMoves) {
            expect(pitMoveUsable(move)).toBe(true);
            expect(getPMDMove(move).category).not.toBe('Status');
        }
    });

    it('rebuilds a piece from its template, and refuses one its template cannot roll', () => {
        expect(makePiece('a', 'muscleBand', 'rare', { value: 25 })!.affixes).toEqual([{ kind: 'atkPct', value: 25 }]);
        // Clamped into the rarity's roll.
        expect(makePiece('a', 'muscleBand', 'common', { value: 90 })!.affixes[0]!.value).toBe(C.pieceRolls.stat.common[1]);
        expect(makePiece('a', 'sacredAsh', 'common')).toBeNull();
        expect(makePiece('a', 'nope', 'rare')).toBeNull();
        expect(makePiece('a', 'tm', 'uncommon', { param: 'Splash' })).toBeNull();
        expect(makePiece('a', 'typeBoost', 'rare', { value: 50, param: 'Fire' })!.name).toBe('story.colosseum.piece.typeBoost.items.charcoal');
    });
});

describe('an offer never repeats a piece (owner, 2026-10-27)', () => {
    it('an offer of three is always three different pieces, over thousands of offers', () => {
        for (let seed = 0; seed < 3000; seed++) {
            const offer = rollOffer(mulberry32(seed), 3, i => `s${i}`);
            expect(new Set(offer.map(pieceSignature)).size).toBe(offer.length);
        }
    });

    it('keeps out what it is told to: the other offer, and the kit\'s unique effects', () => {
        const kit = [makePiece('k', 'focusSash', 'uncommon')!, makePiece('m', 'muscleBand', 'common', { value: 8 })!];
        const exclude = uniqueSignatures(kit);
        expect([...exclude]).toEqual([pieceSignature(kit[0]!)]);
        for (let seed = 0; seed < 2000; seed++) {
            const offer = rollOffer(mulberry32(seed), 4, i => `k${i}`, { exclude });
            expect(offer.some(p => p.template === 'focusSash')).toBe(false);
        }
    });

    it('the receipt\'s Spoils and stall offers are distinct, the Spoils keep out the kit\'s unique pieces, the stall sells no legendary', () => {
        const kit = [makePiece('k', 'quickClaw', 'uncommon')!];
        for (let seed = 0; seed < 500; seed++) {
            // Only what the offers read: the seed, the bout just played or next, and the kit.
            const r = { runSeed: seed, last: { bout: 1 }, run: { bout: 2, kit } } as unknown as ArmyReceipt;
            const spoils = armySpoilsOffer(r);
            const stall = armyStallOffer(r);
            for (const offer of [spoils, stall]) expect(new Set(offer.map(pieceSignature)).size).toBe(offer.length);
            expect(spoils.some(p => p.template === 'quickClaw')).toBe(false);
            expect(stall.some(p => p.rarity === 'legendary')).toBe(false);
        }
    });
});

describe('kitTotals', () => {
    const piece = (affixes: KitPiece['affixes']): KitPiece => ({ id: 'x', rarity: 'rare', affixes });

    it('sums a side and caps every stat', () => {
        const t = kitTotals(
            [piece([{ kind: 'atkPct', value: 50 }]), piece([{ kind: 'atkPct', value: 50 }]), piece([{ kind: 'regenPct', value: 30 }])],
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

    it('adds a Choice item to its stat, under the cap', () => {
        const band = makePiece('c', 'choiceBand', 'uncommon')!;
        expect(kitTotals([band], 3, 3).atkPct).toBe(C.choicePct);
        expect(kitTotals([band], 3, 3).spAtkPct).toBe(0);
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
        expect(machop.stats.combatBonuses?.atk).toBe(Math.round(machop.stats.atk * 0.04));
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
