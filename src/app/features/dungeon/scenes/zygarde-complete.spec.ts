import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../shared/config/balance.config';
import { battleFormeName, eosAbilities, formeFormVariant } from '../../../shared/lib/pokemon-data';
import { translateLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { boostLimit } from '../../../shared/lib/permanent-boosts/boost-limits';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { SealDeclaration } from '../../multiplayer/lib/dojo-seal';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { applyExclusiveGrant } from '../lib/exclusive/exclusive-grant';
import { heldBackVitals } from '../lib/held-back';
import { powerConstructPlays } from '../lib/power-construct';
import { applyLevelUpsWithSummary } from '../lib/progression/level-up-summary';
import { applyResumedVitals } from '../lib/run-resume/resumed-vitals';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createRosterStats, raisePermanently, reformStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats } from '../lib/turn-system/entity-types';
import { carriedForme, statsAfterRebuild } from '../lib/turn-system/leader-switch';
import { applyPeerPresenceToMirror, reformMirror, RemotePeerEntity, type PeerMirrorPresence } from '../lib/turn-system/remote-peer-entity';
import { buildSealedFighter, sealPresence } from '../lib/turn-system/sealed-fighter';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';
import { dungeonPresenceStatus } from './party-presence';

/**
 * Complete Zygarde (doc 114 §3.1 to §3.3): Power Construct changes a team's
 * Zygarde by itself at half its HP, for the floor, with its share of HP kept
 * and never past the most HP a Pokémon has.
 */
const COMPLETE = 'Zygarde-Complete';
const FORMES = ['Zygarde', 'Zygarde-10%'] as const;
const MOST_HP = BALANCE.boostLimits.maxHp;

const feature = BALANCE.zygardeComplete as { enabled: boolean };
const shipped = feature.enabled;
beforeEach(() => void (feature.enabled = true));
afterEach(() => void (feature.enabled = shipped));

type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function entry(species: string, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return { id: 'r1', species, dexNo: 718, level: 50, xp: 0, iq: 0, moves: ['Dragon Claw'], heldItem: null, partySlot: 0, ...over } as PmdRosterEntry;
}

/** A Zygarde with every Life Seed it can take. */
const seeded = (species: string) => entry(species, { level: 100, statBoosts: { maxHp: boostLimit(species, 'maxHp') } } as Partial<PmdRosterEntry>);

function body(id: string, from: PmdRosterEntry, x: number, over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id, speciesName: from.species, pokemonId: '0718', position: { x, y: 2 }, direction: 'right',
        stats: createRosterStats(from), moves: [...from.moves], isPlayer: id === 'player', isAlly: id !== 'player',
        heldItem: null, statuses: [], updateStatusIndicator: vi.fn(), ...over,
    } as unknown as DungeonEntity;
}

/** The scene's own redraw and save code around a real engine, in a party. */
function floor(leaderEntry: PmdRosterEntry, others: DungeonEntity[] = []) {
    const leader = body('player', leaderEntry, 2);
    const grid = new EntityGrid();
    for (const one of [leader, ...others]) grid.add(one);
    const lines: LogLine[] = [];
    const addMessage = (line: string | LogLine, params?: LogLine['params']) =>
        void lines.push(typeof line === 'string' ? { key: line, ...(params ? { params } : {}) } : line);
    const submitIntent = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: leader, leaderEntry, entityGrid: grid, currentPokemonId: '0718',
        allyRoster: new Map(others.filter(one => one.isAlly).map(one => [one.id, entry(one.speciesName, { id: one.id })])),
        player: { swapVisual: vi.fn() }, pokemonLoader: { loadPokemon: vi.fn(async () => undefined) },
        session: { isActive: () => true }, floorSync: { submitIntent }, partyPresenceController: { publishSoon: vi.fn() },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } }, leaderDriver: () => ({}),
    }) as DungeonScene;
    const store = { inventory: () => [], addMessage, syncEntities: vi.fn(), setPhase: vi.fn() };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.onFormeChanged = changed => method('redrawBattleForme').call(scene, changed);
    const at = (moment: 'turnEnd' | 'floorEntry', who = leader): boolean =>
        (engine as unknown as { applyFormeAbility(b: DungeonEntity, m: string): boolean }).applyFormeAbility(who, moment);
    return { scene, engine, leader, lines, submitIntent, at };
}

const hpOf = ({ stats }: { stats: EntityStats }) => [stats.hp, stats.maxHp];

