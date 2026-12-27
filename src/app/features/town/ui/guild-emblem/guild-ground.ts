import type { GuildEmblemColor } from '@singularity/pmd-contracts';
import { GUILD_EMBLEM_COLOR_FILLS, hexRgb } from '../../config/guild-emblem-art';

/**
 * A Guild's first color as a ground for words: the emblem's swatch dyed into
 * the panels' navy. White text keeps WCAG AA's 4.5:1 on every one of the
 * twelve (`guild-ground.spec.ts`), the ivory and the gold too, which no text
 * could lie on as they are. The swatch itself goes on the band's hem, where
 * nothing is written.
 */

/** `--pmd-panel-bg` in `src/styles.scss`. */
const NAVY = '#0b1633';
/** How much of the swatch is in the ground, at its strongest and where it fades out. */
const DYE = { strong: 0.42, strip: 0.28, faint: 0.16 } as const;

export interface GuildGround {
    /** The strongest ground, where a band starts. */
    readonly strong: string;
    /** A section's heading strip, whose words are gold. */
    readonly strip: string;
    /** The faint one, where it ends, and a portrait's backing. */
    readonly faint: string;
}

function dyed(color: GuildEmblemColor, share: number): string {
    const swatch = hexRgb(GUILD_EMBLEM_COLOR_FILLS[color]);
    const navy = hexRgb(NAVY);
    return `#${swatch.map((value, i) => Math.round(value * share + navy[i]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}

export function guildGround(color: GuildEmblemColor): GuildGround {
    return { strong: dyed(color, DYE.strong), strip: dyed(color, DYE.strip), faint: dyed(color, DYE.faint) };
}
