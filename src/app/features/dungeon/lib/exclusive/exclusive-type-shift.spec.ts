import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TYPE_LABEL_KEYS } from '../../../../shared/config/type-labels.config';
import type { EosType } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { calculatePMDDamage, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { calcPMDTypeEffectiveness } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import type { StatusType } from '../../../../shared/types/status';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { parseCombatSheet, parsePresence } from '../../../multiplayer/lib/parse';
import { combatSheetOf } from '../turn-system/combat-sheet';
import { CombatResolver } from '../turn-system/combat-resolver';
import { createEntityStats, reformStats } from '../turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats, TurnEngineContext } from '../turn-system/entity-types';
import { statsAfterRebuild, type PartyCarry } from '../turn-system/leader-switch';
import { applyCombatSheet, applyPeerPresenceToMirror, recordMirrorExclusiveGrant, RemotePeerEntity } from '../turn-system/remote-peer-entity';
import { liveTypes, retypedContext } from '../turn-system/live-types';
import { replicatedHitsFromResults } from '../turn-system/replicated-hits';
import { StatusEngine } from '../turn-system/status-engine';
import { answerWithTypeShift, CONVERSION_2_TYPES, LOG_TYPE_KEYS, resistingType, shiftBodyType } from './exclusive-type-shift';

// Specs are bundled for the browser but execute in Node (`log-i18n.spec.ts`).
const ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const GRANT = { mechanics: ['ai_brooch'] };
/** The real engine's quiet cure, as the resolver hands it over. */
const engine = new StatusEngine(() => 0.5);
const lift = (body: DungeonEntity, state: StatusType): void => void engine.cure(body, state);
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function holder(species = 'Porygon', grant: EntityStats['exclusiveGrant'] = GRANT): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.exclusiveGrant = grant;
    return {
        id: 'player', speciesName: species, position: { x: 1, y: 1 }, direction: 'right', stats,
        moves: ['Tackle'], isPlayer: true, isAlly: false, heldItem: null, statuses: [],
    } as unknown as DungeonEntity;
}

describe('the table (Conversion 2\'s)', () => {
    const gen = pmdGenerations.get(9);

    it('answers every type with one that resists it on this game\'s chart', () => {
        expect(Object.keys(CONVERSION_2_TYPES)).toHaveLength(17);
        for (const moveType of [...(Object.keys(CONVERSION_2_TYPES) as EosType[]), 'Fairy' as const]) {
            const to = resistingType(moveType)!;
            expect(calcPMDTypeEffectiveness(moveType, [to], gen), `${moveType} into ${to}`).toBeLessThan(1);
        }
        expect(resistingType('Fairy')).toBe(BALANCE.exclusiveItems.fairyResistType);
    });

    it('has no answer to a hit with no type', () => {
        for (const none of [undefined, '???', 'Stellar', 'constructor']) expect(resistingType(none)).toBeUndefined();
    });

    it.each(['en', 'es', 'ja'])('calls each type in the %s log what every other screen calls it', lang => {
        const pack = JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as unknown;
        const word = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], pack);
        for (const [type, key] of Object.entries(LOG_TYPE_KEYS)) {
            expect(word(key), `${lang} ${type}`).toBe(word(TYPE_LABEL_KEYS[type as EosType]));
            expect(word(key), `${lang} ${type}`).toEqual(expect.any(String));
        }
    });
});

