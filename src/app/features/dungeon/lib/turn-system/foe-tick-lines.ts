import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from './entity-types';
import { logSideOf } from './log-ref';

/**
 * The damage-over-time lines that may fold (doc 69 §5.3). Leech Seed's is
 * not one: it names the seeder, who is usually on the player's team, and
 * nothing about the team folds.
 */
const FOLDING_TICKS: ReadonlySet<string> = new Set([
    'dungeon.log.status.poison.hurt',
    'dungeon.log.status.burn.hurt',
    'dungeon.log.status.nightmare.hurt',
    'dungeon.log.status.curse.sapping',
    'dungeon.log.status.bind.squeezed',
]);

/** The floor's own spawns (`REPLICATED_ENEMY_ID_PREFIXES`): never a boss's crew, an outlaw or a Kecleon. */
const WILD_ID = /^enemy-/;

/**
 * `line`, from one status tick of `foe`, marked with whose tick it is when
 * the log may fold it into that foe's earlier ones (owner 2026-12-24): a wild
 * Pokémon's damage over time. A boss, the player's team and a tick that
 * knocks its foe out always keep rows of their own.
 *
 * `floor` is in the mark because every floor numbers its spawns from zero.
 */
export function foeTickLine(line: LogLine, foe: DungeonEntity, floor: number, knockedOut: boolean): LogLine {
    const wild = WILD_ID.test(foe.id) && !foe.isBoss && logSideOf(foe) === 'foe';
    if (knockedOut || !wild || !FOLDING_TICKS.has(line.key)) return line;
    return { ...line, tickOf: `${floor}/${foe.id}` };
}