describe('the switch', () => {
    it('off, no Zygarde has Power Construct and none changes', () => {
        feature.enabled = false;
        for (const species of FORMES) {
            expect(eosAbilities(species)).toEqual(['Aura Break']);
            const f = floor(entry(species));
            f.leader.stats.hp = 1;
            expect(f.at('turnEnd')).toBe(false);
            expect(f.leader.formeSpecies).toBeUndefined();
        }
    });

    it('on, both have it beside Aura Break, and nobody else has a special ability', () => {
        for (const species of FORMES) expect(eosAbilities(species)).toEqual(['Aura Break', 'Power Construct']);
        expect(eosAbilities('Greninja')).toEqual(['Torrent']);
    });

    it('a daily or weekly run waits for the generator after the one it is turned on under', () => {
        const from = BALANCE.zygardeComplete.seededGenerator;
        expect(powerConstructPlays(false, from - 1)).toBe(true);
        expect(powerConstructPlays(true, from - 1)).toBe(false);
        expect(powerConstructPlays(true, from)).toBe(true);
        // A bump of the generator while the switch is off moves this number with it.
        if (!shipped) expect(from).toBe(GENERATOR_VERSION + 1);
        const f = floor(entry('Zygarde'));
        f.leader.stats.hp = 1;
        f.engine.setPowerConstruct(false);
        expect(f.at('turnEnd')).toBe(false);
    });
});

