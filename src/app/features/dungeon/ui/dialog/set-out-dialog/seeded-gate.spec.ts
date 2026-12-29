import { enInstant, enText } from '../../../../../../testing/en-pack';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { SeededTodayResponse } from '@singularity/pmd-contracts';
import { seededRunForKey } from '../../../lib/seeded-entry';
import { SEEDED_DAILY_ID, SEEDED_REFUSAL_KEYS, SEEDED_WEEKLY_ID } from '../../../lib/seeded-run';
import { specialRows } from '../dungeon-select-dialog/gate-rows';
import { seededEntryInfo } from '../dungeon-select-dialog/gate-info';
import { gateDetail, gateDetailIcon } from './detail/gate-detail';
import { seededEventPanel, seededGateEntries, seededPresetInfo, weeklyAttemptAsk } from './seeded-gate';
import type { SeededRewardStand } from '../../../services/seeded-attempts.service';
import { seededOmenLines } from '../../../lib/seeded-omen';

/**
 * The seeded runs on Set Out Exploring (doc 87 §4.4, SR-3): their two rows,
 * their info and detail, and their event panel, worded from the record.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
// Thursday 2026-11-05 10:30 EST.
const clock = { now: new Date('2026-11-05T15:30:00Z'), lang: 'en', timeZone: 'America/New_York' };
const generatorVersion = seededRunForKey('daily', '2026-11-05')!.generatorVersion;
const input = { t, record: {}, dayKey: '2026-11-05', weekKey: '2026-W45', clock, generatorVersion };

/** Both runs as api-time releases them on `version`. */
function released(version: number, restartedAt?: string): SeededTodayResponse {
    const of = (mode: 'daily' | 'weekly', key: string) => ({
        mode, key, generatorVersion: version, seed: 77, releasedAt: '2026-11-05T07:00:00.000Z', ...(restartedAt ? { restartedAt } : {}),
    });
    return { daily: of('daily', '2026-11-05'), weekly: of('weekly', '2026-W45'), nextDayAt: '2026-11-06T07:00:00.000Z' };
}

