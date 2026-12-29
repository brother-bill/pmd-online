import {
    SEEDED_RUN_FLOORS_BY_MODE,
    nextGameDayRollover,
    seededPresetForWeekKey,
    type SeededRunMode,
    type SeededTodayResponse,
} from '@singularity/pmd-contracts';
import { seededStatus, type PmdSeededRecord } from '../../../../../shared/lib/records/seeded-records';
import {
    seededGeneratorStatus,
    seededPresetName,
    seededReleaseFor,
    seededRunNow,
    seededStatusLine,
    seededTimeLeftLabel,
    seededTimeLeftMs,
} from '../../../lib/seeded-entry';
import { GENERATOR_VERSION } from '../../../lib/dungeon-generator/generator-version';
import { seededGeneratorRefusal, seededModifier } from '../../../lib/seeded-run';
import { seededOmenForWeek, seededOmenLines, seededOmenName } from '../../../lib/seeded-omen';
import { seededPoke, seededSealName, seededSealTableParams } from '../../../lib/seeded-reward-lines';
import type { SeededRewardStand } from '../../../services/seeded-attempts.service';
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
 * one's floors open soon), or that the day or week started again on new
 * floors (doc 87 §12). The time left runs to 02:00 New York
 * time (the game day's rollover) for the daily, and to the next game week
 * for the weekly.
 *
 * The weekly also says where the week's one rewarded attempt stands (doc 87
 * §10.3, `SeededRewardStand`): ready to use, in play, spent with the seal it
 * reached, or, for a guest, to sign in for it. `weeklyAttemptAsk` says what
 * Enter has to ask before the run starts.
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
    /** Where the week's rewarded attempt stands (`SeededAttemptsService.weeklyReward`); absent, nothing is said of it. */
    readonly reward?: SeededRewardStand;
    /** The build's floor generator (`SEEDED_BUILD_GENERATOR`); `GENERATOR_VERSION` when absent. */
    readonly generatorVersion?: number;
}

