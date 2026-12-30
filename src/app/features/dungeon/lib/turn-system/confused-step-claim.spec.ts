import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { RangeResolver } from './range-resolver';
import { createEntityStats } from './entity-stats-factory';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';

/**
 * A player's report (2026-12-29): a line move sometimes passes through a
 * Pokémon standing right in front. Foes decide one after another and then
 * step together, so each one's tile is claimed as it decides. A confused
 * foe's stumble was checked against the board alone, not the claims, so it
 * could pick the tile another foe was stepping onto that same turn. The grid
 * refused the second step and the walk played all the same: the foe was drawn
 * on a tile it did not stand on, and a move aimed at it there hit nothing.
 *
 * The real run loop and the real confusion roll; the foes' wishes and the
 * drawing are scripted.
 */

const LEADER: GridPosition = { x: 3, y: 5 };
/** The tile right in front of the leader, which faces right. */
const FRONT: GridPosition = { x: 4, y: 5 };

/** A draw of 0 confuses the step and sends it the first way of the table. */
const STUMBLE = Object.keys(DIRECTION_OFFSETS)[0] as Direction8;
const same = (a: GridPosition, b: GridPosition) => a.x === b.x && a.y === b.y;

async function floor(travelSpeed: number) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();
    setGameplayRng(() => 0);

    const drawn = new Map<string, GridPosition>();
    const body = (id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity => {
        drawn.set(id, { ...at });
        return {
            id,
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { ...at },
            direction: 'right',
            stats: { ...createEntityStats('Rattata', 10), travelSpeed },
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
            statuses: [],
            waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
            // As `EnemyEntity` draws a step: the walk goes to the target tile.
            executeAction: action => {
                if (action.type === 'move' && action.targetPosition) drawn.set(id, { ...action.targetPosition });
                return Promise.resolve();
            },
            destroy: () => undefined,
            ...over,
        };
    };

    const leader = body('player', LEADER, { isPlayer: true, moves: ['Ember'] });
    leader.stats.travelSpeed = 1;
    // Both step once, on their first action, and stand still after it.
    const stepsOnce = (action: EntityAction) => {
        let left: EntityAction | undefined = action;
        return () => {
            const next = left ?? { type: 'wait' as const };
            left = undefined;
            return Promise.resolve<EntityAction>(next);
        };
    };
    const walker = body('enemy-0', { x: 5, y: 5 }, {
        waitForAction: stepsOnce({ type: 'move', direction: 'left', targetPosition: { ...FRONT } }),
    });
    const off = DIRECTION_OFFSETS[STUMBLE];
    const home = { x: FRONT.x - off.x, y: FRONT.y - off.y };
    const stumbler = body('enemy-1', home, {
        statuses: [{ type: 'confusion', turnsLeft: 9 }],
        waitForAction: stepsOnce({
            type: 'move',
            direction: 'right',
            targetPosition: { x: home.x + 1, y: home.y },
        }),
    });
    const foes = [walker, stumbler];

    const grid = new EntityGrid();
    for (const entity of [leader, ...foes]) grid.add(entity);
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
        leader as never,
        {
            getTileStateAt: () => undefined,
            isShopTileAt: () => false,
            isMonsterHouseAt: () => false,
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    const internals = engine as unknown as { yieldFrame(): Promise<void>; delayMs(ms: number): Promise<void> };
    vi.spyOn(internals, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internals, 'delayMs').mockResolvedValue();
    const announced: string[] = [];
    engine.onEnemyActed = (enemy, action) => {
        if (action.type === 'move') announced.push(enemy.id);
    };
    engine.setEnemies(foes);

    /** Asked at each of the leader's prompts, before it acts. */
    const prompts: { astray: string[]; drawnInFront: string[]; reached: string[] }[] = [];
    const script: EntityAction[] = [
        { type: 'wait' },
        { type: 'attack', moveName: 'Ember', direction: 'right' },
        { type: 'wait' },
    ];
    Object.assign(leader, {
        setConfusionRedirect: vi.fn(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        waitForAction: () => {
            const standing = foes.filter(foe => foe.stats.hp > 0);
            prompts.push({
                astray: standing.filter(foe => !same(drawn.get(foe.id)!, foe.position)).map(foe => foe.id),
                drawnInFront: standing.filter(foe => same(drawn.get(foe.id)!, FRONT)).map(foe => foe.id),
                reached: RangeResolver.findTargetsInRange(leader, 'Ember', engine).map(foe => foe.id),
            });
            const next = script.shift();
            if (script.length === 0) store.endDungeon();
            // The Ember of the second turn fells the foe that did step there.
            walker.stats.hp = Math.min(walker.stats.hp, 1);
            return Promise.resolve<EntityAction>(next ?? { type: 'wait' });
        },
    });
    await engine.run();
    return { prompts, announced, walker, stumbler, home };
}

describe('a confused foe never stumbles onto a tile another foe is stepping onto', () => {
    beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
    afterEach(() => {
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it.each([
        ['the normal round', 1],
        ['a speed sub-round', 2],
    ])('in %s, every foe is drawn where it stands', async (_round, travelSpeed) => {
        const { prompts, announced, walker, stumbler, home } = await floor(travelSpeed);

        expect(walker.position).toEqual(FRONT);
        expect(stumbler.position).toEqual(home);
        expect(prompts.map(prompt => prompt.astray)).toEqual([[], [], []]);
        // The refused step is not told to a party either.
        expect(announced).toEqual(['enemy-0']);
        expect(console.error).not.toHaveBeenCalled();
    });

    it('a line move reaches the foe drawn right in front, and none is drawn there once it fell', async () => {
        const { prompts, walker } = await floor(1);

        expect(walker.stats.hp).toBe(0);
        // The report: a foe drawn here, and a line that finds nobody.
        expect(prompts[2]).toMatchObject({ drawnInFront: [], reached: [] });
        expect(prompts[1]).toMatchObject({ drawnInFront: ['enemy-0'], reached: ['enemy-0'] });
    });
});
