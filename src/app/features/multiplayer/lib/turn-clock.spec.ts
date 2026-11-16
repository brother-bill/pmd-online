import { BALANCE } from '../../../shared/config/balance.config';
import { TurnClockAnnouncer, TurnClockLayer, turnClockLabel, visibleTurnClocks } from './turn-clock';

describe('visibleTurnClocks (owner report 2026-09-30)', () => {
    const T = BALANCE.coopTurnTimeoutMs;
    const G = BALANCE.coopTurnClockGraceMs;

    it('is the 25s co-op turn (owner 2026-10-05), shown after a 5s grace', () => {
        expect(T).toBe(25_000);
        expect(G).toBe(5_000);
        expect(BALANCE.coopTurnClockWarnMs).toBeLessThan(T - G);
    });

    it('shows nothing during the grace, so an ordinary turn never flashes a clock', () => {
        const started = 1_000_000;
        const clocks = new Map([['p', started + T]]);
        expect(visibleTurnClocks(clocks, started)).toEqual([]);
        expect(visibleTurnClocks(clocks, started + G - 1)).toEqual([]);
        expect(visibleTurnClocks(clocks, started + G)).toEqual([
            { peerId: 'p', seconds: (T - G) / 1000 },
        ]);
    });

    it('counts whole seconds down to zero, never below', () => {
        const deadline = 2_000_000;
        const clocks = new Map([['p', deadline]]);
        expect(visibleTurnClocks(clocks, deadline - 7_400)[0].seconds).toBe(8);
        expect(visibleTurnClocks(clocks, deadline - 1)[0].seconds).toBe(1);
        expect(visibleTurnClocks(clocks, deadline)[0].seconds).toBe(0);
        expect(visibleTurnClocks(clocks, deadline + 3_000)[0].seconds).toBe(0);
    });

    it('lists the soonest clock first', () => {
        const now = 3_000_000;
        const clocks = new Map([
            ['late', now + 9_000],
            ['soon', now + 2_000],
        ]);
        expect(visibleTurnClocks(clocks, now).map(v => v.peerId)).toEqual(['soon', 'late']);
    });

    it('is a glyph and a number: the meaning is never in a colour (WCAG 1.4.1)', () => {
        expect(turnClockLabel(8)).toBe('⏳ 8');
    });
});

describe('TurnClockAnnouncer (owner report 2026-10-05)', () => {
    const warn = Math.ceil(BALANCE.coopTurnClockWarnMs / 1000);

    /** Feed a whole countdown in and keep only the cues that CHANGED. */
    function spoken(announcer: TurnClockAnnouncer, id: string, from: number): string[] {
        const said: string[] = [];
        let last = '';
        for (let s = from; s >= 0; s--) {
            const cue = announcer.update(id, s);
            const text = cue ? `${cue.final ? 'final' : 'start'} ${cue.seconds}` : '';
            if (text !== last) said.push(text);
            last = text;
        }
        return said;
    }

    it('speaks a countdown twice: when it appears, and at the final warning', () => {
        expect(spoken(new TurnClockAnnouncer(), 'yours@1', 20)).toEqual([
            'start 20',
            `final ${warn}`,
        ]);
    });

    it('a new clock starts over; no clock clears the region', () => {
        const announcer = new TurnClockAnnouncer();
        spoken(announcer, 'yours@1', 20);
        expect(announcer.update('yours@2', 20)).toEqual({ seconds: 20, final: false });
        expect(announcer.update(null, 0)).toBeNull();
        expect(announcer.update('yours@2', 12)).toEqual({ seconds: 12, final: false });
    });

    it('a clock first seen inside the warning goes straight to it, once', () => {
        expect(spoken(new TurnClockAnnouncer(), 'wait:Bo@9', warn - 1)).toEqual([
            `final ${warn - 1}`,
        ]);
    });
});

describe('TurnClockLayer', () => {
    function rig() {
        const made: { text: string; at: { x: number; y: number }[]; destroyed: boolean }[] = [];
        const layer = new TurnClockLayer(text => {
            const bubble = { text, at: [] as { x: number; y: number }[], destroyed: false };
            made.push(bubble);
            return {
                setPosition: (x: number, y: number) => void bubble.at.push({ x, y }),
                destroy: () => void (bubble.destroyed = true),
            };
        });
        return { layer, made };
    }
    const head = (key: string) => (key === 'gone' ? null : { x: 10, y: 20 });

    it('puts one clock over each waited-on speaker, at its head', () => {
        const { layer, made } = rig();
        layer.sync([{ key: 'self', seconds: 9 }, { key: 'peer', seconds: 4 }], head);
        expect(layer.describe()).toEqual([
            { key: 'self', label: '⏳ 9' },
            { key: 'peer', label: '⏳ 4' },
        ]);
        expect(made.every(b => b.at.at(-1)?.x === 10 && b.at.at(-1)?.y === 20)).toBe(true);
    });

    it('rebuilds a clock only when its number changes', () => {
        const { layer, made } = rig();
        layer.sync([{ key: 'peer', seconds: 9 }], head);
        layer.sync([{ key: 'peer', seconds: 9 }], head);
        expect(made).toHaveLength(1);
        layer.sync([{ key: 'peer', seconds: 8 }], head);
        expect(made).toHaveLength(2);
        expect(made[0].destroyed).toBe(true);
        expect(layer.describe()).toEqual([{ key: 'peer', label: '⏳ 8' }]);
    });

    it('drops the clock the moment its player acts, and skips a speaker not drawn here', () => {
        const { layer, made } = rig();
        layer.sync([{ key: 'peer', seconds: 5 }, { key: 'gone', seconds: 5 }], head);
        expect(layer.describe().map(c => c.key)).toEqual(['peer']);
        layer.sync([], head);
        expect(layer.describe()).toEqual([]);
        expect(made.every(b => b.destroyed)).toBe(true);
    });

    it('destroyAll leaves nothing behind (floor teardown)', () => {
        const { layer, made } = rig();
        layer.sync([{ key: 'self', seconds: 3 }], head);
        layer.destroyAll();
        expect(layer.describe()).toEqual([]);
        expect(made[0].destroyed).toBe(true);
    });
});
