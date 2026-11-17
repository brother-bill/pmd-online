import { entityRef, type LogEntityRef, type LogSide } from '../../../../shared/lib/log-line/log-line';

/** The flags an entity's side is read from (a live entity or a snapshot). */
export interface LogSided {
    readonly speciesName: string;
    readonly isPlayer: boolean;
    readonly isAlly: boolean;
    readonly isRemotePeer?: boolean;
    readonly isPassive?: boolean;
}

/**
 * Which side a Pokémon is on, from this client's point of view (doc 69
 * §5.1): another player's body is a `peer`, our leader `self`, our team an
 * `ally`, a passive shopkeeper `neutral`, anyone else a `foe`.
 *
 * Read only for the log's colour: nothing in combat looks at it, so a log
 * line gaining a side can never change an outcome.
 */
export function logSideOf(entity: LogSided): LogSide {
    if (entity.isRemotePeer) return 'peer';
    if (entity.isPlayer) return 'self';
    if (entity.isAlly) return 'ally';
    if (entity.isPassive) return 'neutral';
    return 'foe';
}

/**
 * A named Pokémon as a log param (doc 69 §5.1, ticket H9): its species name
 * and its side. Renders exactly the words the bare `speciesName` did; the
 * HUD bolds it and colours it by side.
 */
export function who(entity: LogSided): LogEntityRef {
    return entityRef(logSideOf(entity), entity.speciesName);
}
