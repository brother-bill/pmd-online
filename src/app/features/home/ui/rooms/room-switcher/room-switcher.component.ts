import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild, ElementRef } from '@angular/core';
import { LibGameButtonDirective, LibGameSearchComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import type { PackRoomSet } from '../../../view-3d/rooms/pack-room';
import { RoomIconComponent } from '../room-icon/room-icon.component';
import { roomLabel, roomPicture } from '../room-view/room-view.component';

/**
 * Which room is on show, over the view: the one before and the one after,
 * each with its picture, and between them the name, which opens every room
 * at once as pictures to choose from.
 *
 * It is as wide as the view, which a list beside it or a small window leaves
 * little of, and gives way in steps (owner 2026-12-26): first the two
 * pictures go, then the name is cut short, then only icons are left, the name
 * a picture of its room, and at the very narrowest in two rows. What is projected before them follows by the same
 * container, `room-switcher`, to an icon.
 */
@Component({
    selector: 'app-room-switcher',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'close($event)' },
    imports: [HudIconComponent, RoomIconComponent, LibGameButtonDirective, LibGameSearchComponent, PmdDialogScrollDirective],
    template: `
        @if (!titled()) {
        <div class="bar" role="group" [attr.aria-label]="t('packRooms.list')">
            <!-- The way out of these rooms, where there is one. -->
            <ng-content select="[roomSwitcherStart]" />
            <button type="button" libGameBtn variant="secondary" data-testid="room-back" [attr.aria-label]="t('packRooms.roomBack', { name: label(before()) })" (click)="go(before())">
                <app-hud-icon name="chevron-left" />
                @if (picture(before()); as picture) {
                    <img [src]="picture" alt="" />
                }
            </button>
            <button #name type="button" libGameBtn variant="secondary" class="name" data-testid="room-all" [attr.aria-expanded]="open()" (click)="flip()">
                <span class="word" data-testid="room-name">{{ label(selected()) }}</span>
                @if (picture(selected()); as picture) {
                    <img class="stands-in" [src]="picture" alt="" />
                } @else {
                    <app-room-icon class="stands-in" name="plan" />
                }
                <app-hud-icon [name]="open() ? 'chevron-up' : 'chevron-down'" />
            </button>
            <button type="button" libGameBtn variant="secondary" data-testid="room-on" [attr.aria-label]="t('packRooms.roomOn', { name: label(after()) })" (click)="go(after())">
                @if (picture(after()); as picture) {
                    <img [src]="picture" alt="" />
                }
                <app-hud-icon name="chevron-right" />
            </button>
        </div>
        }
        @if (open()) {
            <section class="gallery" [attr.aria-label]="t('packRooms.list')">
                <lib-game-search class="search" data-testid="room-search" [label]="t('packRooms.searchRooms')" [clearLabel]="t('packRooms.clearSearch')" [(value)]="query" />
                <p class="note" [class.sr-only]="kinds().length > 0" role="status">{{ kinds().length ? '' : t('packRooms.noRoom') }}</p>
                <div #kindsAt class="kinds" appPmdDialogScroll>
                    @for (kind of kinds(); track kind.key) {
                        <div role="group" [attr.aria-label]="kind.name">
                            <h3 class="kind">{{ kind.name }}</h3>
                            <div class="tiles">
                                @for (set of kind.sets; track set.id) {
                                    <button type="button" libGameBtn variant="secondary" class="tile" [attr.data-room]="set.id" [attr.aria-pressed]="set.id === selected().id" (click)="go(set)">
                                        @if (picture(set); as picture) {
                                            <img [src]="picture" alt="" loading="lazy" />
                                        }
                                        <span>{{ label(set) }}</span>
                                    </button>
                                }
                            </div>
                        </div>
                    }
                </div>
            </section>
        }
    `,
    styles: [
        `
            :host { position: absolute; inset: var(--ui-space-3); display: flex; flex-direction: column; align-items: center; gap: var(--ui-space-2); pointer-events: none; z-index: 3; container: room-switcher / inline-size; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; --lib-game-btn-padding: 2px 4px; --lib-game-btn-min-height: var(--ui-target-min); --hud-icon-size: var(--ui-icon-sm); --room-icon-size: var(--ui-icon-sm); }
            button { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .bar { display: flex; gap: 3px; padding: 3px; box-sizing: border-box; max-width: 100%; border-radius: var(--ui-radius-md); background: var(--pmd-place-panel); pointer-events: auto; }
            .bar > * { flex: none; }
            .bar button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
            .bar .name { flex: 0 1 auto; min-width: 0; }
            .word { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .bar .stands-in { display: none; }
            .bar img { width: 30px; height: 21px; object-fit: cover; border-radius: 2px; }
            @container room-switcher (max-width: 340px) { .bar button:not(.name) img { display: none; } }
            @container room-switcher (max-width: 170px) {
                /* Out of sight, and still what the button is called. */
                .word { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }
                .bar .stands-in { display: inline-flex; }
            }
            @container room-switcher (max-width: 150px) { .bar .name { flex: none; } .bar .name app-hud-icon { display: none; } .bar .stands-in { width: 20px; object-fit: cover; } }
            /* The view dragged as narrow as it goes, at the largest size: two rows of two. */
            @container room-switcher (max-width: 120px) { .bar { flex-wrap: wrap; justify-content: center; } }
            .gallery { flex: 0 1 auto; min-height: 0; width: min(100%, 420px); display: flex; flex-direction: column; gap: var(--ui-space-2); box-sizing: border-box; padding: var(--ui-space-3); border-radius: var(--ui-radius-md); background: var(--pmd-place-card); pointer-events: auto; }
            .search { display: flex; }
            .note { margin: 0; }
            .kinds { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--ui-space-3); }
            .kind { margin: 0 0 var(--ui-space-1); font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 4px; }
            .tile > * { display: block; }
            .tile img { width: 100%; aspect-ratio: 10 / 7; object-fit: cover; border-radius: 2px; background: #0a0c14; }
        `,
    ],
})
export class RoomSwitcherComponent {
    readonly rooms = input.required<readonly PackRoomSet[]>();
    /** Opened by the dialog's title, on a phone: only the pictures are over the view then. */
    readonly titled = input(false);
    /** The pictures went away with the focus in them, for a title to take it back. */
    readonly closed = output<void>();
    readonly selected = input.required<PackRoomSet>();
    readonly picked = output<PackRoomSet>();

