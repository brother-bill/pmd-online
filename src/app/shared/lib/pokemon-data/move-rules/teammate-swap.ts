import { resolveLayers, type MoveRuleInput, type Resolved } from './move-rule';

/**
 * A move whose user trades tiles with the teammate standing right behind it
 * once the move is used (`CombatResolver.switchWithTeammateBehind`). Not one
 * of doc 83's categories: it moves bodies, and the categories classify what
 * a move does to HP, stages and statuses.
 *
 * Only what Bulbapedia's Mystery Dungeon rows say, keyed by dex id: Volt
 * Switch, whose Gates to Infinity and Super Mystery Dungeon rows read "If
 * there is a teammate right behind the user, the user will switch positions
 * with the teammate." Not the dex's `selfSwitch`, which would bring in
 * U-turn: Explorers of Sky has U-turn and plays it as plain damage (the
 * swap starts in Gates to Infinity), and this game keeps EoS's version of a
 * move it has.
 *
 * Flip Turn is in no Mystery Dungeon game. It is Volt Switch's Water twin
 * in the main series (damage, then the user switches out), so it takes
 * Volt Switch's dungeon shape, as doc 83 gives a move EoS never had its
 * nearest sibling's rule (the doc-83 check, 2026-12-13, doc 06 §3.11).
 */
export const TEAMMATE_SWAP_MOVE_IDS: readonly string[] = ['voltswitch', 'flipturn'];

/** The trade: override, then this file's table. The dex has no say. */
export function resolveSwapsBehind(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.swapsBehind,
        rule: TEAMMATE_SWAP_MOVE_IDS.includes(input.id) ? true : undefined,
        dex: false,
    });
}
