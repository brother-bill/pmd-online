import type { PlayRunMode } from '@singularity/pmd-contracts';
import { PIT_ID } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import type { DungeonRunService } from '../services/dungeon-run.service';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID } from './seeded-run';

/** What {@link playRunOf} reads off the run. */
export type PlayRunSource = Pick<DungeonRunService, 'dungeon' | 'capRunKind' | 'seededRun' | 'dojoBout'>;

/**
 * The run as the player numbers name it (`RunStart`), or null for one they do
 * not count: no run at all, or a spar, which is a minigame.
 *
 * Read as the run begins: `endRun` has usually cleared the mode by the time
 * the run closes. `rescuing` is whether it carries another player's SOS.
 */
export function playRunOf(run: PlayRunSource, rescuing: boolean): { mode: PlayRunMode; dungeon: string } | null {
    const def = run.dungeon();
    if (!def) return null;
    const kind = run.capRunKind();
    switch (kind) {
        case 'expedition':
            return { mode: rescuing ? 'rescue' : 'expedition', dungeon: def.id };
        case 'story':
        case 'tutorial':
            return { mode: kind, dungeon: def.id };
        case 'pit':
            return { mode: kind, dungeon: PIT_ID };
        case 'raid':
            return { mode: kind, dungeon: RAID_ID };
        case 'seeded':
            return run.seededRun()?.mode === 'weekly'
                ? { mode: 'weekly', dungeon: SEEDED_WEEKLY_ID }
                : { mode: 'daily', dungeon: SEEDED_DAILY_ID };
        case 'dojo': {
            const bout = run.dojoBout();
            return bout && { mode: kind, dungeon: bout.id };
        }
    }
}

/** The average of the team's levels, to the nearest whole one. */
export function averageLevel(levels: readonly number[]): number {
    return levels.length === 0 ? 1 : Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length);
}
