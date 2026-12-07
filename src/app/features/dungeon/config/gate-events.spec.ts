import { describe, expect, it } from 'vitest';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { enInstant } from '../../../../testing/en-pack';
import { GATE_EVENTS, JIRACHI_FESTIVAL_BLURB_KEY, activeGateEvents, isDayWithin, type GateEventDef } from './gate-events';

describe('GATE_EVENTS (G6)', () => {
    it('every event names a real dungeon', () => {
        for (const def of GATE_EVENTS) if (def.dungeonId) expect(getDungeonById(def.dungeonId), def.id).toBeDefined();
    });

    it("Jirachi's week is on from day 1 until the last day is played", () => {
        const at = (jirachiDay: number) => activeGateEvents({ gameDay: '2026-11-03', jirachiDay, jirachiWeekLength: 7 });
        expect(at(0)).toEqual([]);
        expect(at(1).map(e => e.def.id)).toEqual(['jirachi-week']);
        expect(at(3)[0].params).toEqual({ day: 3, total: 7 });
        expect(at(7)).toEqual([]);
    });

    it("Jirachi's week: while the Lantern Festival is due, the row note names the Landing", () => {
        const at = (jirachiFestivalDue: boolean) =>
            activeGateEvents({ gameDay: '2026-11-03', jirachiDay: 3, jirachiWeekLength: 7, jirachiFestivalDue })[0];
        expect(at(false).blurbKey).toBe('set_out.event.jirachi-week.blurb');
        const due = at(true);
        expect(due.blurbKey).toBe(JIRACHI_FESTIVAL_BLURB_KEY);
        expect(due.params).toEqual({ day: 3, total: 7 });
        expect(enInstant(due.blurbKey, due.params)).toBe('Day 3 of 7 · Lantern Festival ready at the Landing');
        // The default line, as the row writes it today.
        expect(enInstant(at(false).blurbKey, at(false).params)).toBe('Day 3 of 7');
    });

    it('a dated event is on inside its days, inclusive', () => {
        const dated: GateEventDef = {
            id: 'fest',
            kind: 'dated',
            dungeonId: null,
            titleKey: 'x',
            blurbKey: 'y',
            startsAt: '2026-11-01',
            endsAt: '2026-11-07',
        };
        const on = (gameDay: string) => activeGateEvents({ gameDay, jirachiDay: 0, jirachiWeekLength: 7 }, [dated]).length;
        expect(on('2026-10-31')).toBe(0);
        expect(on('2026-11-01')).toBe(1);
        expect(on('2026-11-07')).toBe(1);
        expect(on('2026-11-08')).toBe(0);
        expect(isDayWithin('2026-11-03', '2026-11-01', '2026-11-07')).toBe(true);
    });
});