describe('seeded-gate (doc 87 §4.4, SR-3)', () => {
    it('lists the Daily Descent and the Weekly Trial after the Pit and the raid, each saying where it stands', () => {
        const rows = specialRows({ t }, { pit: true, raid: { name: 'Kyogre Raid', claimed: false }, seeded: seededGateEntries(input) });
        expect(rows.map(row => row.kind)).toEqual(['pit', 'raid', 'daily', 'weekly']);
        expect(rows.slice(2).map(row => row.id)).toEqual([SEEDED_DAILY_ID, SEEDED_WEEKLY_ID]);
        const [daily, weekly] = rows.slice(2);
        expect(daily.kind).toBe('daily');
        expect(daily.label).toBe(enText('dungeon.seeded.name.daily'));
        expect(daily.blurb).toBe(
            enInstant('set_out.seeded.daily_blurb', {
                status: enText('set_out.seeded.status.open'),
                left: enInstant('set_out.seeded.time_left_hours', { hours: 15, minutes: 30 }),
            }),
        );
        // The weekly names the week's preset.
        expect(weekly.blurb).toContain(seededPresetInfo(t, '2026-W45').presetName);
        expect(weekly.blurb).toContain(enText('set_out.seeded.status.weekly_none'));
        // Shut with the Pit and the raid.
        expect(specialRows({ t }, { pit: false, raid: null, seeded: null })).toEqual([]);
    });

    it('states the floors and the level everyone enters at, and the rules of each run', () => {
        const daily = seededEntryInfo({ t }, 'daily');
        expect(daily.result.id).toBe(SEEDED_DAILY_ID);
        expect(daily.facts.map(fact => fact.value)).toEqual([
            enInstant('dungeon_select.info.value.seeded_floors', { floors: 50 }),
            enInstant('dungeon_select.info.value.pit_level', { level: BALANCE.seededRunEntryLevel }),
        ]);
        expect(daily.rules).toContain(enText('dungeon_select.info.seeded_rule.one_attempt'));
        expect(daily.rules).toContain(enText('dungeon_select.info.seeded_rule.boosts'));
        expect(daily.recommended).toBeNull();
        const preset = seededPresetInfo(t, '2026-W45');
        const weekly = seededEntryInfo({ t, seeded: preset }, 'weekly');
        expect(weekly.result.id).toBe(SEEDED_WEEKLY_ID);
        expect(weekly.facts[0].value).toBe(enInstant('dungeon_select.info.value.seeded_floors', { floors: 99 }));
        expect(weekly.facts[1].value).toBe(enInstant('dungeon_select.info.value.seeded_preset_level', { level: preset.presetTeam[0].level }));
        expect(weekly.rules[0]).toContain(preset.presetTeam.map(member => member.species).join(', '));
        expect(weekly.rules).toContain(enText('dungeon_select.info.seeded_rule.unlimited'));
        // The preset team has no boosts to leave home.
        expect(weekly.rules).not.toContain(enText('dungeon_select.info.seeded_rule.boosts'));
    });

    it('details a seeded row with its own kicker and icon, and no wildlife', () => {
        const [row] = specialRows({ t }, { pit: false, raid: null, seeded: seededGateEntries(input) });
        const detail = gateDetail({ t, row, info: seededEntryInfo({ t }, 'daily'), storyHere: false, raidClaimed: false });
        expect(detail.kind).toBe('seeded');
        expect(detail.kickers).toEqual([{ key: 'seeded', text: enText('set_out.detail.kicker.seeded') }]);
        expect(detail.wildFacts).toEqual([]);
        expect(detail.glance).toContain(enText('set_out.detail.flag.recruit_none'));
        expect(gateDetailIcon(detail)).toBe('daily');
    });

    it('explains the run: where it stands, the countdown, today\'s seed, and what to do with it', () => {
        const fresh = seededEventPanel(input, 'daily');
        expect(fresh.key).toBe('seeded-daily');
        expect(fresh.status).toBe(enText('set_out.seeded.status.open'));
        expect(fresh.timers[0]).toMatchObject({ key: 'seeded-ends', iso: '2026-11-06T07:00:00.000Z' });
        expect(fresh.paragraphs[0]).toContain('2026-11-05');
        // The daily is 50 floors, the weekly 99 (#6962): each panel says its own.
        expect(fresh.paragraphs[1]).toBe(enInstant('set_out.seeded.panel.what_daily', { floors: 50 }));
        expect(fresh.paragraphs[1]).toMatch(/^50 floors /);
        expect(fresh.paragraphs[2]).toBe(enText('dungeon_select.info.seeded_rule.boosts'));
        expect(fresh.wiki).toBeUndefined();
        const inPlay = seededEventPanel(
            { ...input, record: { daily: { attempt: { key: '2026-11-05', salt: 1, startedAt: '', floor: 12, turns: 0, elapsedMs: 0, team: [] } } } },
            'daily',
        );
        expect(inPlay.notes).toEqual([enInstant('set_out.seeded.panel.resume', { floor: 12 })]);
        const weekly = seededEventPanel(input, 'weekly');
        expect(weekly.timers[0].iso).toBe('2026-11-09T07:00:00.000Z');
        expect(weekly.paragraphs).toContain(enInstant('set_out.seeded.panel.what_weekly', { floors: 99 }));
        expect(weekly.paragraphs).not.toContain(enText('dungeon_select.info.seeded_rule.boosts'));
        expect(weekly.paragraphs.join(' ')).toContain('99 floors ');
        expect(weekly.notes[0]).toContain(seededPresetInfo(t, '2026-W45').presetName);
    });

    it('names the week\'s omen beside the preset, with its upside and downside (doc 95 §1.4, RM-2)', () => {
        // 2027-W02, the first omen week: Trawl.
        const omenInput = { ...input, dayKey: '2027-01-12', weekKey: '2027-W02', clock: { ...clock, now: new Date('2027-01-12T15:30:00Z') } };
        const lines = seededOmenLines(t, 'trawl');
        const [, weekly] = specialRows({ t }, { pit: false, raid: null, seeded: seededGateEntries(omenInput) });
        expect(weekly.blurb).toContain(seededPresetInfo(t, '2027-W02').presetName);
        expect(weekly.blurb).toContain('Omen: Trawl');
        const info = seededEntryInfo({ t, seeded: seededPresetInfo(t, '2027-W02') }, 'weekly');
        expect(info.rules.slice(1, 4)).toEqual([lines.week, lines.upside, lines.downside]);
        const panel = seededEventPanel(omenInput, 'weekly');
        const preset = panel.notes.findIndex(note => note.includes(seededPresetInfo(t, '2027-W02').presetName));
        expect(panel.notes.slice(preset + 1, preset + 4)).toEqual([lines.week, lines.upside, lines.downside]);
        // A week with no omen says nothing of one, and the daily never does.
        expect(seededGateEntries(input).weekly.omen).toBeUndefined();
        expect(seededPresetInfo(t, '2026-W45').omen).toBeNull();
        expect(seededEventPanel(input, 'weekly').notes.join(' ')).not.toContain('omen');
        expect(seededEventPanel(omenInput, 'daily').notes.join(' ')).not.toContain('omen');
    });

    it('says why a build on another generator cannot play the run, on the row and in the panel (#7345)', () => {
        const newer = { ...input, released: released(generatorVersion), generatorVersion: generatorVersion + 1 };
        const rows = seededGateEntries(newer);
        expect([rows.daily.status, rows.weekly.status]).toEqual([enText('set_out.seeded.status.newer'), enText('set_out.seeded.status.newer')]);
        const panel = seededEventPanel(newer, 'daily');
        expect(panel.status).toBe(rows.daily.status);
        // That line is the press's own answer too, so the panel says it once, and never "reload".
        expect(SEEDED_REFUSAL_KEYS.generatorNewer).toBe('set_out.seeded.status.newer');
        expect(panel.notes).toEqual([]);
        expect(panel.status).not.toMatch(/reload/i);
        // An older build: reload for the update.
        const older = seededEventPanel({ ...newer, generatorVersion: generatorVersion - 1 }, 'weekly');
        expect(older.status).toBe(enText('set_out.seeded.status.older'));
        expect(older.notes).toContain(
            enInstant(SEEDED_REFUSAL_KEYS.weeklyGenerator, { build: generatorVersion - 1, run: generatorVersion }),
        );
        // The same build: open, and no such note.
        expect(seededEventPanel(input, 'daily').notes).toEqual([]);
    });

    it('marks a run whose floors changed for the row\'s icon, says no more of it, and names its new seed (doc 87 §12)', () => {
        const again = { ...input, released: released(generatorVersion, '2026-11-05T14:00:00.000Z') };
        const rowsOf = (from: typeof again | typeof input) => specialRows({ t }, { pit: true, raid: null, seeded: seededGateEntries(from) });
        expect(rowsOf(again).map(row => row.newFloors)).toEqual([undefined, true, true]);
        expect(rowsOf(input).map(row => row.newFloors)).toEqual([undefined, undefined, undefined]);
        expect(rowsOf(again).map(row => row.blurb)).toEqual(rowsOf(input).map(row => row.blurb));
        for (const mode of ['daily', 'weekly'] as const) expect(seededEventPanel(again, mode).notes).toEqual(seededEventPanel(input, mode).notes);
        expect(seededEventPanel(again, 'weekly').paragraphs[0]).toContain('number 77');
    });

    it('a week and a day restarted twice keep their key, their end and their countdown (owner 2026-12-29)', () => {
        const twice = [
            input,
            { ...input, released: released(generatorVersion, '2026-11-05T14:00:00.000Z') },
            { ...input, released: released(generatorVersion + 1, '2026-11-05T15:00:00.000Z'), generatorVersion: generatorVersion + 1 },
        ];
        const seen = twice.map(from => ({
            left: [seededGateEntries(from).daily.timeLeft, seededGateEntries(from).weekly.timeLeft],
            timers: [seededEventPanel(from, 'daily').timers, seededEventPanel(from, 'weekly').timers],
        }));
        expect(seen[1]).toEqual(seen[0]);
        expect(seen[2]).toEqual(seen[0]);
        // Friday and Monday, 2 AM Eastern.
        expect(seen[2].timers.map(([ends]) => ends.iso)).toEqual(['2026-11-06T07:00:00.000Z', '2026-11-09T07:00:00.000Z']);
        for (const from of twice.slice(1)) expect(seededEventPanel(from, 'weekly').paragraphs[0]).toContain('2026-W45, number 77');
    });
});

