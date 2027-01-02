import { vi } from 'vitest';

// A real TurnEngine wraps a Phaser EventEmitter in its EventBus; the shared
// factory stands in for the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { GridPosition } from '../../../../shared/types/grid';
import { gameplayRng, seedGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * Unstuck's last step in the real turn loop (owner 2027-01-02): the leader is
 * set down where there is a way to the stairs, when and only when nobody on
 * the team has one, and it is a turn like any other.
 *
 * `#` protected rock, `~` water, `S` the stairs, `o` an item, the rest ground.
 * The pocket is the two tiles at 7,3 and 8,3. The ground nearest it is the
 * row above the water (y 1) and the one below (y 5), and 9,1 has the item.
 */
const FLOOR = [
    '############',
    '#S.......o.#',
    '#.....~~~~.#',
    '#.....~..~.#',
    '#.....~~~~.#',
    '#..........#',
    '############',
];
const HERE: GridPosition = { x: 8, y: 3 };
const ground = (at: GridPosition) => '.So'.includes(FLOOR[at.y]?.[at.x] ?? '#');
const pocket = (at: GridPosition) => at.y === 3 && (at.x === 7 || at.x === 8);
const ashore = (at: GridPosition) => ground(at) && !pocket(at);

function body(speciesName: string, over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'player', speciesName, position: { ...HERE }, pokemonId: '0000', direction: 'left',
        stats: createEntityStats(speciesName, 20), moves: ['Tackle'], isPlayer: false, isAlly: false, statuses: [],
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        tickIdleWait: () => false,
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        warpTo(this: DungeonEntity, to: GridPosition) { this.position = { ...to }; },
        ...over,
    } as DungeonEntity;
}
const leading = (speciesName = 'Machop', over: Partial<DungeonEntity> = {}) => body(speciesName, { isPlayer: true, ...over });
const partner = (speciesName: string, position: GridPosition) =>
    body(speciesName, { id: 'ally', isAlly: true, isRosterMember: true, position });
const foe = (position: GridPosition) => body('Rattata', { id: 'enemy-0', position });

interface Opts { stairs?: boolean; bag?: string[]; party?: boolean; turns?: number }

function build(leader: DungeonEntity, others: DungeonEntity[] = [], opts: Opts = {}) {
    let turns = 0;
    /** Times the leader was asked for an action. */
    let asked = 0;
    const answers: EntityAction[] = [];
    leader.waitForAction = () => {
        asked++;
        return Promise.resolve(answers.shift() ?? { type: 'wait' });
    };
    const addMessage = vi.fn();
    const store = {
        dungeonActive: () => turns < (opts.turns ?? 1) && asked < 6,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        phase: () => 'player', setPhase: vi.fn(),
        belly: () => 100, depleteBelly: vi.fn(), setMaxBelly: vi.fn(),
        currentWeather: () => null, tickWeather: () => null,
        inventory: () => (opts.bag ?? []).map(itemKey => ({ itemKey, count: 1 })),
        leaderSwitchLocked: () => false,
        addMessage, addDamageTrace: vi.fn(), syncEntities: vi.fn(), markExplored: vi.fn(), setMinimapPois: vi.fn(),
        setOnShopCarpet: vi.fn(), terrainData: () => null, allyTacticFor: () => undefined, floorNumber: () => 9,
    };
    const grid = new EntityGrid();
    for (const entity of [leader, ...others]) grid.add(entity);
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) => {
                const ch = FLOOR[y]?.[x];
                if (ch === undefined) return undefined;
                return { type: ch === '#' ? 0 : ch === '~' ? 1 : 2, roomIndex: ch === '#' ? 0xff : 1, breakable: false, impassable: ch === '#' };
            },
        } as never,
        leader as never,
        {
            getStairLocations: () => (opts.stairs === false ? [] : [{ x: 1, y: 1 }]),
            getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [],
            getTileStateAt: (x: number, y: number) =>
                FLOOR[y]?.[x] === 'o' ? { hasItem: { itemKey: 'oran_berry', count: 1, pickedUp: false } }
                    : FLOOR[y]?.[x] === 'S' ? { hasStairs: {} } : undefined,
            isShopTileAt: () => false,
        } as never,
    );
    engine.setEnemies(others.filter(other => !other.isAlly));
    const internal = engine as unknown as {
        yieldFrame(): Promise<void>; delayMs(ms: number): Promise<void>; tileHandler: { checkTile(): unknown };
    };
    vi.spyOn(internal.tileHandler, 'checkTile').mockReturnValue({ type: 'none' });
    vi.spyOn(internal, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internal, 'delayMs').mockResolvedValue();
    const said = () => addMessage.mock.calls.map(([line]) => (typeof line === 'string' ? line : (line as { key: string }).key));
    return { engine, grid, answers, said, asked: () => asked, turns: () => turns };
}

/** Press Unstuck's last step once, in the real loop. */
async function come(leader: DungeonEntity, others: DungeonEntity[] = [], opts: Opts = {}) {
    const game = build(leader, others, opts);
    game.answers.push({ type: 'comeAshore' });
    await game.engine.run();
    return game;
}

