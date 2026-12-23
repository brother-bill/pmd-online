import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { StatusType } from '../../../../shared/types/status';
import { STATUS_META, isAffliction } from '../turn-system/status-engine';
import {
    EXCLUSIVE_ALL_STATUSES,
    EXCLUSIVE_MECHANIC_KINDS,
    SELF_LAID_STATUSES,
    exclusiveEffectMechanic,
    exclusiveMechanicsOf,
    exclusiveBlocksSeal,
    exclusiveCounter,
    exclusiveCounterStatuses,
    exclusiveDamageScalar,
    exclusivePiercesScreens,
    exclusiveAmountOfKind,
    exclusiveExplosionGuard,
    exclusiveBoxDropScalar,
    exclusiveItemOfKind,
    exclusiveXpScalar,
    exclusivePpSaver,
    exclusiveRegenIntervalScalar,
    exclusiveWeatherSpeeds,
    weatherHolds,
} from './exclusive-mechanics';

/**
 * The bag's ability mechanics (doc 88 §4, EX-1c, EX-1d, EX-6a and EX-3a), pure: an
 * item's effect in, the `PMDAbilityMechanic` the ability engine runs out,
 * named by the item, and PP Saver, EX-6a's readers and EX-3a's weather speed
 * off the same record.
 * The engine's half is `exclusive-defensive-kinds.verified.spec.ts`,
 * `exclusive-weather-pp-kinds.verified.spec.ts`,
 * `exclusive-adapt-kinds.verified.spec.ts` and
 * `exclusive-type-kinds.verified.spec.ts`.
 */
