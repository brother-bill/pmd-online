import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { combatSheetOf } from './combat-sheet';
import { EntityGrid } from './entity-grid';
import { createEntityStats, reformStats } from './entity-stats-factory';
import { resolvePartyStrike } from './party-strike-resolver';
import { applyCombatSheet, applyPeerPresenceToMirror, RemotePeerEntity } from './remote-peer-entity';
import { TurnEngine } from './turn-engine';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { FLOOR_SEED, partyStrikeWorld, SHEET } from '../../../../../testing/party-strike.harness';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityStats } from './entity-types';

/**
 * Relic Song on a shared floor: a teammate's Meloetta is Pirouette on every
 * screen, not only its own.
 *
 * - The floor host resolving the peer's song re-forms its mirror there and
 *   then (host-recorded, `resolvePartyStrike`), so the next enemy hit meets
 *   Normal/Fighting, and records the forme on the strike's `self.forme`.
 * - The owner re-forms its own body from that (`applyOwnStrikeSelf`).
 * - Every later combat sheet names the forme (`CombatSheet.formeSpecies`),
 *   survives the parse, and folds into a mirror whose types, ability and
 *   stats are the forme's; a sheet without it is the base forme.
 * - Presence `fm` re-types the mirror between strikes.
 */

const LEVEL = 30;

/** The species share and everything a forme decides. */
function formeNumbers(stats: EntityStats) {
    const { maxHp, atk, def, spAtk, spDef, speed, types, ability, secondAbility } = stats;
    return { maxHp, atk, def, spAtk, spDef, speed, types, ability, secondAbility };
}

