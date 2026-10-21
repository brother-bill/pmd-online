import { afterEach, describe, expect, it } from 'vitest';
import { lineState, type LineOwner, type LineRead } from '../../e2e/helpers/story-line-state';

/** The story box as `StoryTextDialogComponent` renders a line: sizer and Continue. */
function renderBox(text: string, ready: boolean): HTMLElement {
    const box = document.createElement('app-story-text-dialog');
    const line = document.createElement('span');
    line.className = 'story-line-sizer';
    line.setAttribute('data-text', text);
    const button = document.createElement('button');
    button.className = ready ? 'advance-hint ready' : 'advance-hint';
    box.append(line, button);
    document.body.append(box);
    return box;
}

/** What `advanceReadyLine` captures with `evaluateHandle`. */
function capture(): LineOwner {
    const box = document.querySelector('app-story-text-dialog');
    const line = box?.querySelector('.story-line-sizer') ?? null;
    return { box, line, before: line?.getAttribute('data-text') ?? null,
        button: box?.querySelector('button.advance-hint') ?? null };
}

const read = (owner: LineOwner) => lineState({ owner, want: 'read' }) as LineRead;
const typed = (owner: LineOwner) => lineState({ owner, want: 'typed' });
const answered = (owner: LineOwner) => lineState({ owner, want: 'answered' });

describe('lineState (the page side of advanceReadyLine)', () => {
    afterEach(() => document.body.replaceChildren());

    it('reads a typing line as owned and not ready, and waits on it for both presses', () => {
        renderBox('Thank you!', false);
        const owner = capture();
        expect(read(owner)).toEqual({ progressed: false, ready: false, before: 'Thank you!' });
        expect(typed(owner)).toBe(false);
        expect(answered(owner)).toBe(true);
    });

    it('is typed once Continue turns ready, and answered only once it stops being ready', () => {
        renderBox('Thank you!', false);
        const owner = capture();
        owner.button!.classList.add('ready');
        expect(typed(owner)).toBe(true);
        expect(answered(owner)).toBe(false);
        // The same text typing again (consecutive identical lines reuse every node).
        owner.button!.classList.remove('ready');
        expect(answered(owner)).toBe(true);
    });

    it('counts a new line, a choice, a replaced Continue and a retired box as progression', () => {
        const cases: ((box: HTMLElement) => void)[] = [
            box => box.querySelector('.story-line-sizer')!.setAttribute('data-text', 'Goodbye!'),
            box => box.append(Object.assign(document.createElement('button'), { className: 'choice-option' })),
            box => box.querySelector('button.advance-hint')!.replaceWith(
                Object.assign(document.createElement('button'), { className: 'advance-hint ready' })),
            box => box.remove(),
        ];
        for (const change of cases) {
            const box = renderBox('Thank you!', true);
            const owner = capture();
            expect(read(owner).progressed).toBe(false);
            change(box);
            expect(read(owner)).toMatchObject({ progressed: true, ready: false });
            expect(typed(owner)).toBe(true);
            expect(answered(owner)).toBe(true);
            document.body.replaceChildren();
        }
    });
});
