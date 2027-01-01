import { BALANCE } from '../../config/balance.config';
import type { StatusType } from '../../types/status';
import { PMD_ABILITY_EFFECTS, type PMDAbilityMechanic } from './pmd-ability-effects';
import { calculatePMDDamage } from './pmd-damage';

/**
 * The ability descriptions are this project's own words, written from what
 * the engine does (header of pmd-ability-effects.ts). These specs hold each
 * line to its mechanic, so a retuned number or a changed rule fails here
 * until the line says the same thing, and they fail on the stock phrases of
 * the transcribed text the lines replaced, so a pasted line does not pass.
 */

const entries = Object.values(PMD_ABILITY_EFFECTS);

/** How a line names each status it promises or refuses. */
const STATUS_WORDS: Partial<Record<StatusType, RegExp>> = {
    poison: /\bpoisoned\b/,
    badPoison: /\bbadly poisoned\b/,
    sleep: /\bsleep\b/,
    yawn: /\bdrowsy\b/,
    paralysis: /\bparalyzed\b/,
    freeze: /\bfrozen\b/,
    confusion: /\bconfused\b/,
    cringe: /\bcringes\b/,
    burn: /\bburned\b/,
    infatuation: /\binfatuated\b/,
    terrified: /\bTerrified\b/,
    petrified: /\bpetrified\b/,
    nightmare: /\bnightmare\b/,
    // Napping is what Rest lays, so a line refusing it says Rest fails.
    napping: /\bRest fails\b/,
    taunt: /\btaunted\b/,
    torment: /\btormented\b/,
    encore: /\bEncore\b/,
    disable: /\bDisable\b/,
    healBlock: /\bHeal Block\b/,
};

/** How a line names the store's weather tokens (and a setter's). */
const WEATHER_WORDS: Record<string, RegExp> = {
    sunny: /\bsunny\b/,
    sun: /\bsun\b/,
    rain: /\brain\b/i,
    sandstorm: /\bsandstorm\b/,
    hail: /\bhail\b/i,
    clear: /\bclear skies\b/,
};

const STAGE_WORDS = ['no', 'one', 'two', 'three', 'four'];
const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Scalars a line puts into words. A value with no word here fails the spec:
 * retuning one of these means rewriting the line for the new value.
 */
const SCALAR_WORDS: Record<string, Record<number, string>> = {
    sleepDurationScalar: { 0.5: 'half as many turns' },
    statChangeScalar: { 2: 'counts double', [-1]: 'goes the other way' },
    secondaryChanceScalar: { 2: 'twice as likely' },
    weatherRegen: { 0.5: 'twice as fast', 0.25: 'four times as fast' },
    pinchTerrify: { 0.5: 'under half its maximum HP' },
    contactRecoil: { 0.5: 'half the damage' },
    statusBleed: { 0.5: 'half as much' },
    bellyDrainSteps: { 1: 'twice as fast' },
    statusMoveAccuracyScalar: { 0.5: 'half as often' },
    teamAccuracyScalar: { 1.1: 'a tenth more likely to hit' },
    floorEntryTeamHeal: { 0.25: 'a quarter of its maximum HP' },
    berryHeal: { [1 / 3]: 'a third of its maximum HP' },
    berryEffectScalar: { 2: 'double' },
    leaveHeal: { [1 / 3]: 'a third of its maximum HP' },
    pinchWarp: { 0.5: 'above half its maximum HP to half or less' },
    hitStatChange: { 0.5: 'from above half its maximum HP to half or less' },
    moveStrikesAgain: { 0.25: 'dealing a quarter of the damage' },
    weightScalar: { 2: 'counts as twice as heavy', 0.5: 'counts as half as heavy' },
    freshTargetPower: { 2: 'deal double damage' },
    highestStatBoost: { 1.3: 'its highest stat is 1.3 times as high' },
    fieldStatBoost: { [4 / 3]: 'a third higher' },
    formeChange: { 0.25: 'while its HP is above a quarter of its maximum', 0.5: 'while its HP is above half of its maximum' },
};

/** How a terrain is named in a line (`terrainSetter`, `hitSetsField`, `fieldStatBoost`). */
const TERRAIN_WORDS: Record<string, string> = {
    electricTerrain: 'Electric Terrain',
    grassyTerrain: 'Grassy Terrain',
    mistyTerrain: 'Misty Terrain',
    psychicTerrain: 'Psychic Terrain',
};

/** Why a terrain an ability lays is solo-only, as its lines say it. */
const TERRAIN_SOLO_ONLY = [/^In a solo run, /, /On a party floor it lays none/];

/** How a line names the team abilities' reach (`teammatesNear`). */
const TEAM_REACH = `within ${BALANCE.abilities.teamAbilityRadius} tiles of it`;

/** How the auras' and the Ruins' lines open (`abilityFieldAurasAround`). */
const FIELD_REACH = `In a hit whose user or target is within ${BALANCE.abilities.fieldAuraRadius} tiles of it, its own hits included, on either side`;

/** A share of a hit in words: a retune to a share with no words here fails. */
const SHARE_WORDS: Record<number, string> = { 0.25: 'a quarter', 0.5: 'half', 0.75: 'three quarters' };

