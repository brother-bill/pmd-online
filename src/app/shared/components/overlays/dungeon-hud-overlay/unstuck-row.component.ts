import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { UnstuckService } from '../../../../core/services/dungeon-action/unstuck.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';

/**
 * Unstuck's home since the owner's 2026-11-03 playtest ("'Unstuck' and
 * 'Wait'… just remove both options"): the ground menu no longer lists it,
 * and the rescue it is (co-op ticket 2026-10-06: free every input lock,
 * clear a stalled gate, ask the host for the floor again) lives in Options,
 * the one screen a player reaches from the dungeon's menu AND from the
 * hub, under a heading that says what it is for.
 *
 * Shown only while a floor is live (`UnstuckService.available`: the scene
 * registers its runner per floor), so the town's Options never offers it.
 * Pressing it closes Options first, so the controls it frees are the
 * player's at once; what it did arrives as one combat-log line. While it
 * cools down the button is `aria-disabled` and says how long is left, in
 * words (doc 29 §3.2: refused, never hidden).
 */
@Component({
    selector: 'app-unstuck-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        @if (unstuck.available()) {
        <div class="unstuck-row">
            <p id="pmd-unstuck-hint" class="hint">{{ t('dungeon.hud.unstuck.hint') }}</p>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="unstuck-btn"
                aria-describedby="pmd-unstuck-hint"
                [attr.aria-disabled]="waitSecs() > 0 || unstuck.running() ? 'true' : null"
                (click)="run()">
                {{ waitSecs() > 0 ? t('dungeon.hud.unstuck.button_wait', { seconds: waitSecs() }) : t('dungeon.hud.menu.unstuck') }}
            </button>
        </div>
        }
    `,
    styles: [
        `
            .unstuck-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 0.5em 1em;
            }

            .hint {
                flex: 1 1 14em;
                margin: 0;
                opacity: 0.85;
                font-size: 0.85em;
            }
        `,
    ],
})
export class UnstuckRowComponent {
    protected readonly unstuck = inject(UnstuckService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogRef = inject(DialogRef, { optional: true });
    private readonly now = signal(Date.now());
    private timer?: ReturnType<typeof setInterval>;

    /** Whole seconds until Unstuck can be used again (0 = ready). */
    protected readonly waitSecs = computed(() => Math.ceil(Math.max(0, this.unstuck.readyAt() - this.now()) / 1000));

    constructor() {
        if (this.unstuck.cooldownLeftMs() > 0) this.tick();
        inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Run it now (a refusal while cooling down does nothing). */
    run(): void {
        if (this.waitSecs() > 0 || this.unstuck.running()) return;
        this.dialogRef?.close();
        this.unstuck.run().catch(this.crashReports.reportRejection('dungeon/unstuck'));
        this.tick();
    }

    private tick(): void {
        if (this.timer) return;
        this.now.set(Date.now());
        this.timer = setInterval(() => {
            this.now.set(Date.now());
            if (this.unstuck.cooldownLeftMs(this.now()) > 0) return;
            clearInterval(this.timer);
            this.timer = undefined;
        }, 1000);
    }
}
