import { DestroyRef, Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { OverlayKeyboardDispatcher } from '@angular/cdk/overlay';
import type { OverlayRef } from '@angular/cdk/overlay';

/**
 * The one rule for a question about the player's save (`saveQuestion` on
 * `DialogService.open`): until it is answered it is the top layer, and it has
 * the focus.
 *
 * Such a question is raised by the sync or the database, whenever they have
 * their answer, so things the game was still loading open AFTER it. Overlays
 * paint in the order they open, and the newest takes the keyboard and the
 * pad. On a phone held upright the main menu is an overlay too
 * (`PmdBandSheetDirective`), and it covered the question's answers.
 *
 * So whatever opens an overlay without the player asking for it passes it to
 * `slipUnder`. `DialogService` does for every dialog and the band sheet does
 * for itself. The newcomer stays open, under the question, and is there when
 * the question is answered.
 *
 * Two questions at once stack in the order they were asked.
 */
@Injectable({ providedIn: 'root' })
export class SaveQuestionLayer {
    private readonly documentRef = inject(DOCUMENT);
    private readonly keyboard = inject(OverlayKeyboardDispatcher);

    /** The open questions, oldest → newest. */
    private readonly questions: OverlayRef[] = [];
    /** Where focus was last seen in each question. */
    private readonly focusIn = new WeakMap<OverlayRef, HTMLElement>();
    /** The last control outside that asked for focus and did not get it. */
    private turnedAway: HTMLElement | null = null;

    constructor() {
        this.documentRef.addEventListener('focusin', this.onFocusIn, true);
        inject(DestroyRef).onDestroy(() => this.documentRef.removeEventListener('focusin', this.onFocusIn, true));
    }

    get count(): number {
        return this.questions.length;
    }

    has(overlay: OverlayRef): boolean {
        return this.questions.includes(overlay);
    }

    /** `overlay` is a question, just opened. */
    hold(overlay: OverlayRef): void {
        if (this.questions.length === 0) this.turnedAway = null;
        this.questions.push(overlay);
    }

    /** `overlay` is answered, or withdrawn. */
    release(overlay: OverlayRef): void {
        const index = this.questions.indexOf(overlay);
        if (index >= 0) this.questions.splice(index, 1);
    }

    /**
     * What was refused the focus while the questions were up, for whoever
     * gives it back after the last one. Once.
     */
    takeTurnedAway(): HTMLElement | null {
        const element = this.turnedAway;
        this.turnedAway = null;
        return element?.isConnected ? element : null;
    }

    /**
     * Put an overlay that has just opened under the open questions, if any.
     *
     * It is the newcomer that moves in the document, never the question,
     * which the player may be reading: a moved node loses its scroll and its
     * focus. That is all it takes in a browser without popovers. With them
     * the top layer has an order of its own, and leaving and rejoining is the
     * only way to its top (`FullscreenService.raiseOpenPopovers`, which goes
     * by document order, so the two orders have to agree).
     */
    slipUnder(newcomer: OverlayRef): void {
        const first = this.questions[0];
        if (!first || this.has(newcomer)) return;
        const host = newcomer.hostElement;
        const under = first.hostElement;
        // Without popovers a backdrop is its host's sibling, just before it.
        const backdropOf = (overlay: OverlayRef) => {
            const backdrop = overlay.backdropElement;
            return backdrop && backdrop.parentNode === overlay.hostElement.parentNode ? backdrop : null;
        };
        const backdrop = backdropOf(newcomer);
        (backdropOf(first) ?? under).before(...(backdrop ? [backdrop, host] : [host]));

        const focused = this.documentRef.activeElement;
        // Moving the newcomer took it out of the top layer.
        if (newcomer.getConfig().usePopover) this.show(host);
        for (const question of this.questions) {
            if (question.getConfig().usePopover) {
                question.hostElement.hidePopover();
                this.show(question.hostElement);
            }
            // Escape goes to the overlay that joined last.
            this.keyboard.add(question);
        }
        // Hiding a popover moves the focus out of it.
        if (focused instanceof HTMLElement && focused !== this.documentRef.activeElement && this.topHolds(focused)) {
            focused.focus({ preventScroll: true });
        }
    }

    private show(host: HTMLElement): void {
        try {
            host.showPopover();
        } catch {
            // Already showing: a browser that kept it through the move.
        }
    }

    /**
     * The question on top. One that is closing holds nothing any more: the CDK
     * gives the focus back to what had it before, and only then says closed.
     */
    private top(): OverlayRef | undefined {
        return this.questions.filter(question => question.hasAttached()).at(-1);
    }

    private topHolds(node: Node): boolean {
        return this.top()?.overlayElement.contains(node) ?? false;
    }

    /** Focus that lands outside the top question goes back to where it was in it. */
    private readonly onFocusIn = (event: FocusEvent): void => {
        const top = this.top();
        const target = event.target;
        if (!top || !(target instanceof HTMLElement)) return;
        if (this.topHolds(target)) {
            this.focusIn.set(top, target);
            return;
        }
        this.turnedAway = target;
        const last = this.focusIn.get(top);
        const back = last?.isConnected ? last : top.overlayElement.querySelector<HTMLElement>('cdk-dialog-container');
        back?.focus({ preventScroll: true });
    };
}
