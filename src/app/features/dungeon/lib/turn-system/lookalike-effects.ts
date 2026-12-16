import type { ItemDef, LookalikeEffect } from '../../../../shared/config/item-registry';
import { LOOKALIKE_LOG } from '../../../../shared/config/lookalike-log.config';
import { EventBus, AppEvents } from '../../../../shared/events';
import { logLine, type AddMessage } from '../../../../shared/lib/log-line/log-line';
import { isOneOfSpecies } from '../../../../shared/lib/pokemon-data/species-gate';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { PPTracker } from './pp-tracker';
import type { StatusEngine } from './status-engine';
import { who } from './log-ref';

/**
 * The lookalike items' effects (doc 06 §3.12, #6643): what `executeEffect`'s
 * `lookalike` case runs. Synchronous and RNG-free but for the Via Seed's
 * landing tile (`warpEntity`, the Warp Seed's own draw), so the floor host
 * resolves a thrown one inside the throw's RNG stream as it does any other
 * on-hit effect (`resolveHostThrow`).
 *
 * The +5 belly a berry, seed or drink gives as it is eaten from the bag is
 * NOT here: `ItemUseHandler.fillBellyFromEating` adds it once per bag use,
 * by `fillsBellyWhenEaten`. That gives it to the Oren Berry, the Via Seed,
 * the Mix Elixir (to any drinker, as Explorers of Sky's Fullness is the
 * item's, not the Linoone's) and the Reviser Seed, and to no throw. The
 * Gravelyrock is food, so its belly is its own and is filled here; the Gone
 * Pebble is used, not eaten, and fills nothing.
 *
 * Every line is `LOOKALIKE_LOG`'s or an existing item line: no lookalike
 * text lives anywhere else.
 */

/** What the effects reach into: the handler's own store, PP tracker and status engine. */
export interface LookalikeDeps {
    /**
     * The two belly calls of `DungeonTurnStore`, by shape: importing the store's
     * type here put this file in the turn system's import cycle.
     */
    store: { restoreBelly(amount: number): number; raiseMaxBelly(amount: number): number };
    ppTracker?: Pick<PPTracker, 'restoreAllPP'>;
    statusEngine?: Pick<StatusEngine, 'apply'>;
}

/**
 * The belly the Gravelyrock fills: Explorers of Sky's Fullness +11 (the
 * Mystery Dungeon Wiki's item page), where its registry row carries 10.
 * The registry is the lookalike-data block's file, so the number is put
 * right here and read in place of `effect.belly`.
 */
export const GRAVELYROCK_BELLY = 11;

/**
 * Run a lookalike's effect on `target`. `user` is who used or threw it: the
 * same body for a bag use (the bag's eater, `useItem`), the thrower for a
 * hit. True when the item is spent.
 */
