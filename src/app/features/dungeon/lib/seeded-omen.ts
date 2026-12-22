import { seededModifierForWeekKey, type SeededModifierId } from '@singularity/pmd-contracts';
import type { LogLine } from '../../../shared/lib/log-line/log-line';

/**
 * The week's omen in words (doc 95 §1.2 and §1.4, RM-2): what a player
 * reads about a Weekly Trial's run modifier (`SeededModifierId`). Players
 * read "Omen", never "modifier" or "ribbon" (Ribbons are held items here).
 *
 * Every place that names an omen names it in words, never only by an icon
 * or a color (WCAG 1.4.1): the gate's row, its info and its event panel,
 * the floor-1 line in the dungeon log, the ground menu's run line and the
 * share line. Each omen states its upside and its downside in one line each
 * (doc 95 §1.1, rule 1).
 *
 * Pure: the gate, the scene, the ground menu and the result screen share
 * these readings, and `seeded-omen.spec.ts` holds every key to all three
 * packs.
 */

/** Translate a key: the one seam these helpers reach i18n through. */
export type OmenTranslate = (key: string, params?: Record<string, string | number>) => string;

/** One omen's i18n keys: its name, its upside, its downside and its floor-1 log line. */
export interface SeededOmenKeys {
    /** "Trawl". */
    readonly name: string;
    /** "Upside: …", one line. */
    readonly upside: string;
    /** "Downside: …", one line. */
    readonly downside: string;
    /** The floor-1 line in the dungeon log (`dungeon.log.seeded.modifier.*`). */
    readonly arrival: string;
}

/**
 * Every omen's keys, written out rather than built from the id, so each is
 * a literal the key checks can see. A new `SeededModifierId` fails to
 * compile here until it has its row.
 */
export const SEEDED_OMEN_KEYS: Readonly<Record<SeededModifierId, SeededOmenKeys>> = {
    trawl: {
        name: 'dungeon.seeded.modifier.name.trawl',
        upside: 'dungeon.seeded.modifier.upside.trawl',
        downside: 'dungeon.seeded.modifier.downside.trawl',
        arrival: 'dungeon.log.seeded.modifier.trawl',
    },
    hallucination: {
        name: 'dungeon.seeded.modifier.name.hallucination',
        upside: 'dungeon.seeded.modifier.upside.hallucination',
        downside: 'dungeon.seeded.modifier.downside.hallucination',
        arrival: 'dungeon.log.seeded.modifier.hallucination',
    },
};

/** The lines that frame an omen wherever it is named. */
export const SEEDED_OMEN_FRAME_KEYS = {
    /** "This week's omen: {{omen}}": the panel's and the info's heading line. */
    week: 'dungeon.seeded.modifier.week',
    /** "{{preset}} · Omen: {{omen}}": the gate row's preset, with the omen beside it. */
    withPreset: 'dungeon.seeded.modifier.with_preset',
    /** "Weekly Trial · Omen: {{omen}}": the ground menu's run line. */
    runInfo: 'dungeon.seeded.modifier.run_info',
} as const;

/** An omen's name ("Trawl"). */
export function seededOmenName(t: OmenTranslate, id: SeededModifierId): string {
    return t(SEEDED_OMEN_KEYS[id].name);
}

/** An omen as the gate's panel and info state it: its name line, then its upside and its downside. */
export interface SeededOmenLines {
    /** "This week's omen: Trawl". */
    readonly week: string;
    /** "Upside: …". */
    readonly upside: string;
    /** "Downside: …". */
    readonly downside: string;
}

/** The three lines naming omen `id` (`SeededOmenLines`). */
export function seededOmenLines(t: OmenTranslate, id: SeededModifierId): SeededOmenLines {
    const keys = SEEDED_OMEN_KEYS[id];
    return {
        week: t(SEEDED_OMEN_FRAME_KEYS.week, { omen: t(keys.name) }),
        upside: t(keys.upside),
        downside: t(keys.downside),
    };
}

/**
 * The omen of week `weekKey`'s Weekly Trial (pmd-contracts'
 * `seededModifierForWeekKey`): what the gate reads before any run exists,
 * and the share line reads off a result's key.
 */
export function seededOmenForWeek(weekKey: string): SeededModifierId | null {
    return seededModifierForWeekKey(weekKey);
}

/**
 * The dungeon log's floor-1 line for omen `id` (doc 95 §1.4: "a floor-1
 * banner line on entering, through the dungeon log"): the omen by name,
 * with its upside and downside, as a key the HUD resolves at render time.
 */
export function seededOmenArrivalLine(id: SeededModifierId): LogLine {
    return { key: SEEDED_OMEN_KEYS[id].arrival };
}

/** The ground menu's run line for omen `id`: "Weekly Trial · Omen: Trawl". */
export function seededOmenRunInfo(t: OmenTranslate, id: SeededModifierId): string {
    return t(SEEDED_OMEN_FRAME_KEYS.runInfo, { run: t('dungeon.seeded.name.weekly'), omen: seededOmenName(t, id) });
}
