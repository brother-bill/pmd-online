import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { resolveHostedStrike, type HostedStrikeWorld, type StrikeIntent } from './host-strike';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import {
    RemotePeerEntity,
    applyPeerPresenceToMirror,
} from '../lib/turn-system/remote-peer-entity';
import { sealedStats } from '../lib/turn-system/sealed-fighter';
import type { TurnEngineContext } from '../lib/turn-system/entity-types';
import { DOJO_DEFAULT_RULESET } from '../../multiplayer/lib/dojo-ruleset';
import type { SealDeclaration } from '../../multiplayer/lib/dojo-seal';
import type { CombatSheet, DojoStartPayload } from '../../multiplayer/lib/protocol';

/**
 * Doc 62 §10.6 lane 6 at the scene seam: on a sparring floor, a seat's
 * fighter (its grid mirror, the body every attack on it is computed
 * against) is the declaration the start froze, `min(attested level, level
 * sync)`, with the declared moves and boosts, however its presence or its
 * sheet describes it. A seat with no frozen fighter is not fought. Off the
 * arena, and for a spectator, nothing changes.
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over
 * a hand-built stand-in, as `roster-coat.spec.ts` does.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const ME = 'aaa-me';
const RIVAL = 'bbb-rival';
const UNSEALED = 'ccc-unsealed';
const WATCHER = 'ddd-watcher';
const SEED = 77;
const SYNC = 25;

const RIVAL_DECL: SealDeclaration = {
    pokemonId: 'roster-7',
    species: 'Charizard',
    dexNo: 6,
    shiny: false,
    mirror: {
        level: 30,
        xp: 1200,
        moves: ['Ember', 'Scratch'],
        iq: 40,
        heldItem: 'power_band',
        statBoosts: { atk: 2, def: 1, spAtk: 0, spDef: 0, speed: 0, maxHp: 3 },
    },
};

/** A presence record that lies about everything a seal covers. */
function lyingPresence(peerId: string, x: number) {
    return {
        peerId, species: 'Mewtwo', x, y: 2, hp: 900, maxHp: 999, level: 100,
        atk: 500, def: 500, spa: 500, spd: 500, mega: 'Mega-X',
    };
}

function spar(seats: string[]): DojoStartPayload {
    return { seed: SEED, ruleset: { ...DOJO_DEFAULT_RULESET, levelCap: SYNC }, seats };
}

function makeScene(sparring: DojoStartPayload | null, fighters: Record<string, SealDeclaration> | null) {
    const entityGrid = new EntityGrid();
    const peerMirrors = new Map<string, RemotePeerEntity>();
    const frozenFighters = vi.fn((seed: number) => (seed === SEED ? fighters : null));
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        entityGrid,
        peerMirrors,
        session: { selfId: ME },
        dojo: { frozenFighters },
        run: {
            sparring: () => sparring,
            dojoLevelCap: () => (sparring?.ruleset.levelSync ? sparring.ruleset.levelCap : null),
            dungeon: () => null,
            capRunKind: () => 'dojo',
            hostFirstClear: () => false,
        },
        floorSync: {
            peerSharedPos: () => null,
            isDownedShared: () => false,
            isAtStairsShared: () => false,
            isSparringFloor: () => sparring !== null,
            teamFor: (peerId: string) => (sparring ? `team-${sparring.seats.indexOf(peerId)}` : 'allies'),
            myTeam: () => (sparring ? 'team-0' : 'allies'),
        },
    }) as unknown as DungeonScene;
    const reconcile = (onFloor: ReturnType<typeof lyingPresence>[]) =>
        method('reconcilePeerMirrors').call(scene, onFloor, new Set(onFloor.map(p => p.peerId)));
    return { scene, peerMirrors, frozenFighters, reconcile };
}

