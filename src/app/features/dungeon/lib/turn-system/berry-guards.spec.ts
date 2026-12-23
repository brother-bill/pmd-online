import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CRAFT_RECIPES } from '../../../../shared/config/craft-recipes.config';
import { ITEM_REGISTRY, describeItem, getItemDef } from '../../../../shared/config/item-registry';
import { BERRY_GUARDS, berryGuardBlocks, parkedBerryGuards, readBerryGuards, type BerryGuard } from '../../../../shared/lib/berry-guards/berry-guards';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { partyTargetRow } from '../../../../shared/lib/items/item-target';
import { resetGameplayRng } from '../../../../shared/lib/util/rng';
import type { StatusType } from '../../../../shared/types/status';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { PPTracker } from './pp-tracker';
import { peerPresenceStatuses } from './remote-peer-entity';
import { StatusEngine, statusRefused } from './status-engine';

/** The guards the cure berries leave (owner, 2026-12-23; doc 07 §6). */

const TURNS = BALANCE.berryGuardTurns;
const BERRIES: readonly (readonly [string, BerryGuard])[] = [
    ['pecha_berry', 'poisonGuard'],
    ['cheri_berry', 'paralysisGuard'],
    ['chesto_berry', 'sleepGuard'],
    ['rawst_berry', 'burnGuard'],
    ['aspear_berry', 'freezeGuard'],
    ['lum_berry', 'lumGuard'],
];

afterEach(() => resetGameplayRng());