    readonly open = signal(false);
    protected readonly query = signal('');
    protected readonly picture = roomPicture;
    private readonly name = viewChild<string, ElementRef<HTMLElement>>('name', { read: ElementRef });
    private readonly kindsAt = viewChild<string, ElementRef<HTMLElement>>('kindsAt', { read: ElementRef });
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly dialogs = inject(DialogService);
    private readonly translations = inject(TranslationService);
    private readonly at = computed(() => this.rooms().findIndex(({ id }) => id === this.selected().id));
    protected readonly before = computed(() => this.beside(-1));
    protected readonly after = computed(() => this.beside(1));
    protected readonly kinds = computed(() => {
        const words = this.query().trim().toLowerCase().split(/\s+/).filter(Boolean);
        const kinds = new Map<string, PackRoomSet[]>();
        for (const set of this.rooms()) {
            const label = this.label(set).toLowerCase();
            if (!words.every(word => label.includes(word))) continue;
            // The homes and the design rooms are the player's own: together, first.
            const key = (set.parts[0].home || set.parts[0].yard) && !set.picture ? 'packRooms.own' : set.parts.length > 1 ? 'packRooms.joined' : set.labelKey;
            kinds.set(key, [...(kinds.get(key) ?? []), set]);
        }
        return [...kinds].map(([key, sets]) => ({ key, name: this.t(key), sets }));
    });

    constructor() {
        // While the pictures are up a controller walks them, and its B puts them away, not the dialog.
        effect(onCleanup => {
            if (this.open()) onCleanup(this.dialogs.claimInput({ element: this.host.nativeElement, cancel: () => this.shut() }));
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected label(set: PackRoomSet): string {
        return roomLabel((key, params) => this.t(key, params), set);
    }

    private beside(by: -1 | 1): PackRoomSet {
        const rooms = this.rooms();
        return rooms[(this.at() + by + rooms.length) % rooms.length];
    }

    protected go(set: PackRoomSet): void {
        this.shut();
        this.picked.emit(set);
    }

    close(event: Event): void {
        if (!this.open()) return;
        event.preventDefault();
        event.stopPropagation();
        this.shut();
    }

    /** Open it at the room on show, not at the top of the list. */
    flip(): void {
        this.open.update(open => !open);
        if (!this.open()) return;
        afterNextRender(() => {
            const kinds = this.kindsAt()?.nativeElement;
            const tile = kinds?.querySelector<HTMLElement>('[aria-pressed="true"]');
            if (!kinds || !tile) return;
            // The dialog is magnified: what is measured on screen is not in the list's own pixels.
            const [to, from] = [tile.getBoundingClientRect(), kinds.getBoundingClientRect()];
            const zoom = from.height / Math.max(1, kinds.offsetHeight);
            kinds.scrollTop += (to.top - from.top - (from.height - to.height) / 2) / (zoom || 1);
            // The title is not beside the pictures: whoever opened them by keys or a controller is taken there.
            if (this.titled()) tile.focus({ preventScroll: true });
        }, { injector: this.injector });
    }

    /** The list goes with whatever had focus in it: focus returns to the button that opened it. */
    private shut(): void {
        if (!this.open()) return;
        this.open.set(false);
        this.name()?.nativeElement.focus({ preventScroll: true });
        this.closed.emit();
    }
}
