import type { Move } from '@pkmn/data';
import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

export type { HiddenPlace } from './mechanics-types';
export { doublesOnHiddenPlace, hiddenPlaceOf, reachesHiddenPlace } from './hidden-place';

/**
 * Charge, recharge and the Set Damage moves (doc 83 §3.8, §3.17), as
 * Explorers of Sky has them (Bulbapedia's "Pokémon Mystery Dungeon series"
 * row of each move, and its Mystery Dungeon status table):
 *
 *  - **Two-turn moves** (Solar Beam, Fly, Dig, Skull Bash, Focus Punch…)
 *    charge on the first use and fire on the next turn. The charge is
 *    `stats.charging`, and the turn engine fires the release.
 *  - **Out of view:** Fly and Bounce put the user in the sky, Dig
 *    underground, Dive underwater and Shadow Force out of the world for the
 *    charge turn. No move reaches it there but the ones that name the place
 *    (`HIDDEN_PLACE_REACHED_BY`), and a projectile passes its tile as if it
 *    were empty. The tables are `hidden-place.ts`, a leaf the damage
 *    layer reads without importing the rule files.
 *  - **Recharge** (Hyper Beam, Giga Impact, Roar of Time…): a landed hit
 *    costs the user its next turn (EoS's Paused for one turn, this engine's
 *    `recharging`).
 *  - **Repeat lockout** (Blood Moon, Gigaton Hammer, no Mystery Dungeon
 *    game): the user may not use the move twice running, unless the first
 *    use failed. Recharge's family, paid in choice instead of a turn: the
 *    turn engine refuses the cast and the menus gray the slot
 *    (`MoveLockReason` `'repeatLockout'`).
 *  - **Future Sight and Doom Desire** are NOT delayed hits in Explorers of
 *    Sky. They are status moves that give the user Set Damage for a few
 *    turns, and while it holds every attack the user lands deals a set 30
 *    HP, typeless, whatever else applies. The delayed hit is Gates to
 *    Infinity's and Super Mystery Dungeon's. That status is
 *    `MOVE_INFLICTED_STATUSES` in the turn system, its numbers
 *    `BALANCE.setDamage*`.
 */

/**
 * The two-turn moves Explorers of Sky charges that the gen-9 dex does not
 * flag: Focus Punch is a priority move there and a two-turn one in EoS
 * ("the user gains the Focus Punch status condition, and will attack on the
 * turn after", hit or not while it focuses).
 */
const EOS_CHARGE_MOVES: ReadonlySet<string> = new Set(['focuspunch']);

/** A two-turn move's charge turn: override, then the EoS fact, then the dex's `charge` flag. */
export function resolveCharge(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.charge,
        eos: EOS_CHARGE_MOVES.has(input.id) ? true : undefined,
        dex: !!input.dex?.flags.charge,
    });
}

/** A landed hit costs the next turn: override, then the dex's `mustrecharge`. */
export function resolveRecharge(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.recharge,
        dex: input.dex?.self?.volatileStatus === 'mustrecharge',
    });
}

/**
 * The dex's move flags with the one `@pkmn/dex-types`' `MoveFlags` does not
 * list: the data carries `cantusetwice` (Blood Moon and Gigaton Hammer,
 * nothing else, checked against `@pkmn/dex` 0.10.10).
 */
type DexFlags = Move['flags'] & { readonly cantusetwice?: 1 | 0 };

/**
 * The user may not use it twice running (doc 83 §3.8): override, then the
 * dex's `cantusetwice` flag.
 */
export function resolveRepeatLockout(input: MoveRuleInput): Resolved<boolean> {
    const flags: DexFlags | undefined = input.dex?.flags;
    return resolveLayers({
        override: input.mechanics?.repeatLockout,
        dex: !!flags?.cantusetwice,
    });
}

/**
 * The weather that fires a two-turn move at once, with no charge turn. Solar
 * Beam in sunshine is EoS's (and every game's). Solar Blade is the same rule
 * in the mainline, and Electro Shot fires at once in rain there. Doc 83 §2
 * takes the mainline as the base for a move EoS never had.
 */
const CHARGE_SKIPPING_WEATHER: Readonly<Record<string, string>> = {
    'Solar Beam': 'sunny',
    'Solar Blade': 'sunny',
    'Electro Shot': 'rain',
};

/** Whether this floor's weather fires the move without its charge turn. */
export function weatherSkipsCharge(moveName: string, weather: string | null | undefined): boolean {
    return !!weather && CHARGE_SKIPPING_WEATHER[moveName] === weather;
}

export const deferredRule: MoveCategoryRule = {
    category: 'deferred',
    matches: (input, fields) =>
        fields.charge || fields.recharge || fields.repeatLockout || !!input.dex?.flags.futuremove,
};
