import type { TypeName } from '@pkmn/data';

import { BALANCE } from '../../../shared/config/balance.config';
import { dungeonLevel, enemyLevelForFloor, floorsForDungeon, type DungeonWeather } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY, getItemDef } from '../../../shared/config/item-registry';
import {
    DEFAULT_PMD_STAT_STAGES,
    explainPMDDamage,
    getMoveMechanics,
    getPMDMove,
    eosAbilities,
    getPMDSpecies,
    lastIqSkillsOn,
    moveDamageRule,
    ohkoRefusal,
    pmdGenerations,
    type MoveDamageRule,
    type PMDDamageResult,
    type PMDDamageTrace,
} from '../../../shared/lib/pokemon-data';
import { clamp } from '../../../shared/lib/util/clamp';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { scaledBossMaxHp, bossHpMultiplier } from '../../multiplayer/lib/run-entrants';
import {
    abilityAbsorbs,
    abilityNamed,
    abilityStrikesAgainScale,
    abilitySmotheredType,
    abilityStrongWindsOnFloor,
    abilityWondersGuard,
    activeAbilities,
    activeAbility,
} from '../../dungeon/lib/turn-system/ability-engine';
import { createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats, EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import { burnWeakens, landedDamage, type LandedDamage, type LandedDamageLayers } from '../../dungeon/lib/turn-system/landed-damage';
import { moveFailsOn } from '../../dungeon/lib/turn-system/move-conditions';
import { iqDamageDealtScalar } from '../../dungeon/lib/turn-system/iq-skills';
import { isMoveImplemented } from '../../dungeon/lib/turn-system/move-support';
import { screenScalarFor, wideOpenScalarFor } from '../../dungeon/lib/turn-system/status-engine';
import { CALCULATOR_SECTION_ID } from './calculator-link';

/**
 * The wiki's damage calculator (owner, 2026-12-02): a player picks two
 * Pokémon and a move and reads the damage and every step of how the game
 * got it. Everything here CALLS the game's code: `explainPMDDamage` is
 * `calculatePMDDamage` with its own numbers recorded, `landedDamage` is the
 * combat resolver's burn, enemy tuning and screen layers, the bodies'
 * stats are `createEntityStats` and the ability checks are the turn
 * system's. Nothing is recomputed beside them, and
 * `damage-calculator.engine.spec.ts` holds the result equal to a real
 * `CombatResolver` strike for a table of matchups.
 */

/** Who swings: a member of your team at a foe, or a foe at your team. */
export type CalcSide = 'team' | 'foe';
/** What the foe is: a wild Pokémon, a story boss or the weekly raid's boss. */
export type FoeKind = 'wild' | 'boss' | 'raid';
export const CALC_SIDES: readonly CalcSide[] = ['team', 'foe'];
export const FOE_KINDS: readonly FoeKind[] = ['wild', 'boss', 'raid'];

/** The weathers a floor can have (`DungeonWeather`), '' for clear skies. */
export type CalcWeather = '' | DungeonWeather;
export const CALC_WEATHERS: readonly DungeonWeather[] = ['sunny', 'rain', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog'];

/** Stat stages run 0–20 with 10 neutral; the calculator shows the change from 10. */
export const STAGE_CHANGE_MAX = 10;

/** One side of the matchup. */
export interface CalcFighter {
    /** Species display name, as the dex spells it. */
    species: string;
    level: number;
    /** Ability display name; one of the species' own. */
    ability: string;
    /** Held item id with a stat bonus (`heldStatItems`), '' for none. */
    item: string;
    /** Change from the neutral stage: the attacker's attacking stat, the defender's defending one. */
    stage: number;
}

export interface CalcInputs {
    attacker: CalcFighter;
    defender: CalcFighter;
    /** Move display name. */
    move: string;
    side: CalcSide;
    foe: FoeKind;
    /** Bodies on your side (you, allies and other players): a boss's HP grows with it. */
    teamSize: number;
    weather: CalcWeather;
    critical: boolean;
    /** The attacker is burned. */
    burned: boolean;
    /** The defender has Reflect (physical) or Light Screen (special) up. */
    screen: boolean;
    /** The defender is Wide Open: it used Glaive Rush (doc 83 §3.11). */
    wideOpen: boolean;
    /** The defender is Grounded: Smack Down or Thousand Arrows hit it (doc 83 §3.11). */
    grounded: boolean;
    /** The attacker, on your team, knows Giant Toppler (IQ, doc 112). */
    giantToppler: boolean;
}

const gen = pmdGenerations.get(9);

// ─── Defaults: a new player's first floor ───

/** The new player's starter in the default matchup (a partner every quiz can give). */
export const DEFAULT_ATTACKER = 'Pikachu';
/** One of Tiny Woods' own enemies (`dungeon-spawn-tables.generated.ts`), the first dungeon. */
export const DEFAULT_DEFENDER = 'Wingull';
/** A move the default attacker knows at the starting level (`getDefaultMoveset`). */
export const DEFAULT_MOVE = 'Thunder Shock';
/** The registry index of the first dungeon (Tiny Woods). */
export const FIRST_DUNGEON_INDEX = 1;

/** The level an enemy on the first dungeon's first floor stands at. */
export function firstFloorEnemyLevel(): number {
    return enemyLevelForFloor(dungeonLevel(FIRST_DUNGEON_INDEX), 1, floorsForDungeon(FIRST_DUNGEON_INDEX));
}

/**
 * A species' first ability. A dungeon body built by `createEntityStats` has
 * this one AND its second, both working (Explorers of Sky), and so does the
 * calculator's body while the picker shows either of them (`paperBody`).
 */
export function defaultAbility(species: string): string {
    return eosAbilities(species)[0] ?? getPMDSpecies(species)?.abilities['0'] ?? '';
}

/** Every ability the species can have, first one first. */
export function abilitiesOf(species: string): string[] {
    const abilities = getPMDSpecies(species)?.abilities;
    return abilities ? [...new Set(Object.values(abilities).filter((name): name is string => !!name))] : [];
}

function fighter(species: string, level: number): CalcFighter {
    return { species, level, ability: defaultAbility(species), item: '', stage: 0 };
}

/** The starter at the starting level against a Tiny Woods enemy on floor 1. */
export function defaultInputs(): CalcInputs {
    return {
        attacker: fighter(DEFAULT_ATTACKER, BALANCE.starterLevel),
        defender: fighter(DEFAULT_DEFENDER, firstFloorEnemyLevel()),
        move: DEFAULT_MOVE,
        side: 'team',
        foe: 'wild',
        teamSize: 1,
        weather: '',
        critical: false,
        burned: false,
        screen: false,
        wideOpen: false,
        grounded: false,
        giantToppler: false,
    };
}

// ─── What can be picked ───

/** Every species in the dex the game runs on, by name. */
export function speciesNames(): string[] {
    return [...gen.species].map(species => species.name).sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * The rules whose damage the calculator can show from its inputs alone.
 * Left out: the moves the resolver branches on itself (`resolver`), and the
 * ones whose power is rolled per use (Magnitude, Present, Psywave), set by
 * the floor (Hidden Power, Natural Gift) or by stored stocks (Spit Up).
 */
const SHOWN_RULES: ReadonlySet<MoveDamageRule | undefined> = new Set<MoveDamageRule | undefined>([
    undefined, 'punishment', 'user-hp', 'user-hp-falloff', 'target-hp', 'target-half-hp', 'target-weight', 'weight-ratio',
    'half-speed', 'faster-user', 'moves-first', 'last-move-failed', 'empty-hand', 'poisoned-target', 'lowered-user',
    'raised-user', 'hits-taken', 'user-type', 'pp', 'fixed', 'ohko', 'iq',
    'statused-user', 'sleeping-target', 'sleepers-only', 'paralyzed-target',
]);
const ROLLED_FIXED_MOVES: ReadonlySet<string> = new Set(['psywave']);

/** True for a damaging move the game performs and the calculator can show. */
export function isCalculableMove(name: string): boolean {
    const move = gen.moves.get(name);
    if (!move || move.category === 'Status' || move.isZ || move.isMax) return false;
    if (!isMoveImplemented(move.name)) return false;
    return SHOWN_RULES.has(moveDamageRule(move.id)) && !ROLLED_FIXED_MOVES.has(move.id);
}

let movesCache: string[] | null = null;
/** Every move `isCalculableMove` accepts, by name. */
export function calculableMoves(): string[] {
    movesCache ??= [...gen.moves].map(move => move.name).filter(isCalculableMove).sort((a, b) => a.localeCompare(b, 'en'));
    return movesCache;
}

/** The held items that add to a stat the damage reads (`held.atk` and the rest). */
export function heldStatItems(): { id: string; name: string }[] {
    return Object.values(ITEM_REGISTRY)
        .filter(item => item.held && (item.held.atk || item.held.def || item.held.spAtk || item.held.spDef))
        .map(item => ({ id: item.id, name: item.name }));
}

/** A held item's bonus on a body's stats: the same four the dungeon adds when an item is held (`applyHeldBonuses`). */
function holdItem(stats: EntityStats, itemId: string): void {
    const held = itemId ? getItemDef(itemId)?.held : undefined;
    if (!held) return;
    stats.atk += held.atk ?? 0;
    stats.def += held.def ?? 0;
    stats.spAtk += held.spAtk ?? 0;
    stats.spDef += held.spDef ?? 0;
}

// ─── The matchup ───

/** A paper body: what the turn system's ability and screen checks read, nothing on a board. */
function paperBody(id: string, who: CalcFighter, statuses: EntityStatus[], isPlayer: boolean): DungeonEntity {
    const stats = createEntityStats(who.species, who.level);
    holdItem(stats, who.item);
    // One of the species' own two (Explorers of Sky's pair) is the body as a
    // dungeon builds it: both at once. Any other pick is that ability alone.
    if (who.ability && who.ability !== stats.ability && who.ability !== stats.secondAbility) {
        stats.ability = who.ability;
        delete stats.secondAbility;
    }
    return {
        id,
        speciesName: who.species,
        pokemonId: '0000',
        position: { x: 0, y: 0 },
        direction: 'right',
        stats,
        statuses,
        moves: [],
        // Poltergeist asks whether the target holds one.
        heldItem: who.item || null,
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** Why a hit does nothing, when it does nothing. */
export type NoDamageReason = 'no-effect' | 'absorbed' | 'wonder-guard' | 'smothered-rain' | 'smothered-sunny';

export interface MatchupResult {
    inputs: CalcInputs;
    attackerTypes: readonly TypeName[];
    defenderTypes: readonly TypeName[];
    /** The defender's max HP, a boss's multiplier included. */
    defenderHp: number;
    /** A boss's HP multiplier for the team size, 1 otherwise. */
    hpMultiplier: number;
    moveType: string;
    category: 'Physical' | 'Special' | 'Status';
    /** `[min, max]` strikes for a multi-hit move; every number here is one strike. */
    strikes: readonly [number, number] | null;
    /** `calculatePMDDamage`'s result for these inputs. */
    engine: PMDDamageResult;
    trace: PMDDamageTrace;
    /** The resolver's layers for this matchup. */
    layers: LandedDamageLayers;
    /** Each of the 16 rolls through those layers. */
    rolls: readonly LandedDamage[];
    /** Set when the hit lands for nothing; the rolls are then moot. */
    noDamage: NoDamageReason | null;
    /** The damage one strike lands: lowest and highest roll. */
    range: readonly [number, number];
    /**
     * Parental Bond (#6486, part 14): the second strike a team leader's move
     * that strikes once lands, at `scale` of the damage (the resolver's
     * `damageScale`, on the floor factor's slot). Null otherwise.
     */
    secondStrike: { ability: string; scale: number; range: readonly [number, number] } | null;
    /** Hits to bring the defender down from full HP: with the best rolls, and with the worst. */
    hitsToDefeat: readonly [number, number] | null;
}

/**
 * The matchup the way the combat resolver works a landed strike out
 * (`CombatResolver.resolveStrike`): the same context into the damage
 * function, the same layers after the roll, the same checks that turn a
 * hit into nothing. Throws only for a species or move the dex lacks.
 */
export function calculateMatchup(inputs: CalcInputs): MatchupResult {
    const { attacker, defender } = inputs;
    const foeAttacks = inputs.side === 'foe';
    const screens: EntityStatus[] = inputs.screen
        ? [{ type: 'reflect', turnsLeft: -1 }, { type: 'lightScreen', turnsLeft: -1 }]
        : [];
    const burn: EntityStatus[] = inputs.burned ? [{ type: 'burn', turnsLeft: -1 }] : [];
    const open: EntityStatus[] = inputs.wideOpen ? [{ type: 'wideOpen', turnsLeft: -1 }] : [];
    const attackerBody = paperBody('calc-attacker', attacker, burn, !foeAttacks);
    // A foe has no IQ skills.
    if (inputs.giantToppler && !foeAttacks) attackerBody.stats.iqSkills = ['Giant Toppler'];
    const held: EntityStatus[] = inputs.grounded ? [{ type: 'grounded', turnsLeft: -1 }] : [];
    const defenderBody = paperBody('calc-defender', defender, [...screens, ...open, ...held], foeAttacks);

    // A boss's wall (boss-floor.ts): only the foe gets one, and only when it is the one being hit.
    const bossDefender = !foeAttacks && inputs.foe !== 'wild';
    const hpMultiplier = bossDefender
        ? bossHpMultiplier({ extraMembers: Math.max(0, inputs.teamSize - 1), isSwarm: false, isRaid: inputs.foe === 'raid' })
        : 1;
    const defenderHp = bossDefender
        ? scaledBossMaxHp(defenderBody.stats.maxHp, hpMultiplier)
        : defenderBody.stats.maxHp;
    defenderBody.stats.maxHp = defenderBody.stats.hp = defenderHp;

    const pmdMove = getPMDMove(inputs.move);
    const { hits, breaksScreens } = getMoveMechanics(inputs.move);
    const rule = moveDamageRule(pmdMove.id);
    const attackStage = 10 + clamp(attacker.stage, -STAGE_CHANGE_MAX, STAGE_CHANGE_MAX);
    const defenseStage = 10 + clamp(defender.stage, -STAGE_CHANGE_MAX, STAGE_CHANGE_MAX);

    // The context `resolveStrike` builds, for two fresh bodies at full HP
    // with no IQ skills (Giant Toppler is a layer below) and no floor conditions.
    const { result: engine, trace } = explainPMDDamage(attacker.species, defender.species, inputs.move, {
        attackerHp: attackerBody.stats.hp,
        defenderHp,
        attackerHalfSpeed: false,
        attackerFaster: false,
        attackerLastMoveFailed: false,
        // A fresh body has taken no hits: Rage Fist shows its 50.
        attackerHitsTaken: 0,
        // The calculator has no held item: Acrobatics shows the empty hand.
        attackerHoldsItem: false,
        attackerIq: 0,
        // Facade reads the burn the inputs asked for. Wake-Up Slap and
        // Smelling Salts show a target with neither condition, and Dream Eater
        // a sleeper, as Steel Roller shows a floor with a terrain.
        attackerFacadeStatus: inputs.burned,
        movePpFraction: rule === 'pp' ? 1 : undefined,
        hitsOverride: hits ? 1 : undefined,
        attackerLevel: attacker.level,
        defenderLevel: defender.level,
        attackerStatStages: { ...DEFAULT_PMD_STAT_STAGES, atk: attackStage, spAtk: attackStage },
        defenderStatStages: { ...DEFAULT_PMD_STAT_STAGES, def: defenseStage, spDef: defenseStage },
        attackerAbility: activeAbility(attackerBody),
        defenderAbility: activeAbility(defenderBody),
        attackerAbilities: activeAbilities(attackerBody),
        defenderAbilities: activeAbilities(defenderBody),
        attackerHpFraction: 1,
        defenderHpFraction: 1,
        // A burn is an afflicting status: Guts reads it.
        attackerHasStatus: inputs.burned,
        // Wide Open and Grounded are afflictions, as the resolver reads them (Hex, Marvel Scale).
        defenderHasStatus: inputs.wideOpen || inputs.grounded,
        defenderPoisoned: false,
        isCritical: inputs.critical,
        isTeamMember: !foeAttacks,
        weather: inputs.weather || undefined,
        // Delta Stream (#6486, part 16): the two bodies are the whole floor.
        ...(abilityStrongWindsOnFloor([attackerBody, defenderBody]) ? { strongWinds: true } : {}),
        // The paper bodies' stats, the held item's bonus in them: the
        // calc rolls with the body's own numbers, as in a dungeon.
        attackerStats: attackerBody.stats,
        defenderStats: defenderBody.stats,
        iqSkills: [],
        typeless: false,
        // Smack Down's Grounded (doc 83 §3.11): Levitate and a Flying type
        // lose their footing against Ground, as `strikeDamageContext` says.
        ...(inputs.grounded ? { defenderGrounded: true } : {}),
    });

    const flat = rule === 'fixed' || rule === 'ohko';
    const layers: LandedDamageLayers = {
        flat,
        // The paper attacker carries the burn the inputs asked for.
        burnWeakened: burnWeakens(attackerBody, pmdMove),
        enemyTuning: foeAttacks
            ? { range: pmdMove.range ?? 'front-1', isBoss: inputs.foe === 'boss', isRaidBoss: inputs.foe === 'raid', attackerHpFraction: 1, attackerLevel: attacker.level }
            : null,
        // A screen breaker (Brick Break) takes the screen off before its hit lands.
        screenScalar: flat || breaksScreens ? 1 : screenScalarFor(defenderBody, pmdMove.category, attackerBody),
        floorScalar: 1,
        wideOpenScalar: flat ? 1 : wideOpenScalarFor(defenderBody),
        iqDealtScalar: flat ? 1 : iqDamageDealtScalar(attackerBody, defenderBody),
    };
    const rolls = engine.damageRolls.map(roll => landedDamage(roll, layers));

    // The resolver's order: a target the move fails on (Poltergeist,
    // Synchronoise, Sky Drop) or a one-hit KO's boss and level rule (doc 83 §4.5),
    // an absorbing ability, then a 0× match-up, then Wonder Guard.
    const moveType = trace.moveType as TypeName;
    const ohkoRefused = rule === 'ohko' && ohkoRefusal(
        { level: attacker.level, boss: foeAttacks && inputs.foe !== 'wild' },
        { level: defender.level, boss: bossDefender },
    ) !== null;
    // Primordial Sea and Desolate Land (doc 109): the two bodies are the whole floor.
    const smothered = pmdMove.category === 'Status'
        ? undefined
        : abilitySmotheredType([attackerBody, defenderBody], inputs.weather);
    const noDamage: NoDamageReason | null = smothered?.type === moveType
        ? `smothered-${smothered.weather}`
        : ohkoRefused || moveFailsOn(inputs.move, attackerBody, defenderBody)
        ? 'no-effect'
        : abilityAbsorbs(defenderBody, moveType)
        ? 'absorbed'
        : engine.typeEffectiveness === 0
            ? 'no-effect'
            : abilityWondersGuard(defenderBody, engine.typeEffectiveness, false)
                ? 'wonder-guard'
                : null;
    const landed = rolls.map(roll => (noDamage ? 0 : roll.landed));
    const range = [Math.min(...landed), Math.max(...landed)] as const;
    // Parental Bond: only a leader's move repeats (`TurnEngine.executeExtraSwing`).
    const againScale = foeAttacks || noDamage || pmdMove.category === 'Status' ? 0 : abilityStrikesAgainScale(attackerBody, !hits);
    const again = againScale > 0
        ? engine.damageRolls.map(roll => landedDamage(roll, { ...layers, floorScalar: layers.floorScalar * againScale }).landed)
        : [];
    const secondStrike = againScale > 0
        ? { ability: abilityNamed(attackerBody, 'moveStrikesAgain'), scale: againScale, range: [Math.min(...again), Math.max(...again)] as const }
        : null;
    return {
        inputs,
        attackerTypes: attackerBody.stats.types as TypeName[],
        defenderTypes: defenderBody.stats.types as TypeName[],
        defenderHp,
        hpMultiplier,
        moveType: trace.moveType,
        category: pmdMove.category,
        strikes: hits ? [hits.min, hits.max] : null,
        engine,
        trace,
        layers,
        rolls,
        noDamage,
        range,
        secondStrike,
        hitsToDefeat: range[0] > 0 ? [Math.ceil(defenderHp / range[1]), Math.ceil(defenderHp / range[0])] : null,
    };
}

// ─── The link: inputs in a plain #hash ───

const id = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const speciesByLink = (value: string | null) => (value ? gen.species.get(value)?.name : undefined);
const moveByLink = (value: string | null) => {
    const name = value ? gen.moves.get(value)?.name : undefined;
    return name && isCalculableMove(name) ? name : undefined;
};
const wholeNumber = (value: string | null, min: number, max: number): number | undefined => {
    if (value === null || !/^-?\d+$/.test(value)) return undefined;
    return clamp(Number(value), min, max);
};
const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
    allowed.find(entry => entry === value);

/**
 * The share link's fragment: `damage-calculator?a=pikachu&al=5&…`. A plain
 * `#hash` (no route, no server), so a pasted link opens the reader on the
 * calculator with the same matchup. Ids are the dex's (`pikachu`,
 * `thundershock`); a flag that is off is left out.
 */
export function matchupFragment(inputs: CalcInputs): string {
    const params = new URLSearchParams();
    const side = (prefix: string, who: CalcFighter) => {
        params.set(prefix, id(who.species));
        params.set(`${prefix}l`, String(who.level));
        if (who.ability && who.ability !== defaultAbility(who.species)) params.set(`${prefix}a`, id(who.ability));
        if (who.item) params.set(`${prefix}i`, who.item);
        if (who.stage) params.set(`${prefix}s`, String(who.stage));
    };
    side('a', inputs.attacker);
    side('d', inputs.defender);
    params.set('m', id(inputs.move));
    params.set('s', inputs.side);
    if (inputs.foe !== 'wild') params.set('f', inputs.foe);
    if (inputs.teamSize !== 1) params.set('t', String(inputs.teamSize));
    if (inputs.weather) params.set('w', inputs.weather);
    if (inputs.critical) params.set('c', '1');
    if (inputs.burned) params.set('b', '1');
    if (inputs.screen) params.set('r', '1');
    if (inputs.wideOpen) params.set('o', '1');
    if (inputs.grounded) params.set('g', '1');
    if (inputs.giantToppler) params.set('q', '1');
    return `${CALCULATOR_SECTION_ID}?${params.toString()}`;
}

/**
 * The inputs a fragment carries, or null when it is not the calculator's.
 * Anything missing, unknown or out of range is the default's value, so a
 * hand-edited or old link still opens a matchup.
 */
export function inputsFromFragment(fragment: string): CalcInputs | null {
    const hash = fragment.startsWith('#') ? fragment.slice(1) : fragment;
    const [section, query = ''] = hash.split('?', 2);
    if (section !== CALCULATOR_SECTION_ID) return null;
    const params = new URLSearchParams(query);
    const base = defaultInputs();
    const side = (prefix: string, fallback: CalcFighter): CalcFighter => {
        const species = speciesByLink(params.get(prefix)) ?? fallback.species;
        const abilityId = params.get(`${prefix}a`);
        const ability = abilitiesOf(species).find(name => id(name) === abilityId) ?? defaultAbility(species);
        const itemId = params.get(`${prefix}i`);
        return {
            species,
            level: wholeNumber(params.get(`${prefix}l`), 1, MAX_LEVEL) ?? fallback.level,
            ability,
            item: heldStatItems().some(item => item.id === itemId) ? itemId ?? '' : '',
            stage: wholeNumber(params.get(`${prefix}s`), -STAGE_CHANGE_MAX, STAGE_CHANGE_MAX) ?? 0,
        };
    };
    return {
        attacker: side('a', base.attacker),
        defender: side('d', base.defender),
        move: moveByLink(params.get('m')) ?? base.move,
        side: oneOf(params.get('s'), CALC_SIDES) ?? base.side,
        foe: oneOf(params.get('f'), FOE_KINDS) ?? base.foe,
        teamSize: wholeNumber(params.get('t'), 1, BALANCE.partyMaxPlayers) ?? base.teamSize,
        weather: oneOf(params.get('w'), CALC_WEATHERS) ?? '',
        critical: params.get('c') === '1',
        burned: params.get('b') === '1',
        screen: params.get('r') === '1',
        wideOpen: params.get('o') === '1',
        grounded: params.get('g') === '1',
        giantToppler: lastIqSkillsOn() && params.get('q') === '1',
    };
}
