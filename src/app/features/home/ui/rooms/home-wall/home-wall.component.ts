import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import type { HomeLooks } from '../../../view-3d/rooms/home-looks';
import {
    HOME_STEP, HOME_WAYS, paint, roomById, setWay, shiftSide, sideSeen, stretches, waysOf,
    type HomePlan, type HomeWayKind,
} from '../../../view-3d/rooms/home-plan';
import { LookPickerComponent, type LookChoice } from '../look-picker/look-picker.component';
import { RoomIconComponent } from '../room-icon/room-icon.component';

/**
 * One wall of a home, from the room it is looked at from: what is in it,
 * where in it that is, the wall itself moved out or in, and its look on this
 * side. The same wall seen from the next room has its own look there.
 */
@Component({
    selector: 'app-home-wall',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, LookPickerComponent, RoomIconComponent],
    template: `
        @if (wall(); as stretch) {
            <div class="ways" role="group" [attr.aria-label]="t('has')">
                @for (kind of kinds(); track kind) {
                    <button type="button" libGameBtn variant="secondary" class="way" [attr.data-way]="kind" [attr.aria-pressed]="stretch.way.kind === kind" (click)="way(kind)">
                        <app-room-icon [name]="kind" /><span>{{ t('way.' + kind) }}</span>
                    </button>
                }
            </div>
            @if (short()) {
                <p class="note" data-testid="home-wall-short">{{ t(stretch.beyond ? 'short.between' : 'short.outside') }}</p>
            }
            @if (slides()) {
                <div class="line" role="group" [attr.aria-label]="t('slide')">
                    <span class="grow">{{ t('slide') }}</span>
                    <button type="button" libGameBtn variant="secondary" data-testid="home-way-back" [attr.aria-label]="t('slideBack')" (click)="slide(-1)"><app-hud-icon name="chevron-left" /></button>
                    <button type="button" libGameBtn variant="secondary" data-testid="home-way-on" [attr.aria-label]="t('slideOn')" (click)="slide(1)"><app-hud-icon name="chevron-right" /></button>
                </div>
            }
            <div class="two" role="group" [attr.aria-label]="t('move')">
                <button type="button" libGameBtn variant="secondary" data-testid="home-wall-out" [attr.aria-disabled]="!out() || null" (click)="shift(1)"><app-room-icon name="out" />{{ t('out') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="home-wall-in" [attr.aria-disabled]="!inward() || null" (click)="shift(-1)"><app-room-icon name="in" />{{ t('in') }}</button>
            </div>
            @if (stretch.way.kind === 'window') {
                <h4 class="sub">{{ t('windows') }}</h4>
                <app-look-picker kind="Window" [label]="t('windows')" [looks]="windows()" [chosen]="stretch.way.window" (picked)="glaze($event)" />
            }
            <h4 class="sub">{{ t('looks') }}</h4>
            <app-look-picker kind="Wall" [label]="t('looks')" [looks]="walls()" [chosen]="look()" (picked)="color($event)" />
            <button type="button" libGameBtn variant="secondary" class="all" data-testid="home-paint-all" (click)="colorAll()"><app-room-icon name="paint" />{{ t('everywhere') }}</button>
        }
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; align-items: stretch; gap: var(--ui-space-2); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; --lib-game-btn-padding: 4px 6px; --lib-game-btn-min-height: var(--ui-target-min); --hud-icon-size: var(--ui-icon-sm); }
            button { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .note { margin: 0; }
            .ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(46px, 1fr)); gap: 4px; --room-icon-size: 22px; }
            .way { display: flex; flex-direction: column; align-items: center; gap: 2px; }
            .two { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
            .two button, .all { display: flex; align-items: center; justify-content: center; gap: 5px; }
            .line { display: flex; align-items: center; gap: 4px; }
            .grow { flex: 1 1 auto; }
            .sub { margin: 2px 0 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
        `,
    ],
})
export class HomeWallComponent {
    readonly plan = input.required<HomePlan>();
    /** The stretch of wall, and the room it is looked at from. */
    readonly key = input.required<string>();
    readonly room = input.required<number>();
    readonly looks = input.required<HomeLooks>();
    readonly changed = output<HomePlan>();

    protected readonly wall = computed(() => stretches(this.plan()).find(({ key }) => key === this.key()));
    private readonly side = computed(() => sideSeen(this.wall()!, this.room()));
    protected readonly kinds = computed(() => waysOf(this.wall()!));
    /** Too short for a window or a doorway, which is said. */
    protected readonly short = computed(() => this.kinds().length < (this.wall()!.beyond ? HOME_WAYS.between : HOME_WAYS.outside).length);
    protected readonly slides = computed(() => !['whole', 'none'].includes(this.wall()!.way.kind));
    protected readonly out = computed(() => shiftSide(this.plan(), this.room(), this.side(), HOME_STEP));
    protected readonly inward = computed(() => shiftSide(this.plan(), this.room(), this.side(), -HOME_STEP));
    protected readonly look = computed(() => roomById(this.plan(), this.room())!.looks[this.side()]);
    protected readonly walls = computed<LookChoice[]>(() => this.named(this.looks().walls.map(({ file }) => file), 'wall'));
    protected readonly windows = computed<LookChoice[]>(() => this.named(this.looks().windows.map(({ id }) => id), 'window'));
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(`packRooms.home.${key}`, params) as string;
    }

    private named(ids: readonly (number | string)[], what: 'wall' | 'window'): LookChoice[] {
        return ids.map((id, i) => ({ id, name: this.t(`nth.${what}`, { number: i + 1 }) }));
    }

    protected way(kind: HomeWayKind): void {
        this.changed.emit(setWay(this.plan(), this.key(), { kind }));
    }

    /** Along the wall, no further than its ends. */
    protected slide(by: -1 | 1): void {
        const { way: { at }, from, to } = this.wall()!;
        const most = Math.max(0, (to - from) / 2 - HOME_STEP);
        this.changed.emit(setWay(this.plan(), this.key(), { at: Math.max(-most, Math.min(most, at + by * HOME_STEP)) }));
    }

    protected glaze(id: number | string): void {
        this.changed.emit(setWay(this.plan(), this.key(), { window: String(id) }));
    }

    protected shift(by: -1 | 1): void {
        const next = by > 0 ? this.out() : this.inward();
        if (next) this.changed.emit(next);
    }

    protected color(look: number | string): void {
        this.changed.emit(paint(this.plan(), this.room(), this.side(), Number(look)));
    }

    protected colorAll(): void {
        this.changed.emit(paint(this.plan(), this.room(), 'all', this.look()));
    }
}
