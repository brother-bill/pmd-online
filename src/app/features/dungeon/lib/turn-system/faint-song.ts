import { chance } from '../../../../shared/lib/util/rng';
import { getPMDMove, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { abilityBlocksMoveFlag, abilityNamed } from './ability-engine';
import { areHostile, isEnemy } from './entity-queries';
import { hiddenFromMove } from './range-resolver';
import { who } from './log-ref';
import { guardAgainst, statusUnaffectedMessage } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * The Pit's faint song (owner 2026-12-10, epic #84): in the Pit of 104
 * Trials a wild Pokémon that faints sings Perish Song, very rarely
 * (`BALANCE.pitFaintPerishSongChance`). The engine asks with that chance
 * only on a Pit floor (`TurnEngine.setFaintSongChance`); everywhere else it
 * is 0 and nothing is drawn, so no other dungeon's stream moves.
 *
 * Behavior (decided):
 *  - Only a wild sings: never a boss, a decoy, a calm shopkeeper or a
 *    teammate. One `gameplayRng` draw per qualifying faint, nothing else.
 *  - The song has Perish Song's own reach (EoS: the whole floor, the
 *    singer's foes), so it lands on the team, never on the other wilds.
 *  - The draw IS the rarity. Perish Song's accuracy of 15 is not rolled
 *    again on each hearer, or the owner's "very low percent" would be a
 *    fraction of a percent of one. What turns the move away still does:
 *    Protect and the guards that hold against it, and Soundproof. A body
 *    already counting down keeps its count (the status engine refuses a
 *    second one). The reach is the move's own floor read
 *    (`RangeResolver.findTargetsInRange`): a body inside a wall hears it,
 *    one already down or hidden in the sky or underground does not.
 *  - Remote-peer mirrors are not on `getAllCombatants`: on a party floor
 *    the song reaches the team of the client whose engine ran the faint,
 *    the same owner rule the recruit roll keeps.
 *
 * Returns the bodies that heard it (empty when nothing was sung).
 */
export function rollFaintSong(
    fallen: DungeonEntity,
    songChance: number,
    board: Pick<TurnEngineContext, 'addMessage' | 'getAllCombatants' | 'applyStatusToEntity'>,
): DungeonEntity[] {
    if (!(songChance > 0) || !singsAsItFaints(fallen)) return [];
    if (!chance(songChance)) return [];

    board.addMessage('dungeon.log.status.perishSong.faint-song', { name: who(fallen) });
    const move = getPMDMove(PERISH_SONG);
    const flags = pmdGenerations.get(9).moves.get(PERISH_SONG)?.flags;
    const heard: DungeonEntity[] = [];
    for (const foe of board.getAllCombatants?.() ?? []) {
        if (
            foe.id === fallen.id ||
            foe.isRemotePeer ||
            foe.stats.hp <= 0 ||
            !areHostile(fallen, foe) ||
            hiddenFromMove(foe, PERISH_SONG)
        ) {
            continue;
        }
        const guarded = guardAgainst(foe, {
            category: move.category,
            range: move.range,
            distance: chebyshev(fallen.position, foe.position),
        });
        if (guarded) {
            board.addMessage(statusUnaffectedMessage(foe));
            continue;
        }
        if (abilityBlocksMoveFlag(foe, flags)) {
            board.addMessage('dungeon.log.ability.blocked-move', {
                name: who(foe),
                ability: abilityNamed(foe, 'moveFlagImmunity'),
                move: PERISH_SONG,
            });
            continue;
        }
        if (board.applyStatusToEntity?.(foe, 'perishSong', fallen)) heard.push(foe);
    }
    return heard;
}

const PERISH_SONG = 'Perish Song';

/** A wild Pokémon, and only one: the bodies the faint song can come from. */
export function singsAsItFaints(fallen: DungeonEntity): boolean {
    return (
        isEnemy(fallen) &&
        !fallen.isBoss &&
        !fallen.isDecoy &&
        !fallen.isPassive &&
        !fallen.isRemotePeer
    );
}