/** The owner's own Meloetta, in Aria or (re-formed as its engine does it) Pirouette. */
function ownerMeloetta(forme?: 'Meloetta-Pirouette'): DungeonEntity {
    const aria = createEntityStats('Meloetta', LEVEL);
    return {
        id: 'player',
        speciesName: 'Meloetta',
        pokemonId: '0648',
        position: { x: 2, y: 2 },
        direction: 'right',
        stats: forme ? reformStats(aria, 'Meloetta', forme) : aria,
        moves: ['Relic Song', 'Psychic', 'Sing', 'Quick Attack'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        ...(forme ? { formeSpecies: forme } : {}),
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** The sheet the owner's strike carries, through JSON and the parse as the host gets it. */
function wireSheet(owner: DungeonEntity) {
    const parsed = parseCombatSheet(JSON.parse(JSON.stringify(combatSheetOf(owner))));
    expect(parsed).not.toBeNull();
    return parsed!;
}

function sing(world: ReturnType<typeof partyStrikeWorld>, seq = 1) {
    return resolvePartyStrike(
        world.ctx,
        world.mirror,
        { moveName: 'Relic Song', direction: 'right' },
        { floorSeed: FLOOR_SEED, seq },
        { localPeerId: 'aaa-host' },
    );
}

const PIROUETTE = formeNumbers(createEntityStats('Meloetta-Pirouette', LEVEL));
const ARIA = formeNumbers(createEntityStats('Meloetta', LEVEL));

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe("the floor host resolving a teammate's Relic Song", () => {
    it("leaves the host's mirror in Pirouette: Normal/Fighting, its ability and its numbers", () => {
        const world = partyStrikeWorld(wireSheet(ownerMeloetta()));
        expect(world.mirror.stats.types).toEqual(ARIA.types);
        const aria = { ...world.mirror.stats };

        const resolution = sing(world);

        expect(resolution.strikes.length).toBeGreaterThan(0);
        expect(world.mirror.formeSpecies).toBe('Meloetta-Pirouette');
        expect(world.mirror.stats.types).toEqual(PIROUETTE.types);
        expect(world.mirror.stats.ability).toBe(PIROUETTE.ability);
        expect(formeNumbers(world.mirror.stats)).toEqual(
            formeNumbers(reformStats(aria, 'Meloetta', 'Meloetta-Pirouette')),
        );
        // Recorded for its owner, and nothing about its HP: a forme is no hit.
        expect(resolution.self).toEqual({ forme: 'Meloetta-Pirouette' });
    });

    it('prints nothing on any log: the line is the owner’s, and its cue tells the party', () => {
        const world = partyStrikeWorld(wireSheet(ownerMeloetta()));
        const resolution = sing(world);
        const formeLine = (line: { key: string }) => line.key === 'dungeon.log.combat.forme-changed';
        expect(resolution.log.some(formeLine)).toBe(false);
        expect(world.hostLog.some(formeLine)).toBe(false);
    });

    it('a Pirouette sheet sings back to Aria, and self names the base forme', () => {
        const world = partyStrikeWorld(wireSheet(ownerMeloetta('Meloetta-Pirouette')));
        expect(world.mirror.stats.types).toEqual(PIROUETTE.types);

        const resolution = sing(world);

        expect(world.mirror.formeSpecies).toBeUndefined();
        expect(world.mirror.stats.types).toEqual(ARIA.types);
        expect(resolution.self.forme).toBe('Meloetta');
    });

    it("never asks the host's own engine: the mirror is re-formed by the resolver alone", () => {
        const world = partyStrikeWorld(wireSheet(ownerMeloetta()));
        const changeForme = vi.fn(() => true);
        const ctx = { ...world.ctx, changeForme };
        resolvePartyStrike(ctx, world.mirror, { moveName: 'Relic Song', direction: 'right' }, {
            floorSeed: FLOOR_SEED,
            seq: 1,
        });
        expect(changeForme).not.toHaveBeenCalled();
        expect(world.mirror.formeSpecies).toBe('Meloetta-Pirouette');
    });

    it('records nothing for a teammate that is not Meloetta', () => {
        const world = partyStrikeWorld({ ...SHEET, moves: ['Relic Song'] });
        const resolution = sing(world);
        expect(world.mirror.formeSpecies).toBeUndefined();
        expect(resolution.self.forme).toBeUndefined();
    });
});

describe("the owner's body follows the host's record", () => {
    function ownerEngine(leader: DungeonEntity) {
        const grid = new EntityGrid();
        grid.add(leader);
        const messages: string[] = [];
        const store = { inventory: () => [], addMessage: pushLog(messages), syncEntities: vi.fn(), setPhase: vi.fn() };
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => null } as never,
            leader as never,
            {} as never,
        );
        const changed: string[] = [];
        engine.onFormeChanged = body => changed.push(body.formeSpecies ?? 'base');
        return { engine, messages, changed };
    }

    it("re-forms its own Meloetta, logs it once and tells the scene (which sends the cue)", () => {
        const leader = ownerMeloetta();
        const { engine, messages, changed } = ownerEngine(leader);

        engine.applyOwnStrikeSelf({ forme: 'Meloetta-Pirouette' });

        expect(leader.formeSpecies).toBe('Meloetta-Pirouette');
        expect(formeNumbers(leader.stats)).toEqual(PIROUETTE);
        expect(changed).toEqual(['Meloetta-Pirouette']);
        expect(messages.filter(line => line === 'Meloetta changed into its Pirouette Forme!')).toHaveLength(1);

        engine.applyOwnStrikeSelf({ forme: 'Meloetta' });
        expect(leader.formeSpecies).toBeUndefined();
        expect(formeNumbers(leader.stats)).toEqual(ARIA);
    });

    it('ignores a forme that is not its own species’, and a body that fell', () => {
        const pikachu = { ...ownerMeloetta(), speciesName: 'Pikachu', stats: createEntityStats('Pikachu', LEVEL) };
        const { engine, changed } = ownerEngine(pikachu);
        engine.applyOwnStrikeSelf({ forme: 'Meloetta-Pirouette' });
        expect(pikachu.formeSpecies).toBeUndefined();

        const fallen = ownerMeloetta();
        const owner = ownerEngine(fallen);
        owner.engine.applyOwnStrikeSelf({ damage: fallen.stats.hp, forme: 'Meloetta-Pirouette' });
        expect(fallen.formeSpecies).toBeUndefined();
        expect(changed).toEqual([]);
        expect(owner.changed).toEqual([]);
    });
});

describe('the combat sheet carries the forme to the host', () => {
    it('round-trips through the parse and folds into a Pirouette mirror', () => {
        const owner = ownerMeloetta('Meloetta-Pirouette');
        const sheet = combatSheetOf(owner);
        expect(sheet.formeSpecies).toBe('Meloetta-Pirouette');
        expect(parseCombatSheet(JSON.parse(JSON.stringify(sheet)))).toEqual(sheet);

        const mirror = new RemotePeerEntity('bbb-peer', 'Meloetta', 5, { x: 2, y: 2 });
        applyCombatSheet(mirror, wireSheet(owner));
        expect(mirror.formeSpecies).toBe('Meloetta-Pirouette');
        expect(formeNumbers(mirror.stats)).toEqual(formeNumbers(owner.stats));
        expect(mirror.stats.types).toEqual(PIROUETTE.types);
    });

    it('sends none in Aria, and a sheet without one puts the mirror back in its base forme', () => {
        expect(combatSheetOf(ownerMeloetta())).not.toHaveProperty('formeSpecies');
        const mirror = new RemotePeerEntity('bbb-peer', 'Meloetta', 5, { x: 2, y: 2 });
        applyCombatSheet(mirror, wireSheet(ownerMeloetta('Meloetta-Pirouette')));
        applyCombatSheet(mirror, wireSheet(ownerMeloetta()));
        expect(mirror.formeSpecies).toBeUndefined();
        expect(mirror.stats.types).toEqual(ARIA.types);
    });

    it("rebuilds a capped body in the forme, and ignores another species' forme", () => {
        const capped = new RemotePeerEntity('bbb-peer', 'Meloetta', 5, { x: 2, y: 2 });
        const fold = applyCombatSheet(capped, wireSheet(ownerMeloetta('Meloetta-Pirouette')), 20);
        expect(fold.clamped).toBe(true);
        const atCap = createEntityStats('Meloetta-Pirouette', 20);
        expect(capped.stats.types).toEqual(atCap.types);
        expect(capped.stats.atk).toBe(atCap.atk);
        expect(capped.stats.speed).toBe(atCap.speed);

        const pikachu = new RemotePeerEntity('bbb-peer', 'Pikachu', 5, { x: 2, y: 2 });
        applyCombatSheet(pikachu, { ...SHEET, formeSpecies: 'Meloetta-Pirouette' });
        expect(pikachu.formeSpecies).toBeUndefined();
        expect(pikachu.stats.types).toEqual(createEntityStats('Pikachu', 12).types);
    });
});

describe('presence fm re-types the mirror between strikes', () => {
    it('follows fm both ways, and an older peer without it keeps what the mirror holds', () => {
        const mirror = new RemotePeerEntity('bbb-peer', 'Meloetta', LEVEL, { x: 2, y: 2 });
        const vitals = { hp: 50, maxHp: 90, level: LEVEL };
        applyPeerPresenceToMirror(mirror, { ...vitals, fm: 'Meloetta-Pirouette' });
        expect(mirror.formeSpecies).toBe('Meloetta-Pirouette');
        expect(mirror.stats.types).toEqual(PIROUETTE.types);

        applyPeerPresenceToMirror(mirror, vitals);
        expect(mirror.formeSpecies).toBe('Meloetta-Pirouette');

        applyPeerPresenceToMirror(mirror, { ...vitals, fm: '' });
        expect(mirror.formeSpecies).toBeUndefined();
        expect(mirror.stats.types).toEqual(ARIA.types);
    });

    it('ignores an fm that is not one of the mirror species’ formes', () => {
        const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', LEVEL, { x: 2, y: 2 });
        applyPeerPresenceToMirror(mirror, { hp: 10, maxHp: 40, fm: 'Meloetta-Pirouette' });
        expect(mirror.formeSpecies).toBeUndefined();
        expect(mirror.stats.types).toEqual(createEntityStats('Pikachu', LEVEL).types);
    });
});
