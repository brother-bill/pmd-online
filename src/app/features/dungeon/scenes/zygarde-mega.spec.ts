import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { BALANCE } from '../../../shared/config/balance.config';
import { bodyFaceSpecies, megaFormeByName } from '../../../shared/lib/pokemon-data';
import { boostLimit } from '../../../shared/lib/permanent-boosts/boost-limits';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { SealDeclaration } from '../../multiplayer/lib/dojo-seal';
import { heldBackVitals } from '../lib/held-back';
import { applyLevelUpsWithSummary } from '../lib/progression/level-up-summary';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats, createRosterStats, ownFormeVitals, reformStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats } from '../lib/turn-system/entity-types';
import { carriedForme, carriedMega, statsAfterRebuild } from '../lib/turn-system/leader-switch';
import { applyPeerPresenceToMirror, megaEvolveMirror, RemotePeerEntity, type PeerMirrorPresence } from '../lib/turn-system/remote-peer-entity';
import { buildSealedFighter, sealPresence } from '../lib/turn-system/sealed-fighter';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';
import { dungeonPresenceStatus } from './party-presence';

/**
 * Mega Zygarde (doc 114 §3.4): a leader that is Complete and holds its
 * Zygardite takes its Mega from the menu, keeps its HP, and is its own form
 * again when the stone comes off. Over the scene's own methods and a real engine.
 */
const COMPLETE = 'Zygarde-Complete';
const MEGA = 'Zygarde-Mega';
const FORMES = [['Zygarde', 175], ['Zygarde-10%', 121]] as const;

const feature = BALANCE.zygardeComplete as { enabled: boolean };
const shipped = feature.enabled;
beforeEach(() => void (feature.enabled = true));
afterEach(() => void (feature.enabled = shipped));

type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function entry(species: string, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return { id: 'r1', species, dexNo: 718, level: 50, xp: 0, iq: 0, moves: ['Dragon Claw'], heldItem: 'zygardite', partySlot: 0, ...over } as PmdRosterEntry;
}

function floor(leaderEntry: PmdRosterEntry) {
    const leader = {
        id: 'player', speciesName: leaderEntry.species, pokemonId: '0718', position: { x: 2, y: 2 }, direction: 'right',
        stats: createRosterStats(leaderEntry), moves: [...leaderEntry.moves], isPlayer: true, isAlly: false,
        heldItem: leaderEntry.heldItem ?? null, statuses: [], updateStatusIndicator: vi.fn(),
    } as unknown as DungeonEntity;
    const grid = new EntityGrid();
    grid.add(leader);
    const lines: LogLine[] = [];
    const addMessage = (line: string | LogLine, params?: LogLine['params']) =>
        void lines.push(typeof line === 'string' ? { key: line, ...(params ? { params } : {}) } : line);
    const submitIntent = vi.fn();
    const store = { inventory: () => [], addMessage, syncEntities: vi.fn(), setPhase: vi.fn() };
    const loadPokemon = vi.fn(async (..._args: unknown[]) => undefined);
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: leader, leaderEntry, leaderMega: undefined, leaderForme: undefined, entityGrid: grid, currentPokemonId: '0718',
        allyRoster: new Map(), player: { swapVisual: vi.fn() }, pokemonLoader: { loadPokemon }, dungeonTurnStore: store,
        session: { isActive: () => true }, floorSync: { submitIntent }, partyPresenceController: { publishSoon: vi.fn() },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } }, leaderDriver: () => ({}),
    }) as DungeonScene;
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.onFormeChanged = changed => method('redrawBattleForme').call(scene, changed);
    (scene as unknown as { turnEngine: TurnEngine }).turnEngine = engine;
    const at = (moment: 'turnEnd' | 'floorEntry'): boolean =>
        (engine as unknown as { applyFormeAbility(b: DungeonEntity, m: string): boolean }).applyFormeAbility(leader, moment);
    return {
        scene, leader, lines, submitIntent, at, loadPokemon,
        mega: () => method('megaEvolveLeader').call(scene) as Promise<void>,
        /** What the engine and the scene's handler do on a give or a take. */
        hold: (item: string | null) => {
            leader.heldItem = item;
            method('followHeldItem').call(scene, 'player');
        },
    };
}

const hpOf = ({ stats }: { stats: EntityStats }) => [stats.hp, stats.maxHp];