describe('the frozen arena: a seat fights as its declaration', () => {
    it('builds the rival from its frozen declaration even when presence lies', () => {
        const { peerMirrors, frozenFighters, reconcile } = makeScene(spar([ME, RIVAL]), { [ME]: RIVAL_DECL, [RIVAL]: RIVAL_DECL });

        reconcile([lyingPresence(RIVAL, 5)]);

        expect(frozenFighters).toHaveBeenCalledWith(SEED);
        const rival = peerMirrors.get(RIVAL)!;
        const body = sealedStats(RIVAL_DECL, SYNC);
        expect(rival.speciesName).toBe('Charizard');
        expect(rival.stats.level).toBe(SYNC);
        expect(rival.moves).toEqual(['Ember', 'Scratch']);
        expect(rival.heldItem).toBe('power_band');
        expect(rival.stats.combatBonuses).toEqual({ atk: 12, def: 1 });
        expect(rival.stats.def).toBe(body.def);
        expect(rival.stats.spDef).toBe(body.spDef);
        expect(rival.stats.maxHp).toBe(body.maxHp);
        expect(rival.stats.hp).toBe(body.maxHp);
        expect(rival.megaForme).toBeUndefined();
        // Still the opponent: sealing the body does not touch the seat map.
        expect(rival.isAlly).toBe(false);
    });

    it('keeps it the declaration on every later tick, and never rebuilds it off a presence species', () => {
        const { peerMirrors, reconcile } = makeScene(spar([ME, RIVAL]), { [RIVAL]: RIVAL_DECL });
        reconcile([{ ...lyingPresence(RIVAL, 5), species: 'Charizard', level: 20, hp: 40, maxHp: 60 }]);
        const first = peerMirrors.get(RIVAL)!;

        reconcile([lyingPresence(RIVAL, 5)]);

        expect(peerMirrors.get(RIVAL)).toBe(first);
        expect(first.speciesName).toBe('Charizard');
        expect(first.stats.level).toBe(SYNC);
        // The owner's own HP report stands where it is within the declaration.
        reconcile([{ ...lyingPresence(RIVAL, 5), hp: 12, maxHp: 50 }]);
        expect(first.stats.hp).toBe(12);
        expect(first.stats.maxHp).toBe(50);
    });

    it('fights nobody for a seat the start froze no fighter for', () => {
        const { peerMirrors, reconcile } = makeScene(spar([ME, RIVAL, UNSEALED]), { [RIVAL]: RIVAL_DECL });

        reconcile([lyingPresence(RIVAL, 5), lyingPresence(UNSEALED, 7)]);

        expect(peerMirrors.has(RIVAL)).toBe(true);
        expect(peerMirrors.has(UNSEALED)).toBe(false);
    });

    it('builds no seat at all when this client froze nothing for the seed', () => {
        const { peerMirrors, reconcile } = makeScene(spar([ME, RIVAL]), null);
        reconcile([lyingPresence(RIVAL, 5)]);
        expect(peerMirrors.size).toBe(0);
    });

    it('leaves a spectator, who holds no seat, exactly as presence builds it', () => {
        const { peerMirrors, reconcile } = makeScene(spar([ME, RIVAL]), { [RIVAL]: RIVAL_DECL });
        const watcher = lyingPresence(WATCHER, 9);

        reconcile([watcher]);

        const expected = new RemotePeerEntity(WATCHER, 'Mewtwo', 100, { x: 9, y: 2 });
        applyPeerPresenceToMirror(expected, watcher);
        expect(peerMirrors.get(WATCHER)!.stats).toEqual(expected.stats);
    });

    it('changes nothing on a co-op floor', () => {
        const { peerMirrors, frozenFighters, reconcile } = makeScene(null, { [RIVAL]: RIVAL_DECL });
        const peer = lyingPresence(RIVAL, 5);

        reconcile([peer]);

        const expected = new RemotePeerEntity(RIVAL, 'Mewtwo', 100, { x: 5, y: 2 });
        applyPeerPresenceToMirror(expected, peer);
        const mirror = peerMirrors.get(RIVAL)!;
        expect(mirror.speciesName).toBe('Mewtwo');
        expect(mirror.stats).toEqual(expected.stats);
        expect(frozenFighters).not.toHaveBeenCalled();
    });
});

