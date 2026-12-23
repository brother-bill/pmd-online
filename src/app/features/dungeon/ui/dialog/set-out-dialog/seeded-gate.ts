import {
    SEEDED_RUN_FLOORS_BY_MODE,
    nextGameDayRollover,
    seededPresetForWeekKey,
    type SeededGeneratorPin,
    type SeededRunMode,
    type SeededTodayResponse,
} from '@singularity/pmd-contracts';
import { seededStatus, type PmdSeededRecord } from '../../../../../shared/lib/records/seeded-records';
import {
    seededPresetName,
    seededRunForKey,
    seededStatusLine,
    seededTimeLeftLabel,
    seededTimeLeftMs,
} from '../../../lib/seeded-entry';
import { GENERATOR_VERSION } from '../../../lib/dungeon-generator/generator-version';
import { seededGeneratorRefusal, seededModifier } from '../../../lib/seeded-run';
import { seededOmenForWeek, seededOmenLines, seededOmenName } from '../../../lib/seeded-omen';
import type { LogParams } from '../../../../../shared/lib/log-line/log-line';

import type { GateTranslate, SeededGateEntry } from '../dungeon-select-dialog/gate-rows';
import type { SeededInfoContext } from '../dungeon-select-dialog/gate-info';
import { eventPanelTimer, type EventPanel, type EventPanelClock } from './detail/event-panel';

/**
 * The seeded runs on Set Out Exploring (doc 87 §4.4, ticket SR-3): the
 * Daily Descent's and the Weekly Trial's rows, map nodes and event panel,
 * worded from the one-attempt record (`seeded-records.ts`) and the clock.
 * Pure, so what each says in each state is specified in `seeded-gate.spec.ts`.
 *
 * Where it stands decides the words, never the colour: an open attempt, one
 * in play ("Resume on B12F"), today's spent one ("Played today: B47F ·
 * 38:12"), the weekly's best so far, or, where the run would be open, why
 * this build cannot play it (#7345: an older build needs the update, a newer
 * one names the day its floors start). The time left runs to 02:00 New York
 * time (the game day's rollover) for the daily, and to the next game week
 * for the weekly.
 */

/** What the gate's seeded pieces read. */
export interface SeededGateInput {
    readonly t: GateTranslate;
    readonly record: PmdSeededRecord;
    readonly dayKey: string;
    readonly weekKey: string;
    /** The panel's clock: now on the server's clock, and how to write a time. */
    readonly clock: EventPanelClock;
    /**
     * The seeds api-time released (doc 87 §5.2, SR-5), when the gate has
     * read them: online, the run plays its mode's seed, so the panel names
     * that one. Absent or for another key, the public seed (phase 1).
     */
    readonly released?: SeededTodayResponse | null;
    /** The build's floor generator (`SEEDED_BUILD_GENERATOR`); `GENERATOR_VERSION` when absent. */
    readonly generatorVersion?: number;
    /** The pin table; pmd-contracts' `SEEDED_GENERATOR_PINS` when absent. */
    readonly pins?: readonly SeededGeneratorPin[];
}

/** The seed the panel names for `mode`'s `key`: the released one when it is that key's, else the public one. */
export function seededPanelSeed(input: Pick<SeededGateInput, 'released'>, mode: SeededRunMode, key: string, publicSeed: number): number {
    const release = input.released?.[mode];
    return release && release.key === key ? release.seed : publicSeed;
}

/** A refusal's params as the translator takes them (a generator refusal's are all numbers and dates). */
function stringParams(params: LogParams | undefined): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(params ?? {})) out[name] = typeof value === 'object' ? '' : value;
    return out;
}

function keyOf(input: Pick<SeededGateInput, 'dayKey' | 'weekKey'>, mode: SeededRunMode): string {
    return mode === 'daily' ? input.dayKey : input.weekKey;
}

/**
 * The week's preset by name and team, and its omen (doc 95 §1.4, RM-2), for
 * the weekly's row and rules. `omen` is null for a week with none.
 */
export function seededPresetInfo(t: GateTranslate, weekKey: string): SeededInfoContext {
    const preset = seededPresetForWeekKey(weekKey);
    if (!preset) return { presetName: '', presetTeam: [], omen: null };
    const omen = seededOmenForWeek(weekKey);
    return {
        presetName: seededPresetName(t, preset.id),
        presetTeam: preset.team.map(member => ({ species: member.species, level: member.level })),
        omen: omen ? seededOmenLines(t, omen) : null,
    };
}

