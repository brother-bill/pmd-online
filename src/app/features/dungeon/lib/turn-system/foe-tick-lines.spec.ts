import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { logLine, toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { foeTickLine } from './foe-tick-lines';
import { TurnEngine, type WorldPhaseScope } from './turn-engine';

function foe(id: string, extra: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Rattata', 10);
    stats.maxHp = 200;
    stats.hp = 200;
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        isEnemy: true,
        // The affliction with the shortest beat, so a few rounds log several ticks
        statuses: [{ type: 'badPoison', turnsLeft: 1000 }],
        // The floor clears a fainted body off the board
        destroy: () => undefined,
        ...extra,
    } as unknown as DungeonEntity;
}

const BURN = logLine('dungeon.log.status.burn.hurt', { name: 'Rattata', amount: 3 });

describe('which of a foe’s ticks may fold (doc 69 §5.3)', () => {
    it('marks a wild Pokémon’s, by floor and body', () => {
        expect(foeTickLine(BURN, foe('enemy-4'), 2, false)).toEqual({ ...BURN, tickOf: '2/enemy-4' });
    });

    it.each([
        ['a boss', foe('boss-0', { isBoss: true }), BURN, false],
        ['a boss under a wild id', foe('enemy-0', { isBoss: true }), BURN, false],
        ['a boss’s crew', foe('boss-1'), BURN, false],
        ['an outlaw', foe('outlaw-7'), BURN, false],
        ['a teammate', foe('enemy-0', { isAlly: true }), BURN, false],
        ['a tick that knocks it out', foe('enemy-0'), BURN, true],
        ['a line that is not damage', foe('enemy-0'), logLine('dungeon.log.status.burn.expired', { name: 'Rattata' }), false],
        ['Leech Seed, which names the seeder', foe('enemy-0'), logLine('dungeon.log.status.leechSeed.sapped', { name: 'Rattata', seeder: 'Bulbasaur', amount: 3 }), false],
    ])('leaves %s alone', (_what, entity, line, knockedOut) => {
        expect(foeTickLine(line, entity, 1, knockedOut)).toBe(line);
    });
});

const POISON = 'dungeon.log.status.poison.hurt';
/** Room for three beats. */
const ROUNDS = BALANCE.statusDot.badPoison.everyTurns * 3;

describe('the floor’s clock marks the ticks it logs', () => {
    /** The log of `rounds` shared rounds over `enemies`. */
    async function run(enemies: DungeonEntity[], rounds: number) {
        const log: LogLine[] = [];
        const store = {
            belly: () => 100,
            depleteBelly: vi.fn(),
            tickWeather: () => null,
            turnNumber: () => 1,
            floorNumber: () => 3,
            currentWeather: () => null,
            inventory: () => [],
            allyTactic: () => 'normal' as const,
            addMessage: (key: string | LogLine, params?: LogParams) => void log.push(toLogLine(key, params)),
            syncEntities: vi.fn(),
            setPhase: vi.fn(),
        };
        const player = { ...foe('player'), isPlayer: true, isEnemy: false, statuses: [], position: { x: 1, y: 1 } };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => null } as never,
            player as never,
            {} as never,
        );
        const internals = engine as never as {
            enemies: DungeonEntity[];
            running: boolean;
            processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
            faintOnFloorClock(enemy: DungeonEntity, line: LogLine): Promise<void>;
        };
        internals.enemies = enemies;
        internals.running = true;
        internals.faintOnFloorClock = async (enemy, line) => {
            enemy.stats.hp = 0;
            log.push(line);
        };
        for (let i = 0; i < rounds; i++) await internals.processWorldPhase('shared');
        return log;
    }

    it('a wild foe’s poison carries its mark, a boss’s does not', async () => {
        const wild = await run([foe('enemy-0')], ROUNDS);
        expect(wild.length).toBeGreaterThan(1);
        expect(wild.every(line => line.key === POISON && line.tickOf === '3/enemy-0')).toBe(true);
        const boss = await run([foe('boss-0', { isBoss: true })], ROUNDS);
        expect(boss.length).toBeGreaterThan(1);
        expect(boss.some(line => line.tickOf !== undefined)).toBe(false);
    });

    it('the tick that knocks it out stands on its own, right before the faint', async () => {
        const dying = foe('enemy-0');
        const perBeat = (await run([foe('enemy-0')], ROUNDS))[0].params!['amount'] as number;
        dying.stats.hp = perBeat * 2;
        const log = await run([dying], ROUNDS);
        expect(log.map(line => [line.key, line.tickOf])).toEqual([
            [POISON, '3/enemy-0'],
            [POISON, undefined],
            ['dungeon.log.combat.fainted', undefined],
        ]);
    });
});
