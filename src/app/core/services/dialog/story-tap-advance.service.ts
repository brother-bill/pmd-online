import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DialogService } from './dialog.service';

/**
 * What a tap on the page never reads on through: the page's own controls.
 * Native ones, their ARIA stand-ins, and anything made focusable on purpose
 * (`tabindex` 0 or more; -1 is the CDK container's and the frame's, which
 * are not controls).
 */
const PAGE_CONTROL = [
    'a[href]',
    'area[href]',
    'button',
    'input',
    'select',
    'textarea',
    'label',
    'summary',
    'option',
    'iframe',
    'audio[controls]',
    'video[controls]',
    '[contenteditable]:not([contenteditable="false"])',
    ...[
        'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'slider', 'spinbutton', 'scrollbar',
        'textbox', 'searchbox', 'combobox', 'listbox', 'option', 'menu', 'menubar', 'menuitem',
        'menuitemcheckbox', 'menuitemradio', 'tree', 'treeitem', 'grid', 'gridcell',
    ].map(role => `[role="${role}"]`),
    '[tabindex]:not([tabindex^="-"])',
].join(', ');

/**
 * Does a tap on `target` read on the story box `box`?
 *
 * Yes on the page around it: the backdrop the CDK lays over the canvas, the
 * letterbox bars, the rest of the box's own pane. No on:
 * - the box itself, which takes its own taps (the frame's click), so one
 *   tap is never read twice;
 * - a control anywhere (`PAGE_CONTROL`), the box's ▼, its replies and its
 *   skip button included;
 * - another overlay's pane (a menu, a second dialog, a toast), which is
 *   somebody else's surface even where it has no control under the finger.
 */
export function tapReadsOn(target: EventTarget | null, box: Element): boolean {
    if (!(target instanceof Element)) return false;
    if (box.contains(target)) return false;
    if (target.closest(PAGE_CONTROL)) return false;
    const pane = target.closest('.cdk-overlay-pane');
    return !pane || pane.contains(box);
}

/** One open story box, as this service sees it. */
export interface StoryTapTarget {
    /** The box's host element (`app-story-text-dialog`). */
    readonly element: Element;
    /** What a tap on the box does: finish the crawl first, then read on. */
    advance(): void;
    /** Is a question up, its replies showing? Then a page tap reads nothing on. */
    asking(): boolean;
}

/**
 * A tap or click anywhere on the page reads on the story box, not only one
 * on the box (owner, 2026-10-22): on a phone the box is a strip at the bottom
 * of a small canvas, and the bars around the canvas are where a thumb rests.
 *
 * ONE pair of document listeners, installed while a story box is open and
 * removed with the last one. Only the newest box is spoken to, and only while
 * it is the surface input is driving (`DialogService.drivesInput`): a prompt,
 * a menu or a claimed panel opened over the box takes the page's taps the way
 * it takes the pad.
 *
 * - **`click`, not `pointerdown`.** A tap is ONE click whatever made it — a
 *   mouse, a finger (touch, then the compat mouse events, then one click), a
 *   pen — so nothing here can count a tap twice. It is also the last event of
 *   a gesture: a tap that closes the box has nothing left to land on what was
 *   under it.
 * - **The press must have started while the box was open.** The tap that
 *   OPENED the box (an NPC tapped on the canvas, a button) ends in a click
 *   the box never saw begin, which would otherwise skip its first line's
 *   crawl the moment it appeared. So a click counts only after a
 *   `pointerdown` that came after the box was registered (a capture listener,
 *   so a control that stops propagation cannot hide one).
 * - **Both ends of the press are checked** (`tapReadsOn`). A press that
 *   starts on a button and slides off it clicks on their common ancestor —
 *   the page — and must not read on.
 * - **It never stops or prevents anything.** It only listens; every control
 *   still gets its click.
 */
@Injectable({ providedIn: 'root' })
export class StoryTapAdvanceService {
    private readonly document = inject(DOCUMENT);
    private readonly dialogs = inject(DialogService);

    /** Open boxes, oldest first, each with the press count it opened at. */
    private readonly boxes: { box: StoryTapTarget; since: number }[] = [];
    private presses = 0;
    /** The press the next click ends: its number and where it went down. */
    private press: { count: number; target: EventTarget | null } | null = null;

    /** Hand the page's taps to `box` until the returned function is called. */
    register(box: StoryTapTarget): () => void {
        if (this.boxes.length === 0) {
            this.document.addEventListener('pointerdown', this.onPointerDown, true);
            this.document.addEventListener('click', this.onClick);
        }
        const entry = { box, since: this.presses };
        this.boxes.push(entry);
        return () => {
            const index = this.boxes.indexOf(entry);
            if (index < 0) return;
            this.boxes.splice(index, 1);
            if (this.boxes.length > 0) return;
            this.document.removeEventListener('pointerdown', this.onPointerDown, true);
            this.document.removeEventListener('click', this.onClick);
            this.press = null;
        };
    }

    /**
     * Is the story box input is driving waiting for a reply? A page tap does
     * nothing then, so the touch deck takes a finger on its own controls
     * back from the box's backdrop (`TouchControlsComponent`).
     */
    asking(): boolean {
        const top = this.boxes[this.boxes.length - 1]?.box;
        return !!top && top.asking() && this.dialogs.drivesInput(top.element);
    }

    private readonly onPointerDown = (event: Event): void => {
        this.press = { count: ++this.presses, target: event.target };
    };

    private readonly onClick = (event: Event): void => {
        const press = this.press;
        this.press = null;
        const top = this.boxes[this.boxes.length - 1];
        if (!top || !press || press.count <= top.since || event.defaultPrevented) return;
        const box = top.box.element;
        if (!this.dialogs.drivesInput(box)) return;
        if (!tapReadsOn(press.target, box) || !tapReadsOn(event.target, box)) return;
        top.box.advance();
    };
}