describe('exclusive item mechanics', () => {
    const rows = Object.entries(ITEM_REGISTRY).filter(
        ([, item]) => item.exclusive && EXCLUSIVE_MECHANIC_KINDS.has(item.exclusive.effect.kind),
    );

    /** The recorded kinds no ability mechanic runs: each has a reader of its own. */
    const EX_6A = new Set(['pierceScreens', 'damageTakenScale', 'damageDealtScale', 'physicalCounter']);
    /** EX-6c's eleven, checked in `exclusive-on-hit.verified.spec.ts`. */
    const EX_6C = new Set([
        'typeMatchupUp', 'xpOnDamage', 'thrownBounce', 'thrownGuard', 'endureChance', 'lowHpWarp',
        'attackerSlow', 'invisibleWhenHit', 'speedUpWhenHit', 'statusReflect', 'moveReflect',
    ]);
    /** EX-6d's two, checked in `exclusive-floor-kinds.verified.spec.ts`. */
    const EX_6D = new Set(['regenScale', 'pickupUp']);
    /** EX-6e's six, checked in `exclusive-entry-kinds.verified.spec.ts`. */
    const EX_6E = new Set(['ppBoost', 'berryHeal', 'floorFullHeal', 'waterRegen', 'floorPpRestore', 'waterCure']);
    /** EX-6f's seven, checked in `exclusive-combat-kinds.verified.spec.ts`. */
    const EX_6F = new Set([
        'explosionGuard', 'ppOnDamage', 'drainFull', 'longToss', 'allyPassThrough', 'absorbTeamPoison', 'statMovesShareParty',
    ]);
    /** EX-6g's three, checked in `exclusive-last-kinds.verified.spec.ts`. */
    const EX_6G = new Set(['xpScale', 'pokeDropUp', 'typeShiftResist']);
    const READ_ELSEWHERE = new Set(['ppSaver', 'weatherSpeed', 'counterStatus', 'boxDropUp', ...EX_6A, ...EX_6C, ...EX_6D, ...EX_6E, ...EX_6F, ...EX_6G]);
    /** EX-6a's and EX-3a's two ability kinds each, the mechanic of an ability of another name. */
    const MECHANIC_OF: Record<string, string> = {
        weatherDamageImmunity: 'weatherChipImmunity',
        weatherStatusImmunity: 'statusImmunity',
        weatherStatusGuard: 'statusImmunity',
        typeGuard: 'typeAbsorb',
    };

    it('gives every registry row of the eleven ability kinds its mechanic: 271 items', () => {
        const ability = rows.filter(([, item]) => !READ_ELSEWHERE.has(item.exclusive!.effect.kind));
        expect(ability).toHaveLength(271);
        for (const [id, item] of ability) {
            const kind = item.exclusive!.effect.kind;
            expect(exclusiveEffectMechanic(item.exclusive!.effect)?.kind, id).toBe(MECHANIC_OF[kind] ?? kind);
        }
    });

    it('records EX-6a\'s four reader kinds, which are no ability mechanic: 32 items', () => {
        const read = rows.filter(([, item]) => EX_6A.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(32);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
    });

    it('records EX-6c\'s eleven kinds, which are no ability mechanic: 35 items', () => {
        const read = rows.filter(([, item]) => EX_6C.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(35);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
    });

    it('records EX-6d\'s two body kinds, which are no ability mechanic: 11 items', () => {
        const read = rows.filter(([, item]) => EX_6D.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(11);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
        expect(exclusiveRegenIntervalScalar({ exclusiveGrant: { mechanics: ['heal_pendant'] } })).toBe(0.5);
        expect(exclusiveRegenIntervalScalar({ exclusiveGrant: { mechanics: ['merry_scarf'] } })).toBe(1);
        expect(exclusiveRegenIntervalScalar(undefined)).toBe(1);
    });

    it('records EX-6f\'s seven kinds, which are no ability mechanic: 34 items', () => {
        const read = rows.filter(([, item]) => EX_6F.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(34);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
        const given = (id: string) => ({ exclusiveGrant: { mechanics: [id] } });
        expect(exclusiveExplosionGuard(given('rocky_torc'))).toEqual({ name: 'Rocky Torc', guard: 'one' });
        expect(exclusiveExplosionGuard(given('ball_scarf'))).toEqual({ name: 'Ball Scarf', guard: 'half' });
        expect(exclusiveExplosionGuard(given('plant_torc'))).toBeNull();
        expect(exclusiveExplosionGuard(undefined)).toBeNull();
        expect(exclusiveAmountOfKind(given('purify_veil'), 'absorbTeamPoison')).toEqual({ name: 'Purify Veil', amount: 10 });
        expect(exclusiveItemOfKind(given('plant_torc'), 'drainFull')).toBe('Plant Torc');
    });

    it('records EX-6g\'s three kinds, which are no ability mechanic: 10 items', () => {
        const read = rows.filter(([, item]) => EX_6G.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(10);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
        const given = (id: string) => ({ exclusiveGrant: { mechanics: [id] } });
        expect(exclusiveXpScalar(given('lava_bow'))).toBe(1 + BALANCE.exclusiveItems.expBoost);
        expect(exclusiveXpScalar(given('neon_scarf'))).toBe(1);
        expect(exclusiveXpScalar(undefined)).toBe(1);
        expect(exclusiveItemOfKind(given('neon_scarf'), 'pokeDropUp')).toBe('Neon Scarf');
    });

    it('records EX-6e\'s six kinds, which are no ability mechanic: 23 items', () => {
        const read = rows.filter(([, item]) => EX_6E.has(item.exclusive!.effect.kind));
        expect(read).toHaveLength(23);
        for (const [id, item] of read) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
        const celebi = { exclusiveGrant: { mechanics: ['chrono_veil'] } };
        expect(exclusiveAmountOfKind(celebi, 'floorPpRestore')).toEqual({ name: 'Chrono Veil', amount: 1 });
        expect(exclusiveAmountOfKind(celebi, 'ppBoost')).toBeNull();
        expect(exclusiveAmountOfKind(undefined, 'ppBoost')).toBeNull();
        expect(exclusiveItemOfKind({ exclusiveGrant: { mechanics: ['cater_belt'] } }, 'berryHeal')).toBe('Cater-Belt');
        expect(exclusiveItemOfKind(celebi, 'berryHeal')).toBeUndefined();
    });

    it('gives the weather-proof items Overcoat\'s chip immunity, and the Weather Cape every affliction in Clear', () => {
        expect(exclusiveEffectMechanic({ kind: 'weatherDamageImmunity' })).toEqual({ kind: 'weatherChipImmunity' });
        expect(exclusiveEffectMechanic({ kind: 'weatherStatusImmunity', weather: 'clear' })).toEqual({
            kind: 'statusImmunity',
            statuses: [...EXCLUSIVE_ALL_STATUSES],
            weather: 'clear',
        });
    });

    it('gives a type Gem every affliction in its own weather, and a type Globe an absorb that heals and raises nothing', () => {
        expect(exclusiveEffectMechanic({ kind: 'weatherStatusGuard', weather: 'fog' })).toEqual({
            kind: 'statusImmunity',
            statuses: [...EXCLUSIVE_ALL_STATUSES],
            weather: 'fog',
        });
        expect(exclusiveEffectMechanic({ kind: 'typeGuard', type: 'Fire' })).toEqual({ kind: 'typeAbsorb', moveType: 'Fire' });
    });

    it('puts a bag item that heals on a type before one that only guards it, whatever their ids\' order', () => {
        // The hook's id order: `defend_globe` before `red_armlet`.
        const names = exclusiveMechanicsOf({ exclusiveGrant: { mechanics: ['defend_globe', 'guard_gem', 'red_armlet'] } }).map(held => held.name);
        expect(names).toEqual(['Guard Gem', 'Red Armlet', 'Defend Globe']);
    });

    it('records the 26 weather speed rows, which are no ability mechanic', () => {
        const speed = rows.filter(([, item]) => item.exclusive!.effect.kind === 'weatherSpeed');
        expect(speed).toHaveLength(26);
        for (const [id, item] of speed) {
            const { effect } = item.exclusive!;
            if (effect.kind !== 'weatherSpeed') throw new Error(id);
            expect(exclusiveEffectMechanic(effect), id).toBeNull();
            const stats = { exclusiveGrant: { mechanics: [id] } };
            const weather = effect.weather === 'clear' ? null : effect.weather;
            expect(exclusiveWeatherSpeeds(stats, weather), id).toEqual([{ ability: item.name, levels: 1 }]);
            expect(exclusiveWeatherSpeeds(stats, 'snow'), id).toEqual([]);
        }
    });

    it('gives a rise per item whose weather holds, and none where no weather can be read', () => {
        const stats = { exclusiveGrant: { mechanics: ['grass_gem', 'morning_bow', 'red_armlet', 'sky_gem'] } };
        expect(exclusiveWeatherSpeeds(stats, null).map(rise => rise.ability)).toEqual(['Morning Bow', 'Sky Gem']);
        expect(exclusiveWeatherSpeeds(stats, 'sunny').map(rise => rise.ability)).toEqual(['Grass Gem']);
        expect(exclusiveWeatherSpeeds(stats, undefined)).toEqual([]);
        expect(exclusiveWeatherSpeeds(undefined, null)).toEqual([]);
    });

    it('records the 58 counterStatus rows, which are no ability mechanic, and never two on one Pokémon', () => {
        const counter = rows.filter(([, item]) => item.exclusive!.effect.kind === 'counterStatus');
        expect(counter).toHaveLength(58);
        const helped: string[] = [];
        for (const [id, item] of counter) {
            const { effect, appliesTo } = item.exclusive!;
            if (effect.kind !== 'counterStatus' || !('species' in appliesTo)) throw new Error(id);
            helped.push(...appliesTo.species);
            expect(exclusiveEffectMechanic(effect), id).toBeNull();
            expect(exclusiveCounterStatuses({ exclusiveGrant: { mechanics: [id] } }), id).toEqual([
                { name: item.name, statuses: effect.statuses, ...(effect.gender ? { gender: effect.gender } : {}) },
            ]);
        }
        expect(new Set(helped).size).toBe(helped.length);
        expect(exclusiveCounterStatuses(undefined)).toEqual([]);
    });

    it('stops a seal for Shadow Veil, the Disable items, the rings, and a weather guard in its weather only', () => {
        const blocks = (id: string, weather: string | null | undefined) =>
            exclusiveBlocksSeal({ exclusiveGrant: { mechanics: [id] } }, weather);
        for (const id of ['shadow_veil', 'predict_torc', 'repel_scarf', 'reli_torc', 'life_ring', 'ancient_ring']) {
            expect(id in ITEM_REGISTRY, id).toBe(true);
            expect(blocks(id, undefined), id).toBe(true);
        }
        expect(blocks('wool_bow', null)).toBe(false);
        expect(blocks('weather_cape', null)).toBe(true);
        expect(blocks('weather_cape', 'rain')).toBe(false);
        expect(blocks('weather_cape', undefined)).toBe(false);
        expect(blocks('aqua_gem', 'rain')).toBe(true);
        expect(exclusiveBlocksSeal(undefined, null)).toBe(false);
    });

    it('reads the screens, the damage scales and the counter off a body\'s grant record', () => {
        const body = (...ids: string[]) => ({ stats: { exclusiveGrant: { mechanics: ids } } });
        expect(exclusivePiercesScreens(undefined)).toBe(false);
        expect(exclusivePiercesScreens(body('red_armlet').stats)).toBe(false);
        expect(exclusivePiercesScreens(body('volt_torc').stats)).toBe(true);

        const palkia = body('air_blade');
        const regirock = body('rock_sash');
        const vulpix = body('glowing_bow');
        const plain = body();
        expect(exclusiveDamageScalar(plain, plain, 'Physical')).toBe(1);
        expect(exclusiveDamageScalar(palkia, plain, 'Special')).toBe(1.5);
        expect(exclusiveDamageScalar(plain, regirock, 'Physical')).toBe(0.5);
        expect(exclusiveDamageScalar(plain, regirock, 'Special')).toBe(1);
        expect(exclusiveDamageScalar(plain, vulpix, 'Special')).toBe(0.5);
        expect(exclusiveDamageScalar(plain, vulpix, 'Physical')).toBe(1);
        expect(exclusiveDamageScalar(palkia, regirock, 'Physical')).toBe(0.75);
        // Palkia's own Blade does not strengthen a hit on itself.
        expect(exclusiveDamageScalar(palkia, palkia, 'Physical')).toBe(1);
        expect(exclusiveDamageScalar(undefined, regirock, 'Physical')).toBe(0.5);

        expect(exclusiveCounter(undefined)).toBeNull();
        expect(exclusiveCounter(body('rock_sash').stats)).toBeNull();
        expect(exclusiveCounter(body('counter_ruff').stats)).toEqual({ name: 'Counter Ruff', fraction: 1 });
        expect(exclusiveCounter(body('anger_scarf').stats)).toEqual({ name: 'Anger Scarf', fraction: 0.25 });
        // Two different items would add their shares (rule 2), named by the first.
        expect(exclusiveCounter(body('anger_scarf', 'grass_blade').stats)).toEqual({ name: 'Anger Scarf', fraction: 0.5 });
    });

    it('records the five PP Saver rows, which are no ability mechanic', () => {
        const ppSaver = rows.filter(([, item]) => item.exclusive!.effect.kind === 'ppSaver');
        expect(ppSaver.map(([, item]) => item.name).sort()).toEqual(
            ['Luck Brooch', 'Magikarp Bow', 'Snub-Cape', 'Solrock Bow', 'Thundershard'],
        );
        for (const [id, item] of ppSaver) expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
    });

    it('gives the weather kinds Sand Veil\'s and Swift Swim\'s mechanics, with the item\'s weather', () => {
        expect(exclusiveEffectMechanic({ kind: 'weatherEvasion', weather: 'clear', stages: 2 })).toEqual({
            kind: 'weatherEvasion',
            weather: 'clear',
            stages: 2,
        });
        expect(exclusiveEffectMechanic({ kind: 'weatherDoubleStrike', weather: 'hail' })).toEqual({
            kind: 'weatherDoubleStrike',
            weather: 'hail',
        });
    });

    it('holds a `clear` row exactly when the floor has no weather, and every other row under its own', () => {
        expect(weatherHolds(null, 'clear')).toBe(true);
        expect(weatherHolds(undefined, 'clear')).toBe(true);
        for (const weather of ['rain', 'sunny', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog']) {
            expect(weatherHolds(weather, 'clear'), weather).toBe(false);
            expect(weatherHolds(weather, weather), weather).toBe(true);
        }
        expect(weatherHolds(null, 'rain')).toBe(false);
        expect(weatherHolds('sunny', 'rain')).toBe(false);
    });

    it('reads PP Saver off a body\'s grant record', () => {
        expect(exclusivePpSaver(undefined)).toBe(false);
        expect(exclusivePpSaver({ exclusiveGrant: { mechanics: ['red_armlet'] } })).toBe(false);
        expect(exclusivePpSaver({ exclusiveGrant: { mechanics: ['red_armlet', 'luck_brooch'] } })).toBe(true);
    });

    it('records the five egg items that raise the Treasure Box chance, and reads the raise off the record', () => {
        const box = rows.filter(([, item]) => item.exclusive!.effect.kind === 'boxDropUp');
        expect(box.map(([, item]) => item.name).sort()).toEqual(
            ['Brave Dust', 'Fallen Star', 'Fluff Dust', 'Laugh Dust', 'White Jewel'],
        );
        for (const [id, item] of box) {
            expect(exclusiveEffectMechanic(item.exclusive!.effect), id).toBeNull();
            expect(exclusiveBoxDropScalar({ exclusiveGrant: { mechanics: ['red_armlet', id] } }), id).toBe(
                BALANCE.exclusiveItems.treasureBoxDropUpScalar,
            );
        }
        expect(exclusiveBoxDropScalar(undefined)).toBe(1);
        expect(exclusiveBoxDropScalar({ exclusiveGrant: { mechanics: ['red_armlet'] } })).toBe(1);
        expect(BALANCE.exclusiveItems.treasureBoxDropUpScalar).toBeGreaterThan(1);
    });

    it('absorbs a type with Volt Absorb\'s heal, and charges Pressure\'s extra PP', () => {
        expect(exclusiveEffectMechanic({ kind: 'typeAbsorb', type: 'Flying' })).toEqual({
            kind: 'typeAbsorb',
            moveType: 'Flying',
            heal: true,
        });
        expect(exclusiveEffectMechanic({ kind: 'extraPpCost' })).toEqual({
            kind: 'extraPpCost',
            extra: BALANCE.abilities.pressureExtraPp,
        });
        // Every stat, as Clear Body.
        expect(exclusiveEffectMechanic({ kind: 'statDropImmunity' })).toEqual({ kind: 'statDropImmunity' });
        expect(exclusiveEffectMechanic({ kind: 'critImmunity' })).toEqual({ kind: 'critImmunity' });
        expect(exclusiveEffectMechanic({ kind: 'statBoost', atk: 1 })).toBeNull();
    });

    it('maps EoS\'s status names onto this game\'s, and Seal onto nothing yet', () => {
        const statuses = (immunity: Parameters<typeof exclusiveEffectMechanic>[0]) => {
            const mechanic = exclusiveEffectMechanic(immunity);
            return mechanic?.kind === 'statusImmunity' ? mechanic.statuses : null;
        };
        expect(statuses({ kind: 'statusImmunity', statuses: ['sleep'] })).toEqual(['sleep', 'yawn']);
        expect(statuses({ kind: 'statusImmunity', statuses: ['paralysis'] })).toEqual(['paralysis']);
        expect(statuses({ kind: 'statusImmunity', statuses: ['disable'] })).toEqual(['disable']);
        expect(statuses({ kind: 'statusImmunity', statuses: ['infatuation'] })).toEqual(['infatuation']);
        // Shadow Veil: Seal is no status, so `exclusiveBlocksSeal` answers for it.
        expect(statuses({ kind: 'statusImmunity', statuses: ['sealed'] })).toEqual([]);
        expect(statuses({ kind: 'statusImmunity', statuses: ['all'] })).toEqual(EXCLUSIVE_ALL_STATUSES);
    });

    it('`all` is every affliction in the status table but the ones a body lays on itself', () => {
        const table = (Object.keys(STATUS_META) as StatusType[]).filter(isAffliction);
        const wanted = table.filter(status => !SELF_LAID_STATUSES.includes(status));
        expect([...EXCLUSIVE_ALL_STATUSES].sort()).toEqual(wanted.sort());
        for (const status of SELF_LAID_STATUSES) expect(isAffliction(status), status).toBe(true);
        // Reflect, Safeguard and the rest of the holder's boons are not in it.
        expect(EXCLUSIVE_ALL_STATUSES).not.toContain('reflect');
    });

    it('reads a body\'s grant record, names each mechanic by its item, and gives nothing for no record', () => {
        expect(exclusiveMechanicsOf(undefined)).toEqual([]);
        expect(exclusiveMechanicsOf({})).toEqual([]);
        const record = { exclusiveGrant: { mechanics: ['red_armlet', 'grass_silk', 'no_such_item'] } };
        const mechanics = exclusiveMechanicsOf(record);
        expect(mechanics).toEqual([
            { name: 'Red Armlet', mechanic: { kind: 'typeAbsorb', moveType: 'Flying', heal: true } },
        ]);
        // The same record array reads back the same answer.
        expect(exclusiveMechanicsOf(record)).toBe(mechanics);
    });
});
