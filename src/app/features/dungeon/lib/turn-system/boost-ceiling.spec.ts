import { BALANCE } from '../../../../shared/config/balance.config';
import { PERMANENT_STATS, boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { applyExclusiveGrant } from '../exclusive/exclusive-grant';
import { applyLevelUps } from '../progression/level-up';
import { combatSheetOf } from './combat-sheet';
import { createEntityStats, createRosterStats, type RosterStatSource } from './entity-stats-factory';
import type { DungeonEntity, EntityStats } from './entity-types';
import { RemotePeerEntity, applyCombatSheet, applyPeerPresenceToMirror } from './remote-peer-entity';

/**
 * The limit on permanent boosts where a body is built (owner, 2026-12-29):
 * our own Pokémon, and a teammate's as its game describes it. An older game
 * still counts every vitamin, so what it sends is held to the limit here.
 */

const SPECIES = 'Machamp';
const source = (over: Partial<RosterStatSource> = {}): RosterStatSource => ({ species: SPECIES, dexNo: 68, level: 60, xp: 0, ...over });
const fullBoosts = () => Object.fromEntries(PERMANENT_STATS.map(stat => [stat, boostLimit(SPECIES, stat)]));
const hugeBoosts = () => Object.fromEntries(PERMANENT_STATS.map(stat => [stat, 5000]));
const body = (stats: EntityStats, heldItem: string | null = null) =>
    ({ speciesName: SPECIES, stats, heldItem, moves: [], statuses: [] }) as unknown as DungeonEntity;
const mirror = () => new RemotePeerEntity('peer', SPECIES, 60, { x: 0, y: 0 });
const numbers = ({ maxHp, atk, def, spAtk, spDef }: EntityStats) => ({ maxHp, atk, def, spAtk, spDef });
const presence = (stats: EntityStats) => ({
    hp: stats.hp, maxHp: stats.maxHp, level: stats.level, atk: stats.atk, def: stats.def, spa: stats.spAtk, spd: stats.spDef, hi: '',
});

/** Our Pokémon as a game from before the limit builds it. */
function olderGames(boost: number): EntityStats {
    const stats = createEntityStats(SPECIES, 60);
    for (const key of ['atk', 'def', 'spAtk', 'spDef'] as const) stats[key] += boost;
    stats.maxHp = stats.hp = stats.maxHp + boost;
    stats.combatBonuses = { atk: boost, def: boost, spAtk: boost, spDef: boost };
    return stats;
}

describe('our own Pokémon', () => {
    it('a boost above the limit builds the body the limit builds, at every level', () => {
        for (const level of [5, 50, 100]) {
            expect(createRosterStats(source({ level, statBoosts: hugeBoosts() }))).toEqual(
                createRosterStats(source({ level, statBoosts: fullBoosts() })),
            );
        }
        const top = createRosterStats(source({ level: 100, statBoosts: hugeBoosts() }));
        expect(top).toMatchObject({
            maxHp: BALANCE.boostLimits.maxHp,
            atk: BALANCE.boostLimits.attack,
            spDef: BALANCE.boostLimits.defense,
            speed: createEntityStats(SPECIES, 100).speed,
        });
    });

    it('nothing takes max HP past the most a Pokémon has, and the bag takes back what it really gave', () => {
        const stats = createRosterStats(source({ level: 100, statBoosts: { maxHp: boostLimit(SPECIES, 'maxHp') - 4 } }));
        applyExclusiveGrant(stats, { maxHp: 10 });
        expect(stats.maxHp).toBe(999);
        expect(applyExclusiveGrant(stats, { maxHp: 10 })).toBe(false);
        applyExclusiveGrant(stats, {});
        expect(stats.maxHp).toBe(995);

        const grown = createRosterStats(source({ level: 99, statBoosts: fullBoosts() }));
        applyExclusiveGrant(grown, { maxHp: 40 });
        applyLevelUps(grown, SPECIES, 100);
        expect(grown.maxHp).toBe(999);
    });
});

describe('a teammate, as its game describes it', () => {
    it('presence from an older game counts no further than the limit', () => {
        const theirs = mirror();
        applyPeerPresenceToMirror(theirs, presence(olderGames(3000)));
        const most = numbers(createRosterStats(source({ statBoosts: fullBoosts() })));
        // The IQ skills are not known yet, so a trade's raise is allowed for.
        for (const key of ['atk', 'def', 'spAtk', 'spDef'] as const) expect(theirs.stats[key]).toBe(Math.round(most[key] * 1.2));
        expect(theirs.stats.maxHp).toBe(most.maxHp + 10);
        expect(theirs.stats.hp).toBeLessThanOrEqual(theirs.stats.maxHp);
    });

    it('a sheet from an older game counts no further than the limit, capped or not', () => {
        const sheet = combatSheetOf(body(olderGames(3000)));
        const theirs = mirror();
        applyCombatSheet(theirs, sheet);
        const { maxHp, ...most } = numbers(createRosterStats(source({ statBoosts: fullBoosts() })));
        expect(numbers(theirs.stats)).toEqual({ ...most, maxHp: maxHp + 10 });
        expect(theirs.stats.combatBonuses!.atk).toBe(boostLimit(SPECIES, 'atk'));

        const capped = mirror();
        applyCombatSheet(capped, sheet, 20);
        expect(capped.stats.atk).toBe(createEntityStats(SPECIES, 20).atk + boostLimit(SPECIES, 'atk'));
    });

    it('never lowers a body inside the limit: full boosts, a band, an IQ trade, the bag', () => {
        for (const iq of [0, 999]) {
            const stats = createRosterStats(source({ iq, statBoosts: fullBoosts() }));
            stats.atk += 10;
            stats.combatBonuses = { ...stats.combatBonuses, atk: stats.combatBonuses!.atk! + 10 };
            applyExclusiveGrant(stats, { atk: 5, maxHp: 10 });
            const ours = body(stats, 'power_band');
            const theirs = mirror();
            theirs.stats.exclusiveGrant = { atk: 5, maxHp: 10 };
            applyCombatSheet(theirs, combatSheetOf(ours));
            expect(numbers(theirs.stats), `sheet at IQ ${iq}`).toEqual(numbers(stats));
            expect(theirs.stats.combatBonuses).toEqual(stats.combatBonuses);
            applyPeerPresenceToMirror(theirs, { ...presence(stats), hi: 'power_band' });
            expect(numbers(theirs.stats), `presence at IQ ${iq}`).toEqual(numbers(stats));
        }
    });
});
