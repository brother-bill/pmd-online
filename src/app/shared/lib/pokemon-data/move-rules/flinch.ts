import { BALANCE } from '../../../config/balance.config';
import {
    byId,
    resolveEffectChance,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Flinch (doc 83 §3.6), the dungeon's cringe: a dex secondary whose volatile
 * is `flinch`, and Quash, whose cringe the dex does not describe
 * (`MOVE_INFLICTED_STATUSES` in the turn system). It rolls after the
 * strike's damage, inside the secondaries roll, one draw per secondary.
 */

/**
 * Explorers of Sky's cringe chance for every flinch move it has, in percent.
 * Mainline's are not EoS's: the dex gives Fake Out 100% (its first-turn rule
 * never runs here), and a faster Fake Out user kept its target cringed every
 * turn. Read from the ROM's constants as pmdsky-debug names them
 * (`symbols/overlay10.yml`, the `*_CRINGE_CHANCE` rows; which moves share
 * one is in `symbols/overlay29/move_effects.yml`, `DoMoveDamageCringe10/20/30`).
 * Bulbapedia's move pages give only Headbutt's 25%, which agrees.
 *
 * A dex flinch move missing here is one EoS never had (Upper Hand, Zing Zap,
 * Mountain Gale, Icicle Crash …), and `flinchRuleChance` holds it to
 * `BALANCE.nonEosCringeChanceCap`. `cringe-moves.spec.ts` fails when a dex
 * flinch move that IS in EoS (it has an EoS PP row) is missing a chance.
 */
export const EOS_CRINGE_PERCENT: Readonly<Record<string, number>> = {
    fakeout: 35, // FAKE_OUT_CRINGE_CHANCE
    // ROCK_SLIDE_CRINGE_CHANCE (DoMoveDamageCringe30)
    rockslide: 30,
    astonish: 30,
    ironhead: 30,
    darkpulse: 30,
    airslash: 30,
    zenheadbutt: 30,
    dragonrush: 30,
    waterfall: 30, // WATERFALL_CRINGE_CHANCE
    snore: 30, // SNORE_CRINGE_CHANCE
    headbutt: 25, // HEADBUTT_CRINGE_CHANCE
    skyattack: 25, // SKY_ATTACK_CRINGE_CHANCE
    firefang: 25, // FIRE_FANG_CRINGE_CHANCE
    icefang: 25, // ICE_FANG_CRINGE_CHANCE
    thunderfang: 25, // THUNDER_FANG_CRINGE_CHANCE
    // BITE_CRINGE_CHANCE (DoMoveDamageCringe20)
    bite: 20,
    needlearm: 20,
    stomp: 20,
    rollingkick: 20,
    // EXTRASENSORY_CRINGE_CHANCE (DoMoveDamageCringe10)
    extrasensory: 10,
    hyperfang: 10,
    boneclub: 10,
    twister: 10, // TWISTER_CRINGE_CHANCE
};

/** The ids of the moves EoS has a cringe chance for (`EOS_CRINGE_PERCENT`). */
export const EOS_CRINGE_MOVES: readonly string[] = Object.keys(EOS_CRINGE_PERCENT);

/** Status moves that cringe outright, the turn system's `MOVE_INFLICTED_STATUSES` cringe rows. */
export const INFLICTED_CRINGE_MOVE_IDS: readonly string[] = ['quash'];

/**
 * The cap rule for a flinch with no override and no EoS chance, 0 to 1:
 * `BALANCE.nonEosCringeChanceCap` when the dex chance is above it, nothing
 * (the dex chance stands) when it is not.
 */
export function flinchRuleChance(dexPercent: number): number | undefined {
    const dex = dexPercent / 100;
    return dex > BALANCE.nonEosCringeChanceCap ? BALANCE.nonEosCringeChanceCap : undefined;
}

/**
 * The dungeon's cringe chance for a dex flinch secondary, 0 to 1, before
 * Serene Grace: the override row's `pmdEffectChance.cringe`, then EoS's own
 * (Fake Out 35%, not the dex's 100%), then the cap, then the dex.
 */
export function flinchChance(input: MoveRuleInput, dexPercent: number): Resolved<number> {
    return resolveEffectChance(
        input,
        'cringe',
        dexPercent,
        byId(EOS_CRINGE_PERCENT, input.id),
        flinchRuleChance(dexPercent),
    );
}

export const flinchRule: MoveCategoryRule = {
    category: 'flinch',
    matches: (input, fields) =>
        fields.effects.some(effect => effect.lays === 'cringe') || INFLICTED_CRINGE_MOVE_IDS.includes(input.id),
};
