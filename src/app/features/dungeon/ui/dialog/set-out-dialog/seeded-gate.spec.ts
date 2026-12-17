import { enInstant, enText } from '../../../../../../testing/en-pack';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID } from '../../../lib/seeded-run';
import { specialRows } from '../dungeon-select-dialog/gate-rows';
import { seededEntryInfo } from '../dungeon-select-dialog/gate-info';
import { gateDetail, gateDetailIcon } from './detail/gate-detail';
import { seededEventPanel, seededGateEntries, seededPresetInfo } from './seeded-gate';

/**
 * The seeded runs on Set Out Exploring (doc 87 §4.4, SR-3): their two rows,
 * their info and detail, and their event panel, worded from the record.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
// Thursday 2026-11-05 10:30 EST.
const clock = { now: new Date('2026-11-05T15:30:00Z'), lang: 'en', timeZone: 'America/New_York' };
const input = { t, record: {}, dayKey: '2026-11-05', weekKey: '2026-W45', clock };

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
        expect(daily.recommended).toBeNull();
        const preset = seededPresetInfo(t, '2026-W45');
        const weekly = seededEntryInfo({ t, seeded: preset }, 'weekly');
        expect(weekly.result.id).toBe(SEEDED_WEEKLY_ID);
        expect(weekly.facts[0].value).toBe(enInstant('dungeon_select.info.value.seeded_floors', { floors: 99 }));
        expect(weekly.facts[1].value).toBe(enInstant('dungeon_select.info.value.seeded_preset_level', { level: preset.presetTeam[0].level }));
        expect(weekly.rules[0]).toContain(preset.presetTeam.map(member => member.species).join(', '));
        expect(weekly.rules).toContain(enText('dungeon_select.info.seeded_rule.unlimited'));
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
        expect(fresh.wiki).toBeUndefined();
        const inPlay = seededEventPanel(
            { ...input, record: { daily: { attempt: { key: '2026-11-05', salt: 1, startedAt: '', floor: 12, turns: 0, elapsedMs: 0, team: [] } } } },
            'daily',
        );
        expect(inPlay.notes).toEqual([enInstant('set_out.seeded.panel.resume', { floor: 12 })]);
        const weekly = seededEventPanel(input, 'weekly');
        expect(weekly.timers[0].iso).toBe('2026-11-09T07:00:00.000Z');
        expect(weekly.paragraphs).toContain(enInstant('set_out.seeded.panel.what_weekly', { floors: 99 }));
        expect(weekly.paragraphs.join(' ')).toContain('99 floors ');
        expect(weekly.notes[0]).toContain(seededPresetInfo(t, '2026-W45').presetName);
    });
});
