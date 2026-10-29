import { LogAnnouncer, composeAnnouncement } from './colosseum-log-announcer';

describe('the battle log\'s screen-reader voice', () => {
    afterEach(() => vi.useRealTimers());

    it('reads the latest lines of a batch, after a count of the rest', () => {
        const more = (n: number) => `+${n}.`;
        expect(composeAnnouncement(['a', 'b'], 3, more)).toBe('a b');
        expect(composeAnnouncement(['a', 'b', 'c', 'd', 'e'], 3, more)).toBe('+2. c d e');
        expect(composeAnnouncement(['a', 'b'], 0, more)).toBe('+1. b');
    });

    it('gathers a burst into one polite announcement, at most one per interval', () => {
        vi.useFakeTimers();
        const said: string[] = [];
        const announcer = new LogAnnouncer(m => said.push(m), texts => texts.join('|'), 1500, () => Date.now());
        announcer.push(['one', 'two']);
        announcer.push(['three']);
        expect(said).toEqual([]);
        vi.advanceTimersByTime(0);
        expect(said).toEqual(['one|two|three']);
        // A busy turn right after: held until the interval has passed.
        announcer.push(['four']);
        vi.advanceTimersByTime(1000);
        announcer.push(['five', 'six']);
        expect(said).toHaveLength(1);
        vi.advanceTimersByTime(500);
        expect(said).toEqual(['one|two|three', 'four|five|six']);
        // A quiet spell: the next line goes out on the next tick.
        vi.advanceTimersByTime(5000);
        announcer.push(['seven']);
        vi.advanceTimersByTime(0);
        expect(said.at(-1)).toBe('seven');
    });

    it('says nothing once disposed (the panel closed)', () => {
        vi.useFakeTimers();
        const said: string[] = [];
        const announcer = new LogAnnouncer(m => said.push(m), texts => texts.join('|'), 1500, () => Date.now());
        announcer.push(['one']);
        announcer.dispose();
        vi.advanceTimersByTime(5000);
        announcer.push([]);
        expect(said).toEqual([]);
    });
});
