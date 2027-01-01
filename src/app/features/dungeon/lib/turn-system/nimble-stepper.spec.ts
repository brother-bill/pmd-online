import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { BALANCE } from '../../../../shared/config/balance.config';
import { DANGER_RANGE_TILES } from '../../../multiplayer/lib/floor-state';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { TurnEngine } from './turn-engine';

/**
 * Nimble Stepper (doc 112 §8): while a foe of a stronger species is near, one
 * extra step a turn, before the turn's own action. The real run loop drives
 * every case; strikes, input and walks are fakes, so what is read is who the
 * loop gave an action to, and when.
 */
const feature = BALANCE.lastIqSkills as { enabled: boolean };
const shipped = feature.enabled;
beforeEach(() => void (feature.enabled = true));
afterEach(() => void (feature.enabled = shipped));

const SWING: EntityAction = { type: 'attack', direction: 'right' };
const WAIT: EntityAction = { type: 'wait' };
const to = (x: number, y: number): EntityAction => ({ type: 'move', direction: 'right', targetPosition: { x, y } });

interface Setup {
    rounds?: number;
    leader: EntityAction[];
    /** Who has the skill. */
    nimble?: ('player' | 'ally')[];
    over?: Partial<DungeonEntity['stats']>;
    statuses?: DungeonEntity['statuses'];
    foe?: string;
    foeAt?: GridPosition;
    passive?: boolean;
    /** The partner's answers, when there is one; then it waits. */
    ally?: EntityAction[];
}

function play(setup: Setup) {
    let turns = 0;
    const log: string[] = [];
    const lines: string[] = [];
    const nimble = setup.nimble ?? ['player'];
    const store = {
        dungeonActive: () => turns < (setup.rounds ?? 1),
        turnNumber: () => turns,
        advanceTurn: () => { log.push('world'); turns++; },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTactic: () => 'normal' as const,
        addMessage: (key: string) => void lines.push(key),
    };
    const body = (id: string, species: string, position: GridPosition, script: EntityAction[]) => ({
        id, speciesName: species, pokemonId: '0000', position: { ...position }, direction: 'right' as const,
        stats: {
            ...createEntityStats(species, 10), hp: 999, maxHp: 999,
            ...(nimble.includes(id as never) ? { iq: 900, iqGroup: 'D', iqSkillsOff: ['Quick Striker', 'Extra Striker'] } : {}),
        },
        moves: ['Tackle'], isPlayer: id === 'player', isAlly: id === 'ally',
        statuses: [] as NonNullable<DungeonEntity['statuses']>,
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            const action = script.shift() ?? WAIT;
            log.push(`${id} ${action.type}`);
            return Promise.resolve(action);
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        destroy: vi.fn(),
    });
    const leader = body('player', 'Pikachu', { x: 5, y: 5 }, [...setup.leader]);
    Object.assign(leader.stats, setup.over);
    leader.statuses = setup.statuses ?? [];
    const grid = new EntityGrid();
    grid.add(leader as never);
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined, monsterHouseArmed: () => false,
        } as never,
    );
    const ally = setup.ally && body('ally', 'Pikachu', { x: 5, y: 6 }, [...setup.ally]);
    if (ally) grid.add(ally as never);
    const foe = Object.assign(body('foe', setup.foe ?? 'Dialga', setup.foeAt ?? { x: 9, y: 5 }, []), { isPassive: setup.passive });
    grid.add(foe as never);
    engine.setEnemies([foe as never]);
    const internals = engine as unknown as {
        tileHandler: { checkTile(): unknown };
        yieldFrame(): Promise<void>;
        delayMs(ms: number): Promise<void>;
        executeLinkedChain(action: EntityAction): Promise<void>;
        performEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
    };
    vi.spyOn(internals.tileHandler, 'checkTile').mockReturnValue({ type: 'none' });
    vi.spyOn(internals, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internals, 'delayMs').mockResolvedValue();
    vi.spyOn(internals, 'executeLinkedChain').mockResolvedValue();
    vi.spyOn(internals, 'performEntityAttack').mockImplementation(async e => void log.push(`${e.id} swings`));
    return engine.run().then(() => ({
        log, lines, leader, ally,
        /** What the loop asked of one body, the foe's turns left out. */
        of: (id: string) => log.filter(entry => entry.startsWith(id) || entry === 'world'),
    }));
}

