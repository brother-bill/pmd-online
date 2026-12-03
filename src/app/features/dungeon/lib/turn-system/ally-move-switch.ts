/**
 * Switched-off ally moves (owner 2026-12-03): the EoS "switch" on a
 * partner's move. The player turns a move OFF in the ground menu (Party →
 * a partner → Moves), and that partner's AI stops choosing it, falling back
 * on the moves still on, or on the plain regular attack when every move is
 * off. Struggle stays the no-PP penalty; this is a choice, not an empty slot.
 *
 * It is ONE more reason in the engine's move gate
 * (`TurnEngine.isMoveLockedOut`, behind `canEntityUseMove`), the call the
 * AI's scoring, its ranged and setup pickers and the Encore rewrite already
 * make, so `enemy-ai.ts` gets no branch for it beyond turning the all-off
 * fallback into the regular attack (`EnemyAI.allyMoveChoice`).
 *
 * Like the tactics (`ally-tactics.ts`) it is PLAYER-LOCAL and never crosses
 * the wire: what a teammate sees is the ally's next action. It is stored in
 * `DungeonTurnStore.allyMovesOff` keyed by ROSTER id (the ally's entity id),
 * so it survives a floor rebuild and a mid-dungeon leader switch. A
 * Pokemon the player is CONTROLLING is never steered by it: the gate reads
 * only bodies `takesMoveSwitches` accepts, and the leader is not one.
 */

/**
 * The fields `takesMoveSwitches` reads (a `DungeonEntity`'s), so a store
 * snapshot can be asked too. Written out rather than picked from
 * `entity-types.ts`, which this leaf must not import (the engine imports
 * both, and `check-import-cycles` counts type imports).
 */
export interface MoveSwitchSubject {
    readonly id: string;
    readonly isAlly: boolean;
    readonly isPlayer: boolean;
    readonly isRemotePeer?: boolean;
    readonly isDecoy?: boolean;
}

/**
 * Is this one of the player's own AI-driven party allies, the only bodies
 * whose moves can be switched off? Not the leader (the player picks its
 * moves), not a co-op teammate's mirror (theirs to drive), not a decoy (no
 * moves), and not a mission escort (`escort-*`: a client the mission
 * protects, not a party member the player brought in).
 */
export function takesMoveSwitches(entity: MoveSwitchSubject): boolean {
    return (
        entity.isAlly &&
        !entity.isPlayer &&
        entity.isRemotePeer !== true &&
        entity.isDecoy !== true &&
        !entity.id.startsWith('escort-')
    );
}

/** i18n key of a move's switch state on the Party → Moves page. */
export function allyMoveSwitchKey(off: boolean): string {
    return off ? 'story.party.moves.off' : 'story.party.moves.on';
}