export function runLookalikeEffect(
    effect: LookalikeEffect,
    def: ItemDef,
    user: DungeonEntity,
    target: DungeonEntity,
    context: TurnEngineContext,
    deps: LookalikeDeps,
): boolean {
    const item = def.name;
    const say: AddMessage = (key, params) => context.addMessage(key, params);
    switch (effect.variant) {
        case 'hurt-eater': {
            // Oren Berry: eaten, the eater takes the damage; thrown, whoever
            // it hits (it is eaten on hit, as any thrown berry is). The HP
            // half of an item's hit, as `woundWithItem` deals it: no Endure
            // and no defence. A faint is the caller's (`ItemUseHandler`
            // runs the thrower's kill through the defeat pipeline, and the
            // turn's `settleFaints` takes an eater knocked out by its berry).
            context.recordFatalDamage?.(target, { source: user.speciesName, move: item, damage: effect.damage });
            target.stats.hp -= effect.damage;
            say(LOOKALIKE_LOG.hurt, { name: who(target), item, amount: effect.damage });
            return true;
        }

        case 'see-ya-warp': {
            // Via Seed: "See-ya!", then the Warp Seed's warp, with its rule
            // for an enemy on a puppet's board (host-owned: a warp here would
            // snap back, so it is the honest no-op).
            say(LOOKALIKE_LOG.seeYa, { name: who(target) });
            const isEnemyTarget = !target.isPlayer && !target.isAlly;
            const moved = isEnemyTarget && context.isMpPuppet?.() ? false : (context.warpEntity?.(target) ?? false);
            say(moved ? logLine('dungeon.log.item.warped', { name: who(target) }) : logLine('story.dungeon.item.no-effect'));
            return true;
        }

        case 'species-pp': {
            // Mix Elixir: every move's PP for one of its species (Linoone);
            // anyone else drinks it for nothing.
            if (!isOneOfSpecies(target.speciesName, effect.species)) {
                say(LOOKALIKE_LOG.nothingFor, { name: who(target), item });
                return true;
            }
            if (!deps.ppTracker) return false;
            deps.ppTracker.restoreAllPP(target.id);
            say('dungeon.log.item.pp-all', { name: who(target), item });
            return true;
        }

        case 'species-iq': {
            // Gravelyrock: food for anyone, with the apples' rule for a full
            // belly (a positive refill that gained nothing met the cap, so
            // the max rises, never past `BALANCE.maxBellyCeiling`). The IQ is
            // its species' alone, and the save is what grants it: the scene
            // persists `ITEM_IQ_GAIN` through `SaveService.applyGummiIq`,
            // whose `gummiGainFor` asks the same species gate (`pmd-gummi.ts`)
            // and says the rise; a seeded run writes nothing.
            const gained = deps.store.restoreBelly(GRAVELYROCK_BELLY);
            say('dungeon.log.item.heal-belly', { name: who(target), item, amount: GRAVELYROCK_BELLY });
            const raised = gained === 0 ? deps.store.raiseMaxBelly(effect.maxBellyRaise) : 0;
            if (raised > 0) say('dungeon.log.item.max-belly-raised', { amount: raised });
            if (isOneOfSpecies(target.speciesName, effect.species)) {
                EventBus.emit(AppEvents.ITEM_IQ_GAIN, { entityId: target.id, itemKey: def.id });
            } else {
                say(LOOKALIKE_LOG.nothingFor, { name: who(target), item });
            }
            return true;
        }

        case 'sob-endure': {
            // Gone Pebble, used from the bag: its user's tears, then Endure
            // (the status's own `enduring.applied` says it). Thrown, it is a
            // rock, and never reaches here (`throwable.damage`).
            const [look, tears, resolve] = LOOKALIKE_LOG.sob;
            say(look, { name: who(user), item });
            say(tears, { name: who(user) });
            say(resolve, { name: who(user) });
            deps.statusEngine?.apply(user, 'enduring', say);
            return true;
        }

        case 'reviser':
            // Reviser Seed, from the bag: eaten, and the +5 belly is all it
            // does. It revives nobody here, and `TurnEngine.nextReviverSeed`
            // names its seeds by id, so a faint never spends one either.
            say('dungeon.log.item.ate', { name: who(target), item });
            return true;

        case 'dough': {
            // Dough Seed: eaten on the player's side, the NEXT floor has
            // extra Poké piles (`layDoughSeedPiles`, floor-dressing.ts). The
            // run holds the flag (`DungeonRunService.armDoughSeed`), and in
            // a party every teammate arms it off this use's `itemUsed`. A
            // foe it is thrown at eats it for nothing; in an Aegis Cave it
            // does nothing for anyone (`context.eatDoughSeed` says false).
            const ours = (target.isPlayer || target.isAlly) && !target.isRemotePeer;
            if (!ours) {
                say(LOOKALIKE_LOG.nothingFor, { name: who(target), item });
                return true;
            }
            if (context.eatDoughSeed?.() ?? false) {
                say(LOOKALIKE_LOG.dough.eaten, { name: who(target), item });
            } else {
                say(LOOKALIKE_LOG.dough.aegis, { item });
            }
            return true;
        }
    }
}