describe('the leader', () => {
    it('steps, then acts, and the foe and the world get one turn', async () => {
        const { log, leader } = await play({ leader: [to(6, 5), SWING] });
        expect(log).toEqual(['player move', 'player attack', 'foe wait', 'world']);
        expect(leader.position).toEqual({ x: 6, y: 5 });
    });

    it('can step twice, and never three times', async () => {
        const { of } = await play({ rounds: 2, leader: [to(6, 5), to(7, 5), to(7, 6), to(7, 7)] });
        expect(of('player')).toEqual(['player move', 'player move', 'world', 'player move', 'player move', 'world']);
    });

    it('has its whole turn in any other action', async () => {
        for (const action of [SWING, WAIT]) {
            const { of } = await play({ leader: [action, to(6, 5)] });
            expect(of('player')).toEqual([`player ${action.type}`, 'world']);
        }
    });

    it('is told once a floor', async () => {
        const { lines } = await play({ rounds: 3, leader: [] });
        expect(lines.filter(key => key === 'dungeon.log.iq.nimble-stepper')).toHaveLength(1);
    });

    it('gets it on top of the actions its speed gives', async () => {
        const { of } = await play({ over: { travelSpeed: 2 }, leader: [SWING, to(6, 5), SWING] });
        expect(of('player')).toEqual(['player attack', 'player move', 'player attack', 'world']);
    });

    const NO_STEP: Record<string, Partial<Setup>> = {
        'a weaker species': { foe: 'Sunkern' },
        'an equal species': { foe: 'Pikachu' },
        'a foe six tiles away': { foeAt: { x: 11, y: 5 } },
        'a calm shopkeeper': { passive: true },
        'nobody with the skill': { nimble: [] },
        'the skill switched off': { over: { iqSkillsOff: ['Quick Striker', 'Extra Striker', 'Nimble Stepper'] } },
        'a hold on its feet': { statuses: [{ type: 'immobilized', turnsLeft: 9 }] },
        'paralysis, which may take the turn': { statuses: [{ type: 'paralysis', turnsLeft: 9 }] },
    };
    for (const [name, setup] of Object.entries(NO_STEP)) {
        it(`gets no extra step: ${name}`, async () => {
            const { of, lines } = await play({ leader: [to(5, 4), SWING], ...setup });
            expect(of('player').filter(entry => entry !== 'world').length).toBeLessThanOrEqual(1);
            expect(lines).not.toContain('dungeon.log.iq.nimble-stepper');
        });
    }

    it('gets no extra step with the switch off', async () => {
        feature.enabled = false;
        const { of } = await play({ leader: [to(6, 5), SWING] });
        expect(of('player')).toEqual(['player move', 'world']);
    });

    it('steps at five tiles exactly', async () => {
        const { of } = await play({ foeAt: { x: 10, y: 5 }, leader: [to(6, 5), SWING] });
        expect(of('player')).toEqual(['player move', 'player attack', 'world']);
    });
});

describe('a partner', () => {
    it('steps before the leader acts, then takes its turn', async () => {
        const { of, ally } = await play({ nimble: ['ally'], leader: [WAIT], ally: [to(6, 6), to(7, 6)] });
        expect(of('ally')).toEqual(['ally move', 'ally move', 'world']);
        expect(ally!.position).toEqual({ x: 7, y: 6 });
    });

    it('never swings in place of the step', async () => {
        const { of } = await play({ nimble: ['ally'], leader: [WAIT], ally: [SWING, SWING] });
        expect(of('ally').filter(entry => entry === 'ally swings')).toHaveLength(1);
    });

    it('steps with a leader who has it too, and after one who acted instead', async () => {
        const both: Setup['nimble'] = ['player', 'ally'];
        const walked = await play({ nimble: both, leader: [to(6, 5), WAIT], ally: [to(6, 6), WAIT] });
        expect(walked.log).toEqual(['player move', 'ally move', 'player wait', 'foe wait', 'ally wait', 'world']);
        const swung = await play({ nimble: both, leader: [SWING], ally: [to(6, 6), WAIT] });
        expect(swung.log).toEqual(['player attack', 'ally move', 'foe wait', 'ally wait', 'world']);
    });

    it('that the leader traded places with had its step', async () => {
        const { of } = await play({ nimble: ['player', 'ally'], leader: [to(5, 6), WAIT], ally: [WAIT, to(6, 6)] });
        expect(of('ally')).toEqual(['ally wait', 'world']);
    });
});

it('is near only where a party charges a step to the round', () => {
    expect(BALANCE.lastIqSkills.nimbleStepperTiles).toBeLessThanOrEqual(DANGER_RANGE_TILES);
});
