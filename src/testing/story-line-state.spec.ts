import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { awaitStoryLine, lineState, type LineOwner, type LineRead } from '../../e2e/helpers/story-line-state';

/** The story box as `StoryTextDialogComponent` renders a line: sizer and Continue. */
function renderBox(text: string, ready: boolean): HTMLElement {
    const box = document.createElement('app-story-text-dialog');
    const line = document.createElement('span');
    line.className = 'story-line-sizer';
    line.setAttribute('data-text', text);
    line.setAttribute('data-line', '1');
    const button = document.createElement('button');
    button.className = ready ? 'advance-hint ready' : 'advance-hint';
    box.append(line, button);
    document.body.append(box);
    return box;
}

/** What `awaitStoryLine` captures onto the window. */
function capture(): LineOwner {
    const box = document.querySelector('app-story-text-dialog');
    const line = box?.querySelector('.story-line-sizer') ?? null;
    return { box, line, before: line?.getAttribute('data-text') ?? null,
        serial: line?.getAttribute('data-line') ?? null,
        button: box?.querySelector('button.advance-hint') ?? null };
}

const read = (owner: LineOwner) => lineState({ owner, want: 'read' }) as LineRead;
const typed = (owner: LineOwner, shows?: string) => lineState({ owner, want: 'typed', shows });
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

    it('focuses Continue for the acknowledging press once typed, and checks what the finished line shows', () => {
        const box = renderBox('Thank you! 500 Poké', false);
        box.append(Object.assign(document.createElement('span'), { textContent: 'Thank you!\n  500   Poké' }));
        const owner = capture();
        owner.button!.classList.add('ready');
        expect(typed(owner, '500 Poké')).toBe('ready');
        expect(document.activeElement).toBe(owner.button);
        expect(typed(owner, '30 rank points')).toBe('shows:Thank you! 500 Poké');
    });

    it('is typed once Continue turns ready, and answered only once it stops being ready', () => {
        renderBox('Thank you!', false);
        const owner = capture();
        owner.button!.classList.add('ready');
        expect(typed(owner)).toBe('ready');
        expect(answered(owner)).toBe(false);
        // The same text typing again (consecutive identical lines reuse every node).
        owner.button!.classList.remove('ready');
        expect(answered(owner)).toBe(true);
    });

    it('answers an identical next line that typed out before a frame saw it typing', () => {
        // The guardian outro's boxes of dots: same text, same nodes, and on a
        // busy main thread the wall-clock typewriter finishes the next one
        // before the next frame, so Continue never reads as not ready.
        const box = renderBox('......', true);
        const owner = capture();
        expect(answered(owner)).toBe(false);
        box.querySelector('.story-line-sizer')!.setAttribute('data-line', '2');
        expect(answered(owner)).toBe(true);
        expect(typed(owner)).toBe('progressed');
    });

    it('counts a new line, a choice, a replaced Continue and a retired box as progression', () => {
        const cases: ((box: HTMLElement) => void)[] = [
            box => box.querySelector('.story-line-sizer')!.setAttribute('data-text', 'Goodbye!'),
            box => box.querySelector('.story-line-sizer')!.setAttribute('data-line', '2'),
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
            expect(typed(owner)).toBe('progressed');
            expect(answered(owner)).toBe(true);
            document.body.replaceChildren();
        }
    });

    it('reads the window\'s captured line when no owner is passed', () => {
        renderBox('Thank you!', true);
        (window as any).__pmdStoryLine = capture();
        expect(lineState({ want: 'read' })).toEqual({ progressed: false, ready: true, before: 'Thank you!' });
        delete (window as any).__pmdStoryLine;
    });
});