describe('the frozen arena: every sheet fold is sealed', () => {
    const inflated: CombatSheet = {
        species: 'Mewtwo', level: 100, atk: 500, combatBonuses: { atk: 99 },
        moves: ['Psystrike', 'Ember'],
    };

    it('seals a seat\'s sheet, refuses a seat with no fighter, and passes everyone else\'s as sent', () => {
        const { scene } = makeScene(spar([ME, RIVAL, UNSEALED]), { [RIVAL]: RIVAL_DECL });
        const fold = (peerId: string) => method('foldablePeerSheet').call(scene, peerId, inflated) as CombatSheet | null;

        expect(fold(RIVAL)).toMatchObject({
            species: 'Charizard', level: SYNC, combatBonuses: { atk: 12 }, moves: ['Ember'],
        });
        expect(fold(UNSEALED)).toBeNull();
        expect(fold(WATCHER)).toBe(inflated);
        const coop = makeScene(null, { [RIVAL]: RIVAL_DECL }).scene;
        expect(method('foldablePeerSheet').call(coop, RIVAL, inflated)).toBe(inflated);
    });

    it('builds a seat\'s detached body from its declaration, and anybody else\'s from the sheet', () => {
        const { scene } = makeScene(spar([ME, RIVAL]), { [RIVAL]: RIVAL_DECL });
        const body = (peerId: string) =>
            method('detachedPeerBody').call(scene, peerId, 'Mewtwo', inflated, { x: 1, y: 1 }) as RemotePeerEntity;

        expect(body(RIVAL).speciesName).toBe('Charizard');
        expect(body(RIVAL).stats.level).toBe(SYNC);
        expect(body(WATCHER).speciesName).toBe('Mewtwo');
        expect(body(WATCHER).stats.level).toBe(100);
    });

    it('gives a hosted item\'s eater the bag record of the body it stands for, which no sheet carries', () => {
        const { scene } = makeScene(null, null);
        const at = { x: 1, y: 1 };
        const source = new RemotePeerEntity(RIVAL, 'Caterpie', 20, at);
        source.stats.exclusiveGrant = { mechanics: ['cater_belt'] };
        source.direction = 'left';
        const eater = (from: RemotePeerEntity | undefined) =>
            method('itemUserBody').call(scene, RIVAL, 'Caterpie', { hp: 7 }, at, from) as RemotePeerEntity;

        expect(eater(source)).not.toBe(source);
        expect(eater(source)).toMatchObject({ direction: 'left', stats: { hp: 7, exclusiveGrant: { mechanics: ['cater_belt'] } } });
        expect(eater(undefined).direction).toBe('down');
        expect(eater(undefined).stats.exclusiveGrant).toBeUndefined();
    });

    it('resolves a hosted strike against the sealed sheet, and refuses an unsealed seat', () => {
        const { scene } = makeScene(spar([ME, RIVAL, UNSEALED]), { [RIVAL]: RIVAL_DECL });
        const seen: CombatSheet[] = [];
        const world: HostedStrikeWorld = {
            engine: {} as TurnEngineContext,
            floorSeed: 1,
            localPeerId: ME,
            runCap: undefined,
            sharedPos: () => ({ x: 3, y: 3 }),
            mirrorAt: (_peerId, _at, sheet) => {
                seen.push(sheet);
                return undefined; // stop before the resolver: the sheet handed in is the subject
            },
            sealSheet: (peerId, sheet) => method('foldablePeerSheet').call(scene, peerId, sheet) as CombatSheet | null,
            bystanders: () => [],
            note: () => undefined,
        };
        const intent = { kind: 'strike', sheet: inflated } as unknown as StrikeIntent;

        expect(resolveHostedStrike(world, RIVAL, 1, intent)).toBe('sheet');
        expect(seen).toHaveLength(1);
        expect(seen[0]).toMatchObject({ species: 'Charizard', level: SYNC, moves: ['Ember'] });

        expect(resolveHostedStrike(world, UNSEALED, 2, intent)).toBe('sheet');
        expect(seen).toHaveLength(1);
    });
});
