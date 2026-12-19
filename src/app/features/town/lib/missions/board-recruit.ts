/**
 * A rescued Pokémon that joins the team (owner, 2026-12-19, Discord "Bot
 * Rescues"): rarely, a daily board RESCUE notice's "???" reward is the
 * Pokémon the team brings home, who joins when the job is turned in.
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

/** The roster id of a notice's recruit: fixed, so a turn-in run twice adds it once. */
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
