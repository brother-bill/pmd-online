import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../app/shared/config/balance.config';
import {
    PARTNER_SCENARIOS,
    dudReason,
    moveKind,
    parseBoard,
    runPartnerScenario,
    runPartnerSeeds,
    type PartnerScenario,
} from './partner-fight-sim';

const scenario = (id: string): PartnerScenario => {
    const found = PARTNER_SCENARIOS.find(s => s.id === id);
    if (!found) throw new Error(`no scenario ${id}`);
    return found;
};

describe('partner fight sim', () => {
    it('reads a board: bodies, traps, the goal, rooms and corridors', () => {
        const board = parseBoard([
            '#########',
            '#...#####',
            '#@P1..^>#',
            '#...#####',
            '#########',
        ]);
        expect(board.leader).toEqual({ x: 1, y: 2 });
        expect(board.partner).toEqual({ x: 2, y: 2 });
        expect(board.foes).toEqual([{ x: 3, y: 2 }]);
        expect(board.traps).toEqual([{ pos: { x: 6, y: 2 }, revealed: true }]);
        expect(board.goal).toEqual({ x: 7, y: 2 });
        expect(board.walkable({ x: 4, y: 1 })).toBe(false);
        expect(board.roomIndex({ x: 2, y: 2 })).toBe(0);
        expect(board.roomIndex({ x: 5, y: 2 })).toBe(0xff);
        expect(() => parseBoard(['#@#'])).toThrow();
    });

    it('sorts moves into kinds and tells a wasted cast why', () => {
        expect(moveKind('Tackle')).toBe('damage');
        expect(moveKind('Thunder Wave')).toBe('status');
        expect(moveKind('Swords Dance')).toBe('buff');
        expect(moveKind('Synthesis')).toBe('heal');
        expect(moveKind(undefined)).toBe('regular');
        const miss = { hit: false, damage: 0, messages: [], targetDefeated: false, targetId: 'foe-1' };
        expect(dudReason('damage', [{ ...miss, hit: true, typeEffectiveness: 0 }], [])).toBe('immune');
        expect(dudReason('damage', [miss], [])).toBe('missed');
        expect(dudReason('buff', [], ['dungeon.log.stat.capped'])).toBe('already-up');
        expect(dudReason('status', [{ ...miss, hit: true }], [])).toBe('refused-status');
        expect(dudReason('damage', [{ ...miss, hit: true, damage: 4 }], [])).toBeNull();
    });

    it('gives identical metrics for the same seed', async () => {
        for (const s of PARTNER_SCENARIOS) {
            const a = await runPartnerScenario(s, { seed: 7 });
            const b = await runPartnerScenario(s, { seed: 7 });
            expect(b, s.id).toEqual(a);
        }
    });

    it('runs every scenario to an end within its cap on 3 seeds', async () => {
        for (const s of PARTNER_SCENARIOS) {
            for (let seed = 1; seed <= 3; seed++) {
                const m = await runPartnerScenario(s, { seed });
                expect(m.turns, `${s.id} seed ${seed}`).toBeLessThanOrEqual(s.turnCap ?? 60);
                expect(m.outcome, `${s.id} seed ${seed}: ${m.outcome} after ${m.turns}`).not.toBe('cap');
            }
        }
    });

    it('measures what each scenario is about', async () => {
        // Normal moves into a Ghost are halved, not blocked (#5647): nothing
        // the partner does to the Gastly is wasted, whether it swings the
        // typeless regular attack beside it or reaches with Quick Attack.
        const immune = (await runPartnerSeeds(scenario('immune-target'), 3)).summary;
        expect(immune.duds.immune).toBe(0);
        expect(immune.actions.regular + immune.actions.damage).toBeGreaterThan(0);
        expect(immune.partnerDamageDealt).toBeGreaterThan(0);
        // The partner declines Thunder Wave on the Ground foe (#5608), and
        // since Thunder Wave took its Explorers range (the foe in front, not
        // ten tiles) it casts only from the next tile: 7 casts in 60 seeds
        // and none in the first 20 (measured 2026-12-05), so 20 seeds would
        // be a coin toss.
        const status = (await runPartnerSeeds(scenario('status-kit'), 60)).summary;
        expect(status.actions.status).toBeGreaterThan(0);
        const walk = (await runPartnerSeeds(scenario('walk-away'), 3)).summary;
        expect(walk.maxDistance).toBeGreaterThan(0);
        const trap = (await runPartnerSeeds(scenario('trap-corridor'), 3)).summary;
        expect(trap.outcomes.escaped).toBe(3);
        expect(trap.trapsSprung).toBeGreaterThan(0);
        const heal = (await runPartnerSeeds(scenario('low-hp-heal'), 3)).summary;
        expect(heal.partnerDamageTaken + heal.partnerDamageDealt).toBeGreaterThan(0);
    });

    it('counts a partner self buff, and never one cast beside a foe (#5608)', async () => {
        for (const id of ['self-buff', 'buff-kit']) {
            const { runs, summary } = await runPartnerSeeds(scenario(id), 6);
            expect(summary.buffsBesideFoe, id).toBe(0);
            expect(runs.every(m => m.buffsBesideFoe === 0), id).toBe(true);
            expect(summary.damagePerPartnerTurn, id).toBeGreaterThan(0);
        }
        const buff = (await runPartnerSeeds(scenario('self-buff'), 6)).summary;
        expect(buff.actions.buff).toBeGreaterThan(0);
    });

    it('keeps the partner out of the crowd pocket under "Go after foes" (#5608)', async () => {
        // The rule off (`allyCrowdFoes` out of reach) is the partner from
        // before it: it walked into the pocket and fainted there.
        const pocket = scenario('crowd-pocket');
        const seeds = 20;
        const shipped = BALANCE.allyCrowdFoes;
        (BALANCE as { allyCrowdFoes: number }).allyCrowdFoes = Number.POSITIVE_INFINITY;
        let baseline;
        try {
            baseline = (await runPartnerSeeds(pocket, seeds, 'go-after-foes')).summary;
        } finally {
            (BALANCE as { allyCrowdFoes: number }).allyCrowdFoes = shipped;
        }
        const guarded = (await runPartnerSeeds(pocket, seeds, 'go-after-foes')).summary;
        expect(guarded.partnerDamageTaken).toBeLessThan(baseline.partnerDamageTaken);
        expect(guarded.partnerFaintRate).toBeLessThan(baseline.partnerFaintRate);
        expect(guarded.turns).toBeLessThanOrEqual(baseline.turns * 1.05);
    });

    it('keeps a partner that lost the leader on his route (the leash, Discord pass dec7)', async () => {
        // Before the leash the partner walked into the spur and out again
        // until the cap (200 of 200 seeds), and brawled beside the corridor
        // mouth while the leader walked 12 tiles off.
        const spur = (await runPartnerSeeds(scenario('corridor-spur'), 3)).summary;
        expect(spur.outcomes.escaped).toBe(3);
        const brawl = (await runPartnerSeeds(scenario('brawl-behind'), 6)).summary;
        expect(brawl.maxDistance).toBeLessThanOrEqual(BALANCE.allyLeashTiles);
    });

    it('honors the order it is given', async () => {
        const m = await runPartnerScenario(scenario('mixed-types'), { seed: 1, tactic: 'avoid-trouble' });
        expect(m.tactic).toBe('avoid-trouble');
        expect(m.partnerDamageDealt).toBe(0);
    });
});