describe.each([['Zygarde', 175], ['Zygarde-10%', 121]] as const)('%s turns Complete', (species, own) => {
    it('at the end of its turn with half its HP or less, with its share of HP and the dex’s numbers', () => {
        const { leader, at, lines, submitIntent } = floor(entry(species));
        expect(hpOf(leader)).toEqual([own, own]);
        leader.stats.hp = Math.floor(own / 2) + 1;
        expect(at('turnEnd')).toBe(false);
        leader.stats.hp = Math.floor(own / 2);
        expect(at('turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBe(COMPLETE);
        expect(hpOf(leader)).toEqual([Math.round((283 * Math.floor(own / 2)) / own), 283]);
        expect(leader.stats).toMatchObject({ ability: 'Power Construct', secondAbility: undefined, types: ['Dragon', 'Ground'] });
        expect(submitIntent).toHaveBeenCalledWith({ kind: 'peerCue', cue: 'formeChange', forme: COMPLETE });
        expect(lines.map(line => line.key)).toEqual(['dungeon.log.combat.forme-changed']);
        expect(formeFormVariant(COMPLETE)).toBe('0002');
    });

    it('until the floor ends, however much it heals, and is its own form again on the next', () => {
        const { leader, at } = floor(entry(species));
        const before = structuredClone(leader.stats);
        leader.stats.hp = Math.floor(own / 2);
        at('turnEnd');
        leader.stats.hp = leader.stats.maxHp;
        expect(at('turnEnd')).toBe(false);
        expect(leader.formeSpecies).toBe(COMPLETE);
        // The stairs carry the body, and the floor reads its HP as it begins.
        const carry = { stats: leader.stats, moves: [], formeSpecies: leader.formeSpecies };
        leader.stats = statsAfterRebuild(carry);
        leader.formeSpecies = carriedForme({ species }, carry);
        expect(at('floorEntry')).toBe(true);
        expect(leader.formeSpecies).toBeUndefined();
        expect(leader.stats).toEqual(before);
    });

    it('is still Complete on the next floor with half its HP or less', () => {
        const { leader, at } = floor(entry(species));
        leader.stats.hp = 20;
        at('turnEnd');
        const low = hpOf(leader);
        expect(at('floorEntry')).toBe(false);
        expect(leader.formeSpecies).toBe(COMPLETE);
        expect(hpOf(leader)).toEqual(low);
    });

    it('there and back a hundred times is the same HP, from every HP, at level 50 and at the most HP', () => {
        for (const from of [entry(species), seeded(species)]) {
            const start = createRosterStats(from);
            for (let hp = 1; hp <= start.maxHp; hp += 7) {
                let stats: EntityStats = { ...start, hp };
                for (let i = 0; i < 100; i++) {
                    stats = reformStats(stats, species, COMPLETE);
                    expect(stats.maxHp).toBeLessThanOrEqual(MOST_HP);
                    stats = reformStats(stats, COMPLETE, species);
                }
                expect(stats).toEqual({ ...start, hp });
            }
        }
    });
});

describe('the most HP a Pokémon has', () => {
    const complete = (from: PmdRosterEntry) => reformStats(createRosterStats(from), 'Zygarde', COMPLETE);

    it('stops the change at 999, and the body gets its own 999 back', () => {
        const stats = complete(seeded('Zygarde'));
        expect([stats.hp, stats.maxHp, stats.maxHpCut]).toEqual([MOST_HP, MOST_HP, 216]);
        const back = reformStats(stats, COMPLETE, 'Zygarde');
        expect([back.hp, back.maxHp, back.maxHpCut]).toEqual([MOST_HP, MOST_HP, undefined]);
    });

    it('takes nothing from a Zygarde whose Life Seeds leave the room', () => {
        const of = (maxHp: number) => complete(entry('Zygarde', { level: 100, statBoosts: { maxHp } } as Partial<PmdRosterEntry>));
        expect(of(442)).toMatchObject({ maxHp: MOST_HP, maxHpCut: undefined });
        expect(of(443)).toMatchObject({ maxHp: MOST_HP, maxHpCut: 1 });
    });

    it('keeps a Life Seed, a level and a bag item that come while it is Complete', () => {
        const change = (stats: EntityStats, formeSpecies?: string) => {
            raisePermanently(stats, 'maxHp', 5);
            applyLevelUpsWithSummary({ id: 'z', speciesName: 'Zygarde', formeSpecies, stats }, stats.level + 3);
            applyExclusiveGrant(stats, { maxHp: 10 });
        };
        for (const maxHp of [0, 400]) {
            const from = entry('Zygarde', { level: 90, statBoosts: { maxHp } } as Partial<PmdRosterEntry>);
            const plain = createRosterStats(from);
            change(plain);
            const changed = complete(from);
            change(changed, COMPLETE);
            expect(changed.maxHp).toBe(Math.min(MOST_HP, reformStats(plain, 'Zygarde', COMPLETE).maxHp));
            const back = reformStats(changed, COMPLETE, 'Zygarde');
            const { hp: _hp, ...numbers } = back;
            expect(numbers).toEqual({ ...plain, hp: undefined });
            applyExclusiveGrant(changed, {});
            applyExclusiveGrant(plain, {});
            expect(reformStats(changed, COMPLETE, 'Zygarde').maxHp).toBe(plain.maxHp);
        }
    });
});

describe('who changes', () => {
    it('a partner too; a wild one and the boss never', () => {
        const ally = body('ally-1', entry('Zygarde', { id: 'ally-1' }), 3);
        const wild = body('wild', entry('Zygarde'), 4, { isAlly: false });
        const boss = body('boss', entry('Zygarde'), 5, { isAlly: false, isBoss: true } as Partial<DungeonEntity>);
        const { at } = floor(entry('Zygarde'), [ally, wild, boss]);
        for (const one of [ally, wild, boss]) one.stats.hp = 10;
        expect([ally, wild, boss].map(one => at('turnEnd', one))).toEqual([true, false, false]);
        expect([ally, wild, boss].map(one => one.formeSpecies)).toEqual([COMPLETE, undefined, undefined]);
    });

    it('not one that has fainted: a Reviver Seed stands it up in the form it fell in', () => {
        const { leader, at } = floor(entry('Zygarde'));
        leader.stats.hp = 0;
        expect(at('turnEnd')).toBe(false);
        leader.stats.hp = 80;
        at('turnEnd');
        leader.stats.hp = 0;
        leader.stats.hp = leader.stats.maxHp;
        expect(at('turnEnd')).toBe(false);
        expect([leader.formeSpecies, ...hpOf(leader)]).toEqual([COMPLETE, 283, 283]);
    });
});

describe('a party of two sees one HP', () => {
    /** The owner's floor, and its mirror on the other screen as presence states it. */
    function pair(from: PmdRosterEntry, seal?: (presence: PeerMirrorPresence) => PeerMirrorPresence, mirror = new RemotePeerEntity('p', from.species, from.level, { x: 2, y: 2 })) {
        const f = floor(from);
        const seen = () => {
            const presence = JSON.parse(JSON.stringify(dungeonPresenceStatus(f.leader as never, { dungeonId: 'd', floor: 1, midStep: false }))) as PeerMirrorPresence;
            applyPeerPresenceToMirror(mirror, seal ? seal(presence) : presence);
            return [mirror.formeSpecies, ...hpOf(mirror)];
        };
        const own = () => [f.leader.formeSpecies, ...hpOf(f.leader)];
        return { ...f, mirror, seen, own };
    }

    it.each([['at level 50', entry('Zygarde')], ['10%', entry('Zygarde-10%')], ['at 999 HP', seeded('Zygarde')]])(
        '%s: after a hit, the change, a leader switch, a reload and the stairs', (_name, from) => {
            const p = pair(from);
            p.leader.stats.hp = Math.floor(p.leader.stats.maxHp * 0.4);
            expect(p.seen()).toEqual(p.own());
            p.at('turnEnd');
            expect(p.seen()).toEqual(p.own());
            expect(p.mirror.formeSpecies).toBe(COMPLETE);
            p.leader.stats.hp -= 30;
            expect(p.seen()).toEqual(p.own());

            // A leader switch rebuilds the body from its carry, on the same floor.
            const switched = p.own();
            const carry = { stats: p.leader.stats, moves: [], formeSpecies: p.leader.formeSpecies, board: {} as never };
            p.leader.stats = statsAfterRebuild(carry);
            p.leader.formeSpecies = carriedForme({ species: from.species }, carry);
            expect(p.own()).toEqual(switched);
            expect(p.seen()).toEqual(switched);

            // A reload builds its own form at the parked HP, and the floor begins again.
            p.leader.stats.hp = Math.floor(p.leader.stats.maxHp * 0.8);
            const [parked] = method('snapshotPartyVitals').call(p.scene) as { hp: number; maxHp: number }[];
            expect(parked.hp / parked.maxHp).toBeCloseTo(0.8, 1);
            p.leader.stats = createRosterStats(from);
            p.leader.formeSpecies = undefined;
            expect(parked.maxHp).toBe(p.leader.stats.maxHp);
            applyResumedVitals(p.leader.stats, { hp: parked.hp, pp: [] }, false);
            p.at('floorEntry');
            expect(p.own()).toEqual([undefined, parked.hp, parked.maxHp]);
            expect(p.seen()).toEqual(p.own());

            // The stairs, from Complete.
            p.leader.stats.hp = Math.floor(p.leader.stats.maxHp / 2);
            p.at('turnEnd');
            expect(p.seen()).toEqual(p.own());
            p.leader.stats.hp = p.leader.stats.maxHp;
            p.at('floorEntry');
            expect(p.own()).toEqual([undefined, parked.maxHp, parked.maxHp]);
            expect(p.seen()).toEqual(p.own());
        });

    it('on a sparring floor the seal allows the form and its HP', () => {
        const decl = { species: 'Zygarde', dexNo: 718, mirror: { level: 50, xp: 0, iq: 0, moves: ['Dragon Claw'], heldItem: null, statBoosts: {} } } as unknown as SealDeclaration;
        const p = pair(entry('Zygarde'), presence => sealPresence(presence, decl), buildSealedFighter('p', decl, undefined, { x: 2, y: 2 }));
        p.leader.stats.hp = 80;
        p.at('turnEnd');
        expect(p.seen()).toEqual(p.own());
        expect(p.mirror.stats.maxHp).toBe(283);
    });

    it('a mirror re-formed by itself keeps its share of HP', () => {
        const mirror = new RemotePeerEntity('p', 'Zygarde', 50, { x: 2, y: 2 });
        mirror.stats.hp = 87;
        expect(reformMirror(mirror, COMPLETE)).toBe(true);
        expect(hpOf(mirror)).toEqual([141, 283]);
    });
});

it('a partner held back from a floor is parked with its own form’s HP', () => {
    const from = entry('Zygarde');
    const stats = reformStats({ ...createRosterStats(from), hp: 87 }, 'Zygarde', COMPLETE);
    expect(heldBackVitals({ name: 'Zygarde', entry: from, carry: { stats, moves: [], formeSpecies: COMPLETE } })).toMatchObject({ hp: 87, maxHp: 175 });
});

it('says it in the player’s language', () => {
    const { leader, at, lines } = floor(entry('Zygarde'));
    leader.stats.hp = 80;
    at('turnEnd');
    leader.stats.hp = 283;
    at('floorEntry');
    const said = (pack: unknown) => lines.map(line => translateLine(line, (key, params = {}) => {
        const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], pack) as string;
        return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String((params as Record<string, unknown>)[name]));
    }));
    expect(said(en)).toEqual(['Zygarde changed into its Complete Forme!', 'Zygarde changed into its 50% Forme!']);
    expect(said(es)).toEqual(['¡Zygarde cambió a su Forma Completa!', '¡Zygarde cambió a su Forma al 50 %!']);
    expect(said(ja)).toEqual(['Zygardeの すがたが パーフェクトフォルムに かわった！', 'Zygardeの すがたが 50%フォルムに かわった！']);
    // A forme with no key keeps its English name.
    expect(battleFormeName('Wishiwashi-School')).toBe('School Form');
});
