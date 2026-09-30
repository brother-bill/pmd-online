import { BALANCE } from '../../config/balance.config';
import { TurnClockLayer, turnClockLabel, visibleTurnClocks } from './turn-clock';

describe('visibleTurnClocks (owner report 2026-09-30)', () => {
    const T = BALANCE.coopTurnTimeoutMs;
    const G = BALANCE.coopTurnClockGraceMs;

    it('is the 15s co-op turn, shown after a 5s grace', () => {
        expect(T).toBe(15_000);
        expect(G).toBe(5_000);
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
