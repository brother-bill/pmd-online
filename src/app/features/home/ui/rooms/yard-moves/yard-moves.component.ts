import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { CAMP_MOVABLES, type CampMovable } from '../../../lib/camp-spots';
import type { NudgeWay } from '../../../view-3d/rooms/pack-room';
import type { MoveState } from '../../../view-3d/rooms/pack-yard-plot';

/** What a button here asks for. */
export type MoveAct = 'down' | 'home' | 'cancel';

export const MOVE_WAYS: readonly { readonly way: NudgeWay; readonly glyph: string }[] = [
    { way: 'left', glyph: '←' },
    { way: 'up', glyph: '↑' },
    { way: 'down', glyph: '↓' },
    { way: 'right', glyph: '→' },
];

/** The house and Sudowoodo's shop, to be picked up and set down somewhere else in the yard (owner 2026-12-25). */
@Component({
    selector: 'app-yard-moves',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <p class="note">{{ t('info') }}</p>
        <div class="row">
            @for (which of both; track which) {
                <button type="button" libGameBtn variant="secondary" [attr.data-move]="which" [attr.aria-pressed]="state().which === which" (click)="picked.emit(state().which === which ? null : which)">{{ t('pick.' + which) }}</button>
            }
        </div>
        @if (state().which; as which) {
            <div class="row" role="group" [attr.aria-label]="t('ways.label', { name: t('name.' + which) })">
                @for (each of ways; track each.way) {
                    <button type="button" libGameBtn variant="secondary" class="way" [attr.data-way]="each.way" [attr.aria-label]="t('ways.' + each.way)" (click)="nudged.emit(each.way)"><span aria-hidden="true">{{ each.glyph }}</span></button>
                }
            </div>
            <div class="row">
                <button type="button" libGameBtn data-move-act="down" [attr.aria-disabled]="!!state().trouble || null" (click)="acted.emit('down')">{{ t('down') }}</button>
                <button type="button" libGameBtn variant="secondary" data-move-act="home" [attr.aria-disabled]="!state().away.includes(which) || null" (click)="acted.emit('home')">{{ t('home') }}</button>
                <button type="button" libGameBtn variant="secondary" data-move-act="cancel" (click)="acted.emit('cancel')">{{ t('cancel') }}</button>
            </div>
        }
        <p class="note" [class.no]="!!state().trouble" role="status" data-testid="yard-move-status">{{ status() }}</p>
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: var(--ui-space-2); --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .note { margin: 0; }
            .note:empty { display: none; }
            .no { color: var(--pmd-warn); }
            .row { display: flex; flex-wrap: wrap; gap: var(--ui-space-2); }
            .way { min-width: var(--ui-target-min); }
        `,
    ],
})
export class YardMovesComponent {
    readonly state = input.required<MoveState>();
    readonly picked = output<CampMovable | null>();
    readonly nudged = output<NudgeWay>();
    readonly acted = output<MoveAct>();

    protected readonly both = CAMP_MOVABLES;
    protected readonly ways = MOVE_WAYS;
    private readonly translations = inject(TranslationService);
    protected readonly status = computed(() => {
        const { which, trouble } = this.state();
        if (!which) return '';
        return trouble ? this.t(`trouble.${trouble}`, { name: this.t(`name.${which}`) }) : this.t('fits');
    });

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(`packRooms.yard.move.${key}`, params) as string;
    }
}
