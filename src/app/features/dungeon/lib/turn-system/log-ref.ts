import { entityRef, type LogEntityRef, type LogSide } from '../../../../shared/lib/log-line/log-line';
import { validNickname } from '../../../../shared/lib/team/pokemon-nickname';

/** The flags an entity's side is read from (a live entity or a snapshot). */
export interface LogSided {
    readonly speciesName: string;
    /** The player's own name for it (`DungeonEntity.nickname`). */
    readonly nickname?: string;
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
 * What this client calls a Pokémon on the floor: the player's nickname for
 * one of their own (owner 2026-12-06), else its species. The HUD's names and
 * the log's `who` both read it.
 */
export function entityName(entity: Pick<LogSided, 'speciesName' | 'nickname'>): string {
    return validNickname(entity.nickname) ?? entity.speciesName;
}

/**
 * A named Pokémon as a log param (doc 69 §5.1, ticket H9): its name
 * (`entityName`: a nickname, else the species) and its side. The HUD bolds
 * it and colors it by side.
 */
export function who(entity: LogSided): LogEntityRef {
    return entityRef(logSideOf(entity), entityName(entity));
}
