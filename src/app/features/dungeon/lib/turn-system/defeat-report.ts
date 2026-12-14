import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import type { StatusType } from '../../../../shared/types/status';

/**
 * What dealt a blow, as the defeat dialog prints it. A bare string is a
 * registry name (a species, a move, a trap), English by design for now; a
 * `LogLine` is a word the packs translate (a status, a weather, "Recoil"),
 * resolved by the dialog at render time like any log param.
 */
export type DamageSourceName = string | LogLine;

/** Captured before a lethal HP change, independent of debug damage traces. */
export interface FatalDamage {
    source: DamageSourceName;
    move?: DamageSourceName;
    damage: number;
    hpBefore: number;
    maxHp: number;
    /** The statuses the leader carried; the dialog names each in the player's language. */
    statuses: StatusType[];
}

export interface DamageSource {
    source: DamageSourceName;
    move?: DamageSourceName;
    damage: number;
}

/** The defeat dialog's own words for a blow with no registry name. */
export const DEFEAT_SOURCE = {
    starvation: { key: 'story.dungeon.defeat.source.starvation' },
    recoil: { key: 'story.dungeon.defeat.source.recoil' },
    crash: { key: 'story.dungeon.defeat.source.crash' },
    contact: { key: 'story.dungeon.defeat.source.contact' },
    weather: { key: 'story.dungeon.defeat.source.weather' },
    trap: { key: 'story.dungeon.defeat.source.trap' },
} as const satisfies Record<string, LogLine>;
