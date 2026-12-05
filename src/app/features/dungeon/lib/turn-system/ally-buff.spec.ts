import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { EnemyAI } from './enemy-ai';
import { TurnEngine } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { isMoveImplemented, SELF_ATTACK_BOOSTS } from './move-support';
import { getPMDMove, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { AllyTactic } from './ally-tactics';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The partner's buff rung (#5608, `EnemyAI.tryAllyBuff`): a self stat boost
 * cast while a foe closes in on the partner, never with one adjacent, never
 * for a foe the leader meets first, never past the cap, never for the wrong
 * category, never at low HP, and never by an enemy.
 *
 * Over the REAL store and engine as the AI's context, so the move gate the
 * rung asks (`canEntityUseMove`) is the one the floor uses. One open 8x5
 * room: the leader at (1,2), beside the partner at (2,2) (a partner under
 * the default order regroups before it looks for a foe, so the leader
 * stands next to it). The approaching foe is
 * three tiles off at (5,3), off every straight line from the partner, so
 * no ranged move reaches it and the turn is the setup turn.
 */

const PARTNER = 'roster-partner';
const TURNS = 60;
const inRoom = (p: GridPosition) => p.x >= 0 && p.x < 8 && p.y >= 0 && p.y < 5;

function body(
    id: string,
    at: GridPosition,
    opts: { species: string; moves: string[]; isPlayer?: boolean; isAlly?: boolean },
): DungeonEntity {
    return {
        id,
        speciesName: opts.species,
        pokemonId: '0004',
        position: { ...at },
        direction: 'right',
        stats: createEntityStats(opts.species, 20),
        moves: [...opts.moves],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

function world(opts: {
    moves: string[];
    species?: string;
    foes?: GridPosition[];
    partnerIsEnemy?: boolean;
    /** The partner's order (default the shipped default, "Let's go together"). */
    tactic?: AllyTactic;
    /** Where the partner starts (default (2,2), beside the leader). */
    partnerAt?: GridPosition;
}) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();
    const leader = body('player', { x: 1, y: 2 }, { species: 'Squirtle', moves: ['Tackle'], isPlayer: true });
    if (opts.tactic) store.setAllyTactic(PARTNER, opts.tactic);
    const partner = body(opts.partnerIsEnemy ? 'enemy-buffer' : PARTNER, opts.partnerAt ?? { x: 2, y: 2 }, {
        species: opts.species ?? 'Charmander',
        moves: opts.moves,
        isAlly: !opts.partnerIsEnemy,
    });
    const foes = (opts.foes ?? [{ x: 5, y: 3 }]).map((at, i) =>
        body(`enemy-${i + 1}`, at, { species: 'Rattata', moves: ['Tackle'] }),
    );

    const grid = new EntityGrid();
    grid.add(leader);
    grid.add(partner);
    for (const foe of foes) grid.add(foe);
    const engine = new TurnEngine(
        store,
        grid,
        // Floor (2) inside the room, nothing outside it.
        { getTileAt: (x: number, y: number) => (inRoom({ x, y }) ? { type: 2, roomIndex: 0 } : null) } as never,
        leader as never,
        // No traps, items or shop on the floor: the walk toward the foe
        // reads these and nothing on them matters here.
        {
            getTileStateAt: () => undefined,
            isShopTileAt: () => false,
            isMonsterHouseAt: () => false,
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(inRoom);
    const enemies = (engine as never as { enemies: DungeonEntity[] }).enemies;
    if (opts.partnerIsEnemy) enemies.push(partner);
    else enemies.push(...foes);
    return { engine, partner, foes };
}

function decisions(engine: TurnEngine, partner: DungeonEntity, turns = TURNS): EntityAction[] {
    const out: EntityAction[] = [];
    for (let i = 0; i < turns; i++) out.push(EnemyAI.decide(partner, engine));
    return out;
}

const cast = (actions: EntityAction[], move: string) =>
    actions.filter(a => a.type === 'attack' && a.moveName === move).length;

beforeEach(() => seedGameplayRng(20261204));

describe('partner buff rung — when it casts', () => {
    it('casts Swords Dance with a foe 3 tiles off and none adjacent, at about allyBuffShare', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'] });
        const actions = decisions(w.engine, w.partner);
        const swords = cast(actions, 'Swords Dance');
        expect(swords).toBeGreaterThan(TURNS * BALANCE.allyBuffShare * 0.5);
        expect(swords).toBeLessThan(TURNS * Math.min(1, BALANCE.allyBuffShare * 1.5));
        // The turns it did not buff, it stayed with the leader at (1,2)
        // ("Let's go together" never closes on a foe outside its
        // engagement set): no swing, and no step off his side.
        expect(actions.filter(a => a.type === 'attack' && a.moveName !== 'Swords Dance')).toHaveLength(0);
        for (const a of actions.filter(a => a.type === 'move')) {
            expect(Math.max(Math.abs(a.targetPosition!.x - 1), Math.abs(a.targetPosition!.y - 2))).toBeLessThanOrEqual(1);
        }
    });

    it('casts Nasty Plot for a special attacker', () => {
        const w = world({ moves: ['Nasty Plot', 'Ember'] });
        expect(cast(decisions(w.engine, w.partner), 'Nasty Plot')).toBeGreaterThan(0);
    });

    it('casts Growth for either category, raising the stage the best move uses', () => {
        const physical = world({ moves: ['Growth', 'Scratch'] });
        physical.partner.stats.statStages.spAtk = 20;
        expect(cast(decisions(physical.engine, physical.partner), 'Growth')).toBeGreaterThan(0);

        const special = world({ moves: ['Growth', 'Ember'] });
        special.partner.stats.statStages.atk = 20;
        expect(cast(decisions(special.engine, special.partner), 'Growth')).toBeGreaterThan(0);
    });
});

describe('partner buff rung — when it does not', () => {
    it('never with a foe adjacent', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], foes: [{ x: 3, y: 2 }] });
        const actions = decisions(w.engine, w.partner);
        expect(cast(actions, 'Swords Dance')).toBe(0);
        // The swing: Scratch, or the regular attack it ties with (a
        // partner's tie goes to the one that spends no PP, ally-move-scoring).
        expect(actions.every(a => a.type === 'attack' && (a.moveName === 'Scratch' || a.moveName === undefined))).toBe(true);
    });

    it('never with a foe adjacent while another approaches', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], foes: [{ x: 5, y: 3 }, { x: 2, y: 3 }] });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it.each(['go-after-foes', 'group-safety'] as const)(
        'under %s, never for a foe nearer the leader than the partner (the leader\'s fight, joined instead)',
        tactic => {
            // (0,1) is beside the leader at (1,2) and two tiles from the partner.
            const w = world({ moves: ['Swords Dance', 'Scratch'], foes: [{ x: 0, y: 1 }], tactic });
            expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
        },
    );

    it('under go-after-foes, casts with a foe 3 tiles off wherever the leader stands', () => {
        // The partner two tiles from the leader: that order keeps no one close.
        const w = world({ moves: ['Swords Dance', 'Scratch'], tactic: 'go-after-foes', partnerAt: { x: 3, y: 2 }, foes: [{ x: 6, y: 3 }] });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBeGreaterThan(0);
    });

    it('never past the cap', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'] });
        w.partner.stats.statStages.atk = BALANCE.allyBuffMaxStage;
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('stops once a cast reaches the cap', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'] });
        let casts = 0;
        for (let i = 0; i < TURNS; i++) {
            const action = EnemyAI.decide(w.partner, w.engine);
            if (action.type === 'attack' && action.moveName === 'Swords Dance') {
                casts++;
                // Swords Dance is +2 mainline stages: four on the PMD scale.
                w.partner.stats.statStages.atk = Math.min(
                    20,
                    w.partner.stats.statStages.atk + 2 * BALANCE.pmdStagesPerMainlineStage,
                );
            }
        }
        expect(casts).toBe(1);
    });

    it('a special attacker skips Swords Dance', () => {
        const w = world({ moves: ['Swords Dance', 'Ember'] });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('a physical attacker skips Nasty Plot', () => {
        const w = world({ moves: ['Nasty Plot', 'Scratch'] });
        expect(cast(decisions(w.engine, w.partner), 'Nasty Plot')).toBe(0);
    });

    it('never under allyBuffMinHp', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'] });
        w.partner.stats.hp = Math.ceil(w.partner.stats.maxHp * BALANCE.allyBuffMinHp) - 1;
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('never for a foe under allyStatusMinTargetHp (a nearly-downed foe is worth a hit, not setup)', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'] });
        w.foes[0]!.stats.hp = Math.max(1, Math.ceil(w.foes[0]!.stats.maxHp * BALANCE.allyStatusMinTargetHp) - 1);
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('never for a foe beyond allyBuffFoeRange', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], foes: [{ x: 2 + BALANCE.allyBuffFoeRange + 1, y: 3 }] });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('never with no damaging move to boost', () => {
        const w = world({ moves: ['Swords Dance', 'Growl'] });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('never by an enemy (EnemyAI.mayChoose still refuses the move)', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], partnerIsEnemy: true, foes: [] });
        // An enemy carrying Swords Dance, two tiles from the leader at
        // (1,2) with nothing adjacent: the partner's setup turn, on the
        // other side.
        w.partner.position = { x: 3, y: 3 };
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
        expect(EnemyAI.mayChoose('Swords Dance')).toBe(false);
    });
});