describe('awaitStoryLine (one call: wait, capture, focus, read)', () => {
    const api = { scene: 'PlotScene', beats: {} as Record<string, boolean>,
        encounter: null as { step: string | null; outcome: string | null } | null };
    const wait = (beat: string | null = null, shows: string | null = null) =>
        awaitStoryLine({ token: 't', beat, sliceMs: 0, shows });
    beforeEach(() => {
        api.scene = 'PlotScene';
        api.beats = {};
        api.encounter = null;
        (window as any).__pmdTestApi = { currentScene: () => api.scene, getStoryRecord: async () => ({ beats: api.beats }),
            bossEncounter: () => api.encounter };
    });
    afterEach(() => {
        document.body.replaceChildren();
        delete (window as any).__pmdTestApi;
        delete (window as any).__pmdStoryLine;
        delete (window as any).__pmdStoryWait;
    });

    it('captures a typing or finished line onto the window and focuses its Continue', async () => {
        renderBox('Thank you!', false);
        expect(await wait()).toBe('typing');
        const owner = (window as any).__pmdStoryLine as LineOwner;
        expect(owner.before).toBe('Thank you!');
        expect(document.activeElement).toBe(owner.button);
        owner.button!.classList.add('ready');
        expect(await wait()).toBe('ready');
    });

    it('answers a choice, a recorded beat and a changed scene without capturing', async () => {
        const box = renderBox('Shall we?', true);
        box.append(Object.assign(document.createElement('button'), { className: 'choice-option' }));
        expect(await wait()).toBe('choice');
        api.beats['spine.home.arrival'] = true;
        expect(await wait('home.arrival')).toBe('settled');
        document.body.replaceChildren();
        expect(await wait()).toBe('waiting');
        api.scene = 'HubWorldScene';
        expect(await wait()).toBe('scene');
        expect((window as any).__pmdStoryLine).toBeUndefined();
    });

    it('never captures a prompt line: it waits out the crawl until the replies show', async () => {
        // A press sent to finish a question's crawl that lands just after the
        // crawl ends picks the first reply (story-act1's plea, 4 workers).
        const box = renderBox('Will you help?', false);
        box.querySelector('button.advance-hint')!.setAttribute('data-prompt', '');
        expect(await wait()).toBe('waiting');
        expect((window as any).__pmdStoryLine).toBeUndefined();
        expect(document.activeElement).not.toBe(box.querySelector('button.advance-hint'));
        box.querySelector('button.advance-hint')!.replaceWith(
            Object.assign(document.createElement('button'), { className: 'choice-option' }));
        expect(await wait()).toBe('choice');
    });

    it('reports a finished line that lacks the text it must show', async () => {
        const box = renderBox('Thanks!', true);
        box.append(Object.assign(document.createElement('span'), { textContent: 'Thanks!' }));
        expect(await wait(null, 'Thanks!')).toBe('ready');
        expect(await wait(null, '500 Poké')).toBe('shows:Thanks!');
    });

    it("ends on a boss encounter's step at once, and on its outcome only once the box is gone", async () => {
        const encounterWait = (encounter: { step: string } | 'outcome') =>
            awaitStoryLine({ token: 't', beat: null, sliceMs: 0, shows: null, encounter });
        renderBox('Who goes there?', false);
        api.encounter = { step: 'articuno.greeting', outcome: null };
        expect(await encounterWait({ step: 'articuno.leading' })).toBe('typing');
        api.encounter.step = 'articuno.leading';
        expect(await encounterWait({ step: 'articuno.leading' })).toBe('settled');
        // A settled outcome with a line still showing is read first: the
        // closing batch of an encounter comes after its outcome is decided.
        api.encounter.outcome = 'pass';
        expect(await encounterWait('outcome')).toBe('typing');
        document.body.replaceChildren();
        expect(await encounterWait('outcome')).toBe('settled');
        // No outcome yet: a gap between batches is waited through, not an end.
        api.encounter.outcome = null;
        expect(await encounterWait('outcome')).toBe('waiting');
    });

    it('ends once the dialog a talk opens is in the page, and not before', async () => {
        const opensWait = () =>
            awaitStoryLine({ token: 't', beat: null, sliceMs: 0, shows: null, opens: 'app-dojo-dialog' });
        renderBox('Welcome to my dojo.', false);
        expect(await opensWait()).toBe('typing');
        // Between the last line and the dialog: nothing to press, nothing ended.
        document.body.replaceChildren();
        expect(await opensWait()).toBe('waiting');
        document.body.append(document.createElement('app-dojo-dialog'));
        expect(await opensWait()).toBe('settled');
    });
});
