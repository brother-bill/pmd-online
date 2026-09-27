import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Directive,
    ElementRef,
    type OnInit,
    inject,
    input,
} from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FullViewPanels, type FullViewPanelEntry } from './full-view-panels';

/**
 * One panel's seams: its ref learns the element that carries its role (so
 * the frame's `label` names it, `applyDialogName`), and the pad is claimed
 * for it — B cancels the panel rather than leaving the surface, the d-pad
 * walks its controls, and the yes/no grace keeps an A held from play from
 * answering it (`guardConfirm`).
 *
 * `ngOnInit`, not after render: it runs before the outlet inside it creates
 * the component, so the frame's name effect finds its target first time.
 */
@Directive({
    selector: '[appFullViewPanel]',
    standalone: true,
})
export class FullViewPanelDirective implements OnInit {
    readonly entry = input.required<FullViewPanelEntry>({ alias: 'appFullViewPanel' });

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly dialogs = inject(DialogService);
    private release = (): void => undefined;

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.release();
            this.entry().ref.setElement(null);
        });
    }

    ngOnInit(): void {
        const ref = this.entry().ref;
        ref.setElement(this.element);
        this.release = this.dialogs.claimInput({
            element: this.element,
            cancel: () => ref.cancel(),
            guardConfirm: true,
        });
    }
}

/**
 * Where a full-view surface's panels are drawn (`FullViewPanels`): over the
 * whole surface, newest on top. A modal panel sits on a scrim, centred, with
 * focus trapped in it; a docked one (`modal: false`, the café planner) sits
 * top-right with no scrim and leaves the surface under it live.
 *
 * Focus moves into a panel as it opens (`cdkFocusInitial` first, else its
 * first control — `cdkTrapFocusAutoCapture`) and back to wherever it was as
 * it closes.
 */
@Component({
    selector: 'app-full-view-panels',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgComponentOutlet, CdkTrapFocus, FullViewPanelDirective],
    template: `
        @for (entry of panels.stack(); track entry.ref.id) {
            <div class="layer" [class.docked]="!entry.modal">
                <div
                    class="panel"
                    [appFullViewPanel]="entry"
                    [attr.role]="entry.role"
                    [attr.aria-modal]="entry.modal ? 'true' : null"
                    [attr.aria-label]="entry.ariaLabel"
                    tabindex="-1"
                    [cdkTrapFocus]="entry.modal"
                    cdkTrapFocusAutoCapture>
                    <ng-container *ngComponentOutlet="entry.component; injector: entry.injector" />
                </div>
            </div>
        }
    `,
    styles: [
        `
            /* Over the surface's whole box (FullViewComponent's root is the
               positioned ancestor), and letting the pointer through wherever
               no panel is. */
            :host {
                position: absolute;
                inset: 0;
                z-index: 20;
                display: block;
                pointer-events: none;
            }
            .layer {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 6px;
                box-sizing: border-box;
                background: rgba(0, 0, 0, 0.55);
                pointer-events: auto;
            }
            .layer.docked {
                align-items: flex-start;
                justify-content: flex-end;
                background: none;
                pointer-events: none;
            }
            /* The frame inside caps itself to the real viewport; this only
               stops a panel from pushing past the surface. */
            .panel {
                display: flex;
                flex-direction: column;
                min-height: 0;
                max-width: 100%;
                max-height: 100%;
                outline: none;
                pointer-events: auto;
            }
        `,
    ],
})
export class FullViewPanelsComponent {
    protected readonly panels = inject(FullViewPanels);
}
