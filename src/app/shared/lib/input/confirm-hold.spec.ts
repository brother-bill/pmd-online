import { beforeEach, describe, expect, it } from 'vitest';
import { ConfirmHold, HOLD_READS_ON_ATTR, HOLD_SUBJECT_ATTR } from './confirm-hold';

describe('ConfirmHold — a held confirm presses what it was pressed on', () => {
    let hold: ConfirmHold;
    let first: HTMLElement;
    let second: HTMLElement;

    beforeEach(() => {
        hold = new ConfirmHold();
        first = document.createElement('button');
        second = document.createElement('button');
    });

    it('goes on with the same control and never with another', () => {
        hold.press('Enter', first);
        expect(hold.continues('Enter', first)).toBe(true);
        expect(hold.continues('Enter', first)).toBe(true);
        expect(hold.continues('Enter', second)).toBe(false);
    });

    it('is spent once focus has left, even when it comes back, until the next press', () => {
        hold.press('Enter', first);
        hold.continues('Enter', second);
        expect(hold.continues('Enter', first)).toBe(false);
        hold.press('Enter', first);
        expect(hold.continues('Enter', first)).toBe(true);
    });

    it('stops on the same button once it acts on another row', () => {
        const pane = document.createElement('div');
        pane.append(first);
        pane.setAttribute(HOLD_SUBJECT_ATTR, 'apple');
        hold.press('Enter', first);
        expect(hold.continues('Enter', first)).toBe(true);
        pane.setAttribute(HOLD_SUBJECT_ATTR, 'oran_berry');
        expect(hold.continues('Enter', first)).toBe(false);
    });

    it('reads on from one read-on button to the next, but not to anything else', () => {
        first.setAttribute(HOLD_READS_ON_ATTR, 'story');
        second.setAttribute(HOLD_READS_ON_ATTR, 'story');
        hold.press('Enter', first);
        expect(hold.continues('Enter', second)).toBe(true);
        expect(hold.continues('Enter', document.createElement('button'))).toBe(false);
    });

    it('presses nothing when it was pressed on nothing, or never seen going down', () => {
        expect(hold.continues('Enter', first)).toBe(false);
        hold.press('Enter', null);
        expect(hold.continues('Enter', first)).toBe(false);
    });

    it('keeps the key and the pad apart', () => {
        hold.press('Enter', first);
        hold.press('pad', second);
        expect(hold.continues('Enter', first)).toBe(true);
        expect(hold.continues('pad', second)).toBe(true);
        hold.release('Enter');
        expect(hold.continues('Enter', first)).toBe(false);
        expect(hold.continues('pad', second)).toBe(true);
    });

    it('knows a release over another control, and says nothing of a press it never saw', () => {
        expect(hold.endsElsewhere(' ', first)).toBe(false);
        hold.press(' ', first);
        expect(hold.endsElsewhere(' ', first)).toBe(false);
        expect(hold.endsElsewhere(' ', second)).toBe(true);
    });
});