afterEach(() => resetGameplayRng());

describe('a team with no way to the stairs', () => {
    it('the leader is set down on the nearest free ground with a way, for one turn', async () => {
        const leader = leading();
        const game = await come(leader);
        // Two tiles off, above or below: nothing with a way is nearer.
        expect(ashore(leader.position)).toBe(true);
        expect(Math.max(Math.abs(leader.position.x - HERE.x), Math.abs(leader.position.y - HERE.y))).toBe(2);
        expect(game.grid.getAt(leader.position)).toBe(leader);
        expect(game.said()).toContain('dungeon.log.unstuck.ashore');
        expect([game.asked(), game.turns()]).toEqual([1, 1]);
    });

    it('never onto an item, a body or the stairs: the next nearest is used', () => {
        const free = build(leading()).engine.ashoreTile()!;
        const taken = build(leading(), [foe(free)]).engine.ashoreTile()!;
        expect(taken).not.toEqual(free);
        for (const at of [free, taken]) expect('.'.includes(FLOOR[at.y][at.x]) && ashore(at)).toBe(true);
        expect(FLOOR[1][9]).toBe('o');
    });

    it('the same board gives the same tile, and no random number is drawn for it', () => {
        seedGameplayRng(7);
        const next = gameplayRng();
        seedGameplayRng(7);
        const tiles = [1, 2, 3].map(() => build(leading()).engine.ashoreTile());
        expect(new Set(tiles.map(at => `${at?.x},${at?.y}`)).size).toBe(1);
        expect(gameplayRng()).toBe(next);
    });

    it('a foe beside it does not hold it there when the floor is truly cut off', async () => {
        const leader = leading();
        await come(leader, [foe({ x: 7, y: 3 })]);
        expect(ashore(leader.position)).toBe(true);
    });

    it('a partner stuck with it stays: one is brought ashore, and that is the team\'s way', async () => {
        const mate = partner('Rattata', { x: 7, y: 3 });
        mate.waitForAction = () => Promise.resolve({ type: 'wait' });
        const leader = leading();
        const game = build(leader, [mate]);
        game.engine.bringAshore(game.engine.ashoreTile()!);
        expect(mate.position).toEqual({ x: 7, y: 3 });
        expect(game.engine.teamWay()).toEqual({ kind: 'leader' });
        expect(game.engine.ashoreTile()).toBeNull();
    });
});

describe('while anything is a way, nobody is moved and the turn is not spent', () => {
    it.each<[string, () => DungeonEntity, () => DungeonEntity[], Opts]>([
        ['a leader that swims', () => leading('Squirtle'), () => [], {}],
        ['a partner that flies', () => leading(), () => [partner('Pidgey', { x: 7, y: 3 })], {}],
        ['a partner already on the far side', () => leading(), () => [partner('Rattata', { x: 2, y: 3 })], {}],
        ['a Warp Seed in the bag', () => leading(), () => [], { bag: ['warp_seed'] }],
        ['a Slip Seed in the bag', () => leading(), () => [], { bag: ['slip_seed'] }],
        ['a floor with no stairs', () => leading(), () => [], { stairs: false }],
        // The doorway is a fight, not a floor with no way out.
        ['foes all round a leader on open ground', () => leading('Machop', { position: { x: 2, y: 2 } }),
            () => [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]].map(([x, y], i) =>
                body('Rattata', { id: `enemy-${i}`, position: { x, y } })), {}],
    ])('%s', async (_, leader, others, opts) => {
        const lead = leader();
        const from = { ...lead.position };
        const game = build(lead, others(), { ...opts, turns: 1 });
        expect(game.engine.ashoreTile()).toBeNull();
        game.answers.push({ type: 'comeAshore' });
        // Asked anyway (the board changed under the press): refused for free,
        // so the leader is asked again before the turn goes by.
        await game.engine.run();
        expect(game.said()).toContain('dungeon.log.unstuck.ashore-off');
        expect(game.said()).not.toContain('dungeon.log.unstuck.ashore');
        expect(game.asked()).toBe(2);
        if (lead.stats.hp > 0) expect(lead.position).toEqual(from);
    });

    it('a mission\'s client that could swim out is not the team', () => {
        const client = partner('Squirtle', { x: 7, y: 3 });
        client.isRosterMember = undefined;
        expect(build(leading(), [client]).engine.teamWay()).toEqual({ kind: 'none' });
    });
});

describe('in a party the floor host orders it', () => {
    it('the action goes out with the tile, and the body waits for the order', async () => {
        const leader = leading();
        const game = build(leader);
        game.engine.mpRoundMode = () => true;
        const sent: EntityAction[] = [];
        game.engine.onPlayerActionCommitted = action => {
            sent.push(action);
            game.engine.halt();
        };
        game.answers.push({ type: 'comeAshore' });
        await game.engine.run();
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ type: 'comeAshore', targetPosition: game.engine.ashoreTile() });
        expect(leader.position).toEqual(HERE);
        game.engine.bringAshore(sent[0].targetPosition!);
        expect(ashore(leader.position)).toBe(true);
    });
});
