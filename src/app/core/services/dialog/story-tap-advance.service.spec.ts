import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogService } from './dialog.service';
import { StoryTapAdvanceService, tapReadsOn } from './story-tap-advance.service';

/**
 * The page a story box sits on, as the CDK builds it: the overlay container
 * with a backdrop and the box's pane, a canvas beside it, and whatever UI a
 * case adds. `box` is the component's host inside its dialog container.
 */
function buildPage() {
    document.body.innerHTML = `
        <div id="game-container"><canvas id="canvas"></canvas></div>
        <div class="cdk-overlay-container">
            <div class="cdk-overlay-backdrop" id="backdrop"></div>
            <div class="cdk-global-overlay-wrapper">
                <div class="cdk-overlay-pane" id="own-pane">
                    <cdk-dialog-container tabindex="-1" id="container">
                        <app-story-text-dialog id="box">
                            <div class="story-box"><p class="story-line">Hello</p>
                                <button class="advance-hint"><span>▼</span></button></div>
                        </app-story-text-dialog>
                    </cdk-dialog-container>
                </div>
            </div>
        </div>`;
    const el = (id: string) => document.getElementById(id)!;
    return { el, box: el('box') };
}

/** Append `html` to the body and return its first element. */
function add(html: string, parent: Element = document.body): HTMLElement {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    const node = holder.firstElementChild as HTMLElement;
    parent.append(node);
    return node;
}

describe('tapReadsOn: which taps on the page read the story on', () => {
    afterEach(() => (document.body.innerHTML = ''));

    it('reads on from the page around the box: the backdrop, the canvas, the body, the box\'s own pane', () => {
        const { el, box } = buildPage();
        expect(tapReadsOn(el('backdrop'), box)).toBe(true);
        expect(tapReadsOn(el('canvas'), box)).toBe(true);
        expect(tapReadsOn(document.body, box)).toBe(true);
        expect(tapReadsOn(document.documentElement, box)).toBe(true);
        // The CDK container's tabindex is -1: focusable by script, not a control.
        expect(tapReadsOn(el('container'), box)).toBe(true);
    });

    it('leaves the box\'s own taps to the box, so one tap is never read twice', () => {
        const { box } = buildPage();
        expect(tapReadsOn(box, box)).toBe(false);
        expect(tapReadsOn(box.querySelector('.story-line'), box)).toBe(false);
    });

    it('never reads on through a control, or anything inside one', () => {
        const { box } = buildPage();
        const controls = [
            '<button type="button"><span>Go</span></button>',
            '<a href="/wiki">wiki</a>',
            '<input type="text" />',
            '<textarea></textarea>',
            '<select><option>a</option></select>',
            '<label>name</label>',
            '<div role="button">fake button</div>',
            '<div role="menuitem">row</div>',
            '<div role="slider">volume</div>',
            '<div tabindex="0">focusable</div>',
            '<div contenteditable="true">typing</div>',
        ];
        for (const html of controls) {
            const control = add(html);
            const target = control.firstElementChild ?? control;
            expect(tapReadsOn(target, box), html).toBe(false);
        }
        // `contenteditable="false"` and `tabindex="-1"` are not controls.
        expect(tapReadsOn(add('<div contenteditable="false">x</div>'), box)).toBe(true);
        expect(tapReadsOn(add('<div tabindex="-1">x</div>'), box)).toBe(true);
    });

    it('never reads on from another overlay\'s pane, control or not', () => {
        const { box } = buildPage();
        const wrapper = document.querySelector('.cdk-overlay-container')!;
        const menu = add('<div class="cdk-overlay-pane"><div class="menu-body"><p>Pick one</p></div></div>', wrapper);
        expect(tapReadsOn(menu.querySelector('p'), box)).toBe(false);
    });

    it('answers no for a target that is not an element', () => {
        const { box } = buildPage();
        expect(tapReadsOn(null, box)).toBe(false);
        expect(tapReadsOn(document, box)).toBe(false);
        expect(tapReadsOn(window, box)).toBe(false);
    });
});