describe('partner buff rung — "Let\'s go together" (#2277)', () => {
    // The foe at (5,3) is outside the engagement set (beside neither the
    // partner nor the leader), so the partner fights it not at all: it may
    // only spend a turn buffing for it, and only without leaving the leader.

    it('casts beside a leader who stands still, and otherwise stays with him', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], tactic: 'together' });
        const actions = decisions(w.engine, w.partner);
        expect(cast(actions, 'Swords Dance')).toBeGreaterThan(0);
        // Never a step toward the foe: every move it makes is a follow.
        expect(actions.filter(a => a.type === 'attack' && a.moveName !== 'Swords Dance')).toHaveLength(0);
    });

    it('never when it is not beside the leader: it walks back to him instead', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], tactic: 'together', partnerAt: { x: 3, y: 2 } });
        const action = EnemyAI.decide(w.partner, w.engine);
        expect(action.type).toBe('move');
        expect(Math.abs((action.targetPosition?.x ?? 99) - 1)).toBeLessThanOrEqual(1);
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });

    it('never on a round the leader stepped away: it follows him', () => {
        const w = world({ moves: ['Swords Dance', 'Scratch'], tactic: 'together' });
        // The leader walked off (2,1) this round, so standing still would
        // drop behind him.
        vi.spyOn(w.engine, 'leaderVacatedTile').mockReturnValue({ x: 2, y: 1 });
        expect(cast(decisions(w.engine, w.partner), 'Swords Dance')).toBe(0);
    });
});

describe('SELF_ATTACK_BOOSTS', () => {
    const dexKey = { atk: 'atk', spAtk: 'spa' } as const;

    it.each(Object.entries(SELF_ATTACK_BOOSTS))(
        '%s raises exactly the stages its row names, on its user, and costs nothing',
        (name, stages) => {
            const dex = pmdGenerations.get(9).moves.get(name);
            expect(dex?.category).toBe('Status');
            expect(getPMDMove(name).range).toBe('self');
            expect(isMoveImplemented(name)).toBe(true);
            const boosts = (dex?.boosts ?? {}) as Record<string, number>;
            for (const stage of ['atk', 'spAtk'] as const) {
                const raised = (boosts[dexKey[stage]] ?? 0) > 0;
                expect(raised).toBe(stages.includes(stage));
            }
            expect(Object.values(boosts).every(n => n > 0)).toBe(true);
        },
    );

    it('leaves the Colosseum moveset builder\'s answer alone', () => {
        for (const name of Object.keys(SELF_ATTACK_BOOSTS)) {
            expect(EnemyAI.mayChoose(name)).toBe(false);
        }
    });
});