/** How a Ruin's line names the stat it lowers (`ruin`). */
const RUIN_STAT_WORDS: Record<'atk' | 'def' | 'spa' | 'spd', RegExp> = {
    atk: /the Attack the hit strikes with/,
    def: /the Defense the hit strikes/,
    spa: /the Special Attack the hit strikes with/,
    spd: /the Special Defense the hit strikes/,
};

const STAT_WORDS: Record<'atk' | 'def' | 'spa', string> = { atk: 'Attack', def: 'Defense', spa: 'Special Attack' };

/** When the floor-entry abilities act (`TurnEngine.applyFloorEntryAbilities`), as their lines open. */
const ON_ARRIVAL = /^When a floor begins with it there, or when it turns up partway through one, /;

/** How an on-hit stat change's line names each stat it moves (`hitStatChange`). */
const HIT_STAT_WORDS: Record<'atk' | 'def' | 'spa' | 'spd', RegExp> = {
    atk: /\bAttack\b/,
    def: /\bDefense\b/,
    spa: /\bSpecial Attack\b/,
    spd: /\bSpecial Defense\b/,
};

/** How an on-hit stat change's line names the hits that set it off. */
function hitTriggerWords(on: Extract<PMDAbilityMechanic, { kind: 'hitStatChange' }>['on']): (string | RegExp)[] {
    switch (on) {
        case 'any':
            return [/another Pokémon's attack damages it|When a hit takes it/];
        case 'physical':
            return [/physical move or a regular attack damages it/];
        case 'contact':
            return [/contact move or a regular attack damages it/];
        case 'wind':
            return [/Wind moves/];
        default:
            return on.types.map(type => `${type}-type`);
    }
}

function scalarOf(mechanic: PMDAbilityMechanic): number | undefined {
    switch (mechanic.kind) {
        case 'sleepDurationScalar':
        case 'statChangeScalar':
        case 'secondaryChanceScalar':
            return mechanic.scalar;
        case 'weatherRegen':
            return mechanic.intervalScalar;
        case 'pinchTerrify':
            return mechanic.hpFraction;
        case 'contactRecoil':
            return mechanic.fraction;
        case 'statusBleed':
            return mechanic.scalar;
        case 'bellyDrainSteps':
            return mechanic.steps;
        case 'statusMoveAccuracyScalar':
            return mechanic.scalar;
        case 'teamAccuracyScalar':
            return mechanic.scalar;
        case 'floorEntryTeamHeal':
            return mechanic.fraction;
        case 'berryHeal':
            return mechanic.fraction;
        case 'berryEffectScalar':
            return mechanic.scalar;
        case 'leaveHeal':
            return mechanic.fraction;
        case 'pinchWarp':
            return mechanic.hpFraction;
        case 'hitStatChange':
            return mechanic.crossesHp;
        case 'moveStrikesAgain':
            return mechanic.damageScale;
        case 'weightScalar':
        case 'freshTargetPower':
        case 'highestStatBoost':
        case 'fieldStatBoost':
            return mechanic.scalar;
        case 'formeChange':
            // Power Construct's share has its own words below
            return mechanic.when === 'hpAtOrBelow' ? undefined : mechanic.fraction;
        default:
            return undefined;
    }
}

/** Every phrase the line must contain for its mechanic to be told truly. */
function promisedBy(mechanic: PMDAbilityMechanic): (string | RegExp)[] {
    const out: (string | RegExp)[] = [];
    const scalar = scalarOf(mechanic);
    if (scalar !== undefined) {
        out.push(SCALAR_WORDS[mechanic.kind]?.[scalar] ?? `<no wording for ${mechanic.kind} ${scalar}>`);
    }
    switch (mechanic.kind) {
        case 'declined':
            out.push(/^It has no effect in this game\./);
            break;
        case 'contactStatus':
            out.push(`${pct(mechanic.chance)} chance`);
            out.push(STATUS_WORDS[mechanic.status] ?? `<no word for ${mechanic.status}>`);
            if (mechanic.physicalOnly) out.push(/\bphysical hit\b/);
            break;
        case 'contactRecoil':
            out.push(/\bphysical hit\b/, /A special move never sets it off/);
            break;
        case 'contactStatusAny':
            out.push(`${pct(mechanic.chance)} chance`, /\bphysical hit\b/);
            for (const status of mechanic.statuses) {
                out.push(STATUS_WORDS[status] ?? `<no word for ${status}>`);
            }
            break;
        case 'immobiliseAttacker':
            out.push(`${pct(mechanic.chance)} chance`, /held in place/);
            if (mechanic.onlyType === 'Ground') out.push(/Flying-type attacker is never held/);
            else if (mechanic.onlyType) out.push(`${mechanic.onlyType}-type`);
            break;
        case 'endTurnCure':
            out.push(`${pct(mechanic.chance)} chance`);
            break;
        case 'typeAbsorb':
            out.push(`${mechanic.moveType}-type attack aimed at it deals no damage`);
            if (mechanic.heal) out.push(/heals it/);
            if (mechanic.boostSpeed) out.push(/move one level faster/);
            if (mechanic.boostStat) {
                const stages = mechanic.boostStages ?? 0;
                out.push(`raises its ${STAT_WORDS[mechanic.boostStat]} by ${STAGE_WORDS[stages]} stage${stages === 1 ? '' : 's'}`);
            }
            break;
        case 'statusImmunity':
            for (const status of mechanic.statuses) {
                out.push(STATUS_WORDS[status] ?? `<no word for ${status}>`);
            }
            if (mechanic.weather) out.push(WEATHER_WORDS[mechanic.weather] ?? `<no word for ${mechanic.weather}>`);
            break;
        case 'statDropImmunity':
            out.push(
                mechanic.only === 'atk' || mechanic.only === 'def'
                    ? `cannot lower its ${STAT_WORDS[mechanic.only]}`
                    : mechanic.only === 'accuracy'
                      ? 'cannot lower its accuracy'
                      : 'cannot lower its stats',
            );
            break;
        case 'weatherSetter':
            // Settled for every team on a party floor (floor-weather.ts, `wab`).
            out.push(/^When a floor begins with it on the floor, /, /On a party floor it counts too/, WEATHER_WORDS[mechanic.weather]);
            if (mechanic.weather === 'sandstorm') out.push(`${BALANCE.damagingWeatherTurns} turns`);
            break;
        case 'speedBoost':
            out.push(`every ${mechanic.everyTurns} turns`);
            break;
        case 'statusDurationCap':
            out.push(`more than ${mechanic.turns} turns`);
            break;
        case 'sleepAura':
            out.push(`within ${mechanic.radius} tiles`, `${mechanic.damage} HP`);
            break;
        case 'extraPpCost':
            out.push(`${mechanic.extra} extra PP`);
            break;
        case 'critBoost':
            out.push(`${Math.round(mechanic.bonus * 100)} percentage points higher`);
            break;
        case 'critOnPoisoned':
            out.push(/\bpoisoned\b/, /is a critical hit/);
            break;
        case 'accuracyBoost':
        case 'weatherEvasion':
        case 'confusedEvasion': {
            const stages = mechanic.stages / BALANCE.pmdStagesPerMainlineStage;
            out.push(`${STAGE_WORDS[stages] ?? `<${stages}>`} stage${stages === 1 ? '' : 's'} higher`);
            if (mechanic.kind === 'weatherEvasion') out.push(WEATHER_WORDS[mechanic.weather]);
            if (mechanic.kind === 'confusedEvasion') out.push(/\bconfused\b/);
            break;
        }
        case 'weatherDoubleStrike':
            out.push(WEATHER_WORDS[mechanic.weather], /is on a player's team, as the leader or a partner/, /for the one PP the move costs/);
            break;
        case 'terrainDoubleStrike':
            out.push(TERRAIN_WORDS[mechanic.terrain], /is on a player's team, as the leader or a partner/, /for the one PP the move costs/);
            break;
        case 'quickDraw':
            out.push(`${pct(mechanic.chance)} chance`, /uses a damaging move/, /at most once a turn/, /At the top speed level it gains nothing/, /On a party floor a player's own leader does not get the extra action/);
            break;
        case 'firstMoveOnly':
            out.push(/on each floor it can use only the first move it used there/, /regular attack is not a move/, /linked to that first one does not go off/);
            break;
        case 'weatherCure':
        case 'weatherRegen':
            out.push(WEATHER_WORDS[mechanic.weather]);
            break;
        case 'statusBleed':
            if (mechanic.heal) out.push(/heals it instead of hurting it/);
            break;
        case 'indirectDamageImmunity':
            out.push(/Only a direct hit takes HP from it/, /weather/, /poison/, /burn/, /recoil/, /Rough Skin/);
            break;
        case 'maxHits':
            out.push(/always strikes the most times it can/);
            break;
        case 'ignoreAccuracyStages':
            out.push(/accuracy and evasion count for nothing/, /a move it uses or a move used on it/);
            break;
        case 'moldBreaker':
            out.push(/abilities do nothing against its moves/);
            break;
        case 'normalize':
            out.push(/Every move it uses is Normal-type/);
            break;
        case 'noSecondaries':
            out.push(/never cause their extra effects/);
            break;
        case 'moveFlagImmunity':
            out.push(/have no effect on it/);
            if (mechanic.flag === 'powder') out.push(/\bEffect Spore\b/);
            break;
        case 'weatherChipImmunity':
            out.push(/Sandstorm and hail never take HP from it/);
            break;
        case 'countsAsAsleep':
            out.push(/acts as normal/, /Bad Dreams torments it/, /Hex hits it/);
            break;
        case 'statusMoveImmunity':
            out.push(/status move another Pokémon aims at it fails/, /whole team or the whole floor/);
            break;
        case 'statusMoveAccuracyScalar':
            out.push(/status move another Pokémon aims at it/, /if the move can miss/);
            break;
        case 'reflectStatusMoves':
            out.push(/status move another Pokémon aims at it/, /lands on the Pokémon that used it/, /not bounced again/);
            break;
        case 'bypassScreens':
            out.push(/\bReflect\b/, /\bLight Screen\b/, /\bMist\b/, /\bSafeguard\b/);
            break;
        case 'contactPassesGuards':
            out.push(/\bcontact moves\b/, /\bregular attack\b/, /\bProtect\b/, /does not punish it/, /Max Guard alone still stops them/);
            break;
        case 'floorEntryClearScreens':
            out.push(/When a floor begins with it there/, /partway through/, /Reflect and Light Screen end on every Pokémon on the floor/);
            break;
        case 'bellyDrainSteps':
            out.push(/While it leads the team/, /cancel out/);
            break;
        case 'teamStatusCure':
            out.push(`${pct(mechanic.chance)} chance`, TEAM_REACH, /never cures itself/);
            break;
        case 'teamStatusImmunity':
            out.push(TEAM_REACH);
            for (const status of mechanic.statuses) {
                out.push(STATUS_WORDS[status] ?? `<no word for ${status}>`);
            }
            if (mechanic.onlyType) out.push(`${mechanic.onlyType}-type teammate`);
            if (mechanic.fromOthers) out.push(/their own doing/);
            break;
        case 'teamStatDropImmunity':
            out.push(TEAM_REACH, /Another Pokémon cannot lower their stats/);
            if (mechanic.onlyType) out.push(`${mechanic.onlyType}-type teammate`);
            break;
        case 'teammateDamageImmunity':
            out.push(/from its own teammates never hurt it/, /status moves still reach it/);
            break;
        case 'teamAccuracyScalar':
            out.push(TEAM_REACH);
            break;
        case 'floorEntryTeamHeal':
            out.push(/When a floor begins/, TEAM_REACH, /does not heal itself/);
            break;
        case 'heldItemInert':
            out.push(/^The item it holds does nothing for it/, /no stat bonus/, /A Mega Stone still lets it Mega Evolve/);
            break;
        case 'foesCannotEat':
            out.push(`within ${mechanic.radius} tiles of it`, /berry or a seed/, /no turn is spent/);
            break;
        case 'berryHeal':
            out.push(/berry it eats/, /Heal Block stops/);
            break;
        case 'berryEffectScalar':
            out.push(/Oran or Sitrus Berry/, /Leppa Berry/, /cures it as before/);
            break;
        case 'berryRepeat':
            out.push(mechanic.afterTurns === 1 ? 'its next turn' : `${mechanic.afterTurns} turns later`, /works a second time/);
            break;
        case 'quickMoves':
            out.push(
                /Once a turn, using a quick move does not use up its turn/,
                /one speed level faster/,
                /At the top speed level it gains nothing/,
                /On a party floor a player's own leader does not get the extra action/,
                /Armor Tail, Dazzling and Queenly Majesty turn them away/,
                mechanic.moves === 'status' ? /^Its status moves are quick/ : /^Its moves that restore HP are quick/,
            );
            if (mechanic.moves === 'heal') out.push(/draining moves/);
            if (mechanic.darkImmune) out.push(/A Dark-type foe is unaffected/);
            break;
        case 'teamQuickMoveGuard':
            out.push(/^A quick move a foe aims at it/, TEAM_REACH, /turned away/, /Prankster or Triage/, /Mold Breaker gets through/);
            break;
        case 'actsLast':
            out.push(
                mechanic.moves === 'status' ? /^Its status moves land after every other Pokémon's in the turn/ : /^Its moves and its regular attack land after every other Pokémon's in the turn/,
                /A team leader is never held back/,
            );
            break;
        case 'statusMoldBreaker':
            out.push(/the target's abilities do nothing against them/, /damaging moves are not changed/);
            break;
        case 'leaveHeal':
            out.push(/leaves a floor by the stairs/, /pitfall/, /hands the lead to a teammate/, /Heal Block stops it/);
            break;
        case 'pinchWarp':
            out.push(/^The first time on a floor that a hit/, /Warp Trap/, /Suction Cups or Ingrain/, /A team's leader is never affected/);
            break;
        case 'hitStatChange':
            out.push(...hitTriggerWords(mechanic.on));
            if (mechanic.on !== 'wind') out.push(/and it survives/);
            for (const [stat, stages] of Object.entries(mechanic.stages)) {
                if (!stages) continue;
                if (stat === 'spe') {
                    // One level, however many stages: the dungeon's speed rule.
                    const who = mechanic.target === 'holder' ? 'it' : mechanic.target === 'attacker' ? 'the attacker' : 'moves';
                    out.push(new RegExp(`${who === 'moves' ? '' : who + ' '}moves one level ${stages > 0 ? 'faster' : 'slower'} for a while`));
                    continue;
                }
                out.push(HIT_STAT_WORDS[stat as 'atk' | 'def' | 'spa' | 'spd'], stages > 0 ? /\brises?\b/ : /\bfalls?\b/);
                out.push(`by ${STAGE_WORDS[Math.abs(stages)]} stage${Math.abs(stages) === 1 ? '' : 's'}`);
            }
            if (mechanic.target === 'around') {
                out.push(`within ${mechanic.radius ?? BALANCE.abilities.cottonDownRadius} tiles of it`, /A team's leader is never slowed/);
            }
            break;
        case 'knockoutStatRise':
            out.push(/^When its move or its regular attack knocks out another Pokémon and it is still standing/, /rises by one stage/);
            if (mechanic.stat === 'highest') {
                out.push(/its highest stat of Attack, Defense, Special Attack, Special Defense and Speed/, /moves one level faster for a while/);
            } else if (mechanic.stat === 'spe') {
                out.push(/moves one level faster for a while/);
            } else {
                out.push(new RegExp(`its ${HIT_STAT_WORDS[mechanic.stat].source} rises`));
            }
            break;
        case 'faintStatRise':
            out.push(/^When any other Pokémon on the floor faints/, /A team leader's fall is not counted/);
            if (mechanic.stat !== 'spe') out.push(new RegExp(`its ${HIT_STAT_WORDS[mechanic.stat].source} rises by one stage`));
            break;
        case 'faintedTeamPower':
            out.push(
                `${pct(mechanic.step)} more damage for each Pokémon on its own side that has fainted on this floor`,
                `counting up to ${mechanic.max} of them`,
                /A team leader's fall is not counted/,
            );
            break;
        case 'knockoutHurtsAttacker':
            out.push(/^When a move or a regular attack knocks it out/, /loses as much HP as the hit took from it/, /Magic Guard/, /Damp does not stop it/);
            break;
        case 'afflictedSpeedUp':
            out.push(
                /^While it has a harmful status, it moves /,
                `moves ${STAGE_WORDS[mechanic.levels]} level${mechanic.levels === 1 ? '' : 's'} faster`,
                /when the last one is cured or wears off/,
                /Paralysis here does not slow a Pokémon but makes it lose turns, and it still loses them/,
            );
            break;
        case 'floorEntrySlow':
            out.push(
                ON_ARRIVAL,
                `moves one level slower for its next ${mechanic.turns} turns`,
                /Its Attack is not lowered/,
                /A Wonder Tile ends the slowdown early/,
            );
            break;
        case 'floorEntryStatRise':
            out.push(ON_ARRIVAL, new RegExp(`its ${STAT_WORDS[mechanic.stat]} rises by one stage[.]$`));
            break;
        case 'floorEntryFoeDrop':
            out.push(
                ON_ARRIVAL,
                `each Pokémon on the other side within ${mechanic.radius} tiles of it loses one stage of evasion`,
                /cannot lower, or one under Mist, keeps its evasion/,
            );
            break;
        case 'strikeStatus':
            out.push(
                mechanic.contactOnly
                    ? /^When its contact move or its regular attack damages another Pokémon and leaves it standing/
                    : /^When its move or its regular attack damages another Pokémon and leaves it standing/,
                `${pct(mechanic.chance)} chance`,
                STATUS_WORDS[mechanic.status] ?? `<no word for ${mechanic.status}>`,
                /Shield Dust is not affected/,
            );
            break;
        case 'poisonConfuses':
            out.push(/its move or its regular attack poisons or badly poisons/, /\bconfused\b/);
            break;
        case 'poisonsAnyType':
            out.push(/Poison and bad poison it lays/, /Poison- and Steel-type/);
            break;
        case 'hitDisablesMove':
            out.push(
                /^When another Pokémon's move damages it and it survives/,
                `${pct(mechanic.chance)} chance to be disabled`,
                /regular attack is not a move, so it cannot be disabled/,
            );
            break;
        case 'hitLaysTrap':
            out.push(
                /^In a solo run, when a wild Pokémon with it survives a physical hit from the player's team/,
                `a ${mechanic.trap} Trap, already seen, appears on the attacker's tile`,
                /on the player's team it does nothing/,
                /on a party floor it does nothing/,
            );
            break;
        case 'dropAnswer':
            out.push(
                `For each of its stats a foe lowers, its ${STAT_WORDS[mechanic.stat]} rises by ${STAGE_WORDS[mechanic.stages] ?? `<${mechanic.stages}>`} stage`,
                /movement speed counts/,
                /Contrary turns into a drop/,
                /A drop it makes itself does not, nor one that is kept off/,
                /Intimidate here is a flat cut .* so it does not set it off/,
            );
            break;
        case 'copyFoeRaise':
            out.push(
                /^In a solo run, /,
                `when a foe within ${mechanic.radius} tiles of it has a stat raised, it gets the same raise, once`,
                /never copied in turn/,
                /On a party floor it does nothing\./,
            );
            break;
        case 'intimidateImmunity':
            out.push(/Intimidate does not cut the damage of its physical hits/);
            break;
        case 'moveAnchor':
            out.push(/Another Pokémon's Roar, Whirlwind, Dragon Tail, Circle Throw or Fling cannot move it from its tile/, /warp trap/);
            break;
        case 'revealsOnMap':
            out.push(/on a player's team, as the leader or a partner/, /that player's map shows the items lying on the floor/, /not show items buried in walls, in a Monster House nobody has set off, or in a room cut off from the stairs/);
            break;
        case 'floorEntryFind':
            out.push(
                /^When a floor begins, if it is on a player's team, is not the leader and holds nothing,/,
                `a ${pct(mechanic.chance)} chance to find a Nectar and hold it`,
            );
            break;
        case 'fetchMissedThrow':
            out.push(/^Once a floor, while it holds nothing,/, /throws that hits no Pokémon comes back to it/, /Its own throws come back to it first/);
            break;
        case 'strikeTakesItem':
        case 'contactTakesItem':
            out.push(
                mechanic.kind === 'strikeTakesItem'
                    ? /^When its move or regular attack damages a foe that holds an item, and leaves it standing,/
                    : /^When a foe that holds an item hits it with a contact move or a regular attack, and it survives,/,
                /it takes that item into its own empty hands/,
                /stuck in place, or held by Sticky Hold, stays put/,
                /Unburden answers the loss/,
                /A wild Pokémon drops what it took where it faints/,
                /On a party floor only the floor host's game moves an item/,
            );
            break;
        case 'convertMoveType':
            out.push(
                `Its ${mechanic.from}-type moves are ${mechanic.to}-type moves, with a fifth more power`,
                `Everything that reads a move's type reads ${mechanic.to}`,
                /A move whose type comes from something else keeps it/,
                /Its regular attack stays typeless/,
            );
            break;
        case 'moveStrikesAgain':
            out.push(
                /^When it leads a player's team, each damaging move it uses strikes a second time/,
                /for the one PP the move costs/,
                /A move that deals a set amount, such as Seismic Toss, deals it in full again/,
                /A move that already strikes more than once, and its regular attack, strike as usual/,
            );
            break;
        case 'weightScalar':
            out.push(
                /wherever a move reads a Pokémon's weight/,
                mechanic.scalar > 1
                    ? /Low Kick and Grass Knot hit it harder, Heavy Slam and Heat Crash hit it less hard, and its own Heavy Slam and Heat Crash hit harder/
                    : /Low Kick and Grass Knot hit it less hard, Heavy Slam and Heat Crash hit it harder, and its own Heavy Slam and Heat Crash hit less hard/,
                /the two cancel out/,
            );
            break;
        case 'freshTargetPower':
            out.push(/^Its moves and regular attack deal/, /in the turn it arrives where it stands/, /warped/);
            break;
        case 'terrainSetter':
            out.push(
                ...TERRAIN_SOLO_ONLY,
                `${TERRAIN_WORDS[mechanic.terrain]} covers the whole floor`,
                /until another terrain replaces it or a move ends it/,
                /the first of Electric, Grassy, Misty and Psychic Terrain/,
            );
            break;
        case 'hitSetsField':
            out.push(/another Pokémon's move or regular attack damages it and it survives/);
            if (mechanic.weather) {
                out.push(WEATHER_WORDS[mechanic.weather], `${BALANCE.damagingWeatherTurns} turns`, /floor host's game starts it/);
            }
            if (mechanic.terrain) {
                out.push(
                    ...TERRAIN_SOLO_ONLY,
                    TERRAIN_WORDS[mechanic.terrain],
                    `${BALANCE.floorConditionTurns[mechanic.terrain]} turns`,
                );
            }
            break;
        case 'fieldStatBoost':
            out.push(
                mechanic.weather ? /In sun, however it came, / : /On Electric Terrain, however it came, /,
                mechanic.stat === 'atk' ? /its Attack is/ : /its Special Attack is/,
                mechanic.stat === 'atk' ? /its physical moves and its regular attack deal a third more damage/ : /its special moves deal a third more damage/,
            );
            if (mechanic.terrain) out.push(/It need not be touching the ground/);
            break;
        case 'strongWinds':
            out.push(/While it is on the floor, no move is super effective on a Pokémon for being Flying-type/, /Electric-, Ice- and Rock-type moves/);
            break;
        case 'skySmothersType':
            out.push(`damaging ${mechanic.type}-type moves fail, whoever uses them`, WEATHER_WORDS[mechanic.weather], /foes, itself and its own team alike/);
            break;
        case 'formeChange':
            // Every forme ability says who changes and, but for Hunger
            // Switch's same-stat flip, what a change of forme keeps.
            out.push("Only a Pokémon on a player's team changes: a wild one stays in the form it appeared in.");
            if (mechanic.when !== 'eachTurn') out.push(/with whatever it has gained on top kept and its HP at the same share/);
            out.push(
                {
                    hpAbove: /^As a floor begins with it there, and at the end of each of its turns/,
                    hpAtOrBelow: new RegExp(`^At the end of one of its turns with ${SHARE_WORDS[mechanic.fraction ?? 0]} of its maximum HP or less, .* keeps it until the floor ends`),
                    eachTurn: /^At the end of each of its turns/,
                    leavingFloor: /by leaving a floor through the stairs or a pitfall, or as a team leader by handing the lead/,
                    floorEntry: /^As a floor begins with it there/,
                    stance: /^Just before an Aegislash uses a damaging move or its regular attack/,
                }[mechanic.when],
            );
            if (mechanic.when === 'eachTurn') out.push(/without a word in the log/, /Aura Wheel/);
            break;
        case 'contactGivesAbility':
            // Mummy, Lingering Aroma (#6486, part 17): its own name, the blow,
            // how long, and who keeps theirs.
            out.push(
                /^When a contact move or the regular attack of another Pokémon damages it, the attacker's ability becomes /,
                /in place of both of its own until the end of the floor/,
                /already has/,
                /belongs to its species or form/,
            );
            break;
        case 'contactSwapsAbility':
            out.push(
                /^When a contact move or the regular attack of another Pokémon damages it, the two trade abilities until the end of the floor/,
                /the attacker takes Wandering Spirit/,
                /no ability working/,
                /belongs to its species or form/,
                /On a party floor, a Pokémon of a player who is not the floor host trades only when its own hit sets this off/,
            );
            break;
        case 'inheritsFaintedAbility':
            out.push(
                `When a teammate within ${mechanic.radius} tiles of it faints`,
                /until the end of the floor, giving up Receiver/,
                /such as Trace, Receiver, Illusion or Wonder Guard/,
                "A team leader's fall is not counted.",
            );
            break;
        case 'floorEntryCopyAbility':
            out.push(
                /^When a floor begins with it there, or when it turns up partway through one, it copies the ability of the nearest foe/,
                /until the end of the floor/,
                /a copied Intrepid Sword raises its Attack as it arrives/,
                /does not change the floor's weather/,
                /such as Trace, Receiver, Illusion or Wonder Guard/,
            );
            break;
        case 'suppressOtherAbilities':
            // Neutralizing Gas (#7033): the reach, who is spared, when it
            // ends, the floor's weather and terrain, and the party floor.
            out.push(
                /^While it is anywhere on the floor, the abilities of every other Pokémon there, on both sides, do nothing/,
                /Its own abilities still work/,
                /such as Stance Change, Schooling or Disguise/,
                /When it faints or leaves the floor, the others' abilities work again at once/,
                /weather and terrain abilities, such as Drizzle or Electric Surge, set nothing/,
                /the weather and terrain already there stay/,
                /On a party floor/,
            );
            break;
        case 'highestStatBoost':
            out.push(
                mechanic.weather ? /^In sun, / : /^On Electric Terrain, /,
                /makes the moves it strikes with that stat hit harder/,
                /makes the moves that strike that stat hurt it less/,
                `If Speed is highest, it moves ${STAGE_WORDS[mechanic.speedLevels]} level faster instead`,
                mechanic.weather ? /for as long as the sun lasts/ : /for as long as the terrain lasts/,
                /without stages/,
                /on a tie the first of Attack, Defense, Special Attack, Special Defense and Speed wins/,
            );
            if (mechanic.terrain) out.push(/It need not be touching the ground/);
            break;
        case 'hitShield':
            // Disguise and Ice Face (#6486, part 19): the first hit of a
            // floor, what it stops, its HP price, the sky that restores it,
            // and Mold Breaker.
            out.push(/^The first time on a floor that /, /the hit deals no damage and does nothing else/);
            out.push(/goes straight through it/, /until the next floor/);
            if (mechanic.on === 'physical') out.push(/a physical move or a regular attack/, /Special moves are not stopped/);
            if (mechanic.chipFraction !== undefined) {
                out.push(`loses ${mechanic.chipFraction === 1 / 8 ? 'an eighth' : `<no wording for ${mechanic.chipFraction}>`} of its maximum HP`);
            }
            if (mechanic.restoredIn) out.push(WEATHER_WORDS[mechanic.restoredIn] ?? `<no words for ${mechanic.restoredIn}>`);
            break;
        case 'gulpMissile':
            out.push(
                ...mechanic.moves,
                `above ${mechanic.gorgingAtOrBelow === 0.5 ? 'half' : '<no wording>'} its maximum`,
                `loses ${mechanic.damageFraction === 0.25 ? 'a quarter' : '<no wording>'} of its own maximum HP`,
                /Defense lowered one stage/,
                STATUS_WORDS.paralysis!,
                /Magic Guard keeps the HP loss off/,
                /it is still standing/,
            );
            break;
        case 'illusion':
            out.push(
                /^A wild Zorua or Zoroark appears as some other Pokémon that lives on its floor/,
                /the log calls it by that name/,
                /its own player always sees it as it is/,
                /Its types, moves and stats stay its own/,
                /takes HP off it ends the illusion/,
            );
            break;
        case 'teamPower':
            out.push(
                `A teammate ${TEAM_REACH} deals ${mechanic.scalar} times the damage with`,
                mechanic.special ? /with its special moves\./ : /with its moves and its regular attack\./,
                /Its own hits are not powered up/,
                /adds nothing more/,
            );
            break;
        case 'teamDamageScalar':
            out.push(`A hit on a teammate ${TEAM_REACH} deals ${SHARE_WORDS[mechanic.scalar]} of its damage`, /A hit on itself deals its full damage/, /Mold Breaker gets through/);
            break;
        case 'typeAura':
            out.push(
                FIELD_REACH,
                `a ${mechanic.type}-type move deals ${mechanic.scalar} times its damage`,
                `deals ${SHARE_WORDS[BALANCE.abilities.auraBreakScalar]} of its damage instead`,
            );
            break;
        case 'auraBreak':
            out.push(FIELD_REACH, /Dark Aura and Fairy Aura weaken a move of their type/, `it deals ${SHARE_WORDS[mechanic.scalar]} of its damage`);
            break;
        case 'ruin':
            out.push(FIELD_REACH, RUIN_STAT_WORDS[mechanic.stat], `counts as ${mechanic.scalar} times as high, unless the Pokémon it belongs to has`);
            break;
        default:
            break;
    }
    return out;
}

describe('pmd-ability descriptions: written for this game', () => {
    it('gives every ability in the table a line of whole sentences', () => {
        const bad = entries
            .filter(e => !/^[A-Z].*[.]$/s.test(e.description) || /\s{2}/.test(e.description))
            .map(e => e.name);
        expect(bad).toEqual([]);
    });

    it('uses none of the stock phrases of the transcribed text it replaced', () => {
        const STOCK = [
            /wielder/i,
            /effectively useless/i,
            /thereafter/i,
            /every 36 turns/i,
            /\bthis Pokémon\b/i,
            /\bSp\. ?(Atk|Def)\b/,
            /\bstatus (problems?|ailments?)\b/i,
            /\bsuffers?\b/i,
            /dole out/i,
            /\bOHKO\b/,
            /\bprovided (it|that)\b/i,
            /\bnormal amount\b/i,
            /\bin the vicinity\b/i,
        ];
        const hits = entries.flatMap(e =>
            STOCK.filter(phrase => phrase.test(e.description)).map(phrase => `${e.name}: ${phrase}`),
        );
        expect(hits).toEqual([]);
    });

    it('says what each mechanic does, with the numbers the engine uses', () => {
        const wrong: string[] = [];
        for (const effect of entries) {
            // `also` too: every effect an ability has is in its line.
            const phrases = [effect.mechanic, ...(effect.also ?? [])].flatMap(promisedBy);
            for (const phrase of phrases) {
                const ok =
                    typeof phrase === 'string'
                        ? effect.description.includes(phrase)
                        : phrase.test(effect.description);
                if (!ok) wrong.push(`${effect.name} (${effect.mechanic.kind}) lacks ${String(phrase)}`);
            }
        }
        expect(wrong).toEqual([]);
    });

    it('says "no effect" only of an ability the engine declines', () => {
        const wrong = entries
            .filter(e => /no effect in this game/.test(e.description) !== (e.mechanic.kind === 'declined'))
            .map(e => e.name);
        expect(wrong).toEqual([]);
    });

    it('prints the tuned Plus / Minus scalar and Stench chance', () => {
        for (const name of ['Plus', 'Minus']) {
            expect(PMD_ABILITY_EFFECTS[name]?.description, name).toContain(
                `${BALANCE.abilities.plusMinusSpecialScalar} times`,
            );
        }
        expect(PMD_ABILITY_EFFECTS['Stench']?.description).toContain(`${pct(BALANCE.stenchTerrifyChance)} chance`);
    });

    it('keeps Prism Armor and Shadow Shield, the damage roll\'s own, true to the calculator (#6486, part 20)', () => {
        const hit = (defender: string, move: string, ability: string, hp = 1) =>
            calculatePMDDamage('Garchomp', defender, move, { attackerLevel: 50, defenderLevel: 50, defenderAbility: ability, defenderHpFraction: hp }).damage[1];
        // Dark into Psychic Necrozma: super effective, three quarters.
        expect(hit('Necrozma', 'Crunch', 'Prism Armor') / hit('Necrozma', 'Crunch', 'Telepathy')).toBeCloseTo(0.75, 1);
        // Neutral: untouched.
        expect(hit('Necrozma', 'Tackle', 'Prism Armor')).toBe(hit('Necrozma', 'Tackle', 'Telepathy'));
        // Shadow Shield halves at full HP, and only there.
        expect(hit('Lunala', 'Dragon Claw', 'Shadow Shield') / hit('Lunala', 'Dragon Claw', 'Telepathy')).toBeCloseTo(0.5, 1);
        expect(hit('Lunala', 'Dragon Claw', 'Shadow Shield', 0.9)).toBe(hit('Lunala', 'Dragon Claw', 'Telepathy', 0.9));
        expect(PMD_ABILITY_EFFECTS['Prism Armor']?.description).toContain('three quarters of its damage');
        expect(PMD_ABILITY_EFFECTS['Shadow Shield']?.description).toContain('half its damage');
    });

    it("keeps Levitate's line true to the damage calculator: a Ground move deals 1", () => {
        // The line says Ground-type moves deal it only 1 damage, because the
        // calculator zeroes the hit and the engine's floor makes it 1. If
        // Levitate ever becomes a true immunity, this fails and the line (and
        // the wiki's note) must say so.
        const floated = calculatePMDDamage('Garchomp', 'Bronzor', 'Earthquake', {
            attackerLevel: 50,
            defenderAbility: 'Levitate',
        });
        expect(floated.damage).toEqual([1, 1]);
        expect(PMD_ABILITY_EFFECTS['Levitate']?.description).toContain('Ground-type moves deal it only 1 damage');
    });
});