describe('a shifted body', () => {
    it('has the one type, gives its own back, and never touches the species\' list', () => {
        const stats = createEntityStats('Gengar', 20);
        const own = [...stats.types];
        expect(own).toHaveLength(2);
        expect(shiftBodyType(stats, 'Water')).toBe(true);
        expect(shiftBodyType(stats, 'Water')).toBe(false);
        expect(shiftBodyType(stats, 'Grass')).toBe(true);
        expect(stats.types).toEqual(['Grass']);
        expect(shiftBodyType(stats, undefined)).toBe(true);
        expect(stats.types).toEqual(own);
        expect(shiftBodyType(stats, undefined)).toBe(false);
        expect(createEntityStats('Gengar', 20).types).toEqual(own);
    });

    it('needs the item', () => {
        const bare = holder('Porygon', {});
        expect(answerWithTypeShift(bare, 'Fire', lift)).toBeUndefined();
        expect(bare.stats.types).toEqual(['Normal']);
    });

    it('rolls damage as its one type on either side, a species with two types included', () => {
        const roll = (over: Parameters<typeof calculatePMDDamage>[3]) =>
            calculatePMDDamage('Rattata', 'Gengar', 'Psychic', { attackerLevel: 40, defenderLevel: 40, ...over });
        // Ghost and Poison takes Psychic super effectively; a Dark body resists it, with no second slot left.
        expect(roll({}).typeEffectiveness).toBe(1.4);
        expect(roll({ defenderRetyped: ['Dark'] }).typeEffectiveness).toBe(0.5);
        expect(roll({ defenderRetyped: ['Steel'] }).typeEffectiveness).toBe(0.7);
        expect(roll({ defenderRetyped: ['Dark'] }).damage[1]).toBeLessThan(roll({}).damage[1] / 2);
        // A species that has the bonus loses it, and one that lacks it gains it.
        const swing = (attacker: string, shifted?: 'Psychic' | 'Water') =>
            calculatePMDDamage(attacker, 'Snorlax', 'Psychic', {
                attackerLevel: 40, defenderLevel: 40, ...(shifted ? { attackerRetyped: [shifted] } : {}),
            });
        expect(swing('Slowbro').isSTAB).toBe(true);
        expect(swing('Slowbro', 'Water').isSTAB).toBe(false);
        expect(swing('Slowbro', 'Water').damage[1]).toBeLessThan(swing('Slowbro').damage[1]);
        expect(swing('Rattata', 'Psychic').damage[1]).toBeGreaterThan(swing('Rattata').damage[1]);
    });

    it('still reads as neutral to the typeless regular attack', () => {
        const typeless = (over: Parameters<typeof calculatePMDDamage>[3]) =>
            calculatePMDDamage('Rattata', 'Gengar', 'Tackle', { attackerLevel: 40, defenderLevel: 40, typeless: true, ...over }).damage;
        expect(typeless({ defenderRetyped: ['Rock'] })).toEqual(typeless({}));
    });

    it('is its own again on the next floor and in another forme, and keeps the type through a leader switch', () => {
        const stats = createEntityStats('Porygon', 20);
        shiftBodyType(stats, 'Ghost');
        const carry = { stats } as unknown as PartyCarry;
        expect(statsAfterRebuild(carry)).toMatchObject({ types: ['Normal'] });
        expect(statsAfterRebuild(carry).typeShift).toBeUndefined();
        const switched = statsAfterRebuild({ stats, board: {} } as unknown as PartyCarry);
        expect(switched).toMatchObject({ types: ['Ghost'], typeShift: { to: 'Ghost', own: ['Normal'] } });
        const reformed = reformStats(stats, 'Porygon', 'Porygon2');
        expect(reformed.types).toEqual(['Normal']);
        expect(reformed.typeShift).toBeUndefined();
    });
});