/** A leader that turned Complete at `hp` and took its Mega. */
async function megaAt(from: PmdRosterEntry, hp: number) {
    const f = floor(from);
    f.leader.stats.hp = hp;
    expect(f.at('turnEnd')).toBe(true);
    await f.mega();
    return f;
}

describe.each(FORMES)('%s', (species, own) => {
    it('cannot Mega Evolve before it is Complete, and the log says what is missing', async () => {
        const f = floor(entry(species));
        await f.mega();
        expect(f.leader.megaForme).toBeUndefined();
        expect(hpOf(f.leader)).toEqual([own, own]);
        expect(f.lines).toEqual([{ key: 'dungeon.log.floor.mega-waiting', params: { name: species } }]);
    });

    it('from Complete it has 283 HP at level 50, its HP unchanged, and the dex’s numbers', async () => {
        const f = floor(entry(species));
        f.leader.stats.hp = Math.floor(own / 2);
        f.at('turnEnd');
        const complete = hpOf(f.leader);
        expect(complete[1]).toBe(283);
        await f.mega();
        const dex = createEntityStats(MEGA, 50);
        expect([f.leader.megaForme, f.leader.formeSpecies, (f.scene as unknown as { leaderForme?: string }).leaderForme]).toEqual(['Mega', undefined, undefined]);
        expect(hpOf(f.leader)).toEqual(complete);
        for (const key of ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed', 'types', 'ability'] as const) expect(f.leader.stats[key], key).toEqual(dex[key]);
        expect(f.leader.stats).toMatchObject({ ability: 'Aura Break', types: ['Dragon', 'Ground'] });
        expect(f.submitIntent).toHaveBeenLastCalledWith({ kind: 'peerCue', cue: 'megaEvolve', forme: 'Mega Zygarde' });
        expect(f.lines.at(-1)).toEqual({ key: 'dungeon.log.combat.mega-evolved', params: { name: species, forme: 'Mega Zygarde' } });
        expect(f.loadPokemon.mock.calls.at(-1)![3]).toMatchObject({ mega: 'Mega' });
        // Neither its HP nor the next floor changes it back.
        f.leader.stats.hp = 1;
        expect([f.at('turnEnd'), f.at('floorEntry')]).toEqual([false, false]);
    });

    it('the stone coming off gives back its own form’s numbers and its share of HP, and it can do it again', async () => {
        const f = await megaAt(entry(species), Math.floor(own / 2));
        const before = createRosterStats(entry(species));
        f.hold('oran_berry');
        expect([f.leader.megaForme, f.leader.formeSpecies]).toEqual([undefined, undefined]);
        expect(f.leader.stats).toEqual({ ...before, hp: Math.floor(own / 2) });
        expect(f.lines.at(-1)).toMatchObject({ key: 'dungeon.log.combat.mega-ended' });
        f.hold('zygardite');
        await f.mega();
        expect(f.leader.megaForme).toBeUndefined();
        expect(f.at('turnEnd')).toBe(true);
        await f.mega();
        expect(hpOf(f.leader)[1]).toBe(283);
    });

    it('a level gained as the Mega is still there when the stone comes off', async () => {
        const f = await megaAt(entry(species), Math.floor(own / 2));
        applyLevelUpsWithSummary(f.leader, 62);
        expect(f.leader.stats.maxHp).toBe(createEntityStats(MEGA, 62).maxHp);
        f.hold(null);
        const { hp: _hp, ...numbers } = f.leader.stats;
        const { hp: _own, ...plain } = createRosterStats(entry(species, { level: 62 }));
        expect(numbers).toEqual(plain);
    });

    it('rides the stairs and a leader switch, and is parked with its own form’s HP', async () => {
        const f = await megaAt(entry(species), Math.floor(own / 2));
        const before = structuredClone(f.leader.stats);
        const carry = { stats: f.leader.stats, moves: [], megaForme: f.leader.megaForme, formeSpecies: f.leader.formeSpecies };
        expect(carriedMega({ species }, carry)).toBe(megaFormeByName(species, 'Mega'));
        expect(carriedForme({ species }, carry)).toBeUndefined();
        expect(statsAfterRebuild(carry)).toMatchObject({ hp: before.hp, maxHp: 283, ability: 'Aura Break' });
        const parked = { hp: Math.floor(own / 2), maxHp: own };
        expect(ownFormeVitals(f.leader)).toEqual(parked);
        expect(heldBackVitals({ name: species, entry: entry(species), carry })).toMatchObject(parked);
    });

    it('a party of two sees the same form and HP: the cue, the Mega, a hit and the stone off', async () => {
        const f = floor(entry(species));
        const mirror = new RemotePeerEntity('p', species, 50, { x: 2, y: 2 });
        const seen = () => {
            const presence = JSON.parse(JSON.stringify(dungeonPresenceStatus(f.leader as never, { dungeonId: 'd', floor: 1, midStep: false }))) as PeerMirrorPresence;
            applyPeerPresenceToMirror(mirror, presence);
            return [mirror.formeSpecies, mirror.megaForme, ...hpOf(mirror)];
        };
        const mine = () => [f.leader.formeSpecies, f.leader.megaForme, ...hpOf(f.leader)];
        f.leader.stats.hp = Math.floor(own / 2);
        f.at('turnEnd');
        expect(seen()).toEqual(mine());
        await f.mega();
        // The cue lands before the next presence sample.
        expect(megaEvolveMirror(mirror, 'Mega Zygarde')).toBe(true);
        expect([mirror.formeSpecies, mirror.megaForme, ...hpOf(mirror)]).toEqual(mine());
        expect(mirror.stats).toMatchObject({ spAtk: f.leader.stats.spAtk, ability: 'Aura Break', speed: f.leader.stats.speed });
        expect(seen()).toEqual(mine());
        f.leader.stats.hp -= 30;
        expect(seen()).toEqual(mine());
        f.hold(null);
        expect(seen()).toEqual(mine());
        expect(mirror.stats.maxHp).toBe(own);
    });
});

it('at 999 HP the Mega changes nothing, and the stone off gives the 999 back', async () => {
    const most = entry('Zygarde', { level: 100, statBoosts: { maxHp: boostLimit('Zygarde', 'maxHp') } } as Partial<PmdRosterEntry>);
    const f = await megaAt(most, 400);
    expect(f.leader.stats.maxHp).toBe(999);
    f.hold(null);
    expect([...hpOf(f.leader), f.leader.stats.maxHpCut]).toEqual([400, 999, undefined]);
    // There and back a hundred times.
    let stats = f.leader.stats;
    for (let i = 0; i < 100; i++) stats = reformStats(reformStats(reformStats(stats, 'Zygarde', COMPLETE), COMPLETE, MEGA), MEGA, 'Zygarde');
    expect([stats.hp, stats.maxHp]).toEqual([400, 999]);
});

it('on a sparring floor the seal allows it to a seat that declared the stone, and to no other', () => {
    for (const [heldItem, maxHp] of [['zygardite', 283], [null, 175]] as const) {
        const decl = { species: 'Zygarde', dexNo: 718, mirror: { level: 50, xp: 0, iq: 0, moves: ['Dragon Claw'], heldItem, statBoosts: {} } } as unknown as SealDeclaration;
        const mirror = buildSealedFighter('p', decl, undefined, { x: 2, y: 2 });
        const claim = { hp: 200, maxHp: 283, level: 50, mega: 'Mega', fm: '' } as PeerMirrorPresence;
        applyPeerPresenceToMirror(mirror, sealPresence(claim, decl));
        expect([mirror.megaForme, mirror.stats.maxHp]).toEqual([heldItem ? 'Mega' : undefined, maxHp]);
    }
});

it('has a face of its own, and every other Mega keeps its species’', () => {
    expect(bodyFaceSpecies('Zygarde', undefined, 'Mega')).toBe(MEGA);
    expect(bodyFaceSpecies('Zygarde-10%', undefined, 'Mega')).toBe(MEGA);
    expect(bodyFaceSpecies('Zygarde', COMPLETE)).toBe(COMPLETE);
    expect(bodyFaceSpecies('Garchomp', undefined, 'Mega')).toBe('Garchomp');
});

it('levels every other Mega as before', () => {
    const garchomp = { id: 'g', speciesName: 'Garchomp', megaForme: 'Mega', stats: createEntityStats('Garchomp-Mega', 50) };
    applyLevelUpsWithSummary(garchomp, 51);
    const grown = createEntityStats('Garchomp', 51).atk - createEntityStats('Garchomp', 50).atk;
    expect(garchomp.stats.atk).toBe(createEntityStats('Garchomp-Mega', 50).atk + grown);
});
