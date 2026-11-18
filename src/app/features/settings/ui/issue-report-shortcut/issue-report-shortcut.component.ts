import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService } from '@singularity/ngx-ui';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { eventToken, unshiftedToken } from '../../../../shared/config/input-bindings.config';
import type { InputBinding } from '../../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';

const REPORT_ACTION = 'issue.report';

/**
 * Mount once beside the game shell's overlays, passing the report binding
 * from InputBindingsService. No second key map: the Controls editor owns it.
 *
 * The shell must declare whether the current surface owns pad input (chat,
 * home editor, rhythm, menus). Defaults refuse input until that is wired.
 * LibGamepadService polls browser pads even while Phaser is playing; we do
 * not alter gamepad-poll's state, which still belongs to the gameplay world.
 */
@Component({
    selector: 'app-issue-report-shortcut',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '',
    host: { '(document:keydown)': 'keydown($event)' },
})
export class IssueReportShortcutComponent {
    readonly binding = input.required<InputBinding>();
    readonly blocked = input(true);
    readonly padClaimed = input(true);
    private readonly reports = inject(IssueReportInputService);
    private readonly gamepad = inject(LibGamepadService);
    private held = false;

    constructor() {
        effect(() => {
            this.gamepad.registerAction(REPORT_ACTION, { gamepad: { buttons: [...this.binding().buttons] } });
        });
        this.gamepad.buttonEvents().pipe(takeUntilDestroyed()).subscribe(event => {
            if (event.action !== REPORT_ACTION) return;
            if (event.type === 'up') { this.held = false; return; }
            if (this.held) return;
            // Remember rejected presses too: leaving a screen while SELECT
            // is held must not turn its repeat into a report on the next one.
            this.held = true;
            if (!this.blocked() && !this.padClaimed()) this.reports.open();
        });
        inject(DestroyRef).onDestroy(() => this.gamepad.unregisterAction(REPORT_ACTION));
    }

    protected keydown(event: KeyboardEvent): void {
        if (this.blocked() || event.repeat || event.isComposing || event.defaultPrevented || acceptsTypedText(event.target)) return;
        const keys = this.binding().keys;
        const bare = unshiftedToken(event);
        if (!keys.includes(eventToken(event)) && !(bare !== null && keys.includes(bare))) return;
        if (this.reports.open()) event.preventDefault();
    }
}