describe('StoryTapAdvanceService', () => {
    let driving: (element: Element | null) => boolean;
    /** The replies of a question are up in the box `open()` registers. */
    let asking: boolean;

    beforeEach(() => {
        asking = false;
        driving = () => true;
        TestBed.configureTestingModule({
            providers: [{ provide: DialogService, useValue: { drivesInput: (el: Element | null) => driving(el) } }],
        });
    });
    afterEach(() => (document.body.innerHTML = ''));

    /** One tap as the browser delivers it: a press, then its click. */
    function tap(down: Element, up: Element = down, click: Element = up): void {
        down.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
        // A touch's compat mouse events come between; nothing reads them.
        down.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        up.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        click.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }

    function open() {
        const page = buildPage();
        const service = TestBed.inject(StoryTapAdvanceService);
        const advance = vi.fn();
        const release = service.register({ element: page.box, advance, asking: () => asking });
        return { ...page, service, advance, release };
    }

    it('reads on once per tap on the page around the box', () => {
        const { el, advance } = open();
        tap(el('backdrop'));
        expect(advance).toHaveBeenCalledTimes(1);
        tap(el('canvas'));
        expect(advance).toHaveBeenCalledTimes(2);
    });

    it('does not count the click of a press that began before the box opened', () => {
        const page = buildPage();
        const service = TestBed.inject(StoryTapAdvanceService);
        // The listeners are already up for an older box, so the press is seen…
        const older = vi.fn();
        service.register({ element: add('<div></div>'), advance: older, asking: () => false });
        page.el('canvas').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        // …the tap opens this box, and its click lands on the new backdrop.
        const advance = vi.fn();
        service.register({ element: page.box, advance, asking: () => asking });
        page.el('backdrop').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(advance).not.toHaveBeenCalled();
        expect(older).not.toHaveBeenCalled();
        // The next tap is the player's answer to the box.
        tap(page.el('backdrop'));
        expect(advance).toHaveBeenCalledTimes(1);
    });

    it('needs a press for every click: a click with none (a key on a link, a script) is not a tap', () => {
        const { el, advance } = open();
        tap(el('backdrop'));
        el('backdrop').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(advance).toHaveBeenCalledTimes(1);
    });

    it('leaves a tap on a control to the control, and one that slides off a control too', () => {
        const { el, advance } = open();
        const button = add('<button type="button">Menu</button>');
        const clicked = vi.fn();
        button.addEventListener('click', clicked);
        tap(button);
        expect(clicked).toHaveBeenCalledTimes(1);
        expect(advance).not.toHaveBeenCalled();
        // Down on the button, up on the canvas: the click goes to their
        // common ancestor, the page, and still was not a tap on the page.
        tap(button, el('canvas'), document.body);
        expect(advance).not.toHaveBeenCalled();
    });

    it('leaves the box\'s own taps to the box', () => {
        const { box, advance } = open();
        tap(box.querySelector('.story-line')!);
        expect(advance).not.toHaveBeenCalled();
    });

    it('stops nothing and prevents nothing it reads', () => {
        const { el, advance } = open();
        const seen = vi.fn((event: Event) => event.defaultPrevented);
        document.addEventListener('click', seen);
        tap(el('backdrop'));
        document.removeEventListener('click', seen);
        expect(advance).toHaveBeenCalledTimes(1);
        expect(seen).toHaveReturnedWith(false);
    });

    it('ignores a click something else already handled (defaultPrevented)', () => {
        const { el, advance } = open();
        el('backdrop').addEventListener('click', event => event.preventDefault());
        tap(el('backdrop'));
        expect(advance).not.toHaveBeenCalled();
    });

    it('says a question is up only for the newest box, and only while that box has the input', () => {
        const { service, release } = open();
        expect(service.asking()).toBe(false);
        asking = true;
        expect(service.asking()).toBe(true);
        driving = () => false; // a prompt opened over it
        expect(service.asking()).toBe(false);
        driving = () => true;
        const releaseNewer = service.register({ element: add('<div></div>'), advance: vi.fn(), asking: () => false });
        expect(service.asking()).toBe(false);
        releaseNewer();
        expect(service.asking()).toBe(true);
        release();
        expect(service.asking()).toBe(false);
    });

    it('stays quiet while another surface is on top of the box (a prompt, a claimed menu)', () => {
        const { el, advance } = open();
        driving = () => false;
        tap(el('backdrop'));
        expect(advance).not.toHaveBeenCalled();
        driving = () => true;
        tap(el('backdrop'));
        expect(advance).toHaveBeenCalledTimes(1);
    });

    it('speaks only to the newest of two stacked boxes, and to the older once it closes', () => {
        const { el, advance: older, service } = open();
        const newer = vi.fn();
        const releaseNewer = service.register({ element: add('<div class="second-box"></div>'), advance: newer, asking: () => false });
        tap(el('backdrop'));
        expect(newer).toHaveBeenCalledTimes(1);
        expect(older).not.toHaveBeenCalled();
        releaseNewer();
        tap(el('backdrop'));
        expect(older).toHaveBeenCalledTimes(1);
        expect(newer).toHaveBeenCalledTimes(1);
    });

    it('listens on the document only while a box is open', () => {
        const added = vi.spyOn(document, 'addEventListener');
        const removed = vi.spyOn(document, 'removeEventListener');
        const { el, advance, release, service } = open();
        const second = service.register({ element: add('<div></div>'), advance: vi.fn(), asking: () => false });
        // One pair for both boxes.
        expect(added.mock.calls.filter(([type]) => type === 'click' || type === 'pointerdown')).toHaveLength(2);
        second();
        expect(removed).not.toHaveBeenCalled();
        release();
        expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['click', 'pointerdown']);
        // A release is idempotent, and nothing reads the page any more.
        release();
        tap(el('backdrop'));
        expect(advance).not.toHaveBeenCalled();
        added.mockRestore();
        removed.mockRestore();
    });
});