function body(id = 'player', overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: createEntityStats('Rattata', 20),
        moves: ['Tackle'],
        isPlayer: id === 'player',
        isAlly: id.startsWith('ally'),
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

function harness(allies: DungeonEntity[] = []) {
    const log: LogLine[] = [];
    let draws = 0;
    const engine = new StatusEngine(() => {
        draws++;
        return 0;
    });
    const store = {
        inventory: () => Object.keys(ITEM_REGISTRY).map(itemKey => ({ itemKey, count: 9 })),
        removeFromInventory: () => undefined,
        restoreBelly: () => 0,
        terrainData: () => null,
    } as unknown as DungeonTurnStore;
    const say = (key: string | LogLine, params?: LogLine['params']): void => void log.push(typeof key === 'string' ? logLine(key, params) : key);
    const context = {
        addMessage: say,
        getEntityAt: () => undefined,
        isWalkable: () => true,
        getAllAllies: () => allies,
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    const handler = new ItemUseHandler(store, new PPTracker(), engine);
    return {
        engine,
        say,
        log,
        draws: () => draws,
        eat: (item: string, eater: DungeonEntity, targetId?: string) => handler.useItem(item, eater, context, targetId),
    };
}

const turnsOf = (entity: DungeonEntity, type: StatusType) => entity.statuses?.find(s => s.type === type)?.turnsLeft;
const types = (entity: DungeonEntity) => (entity.statuses ?? []).map(s => s.type);

describe('a cure berry guards its eater', () => {
    it('every berry that cures is in the table, and guards what it cures', () => {
        const curing = Object.values(ITEM_REGISTRY).filter(item => item.category === 'berry' && item.effect.kind === 'cure-status');
        expect(curing.map(item => item.id).sort()).toEqual(BERRIES.map(([id]) => id).sort());
        for (const [id, guard] of BERRIES) {
            const effect = getItemDef(id)!.effect;
            if (effect.kind !== 'cure-status') throw new Error(id);
            expect(effect.guard, id).toBe(guard);
            if (effect.statuses !== 'all') expect(BERRY_GUARDS[guard], id).toEqual(expect.arrayContaining(effect.statuses));
        }
        expect(BERRY_GUARDS.lumGuard).toContain('confusion');
    });

    it.each(BERRIES)('%s: cures, then refuses each condition for the whole count, and no longer', async (item, guard) => {
        const h = harness();
        const eater = body();
        const [first] = BERRY_GUARDS[guard];
        h.engine.apply(eater, first);
        const before = h.draws();
        await h.eat(item, eater);
        expect(types(eater)).toEqual([guard]);
        expect(h.draws(), 'a berry moves no seeded draw').toBe(before);
        expect(h.log.at(-1)!.key).toBe(`dungeon.log.status.${guard}.applied`);

        // A sleep just cured is refused until the next turn anyway.
        eater.stats.statusRecovery = undefined;
        for (const type of BERRY_GUARDS[guard]) expect(statusRefused(eater, type), type).toBe(true);
        for (let turn = 1; turn < TURNS; turn++) h.engine.tick(eater, h.say);
        expect(turnsOf(eater, guard)).toBe(1);
        expect(h.engine.apply(eater, first)).toBe(false);

        h.engine.tick(eater, h.say);
        expect(types(eater)).toEqual([]);
        expect(h.log.at(-1)!.key).toBe(`dungeon.log.status.${guard}.expired`);
        expect(h.engine.apply(eater, first)).toBe(true);
    });

    it('guards against its own condition alone', async () => {
        const h = harness();
        const eater = body();
        await h.eat('pecha_berry', eater);
        expect(h.engine.apply(eater, 'burn')).toBe(true);
    });

    it('a second one starts the count again and never adds up', async () => {
        const h = harness();
        const eater = body();
        await h.eat('cheri_berry', eater);
        for (let turn = 0; turn < 40; turn++) h.engine.tick(eater);
        expect(turnsOf(eater, 'paralysisGuard')).toBe(TURNS - 40);
        await h.eat('cheri_berry', eater);
        expect(types(eater)).toEqual(['paralysisGuard']);
        expect(turnsOf(eater, 'paralysisGuard')).toBe(TURNS);
    });

    it('with nothing to cure it is eaten for the guard, and the log does not say nothing happened', async () => {
        const h = harness();
        const eater = body();
        await h.eat('rawst_berry', eater);
        expect(h.log.map(line => line.key)).toEqual(['dungeon.log.item.ate', 'dungeon.log.status.burnGuard.applied']);
    });

    it('no cure takes it off: a Heal Seed, a Wonder Tile, a team cure, Shed Skin', async () => {
        const h = harness();
        expect(PMD_ABILITY_EFFECTS['Shed Skin']?.mechanic).toMatchObject({ kind: 'endTurnCure' });
        const eater = body('player', { speciesName: 'Dratini', stats: { ...createEntityStats('Dratini', 20), abilityOverride: 'Shed Skin' } });
        await h.eat('pecha_berry', eater);
        h.engine.apply(eater, 'burn');
        await h.eat('heal_seed', eater);
        expect(types(eater)).toEqual(['poisonGuard']);
        h.engine.apply(eater, 'confusion');
        h.engine.clearWonderTileCurable(eater);
        expect(types(eater)).toEqual(['poisonGuard']);
        h.engine.apply(eater, 'burn');
        h.engine.cureAfflictions(eater);
        expect(types(eater)).toEqual(['poisonGuard']);
        // The rng is 0, so the roll always sheds.
        h.engine.apply(eater, 'burn');
        h.engine.tick(eater, h.say);
        expect(types(eater)).toEqual(['poisonGuard']);
        expect(h.log.at(-1)!.key).toBe('dungeon.log.ability.shed-status');
        // …and with only the guard up there is nothing to shed.
        const said = h.log.length;
        h.engine.tick(eater, h.say);
        expect(h.log).toHaveLength(said);
    });

    it('a new floor ends it, as it ends every status', async () => {
        const h = harness();
        const eater = body();
        await h.eat('lum_berry', eater);
        h.engine.clearAll(eater);
        expect(types(eater)).toEqual([]);
    });

    it('a Nature Gifter leader shares the guard with an ally who has nothing to cure', async () => {
        const partner = body('ally-1');
        const h = harness([partner]);
        const leader = body('player', { stats: { ...createEntityStats('Rattata', 20), iqSkills: ['Nature Gifter'] } });
        await h.eat('aspear_berry', leader);
        expect(types(leader)).toEqual(['freezeGuard']);
        expect(types(partner)).toEqual(['freezeGuard']);
    });

    it('fed to a partner, it guards the partner and not the leader', async () => {
        const partner = body('ally-1');
        const h = harness([partner]);
        const leader = body();
        await h.eat('chesto_berry', leader, 'ally-1');
        expect(types(partner)).toEqual(['sleepGuard']);
        expect(types(leader)).toEqual([]);
    });
});

describe('on the other screens', () => {
    it('a teammate\'s guard arrives with presence, never counts down there, and the host refuses the condition', () => {
        const mirror = body('peer-1', { isRemotePeer: true, statuses: peerPresenceStatuses('lumGuard') });
        const engine = new StatusEngine(() => 0);
        engine.tick(mirror);
        expect(types(mirror)).toEqual(['lumGuard']);
        expect(engine.apply(mirror, 'poison')).toBe(false);
        expect(berryGuardBlocks(mirror.statuses!, 'confusion')).toBe(true);
    });
});

describe('across a park', () => {
    it('keeps the turns left, and only the guards', () => {
        expect(parkedBerryGuards([{ type: 'poisonGuard', turnsLeft: 37 }, { type: 'reflect', turnsLeft: 4 }])).toEqual({ guards: { poisonGuard: 37 } });
        expect(parkedBerryGuards([{ type: 'burn', turnsLeft: -1 }])).toEqual({});
        expect(parkedBerryGuards(undefined)).toEqual({});
    });

    it('reads a saved row field by field', () => {
        expect(readBerryGuards({ poisonGuard: 37, lumGuard: TURNS + 1, burnGuard: 0, freezeGuard: 1.5, reflect: 4 })).toEqual({ poisonGuard: 37 });
        for (const bad of [undefined, null, 'x', [], {}, { reflect: 3 }]) expect(readBerryGuards(bad)).toBeUndefined();
    });
});

describe('what the bag says', () => {
    it.each(BERRIES)('%s: its Info text gives the count off the balance config', id => {
        expect(describeItem(id)).toContain(`for ${TURNS} turns, or until the next floor.`);
    });

    it('names every recipe a berry goes into, off the recipe list, and nothing for one no recipe takes', () => {
        for (const berry of Object.values(ITEM_REGISTRY).filter(item => item.category === 'berry' && !item.lookalike)) {
            const outputs = CRAFT_RECIPES.filter(recipe => recipe.inputs.some(input => input.itemId === berry.id)).map(recipe => recipe.output.id);
            const line = /Also crafts into ([^.]*)\./.exec(describeItem(berry.id))?.[1];
            if (outputs.length === 0) expect(line, berry.id).toBeUndefined();
            for (const id of outputs) {
                expect(getItemDef(id), `${id} is an item with a name`).toBeDefined();
                expect(line, berry.id).toContain(getItemDef(id)!.name);
            }
        }
        expect(describeItem('pecha_berry')).toMatch(/next floor\. Also crafts into Dye and Berry Snack\. Used in a dungeon/);
        expect(describeItem('aspear_berry')).not.toContain('craft');
    });

    it('the "Use on" row offers it to a healthy Pokémon, and a guard is nothing for a Heal Seed to cure', () => {
        const member = { id: 'a', name: 'Rattata', isLeader: true, stats: { ...createEntityStats('Rattata', 20) }, moves: [], statuses: [{ type: 'poisonGuard' }] } as never;
        const pecha = partyTargetRow(getItemDef('pecha_berry')!, member);
        expect(pecha.disabled).toBe(false);
        expect(pecha.fact).toEqual({ key: 'story.bag.target.status-guard', params: { turns: TURNS } });
        const seed = partyTargetRow(getItemDef('heal_seed')!, member);
        expect(seed.disabled).toBe(true);
        expect(seed.fact.key).toBe('story.bag.target.status-none');
    });
});
