/**
 * A rescued Pokémon that asks to join the team (owner, 2026-12-19, Discord
 * "Bot Rescues"; how it asks decided 2026-12-21): rarely, a daily board
 * RESCUE notice's "???" reward is the Pokémon the team brings home, who
 * asks to join once the job is turned in.
 *
 * - It only ever ASKS (`BoardRecruitOfferService`), after the turn-in's own
 *   screens (the reward scene, the summary, the rank-ups) are done, with the
 *   ordinary recruit question. Yes adds it; No is free and final, since the
 *   question comes from the one turn-in that paid. A full roster is told so
 *   instead of being asked. It never joins by itself, and the payout adds
 *   nothing for it.
 *
 * - Only a daily notice of type `rescue`. Its `target` is a board client
 *   the generator made up, nobody's team. A player's SOS (`player-rescue`)
 *   is a real player, and never joins anyone.
 * - Which notice is decided by its id alone (`BOARD.rescueRecruitChance`),
 *   never the gameplay RNG stream, so every player sees the same notice
 *   carry it, as with the Egg.
 * - A notice whose "???" is an Egg (`boardEgg`) is never also this one: a
 *   notice shows one "???".
 * - It joins at the level of the floor it was found on
 *   (`dungeonEnemyLevel` at `missionFloorFor`), as a wild recruit there
 *   would.
 *
 * Nothing on the server checks it, so it lives here rather than in
 * pmd-contracts. The save files it under `unfiled` (the closed origin enum
 * has no `mission`, and a `wild` row is held to the dungeons' spawn pools).
 */
import { boardEgg, hashString, mulberry32, type Mission } from '@singularity/pmd-contracts';
import { BOARD } from '../../../../shared/config/balance.config';
import { dungeonEnemyLevel, getDungeonById, missionFloorFor } from '../../../../shared/config/dungeon-registry';

/** The fields of a notice that decide whether its "???" is the rescued Pokémon. */
export type RecruitNotice = Pick<Mission, 'id' | 'kind' | 'type' | 'target'>;

/** A turned-in notice's rescued Pokémon, as it asks to join. */
export interface BoardRecruitOffer {
    /** The notice's id, which names the roster entry (`boardRecruitRosterId`). */
    missionId: string;
    species: string;
    /** `boardRecruitLevel`. */
    level: number;
}

/** The roster id of a notice's recruit: fixed, so a Yes said twice adds it once. */
export function boardRecruitRosterId(missionId: string): string {
    return `mission-recruit-${missionId}`;
}

/**
 * The species this notice's "???" is, or null when it carries none: not a
 * daily rescue, no one to rescue, an Egg notice, or not picked.
 */
export function boardRecruit(notice: RecruitNotice): string | null {
    if (notice.kind !== 'daily' || notice.type !== 'rescue' || !notice.target) return null;
    if (boardEgg(notice)) return null;
    return mulberry32(hashString(`board-recruit:${notice.id}`))() < BOARD.rescueRecruitChance ? notice.target : null;
}

/**
 * The level the rescued Pokémon joins at: the enemy level of the floor the
 * job sent the team to. A dungeon the registry does not know gives level 1.
 */
export function boardRecruitLevel(notice: Pick<Mission, 'dungeonId' | 'targetFloor'>): number {
    const def = getDungeonById(notice.dungeonId);
    if (!def) return 1;
    return dungeonEnemyLevel(def, missionFloorFor(notice.targetFloor, def.floors));
}

/** The ask a turned-in notice makes (`boardRecruit` at `boardRecruitLevel`), or null. */
export function boardRecruitOffer(
    notice: RecruitNotice & Pick<Mission, 'dungeonId' | 'targetFloor'>,
): BoardRecruitOffer | null {
    const species = boardRecruit(notice);
    return species ? { missionId: notice.id, species, level: boardRecruitLevel(notice) } : null;
}
