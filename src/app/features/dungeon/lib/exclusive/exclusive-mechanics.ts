/**
 * The exclusive items whose effect is an ABILITY mechanic (doc 88 §4, EX-1c):
 * five `exists` kinds the ability engine already runs for Volt Absorb,
 * Insomnia, Battle Armor, Clear Body and Pressure. The bag hook
 * (`exclusiveGrants`) records which of these items help a body on the
 * body's grant (`EntityStats.exclusiveGrant.mechanics`, registry ids), and
 * `mechanicsOf` in `ability-engine.ts` reads them through
 * `exclusiveMechanicsOf`, after the body's abilities and outside their
 * suppression: an exclusive item is not an ability, so Gastro Acid, Mold
 * Breaker and Neutralizing Gas leave it working, and no ability swap or
 * copy (Trace, Receiver, Mummy, Wandering Spirit, and Skill Swap and Role
 * Play once they are built) ever takes it, since those read
 * `heldAbilities` / `activeAbilities`.
 *
 * Each mechanic is NAMED BY ITS ITEM, so the ability log lines say which
 * item fired ("Scizor's Red Armlet absorbed the attack!").
 *
 * Pure and deterministic: no RNG draw, no Angular, no save.
 */
import type { ExclusiveEffect, ExclusiveEffectKind, ExclusiveImmunity } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { PMDAbilityMechanic } from '../../../../shared/lib/pokemon-data';
import type { StatusType } from '../../../../shared/types/status';

/** The effect kinds a bag item gives as an ability mechanic (EX-1c). */
export const EXCLUSIVE_MECHANIC_KINDS: ReadonlySet<ExclusiveEffectKind> = new Set<ExclusiveEffectKind>([
    'typeAbsorb',
    'statusImmunity',
    'critImmunity',
    'statDropImmunity',
    'extraPpCost',
]);

/**
 * Every status a body LAYS ON ITSELF as the cost of its own move: Hyper
 * Beam's recharge, Glaive Rush's Wide Open and Rest's nap. "Immune to every
 * status" (Life Ring, Ancient Ring) means what a foe, a trap or an item does
 * to the holder, so these stay out of `all`: otherwise the item would make
 * Hyper Beam free and Rest fail.
 */
export const SELF_LAID_STATUSES: readonly StatusType[] = ['recharging', 'wideOpen', 'napping'];

/**
 * `all`: every affliction (`isAffliction`, the statuses with no
 * `beneficial` flag in `STATUS_META`) but `SELF_LAID_STATUSES`. Listed by
 * hand, because the status table's module imports the ability engine, which
 * imports this one. `exclusive-mechanics.spec.ts` holds the list to the
 * table, so a new affliction fails it until it is added here.
 */
export const EXCLUSIVE_ALL_STATUSES: readonly StatusType[] = [
    'sleep', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion', 'yawn', 'cringe',
    'petrified', 'immobilized', 'leechSeed', 'curse', 'taunt', 'encore', 'infatuation', 'perishSong',
    'torment', 'disable', 'nightmare', 'blinker', 'terrified', 'muzzled', 'exposed', 'whiffer',
    'sleepless', 'embargo', 'paused', 'healBlock', 'gastroAcid', 'destinyBond', 'dropeye', 'throatChop',
    'grounded',
];

/** EoS's status names (`ExclusiveImmunity`) as this game's `StatusType`s. */
const IMMUNITY_STATUSES: Readonly<Record<ExclusiveImmunity, readonly StatusType[]>> = {
    all: EXCLUSIVE_ALL_STATUSES,
    // As Insomnia and Vital Spirit: no sleep, and no Yawn that leads to it.
    sleep: ['sleep', 'yawn'],
    paralysis: ['paralysis'],
    confusion: ['confusion'],
    freeze: ['freeze'],
    infatuation: ['infatuation'],
    disable: ['disable'],
    // Seal (Spiritomb's Shadow Veil): this game has no Seal status yet, so
    // the immunity is built and never fires. EX-6 maps it when
    // `counterStatus` adds Seal (doc 88 §4).
    sealed: [],
};

/** One bag item's mechanic as a bag item's effect, or null for a kind that is not one. */
export function exclusiveEffectMechanic(effect: ExclusiveEffect): PMDAbilityMechanic | null {
    switch (effect.kind) {
        case 'typeAbsorb':
            // EoS: "damage from moves of this type heals instead" (Volt Absorb's heal).
            return { kind: 'typeAbsorb', moveType: effect.type, heal: true };
        case 'statusImmunity':
            return {
                kind: 'statusImmunity',
                statuses: [...new Set(effect.statuses.flatMap(status => IMMUNITY_STATUSES[status]))],
            };
        case 'critImmunity':
            return { kind: 'critImmunity' };
        case 'statDropImmunity':
            // Every stat, as Clear Body.
            return { kind: 'statDropImmunity' };
        case 'extraPpCost':
            return { kind: 'extraPpCost', extra: BALANCE.abilities.pressureExtraPp };
        default:
            return null;
    }
}

/** A mechanic a bag item gives, with the item's name for the log line. */
export interface ExclusiveHeldMechanic {
    readonly name: string;
    readonly mechanic: PMDAbilityMechanic;
}

const NONE: readonly ExclusiveHeldMechanic[] = [];

/** Keyed on the grant's own array, which `applyExclusiveGrant` replaces rather than edits. */
const cache = new WeakMap<readonly string[], readonly ExclusiveHeldMechanic[]>();

/**
 * The mechanics the bag gives a body, in the grant's item order, read off its
 * stats' grant record (`EntityStats.exclusiveGrant.mechanics`). An id that
 * names no exclusive row, or a kind that is not a mechanic, gives nothing.
 */
export function exclusiveMechanicsOf(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): readonly ExclusiveHeldMechanic[] {
    const ids = stats?.exclusiveGrant?.mechanics;
    if (!ids || ids.length === 0) return NONE;
    let out = cache.get(ids);
    if (!out) {
        const built: ExclusiveHeldMechanic[] = [];
        for (const id of ids) {
            const item = ITEM_REGISTRY[id];
            const mechanic = item?.exclusive ? exclusiveEffectMechanic(item.exclusive.effect) : null;
            if (item && mechanic) built.push({ name: item.name, mechanic });
        }
        out = built;
        cache.set(ids, out);
    }
    return out;
}