/** The seed the panel names for `mode`'s `key`: the released one when it is that key's, else the public one. */
export function seededPanelSeed(input: Pick<SeededGateInput, 'released'>, mode: SeededRunMode, key: string, publicSeed: number): number {
    return seededReleaseFor(input.released, mode, key)?.seed ?? publicSeed;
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

/**
 * The reward's stand for `weekKey`. An answer about another week (the week
 * turned over with the gate open) is no answer about this one.
 */
export function seededRewardStandFor(stand: SeededRewardStand | undefined, weekKey: string): SeededRewardStand {
    if (!stand) return { kind: 'off' };
    return (stand.kind === 'unspent' || stand.kind === 'spent' || stand.kind === 'again') && stand.weekKey !== weekKey ? { kind: 'asking' } : stand;
}

/**
 * What Enter on the Weekly Trial asks before the run starts (doc 87 §10.3):
 *
 * - `choose`: the reward is unspent, so Rewarded attempt or Practice.
 * - `rank`: the week paid and then started again, so Ranked attempt, which
 *   pays nothing, or Practice (doc 87 §12).
 * - `read`: not known yet; read it, then look again.
 * - `unreachable`: asked, and the server did not answer. The player is told
 *   rather than started on a practice they might take for the real one.
 * - `none`: nothing to ask. An attempt in play comes back as what it is, a
 *   build on other floors is told so by the launch, and with the reward
 *   spent, or none to have, every attempt is practice.
 */
export function weeklyAttemptAsk(input: SeededGateInput): 'choose' | 'rank' | 'read' | 'unreachable' | 'none' {
    if (seededStatus(input.record, 'weekly', input.weekKey).kind === 'in-progress') return 'none';
    if (weeklyUnplayable(input)) return 'none';
    const stand = seededRewardStandFor(input.reward, input.weekKey);
    if (stand.kind === 'unspent') return 'choose';
    if (stand.kind === 'again') return 'rank';
    if (stand.kind === 'asking') return 'read';
    return stand.kind === 'unanswered' ? 'unreachable' : 'none';
}

/** Which of the week's counted attempts is in play: the rewarded one, one that only ranks (doc 87 §12), or neither. */
function countedInPlay(input: SeededGateInput): 'rewarded' | 'ranked' | null {
    const status = seededStatus(input.record, 'weekly', input.weekKey);
    if (status.kind !== 'in-progress' || status.attempt.rewarded !== true) return null;
    return status.attempt.paidBefore ? 'ranked' : 'rewarded';
}

/** Whether this build lays other floors than the week's run, so Enter only says why it cannot start one. */
function weeklyUnplayable(input: SeededGateInput): boolean {
    return seededGeneratorStatus(input.t, 'weekly', input.weekKey, input.released, input.generatorVersion) !== null;
}

/** The row's few words on the week's reward, or '' while there is nothing to say (never "ready" on a run this build cannot play). */
function rewardStatus(input: SeededGateInput): string {
    const { t } = input;
    const inPlay = countedInPlay(input);
    if (inPlay) return t(inPlay === 'ranked' ? 'set_out.seeded.reward.status.ranked_in_play' : 'set_out.seeded.reward.status.in_play');
    const stand = seededRewardStandFor(input.reward, input.weekKey);
    if (stand.kind === 'unspent') return weeklyUnplayable(input) ? '' : t('set_out.seeded.reward.status.unspent');
    if (stand.kind === 'again') return weeklyUnplayable(input) ? '' : t('set_out.seeded.reward.status.again');
    if (stand.kind === 'guest') return t('set_out.seeded.reward.status.guest');
    if (stand.kind !== 'spent') return '';
    return stand.paid
        ? t('set_out.seeded.reward.status.spent', { seal: seededSealName(t, stand.paid.seal) })
        : t('set_out.seeded.reward.status.spent_open');
}

/** The panel's sentence on the week's reward, or null while there is nothing to say. */
function rewardNote(input: SeededGateInput): string | null {
    const { t } = input;
    const inPlay = countedInPlay(input);
    if (inPlay) return t(inPlay === 'ranked' ? 'set_out.seeded.reward.panel.ranked_in_play' : 'set_out.seeded.reward.panel.in_play');
    const stand = seededRewardStandFor(input.reward, input.weekKey);
    switch (stand.kind) {
        case 'off':
            return null;
        case 'guest':
            return t('set_out.seeded.reward.panel.guest');
        case 'asking':
            return t('set_out.seeded.reward.panel.asking');
        case 'unanswered':
            return weeklyUnplayable(input) ? null : t('set_out.seeded.reward.panel.unanswered');
        case 'unspent':
            return weeklyUnplayable(input) ? null : t('set_out.seeded.reward.panel.unspent');
        case 'again':
            return weeklyUnplayable(input) ? null : t('set_out.seeded.reward.panel.again', { poke: seededPoke(stand.paid.vaultPoke) });
        case 'spent':
            if (!stand.paid) return t('set_out.seeded.reward.panel.spent_open');
            if (stand.paid.seal === 0) return t('set_out.seeded.reward.panel.spent_none');
            return t('set_out.seeded.reward.panel.spent', {
                seal: seededSealName(t, stand.paid.seal),
                poke: seededPoke(stand.paid.vaultPoke),
            });
    }
}

/** Both rows' words (`GateSpecials.seeded`). */
export function seededGateEntries(input: SeededGateInput): { daily: SeededGateEntry; weekly: SeededGateEntry } {
    const { t, clock } = input;
    const reward = rewardStatus(input);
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
            ...(reward ? { reward } : {}),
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
    const release = seededReleaseFor(input.released, mode, key);
    const run = seededRunNow(mode, key, release, input.generatorVersion ?? GENERATOR_VERSION);
    const end = new Date(clock.now.getTime() + seededTimeLeftMs(mode, clock.now));
    const status = seededStatus(input.record, mode, key);
    const notes: string[] = [];
    if (release?.restartedAt !== undefined) {
        notes.push(t(mode === 'daily' ? 'set_out.seeded.panel.restarted_daily' : 'set_out.seeded.panel.restarted_weekly'));
    }
    if (status.kind === 'in-progress') notes.push(t('set_out.seeded.panel.resume', { floor: status.attempt.floor }));
    if (status.kind === 'done') notes.push(t('set_out.seeded.panel.spent'));
    // A run this build cannot play: the press's own line, gen numbers and
    // all, beside the status that says it short. Never over an attempt in
    // play or spent, whose own floors already decided.
    const refusal =
        status.kind === 'open' && run ? seededGeneratorRefusal(run, input.generatorVersion ?? GENERATOR_VERSION) : null;
    if (refusal) notes.push(t(refusal.key, stringParams(refusal.params)));
    if (mode === 'weekly') {
        const reward = rewardNote(input);
        if (reward) notes.push(reward);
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
            // Said here as well as under Rules, which starts closed.
            ...(daily ? [t('dungeon_select.info.seeded_rule.boosts')] : []),
            ...(daily || seededRewardStandFor(input.reward, input.weekKey).kind === 'off'
                ? []
                : [t('set_out.seeded.reward.panel.table', seededSealTableParams())]),
            t('set_out.seeded.panel.share'),
            t(daily ? 'set_out.seeded.panel.recorded' : 'set_out.seeded.panel.recorded_weekly'),
        ].filter(Boolean),
        notes,
        board: { label: t('dungeon.seeded.board.open'), mode },
    };
}