describe('beside a type a move laid (doc 98): the latest change wins', () => {
    const lay = (body: DungeonEntity, state: StatusType) => engine.apply(body, state, () => undefined);

    it('a Soak after the hit is Water until it ends, and then the item\'s type is back', () => {
        const body = holder();
        answerWithTypeShift(body, 'Water', lift);
        expect(liveTypes(body)).toEqual(['Grass']);
        expect(lay(body, 'soaked')).toBe(true);
        expect(liveTypes(body)).toEqual(['Water']);
        expect(retypedContext(body, holder('Rattata', {}))).toEqual({ attackerRetyped: ['Water'] });
        engine.cure(body, 'soaked');
        expect(liveTypes(body)).toEqual(['Grass']);
        expect(retypedContext(holder('Rattata', {}), body)).toEqual({ defenderRetyped: ['Grass'] });
        expect(lay(body, 'trickOrTreated')).toBe(true);
        expect(liveTypes(body)).toEqual(['Grass', 'Ghost']);
    });

    it('a hit after the Soak gives the item\'s type and takes the Soak off', () => {
        const body = holder();
        lay(body, 'soaked');
        expect(answerWithTypeShift(body, 'Water', lift)).toBe('Grass');
        expect(body.statuses).toEqual([]);
        expect(liveTypes(body)).toEqual(['Grass']);
        // Its own types wait under both, whichever came first.
        shiftBodyType(body.stats, undefined);
        expect(liveTypes(body)).toEqual(['Normal']);
    });

    it('takes the Soak off even when the item had already given that type', () => {
        const body = holder();
        answerWithTypeShift(body, 'Water', lift);
        lay(body, 'soaked');
        expect(answerWithTypeShift(body, 'Water', lift)).toBe('Grass');
        expect(liveTypes(body)).toEqual(['Grass']);
        expect(body.stats.typeShift).toEqual({ to: 'Grass', own: ['Normal'] });
    });

    it('takes every type state off, and no other status', () => {
        const body = holder();
        body.statuses = (['soaked', 'forestCursed', 'discharged', 'roosting', 'burn'] as const).map(type => ({ type, turnsLeft: 5 }));
        expect(answerWithTypeShift(body, 'Steel', lift)).toBe('Electric');
        expect(body.statuses.map(state => state.type)).toEqual(['burn']);
        expect(liveTypes(body)).toEqual(['Electric']);
    });

    it('changes nothing on a body that is purely that type already, by the Soak too', () => {
        const body = holder();
        lay(body, 'soaked');
        expect(answerWithTypeShift(body, 'Fire', lift)).toBeUndefined();
        expect(body.statuses).toHaveLength(1);
        expect(body.stats.typeShift).toBeUndefined();
        const shifted = holder();
        answerWithTypeShift(shifted, 'Fire', lift);
        expect(lay(shifted, 'soaked')).toBe(false);
    });
});