describe('the week\'s one rewarded attempt at the gate (doc 87 §10.3)', () => {
    const weekKey = input.weekKey;
    const PAID: SeededRewardStand = { kind: 'spent', weekKey, paid: { seal: 2, vaultPoke: 800 } };
    const attempt = { key: weekKey, salt: null, startedAt: '', floor: 12, turns: 0, elapsedMs: 0, team: [] };
    const playing = (rewarded: boolean) => ({
        weekly: { attempt: { ...attempt, recording: { attemptKey: 'k' }, ...(rewarded ? { rewarded: true as const } : {}) } },
    });
    const rowOf = (reward?: SeededRewardStand, record = {}) => {
        const seeded = seededGateEntries({ ...input, record, reward });
        const [, weekly] = specialRows({ t }, { pit: false, raid: null, seeded });
        return { reward: seeded.weekly.reward, blurb: weekly.blurb };
    };
    const notesOf = (reward?: SeededRewardStand, record = {}) => seededEventPanel({ ...input, record, reward }, 'weekly').notes;

    it('the row says where it stands, before anything the line could cut off', () => {
        expect(rowOf({ kind: 'unspent', weekKey }).blurb).toMatch(/^Rewarded attempt ready · /);
        expect(rowOf(PAID).reward).toBe('Practice only: Seal II');
        expect(rowOf({ kind: 'spent', weekKey, paid: { seal: 0, vaultPoke: 0 } }).reward).toBe('Practice only: No seal');
        expect(rowOf({ kind: 'spent', weekKey, paid: null }).reward).toBe('Practice only');
        expect(rowOf({ kind: 'guest' }).reward).toBe('Sign in to earn this week\'s seals');
        expect(rowOf(PAID, playing(true)).reward).toBe('Rewarded attempt in play');
        // Nothing known, nothing said: the row reads as it did.
        for (const stand of [undefined, { kind: 'off' }, { kind: 'asking' }, { kind: 'unanswered' }] as const) {
            expect(rowOf(stand).reward).toBeUndefined();
            expect(rowOf(stand).blurb).toBe(rowOf().blurb);
        }
        expect(seededGateEntries({ ...input, reward: PAID }).daily.reward).toBeUndefined();
    });

    it('the panel says it in full, and what the seals pay, from the contract\'s table', () => {
        expect(notesOf({ kind: 'unspent', weekKey })).toContain(enText('set_out.seeded.reward.panel.unspent'));
        expect(notesOf({ kind: 'guest' })).toContain(enText('set_out.seeded.reward.panel.guest'));
        expect(notesOf(PAID)).toContain(enInstant('set_out.seeded.reward.panel.spent', { seal: 'Seal II', poke: '800' }));
        expect(notesOf(PAID, playing(true))).toContain(enText('set_out.seeded.reward.panel.in_play'));
        expect(notesOf({ kind: 'unspent', weekKey }, playing(false))).toContain(enText('set_out.seeded.reward.panel.unspent'));
        const paragraphs = (reward?: SeededRewardStand) => seededEventPanel({ ...input, reward }, 'weekly').paragraphs.join(' ');
        expect(paragraphs({ kind: 'unspent', weekKey })).toContain('I at B10F, II at B25F, III at B50F, IV at B75F');
        expect(paragraphs({ kind: 'off' })).not.toContain('B10F');
        expect(seededEventPanel({ ...input, reward: PAID }, 'daily').notes).toEqual([]);
    });

    it('never says ready of a week this build cannot play: Enter asks nothing there, and the row says why instead', () => {
        const unplayable = { ...input, reward: { kind: 'unspent', weekKey } as const, released: released(generatorVersion), generatorVersion: generatorVersion + 1 };
        expect(seededGateEntries(unplayable).weekly.reward).toBeUndefined();
        const { notes } = seededEventPanel(unplayable, 'weekly');
        expect(notes).not.toContain(enText('set_out.seeded.reward.panel.unspent'));
        expect(seededEventPanel({ ...unplayable, reward: { kind: 'unanswered' } }, 'weekly').notes).not.toContain(enText('set_out.seeded.reward.panel.unanswered'));
        // What an earlier attempt paid is still true.
        expect(seededGateEntries({ ...unplayable, reward: PAID }).weekly.reward).toBe('Practice only: Seal II');
    });

    it('Enter asks while it is unspent, and never when there is nothing to choose', () => {
        const ask = (reward?: SeededRewardStand, record = {}) => weeklyAttemptAsk({ ...input, record, reward });
        expect(ask({ kind: 'unspent', weekKey })).toBe('choose');
        expect(ask({ kind: 'asking' })).toBe('read');
        expect(ask({ kind: 'unanswered' })).toBe('unreachable');
        for (const stand of [PAID, { kind: 'guest' }, { kind: 'off' }, undefined] as const) expect(ask(stand)).toBe('none');
        // An attempt in play comes back as what it is; a build on other floors is told so by the launch.
        expect(ask({ kind: 'unspent', weekKey }, playing(false))).toBe('none');
        expect(weeklyAttemptAsk({ ...input, reward: { kind: 'unspent', weekKey }, released: released(generatorVersion), generatorVersion: generatorVersion + 1 })).toBe('none');
        // Last week's answer, the gate still open as the week turned over, is read again.
        expect(ask({ kind: 'unspent', weekKey: '2026-W44' })).toBe('read');
        expect(rowOf({ kind: 'unspent', weekKey: '2026-W44' }).reward).toBeUndefined();
    });

    it('a week that paid and started again offers one attempt for the board, and says it pays nothing (doc 87 §12)', () => {
        const AGAIN: SeededRewardStand = { kind: 'again', weekKey, paid: { seal: 2, vaultPoke: 800 } };
        const line = 'This week\'s reward is already paid. You can play once more for the ranking.';
        expect(rowOf(AGAIN).reward).toBe(line);
        expect(notesOf(AGAIN)).toContain(line);
        const ask = (record = {}) => weeklyAttemptAsk({ ...input, record, reward: AGAIN });
        expect(ask()).toBe('rank');
        const ranked = { weekly: { attempt: { ...attempt, recording: { attemptKey: 'k' }, rewarded: true as const, paidBefore: true as const } } };
        expect(ask(ranked)).toBe('none');
        // In play it is just the week's attempt: nothing of a reward.
        expect(rowOf(AGAIN, ranked).reward).toBeUndefined();
        expect(notesOf(AGAIN, ranked).join(' ')).not.toMatch(/reward/i);
        expect(weeklyAttemptAsk({ ...input, weekKey: '2026-W46', reward: AGAIN })).toBe('read');
    });
});
