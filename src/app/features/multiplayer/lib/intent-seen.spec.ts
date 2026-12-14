import type { AheadBook, SeenBook } from './intent-seen';
import { cover, prune, record, seenOf } from './intent-seen';

/**
 * Doc 39 §2.4's watermark maths, built for the café's `ck*` channel
 * (doc 45 §3.4): contiguous application, safe resends, a bounded early
 * buffer, and a gap that heals when the missing seq finally arrives.
 */
describe('intent-seen', () => {
    const empty: { seen: SeenBook; ahead: AheadBook } = { seen: {}, ahead: {} };

    it('applies seqs in order and recognises every resend', () => {
        let book = empty;
        for (const seq of [1, 2, 3]) {
            const result = record(book.seen, book.ahead, 'aaa', seq);
            expect(result).toMatchObject({ verdict: 'next', ready: [seq] });
            book = result;
        }
        expect(seenOf(book.seen, 'aaa')).toBe(3);
        for (const seq of [1, 2, 3]) {
            expect(record(book.seen, book.ahead, 'aaa', seq)).toMatchObject({ verdict: 'duplicate', ready: [] });
        }
        expect(record(book.seen, book.ahead, 'aaa', 4)).toMatchObject({ verdict: 'next', ready: [4] });
    });

    it('buffers what arrives early and releases it in order once the gap fills', () => {
        let book = record(empty.seen, empty.ahead, 0, 1);
        const four = record(book.seen, book.ahead, 0, 4);
        expect(four).toMatchObject({ verdict: 'ahead', ready: [] });
        const three = record(four.seen, four.ahead, 0, 3);
        expect(three.verdict).toBe('ahead');
        expect(record(three.seen, three.ahead, 0, 4).verdict).toBe('duplicate');
        const two = record(three.seen, three.ahead, 0, 2);
        expect(two).toMatchObject({ verdict: 'next', ready: [2, 3, 4] });
        expect(seenOf(two.seen, 0)).toBe(4);
        expect(two.ahead).toEqual({});
        book = two;
        expect(record(book.seen, book.ahead, 0, 5).ready).toEqual([5]);
    });

    it('keeps senders apart, and chef indices and peer ids as keys alike', () => {
        const a = record(empty.seen, empty.ahead, 0, 1);
        const b = record(a.seen, a.ahead, 'peer-b', 1);
        expect(b.seen).toEqual({ 0: 1, 'peer-b': 1 });
        expect(record(b.seen, b.ahead, 1, 1).verdict).toBe('next');
    });

    it('bounds the early buffer, dropping the highest (a resend covers it)', () => {
        let book = record(empty.seen, empty.ahead, 'x', 1);
        for (let seq = 3; seq < 3 + 4; seq++) book = record(book.seen, book.ahead, 'x', seq, 4);
        expect(book.ahead['x']).toEqual([3, 4, 5, 6]);
        expect(record(book.seen, book.ahead, 'x', 9, 4)).toMatchObject({ verdict: 'overflow', ahead: book.ahead });
        const lower = record(book.seen, book.ahead, 'x', 100, 4);
        expect(lower.verdict).toBe('overflow');
        // An early seq below the buffer's top displaces the top.
        const between = record(
            { x: 1 },
            { x: [3, 4, 5, 9] },
            'x',
            6,
            4,
        );
        expect(between).toMatchObject({ verdict: 'ahead', ahead: { x: [3, 4, 5, 6] } });
    });

    it('refuses nonsense seqs as duplicates', () => {
        for (const seq of [0, -1, 1.5, NaN]) {
            expect(record(empty.seen, empty.ahead, 'x', seq).verdict).toBe('duplicate');
        }
    });

    it('does not mutate the books it is handed', () => {
        const seen = { x: 1 };
        const ahead = { x: [3] };
        record(seen, ahead, 'x', 2);
        record(seen, ahead, 'x', 5);
        expect(seen).toEqual({ x: 1 });
        expect(ahead).toEqual({ x: [3] });
    });

    it('covers the seqs a collapsed move stood for, dropping their buffered copies (doc 39 §2.5.1)', () => {
        // Seq 5 arrived and stood for 6 and 7 too; 6 and 9 were buffered early.
        const covered = cover({ x: 5 }, { x: [6, 9] }, 'x', 7);
        expect(covered).toEqual({ seen: { x: 7 }, ahead: { x: [9] }, ready: [] });
        // …and an early seq right past the covered run is released by it.
        expect(cover({ x: 5 }, { x: [6, 8, 9, 11] }, 'x', 7)).toEqual({
            seen: { x: 9 },
            ahead: { x: [11] },
            ready: [8, 9],
        });
    });

    it('changes nothing when the cover is at or below the watermark', () => {
        const seen = { x: 7 };
        const ahead = { x: [9] };
        expect(cover(seen, ahead, 'x', 7)).toEqual({ seen, ahead, ready: [] });
        expect(cover(seen, ahead, 'x', 3)).toEqual({ seen, ahead, ready: [] });
        expect(cover(seen, ahead, 'x', 8.5)).toEqual({ seen, ahead, ready: [] });
        expect(seen).toEqual({ x: 7 });
        expect(ahead).toEqual({ x: [9] });
    });

    it('prunes a departed sender', () => {
        const pruned = prune({ x: 4, y: 2 }, { x: [6] }, 'x');
        expect(pruned).toEqual({ seen: { y: 2 }, ahead: {} });
    });
});