describe('in a party', () => {
    const mirrorOf = () => {
        const mirror = new RemotePeerEntity('p2', 'Porygon', 20, { x: 1, y: 1 });
        mirror.stats.ability = 'Run Away';
        delete mirror.stats.secondAbility;
        recordMirrorExclusiveGrant(mirror, GRANT);
        return mirror;
    };
    const context = (said: string[]): TurnEngineContext =>
        ({
            addMessage: (key: string) => void said.push(key),
            cureStatusOnEntity: (target: DungeonEntity, status: StatusType, quiet?: boolean) =>
                engine.cure(target, status, quiet ? undefined : key => void said.push(typeof key === 'string' ? key : key.key)),
        }) as unknown as TurnEngineContext;

    it('the host\'s hit names the new type, and the owner\'s body takes it and says so', () => {
        const mirror = mirrorOf();
        mirror.stats.hp = 20;
        expect(answerWithTypeShift(mirror, 'Fire', lift)).toBe('Water');
        const [hit] = replicatedHitsFromResults(
            [{ hit: true, damage: 3, messages: [], targetDefeated: false, targetId: mirror.id, typeShift: 'Water' }],
            { entityById: () => mirror },
        );
        expect(hit).toMatchObject({ targetPeerId: 'p2', typeShift: 'Water' });

        const own = holder();
        const said: string[] = [];
        const foe = { ...holder('Rattata', {}), id: 'enemy-1', isPlayer: false } as DungeonEntity;
        CombatResolver.applyReplicatedHit(foe, own, 'Ember', hit!, true, context(said));
        expect(own.stats.types).toEqual(['Water']);
        expect(said).toContain('dungeon.log.item.exclusive-type-shift');

        // Another player's copy takes it without the line; a body without the item never does.
        const quiet: string[] = [];
        const copy = mirrorOf();
        CombatResolver.applyReplicatedHit(foe, copy, 'Ember', hit!, false, context(quiet));
        expect(copy.stats.types).toEqual(['Water']);
        expect(quiet).not.toContain('dungeon.log.item.exclusive-type-shift');
        const bare = holder('Porygon', {});
        CombatResolver.applyReplicatedHit(foe, bare, 'Ember', hit!, true, context([]));
        expect(bare.stats.types).toEqual(['Normal']);
    });

    it('takes the Soak off on every copy, with the item\'s line alone on the owner\'s screen', () => {
        const foe = { ...holder('Rattata', {}), id: 'enemy-1', isPlayer: false } as DungeonEntity;
        const own = holder();
        const copy = mirrorOf();
        for (const [body, real] of [[own, true], [copy, false]] as const) {
            body.statuses = [{ type: 'soaked', turnsLeft: 5 }];
            const said: string[] = [];
            CombatResolver.applyReplicatedHit(foe, body, 'Absorb', { damage: 1, typeShift: 'Grass' }, real, context(said));
            expect(liveTypes(body)).toEqual(['Grass']);
            expect(body.statuses).toEqual([]);
            expect(said).not.toContain('dungeon.log.status.soaked.expired');
            expect(said.includes('dungeon.log.item.exclusive-type-shift')).toBe(real);
        }
        // The owner's next sheet says the same whole: the item's type, with a new Soak over it.
        own.statuses = [{ type: 'soaked', turnsLeft: 5 }];
        applyCombatSheet(copy, parseCombatSheet(wire(combatSheetOf(own))) as CombatSheet);
        expect(liveTypes(copy)).toEqual(['Water']);
        copy.statuses = [];
        expect(liveTypes(copy)).toEqual(['Grass']);
    });

    it('rides the combat sheet whole, one of the 18 types or nothing', () => {
        const owner = holder();
        shiftBodyType(owner.stats, 'Ghost');
        const sheet = parseCombatSheet(wire(combatSheetOf(owner))) as CombatSheet;
        expect(sheet.typeShift).toBe('Ghost');
        const mirror = mirrorOf();
        applyCombatSheet(mirror, sheet);
        expect(mirror.stats).toMatchObject({ types: ['Ghost'], typeShift: { own: ['Normal'] } });
        shiftBodyType(owner.stats, undefined);
        applyCombatSheet(mirror, parseCombatSheet(wire(combatSheetOf(owner))) as CombatSheet);
        expect(mirror.stats.types).toEqual(['Normal']);
        expect(mirror.stats.typeShift).toBeUndefined();
        for (const odd of ['Sound', '???', 7]) {
            const read = parseCombatSheet(wire({ ...sheet, typeShift: odd }));
            expect(read).not.toBeNull();
            expect(read).not.toHaveProperty('typeShift');
        }
    });

    it("rides presence `ty`: '' is its own types, and absent keeps the mirror's", () => {
        const base = { name: 'Bill', species: 'Porygon', badge: '', floor: 2, hp: 30, maxHp: 30, x: 2, y: 2 };
        expect(parsePresence(wire({ ...base, ty: 'Ghost' }))?.ty).toBe('Ghost');
        expect(parsePresence(wire({ ...base, ty: 'Sound' }))?.ty).toBe('');
        const mirror = mirrorOf();
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, ty: 'Ghost' });
        expect(mirror.stats.types).toEqual(['Ghost']);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30 });
        expect(mirror.stats.types).toEqual(['Ghost']);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, ty: '' });
        expect(mirror.stats.types).toEqual(['Normal']);
    });

    it('ends on the host\'s copy too when the item leaves the party', () => {
        const mirror = mirrorOf();
        answerWithTypeShift(mirror, 'Fire', lift);
        recordMirrorExclusiveGrant(mirror, {});
        expect(mirror.stats.types).toEqual(['Normal']);
    });
});