/** The week's omen by name for the weekly's row, or nothing for a week with none. */
function weeklyOmenName(t: GateTranslate, weekKey: string): { omen?: string } {
    const omen = seededOmenForWeek(weekKey);
    return omen ? { omen: seededOmenName(t, omen) } : {};
}

/** Both rows' words (`GateSpecials.seeded`). */
export function seededGateEntries(input: SeededGateInput): { daily: SeededGateEntry; weekly: SeededGateEntry } {
    const { t, clock } = input;
    return {
        daily: {
            status: seededStatusLine(input, 'daily'),
            timeLeft: seededTimeLeftLabel(t, seededTimeLeftMs('daily', clock.now)),
        },
        weekly: {
            status: seededStatusLine(input, 'weekly'),
            timeLeft: seededTimeLeftLabel(t, seededTimeLeftMs('weekly', clock.now)),
            preset: seededPresetInfo(t, input.weekKey).presetName,
            ...weeklyOmenName(t, input.weekKey),
        },
    };
}

/**
 * The selected seeded run, explained: where the attempt stands, the
 * countdown to the next seed, today's seed by its day and number (doc 87
 * §4.4: "the row names today's seed and the week's preset"), the week's
 * omen with its upside and downside (doc 95 §1.4), and what the run is. No handbook link: the handbook has no page for it yet.
 */
export function seededEventPanel(input: SeededGateInput, mode: SeededRunMode): EventPanel {
    const { t, clock } = input;
    const key = keyOf(input, mode);
    const run = seededRunForKey(mode, key);
    const end = new Date(clock.now.getTime() + seededTimeLeftMs(mode, clock.now));
    const status = seededStatus(input.record, mode, key);
    const notes: string[] = [];
    if (status.kind === 'in-progress') notes.push(t('set_out.seeded.panel.resume', { floor: status.attempt.floor }));
    if (status.kind === 'done') notes.push(t('set_out.seeded.panel.spent'));
    // A run this build cannot play: the press's own line, gen numbers and
    // all, beside the status that says it short. Never over an attempt in
    // play or spent, whose own floors already decided.
    const refusal =
        status.kind === 'open' && run ? seededGeneratorRefusal(run, input.generatorVersion ?? GENERATOR_VERSION, input.pins) : null;
    if (refusal) notes.push(t(refusal.key, stringParams(refusal.params)));
    if (mode === 'weekly') {
        const preset = seededPresetInfo(t, key);
        if (preset.presetName) {
            notes.push(
                t('set_out.seeded.panel.preset', {
                    preset: preset.presetName,
                    team: preset.presetTeam.map(member => member.species).join(', '),
                }),
            );
        }
        // The week's omen beside the preset (doc 95 §1.4): its name, then its
        // upside and its downside, one line each. The run's own when one
        // resolves, so the panel names what the run will play.
        const omen = run ? seededModifier(run) : seededOmenForWeek(key);
        if (omen) {
            const lines = seededOmenLines(t, omen);
            notes.push(lines.week, lines.upside, lines.downside);
        }
    }
    const daily = mode === 'daily';
    return {
        key: daily ? 'seeded-daily' : 'seeded-weekly',
        heading: t(daily ? 'set_out.seeded.panel.heading_daily' : 'set_out.seeded.panel.heading_weekly'),
        status: seededStatusLine(input, mode),
        timers: [
            eventPanelTimer(
                t,
                clock,
                'seeded-ends',
                t(daily ? 'set_out.seeded.panel.timer_daily' : 'set_out.seeded.panel.timer_weekly'),
                daily ? nextGameDayRollover(clock.now) : end,
            ),
        ],
        next: null,
        paragraphs: [
            run
                ? t(daily ? 'set_out.seeded.panel.seed_daily' : 'set_out.seeded.panel.seed_weekly', {
                      key,
                      seed: seededPanelSeed(input, mode, key, run.seed),
                  })
                : '',
            // The run's own length (50 for the daily, 99 for the weekly),
            // the mode's when no run resolves for the key.
            t(daily ? 'set_out.seeded.panel.what_daily' : 'set_out.seeded.panel.what_weekly', {
                floors: run?.floors ?? SEEDED_RUN_FLOORS_BY_MODE[mode],
            }),
            t('set_out.seeded.panel.share'),
            t('set_out.seeded.panel.recorded'),
        ].filter(Boolean),
        notes,
        board: { label: t('dungeon.seeded.board.open'), mode },
    };
}
