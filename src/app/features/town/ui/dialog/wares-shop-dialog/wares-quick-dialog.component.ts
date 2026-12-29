import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { LIB_GAME_CHOICE, LibGameButtonDirective, LibGameScrollStripComponent, LibGameStepperComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { LOOKS_ROOM, QUICK_TABS, QuickWares, type QuickOutcome, type QuickTab, type QuickWare } from './quick-wares';
import { WareArtComponent } from './ware-art.component';
import { WaresCounter } from './wares-counter';
import { WaresPreviewDialogComponent, type WaresPreviewData } from './wares-preview-dialog.component';
import { WaresSale } from './wares-sale';

const TAB_LABELS: Readonly<Record<QuickTab, string>> = {
    furniture: 'packRooms.wares.quick.furniture',
    outfits: 'packRooms.wares.shelf.outfits',
    emotes: 'packRooms.wares.shelf.emotes',
    ground: 'packRooms.wares.shelf.ground',
    seeds: 'packRooms.wares.quick.seeds',
    sell: 'story.shop.tab.sell',
    buyback: 'story.shop.tab.buyback',
};

/**
 * Sudowoodo's quick shop: all he sells and buys, on shelves of pictures
 * (owner 2026-12-29: "like a real shop, not a plain table"). Things are
 * ticked, one by one or a room at a time, and one press at the foot pays for
 * all of it; the foot always says what the player has. What is for sale and
 * how it is paid for is `QuickWares`. No 3D is here: only the preview panel
 * fetches any.
 */
@Component({
    selector: 'app-wares-quick-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [WaresSale, WaresCounter, QuickWares],
    imports: [...LIB_GAME_CHOICE, LibGameButtonDirective, LibGameScrollStripComponent, LibGameStepperComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective, NgTemplateOutlet, OnlineUnavailableComponent, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent, PmdTabStripComponent, RoomIconComponent, WareArtComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('packRooms.wares.menu.quick')" [size]="phone() ? 'screen' : 'full'" scroll="child" [class.covered]="covered()">
            <div class="head" pmdDialogHeader data-pmd-frame-split>
                <h2 class="title">{{ t('packRooms.wares.menu.quick') }}</h2>
                <app-pmd-tab-strip #strip="pmdTabStrip" class="tabs" overflow="scroll" [tabs]="tabs()" [selected]="shop.tab()" [ariaLabel]="t('packRooms.wares.menu.quick')" (selectedChange)="open($event)" />
            </div>
            <app-pmd-scroll-shell class="shell" fill>
                <div #shelf class="shelf" role="tabpanel" appPmdDialogScroll [id]="strip.panelId(shop.tab())" [attr.aria-labelledby]="strip.tabId(shop.tab())">
                    @if (shop.tab() === 'furniture' && shop.rooms().length) {
                        <div class="aisle">
                            <div class="rooms" libRovingToolbar [attr.aria-label]="t('packRooms.wares.shelf.today')">
                                <lib-game-scroll-strip [prevLabel]="t('packRooms.decor.actsBack')" [nextLabel]="t('packRooms.decor.actsOn')">
                                    @for (room of shop.rooms(); track room.id) {
                                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="room" [attr.data-room]="room.id" [attr.aria-pressed]="shop.room()?.id === room.id" (click)="shop.goTo(room.id)">
                                            <img alt="" width="32" height="32" decoding="async" [src]="room.picture" (error)="hide($event)" />{{ room.name }}
                                        </button>
                                    }
                                </lib-game-scroll-strip>
                            </div>
                            @if (shop.room()?.id !== looks) {
                                <button type="button" libGameBtn variant="secondary" class="whole" data-testid="quick-room" [attr.aria-pressed]="shop.wholeRoom()" (click)="shop.takeRoom()"><app-room-icon name="several" />{{ t('packRooms.wares.quick.room') }}</button>
                            }
                        </div>
                    }
                    @if (note(); as words) {
                        @if (closed() && !shop.counter.isOnline) {
                            <app-online-unavailable />
                        } @else {
                            <p class="note" role="status" data-testid="quick-note">{{ words }}</p>
                            @if (closed() || shop.missing()) {
                                <button type="button" libGameBtn data-testid="quick-retry" (click)="retry()">{{ t('packRooms.wares.retry') }}</button>
                            }
                        }
                    }
                    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- a grid of controls: keydown is delegated from the focused one -->
                    <ul class="wares" data-pmd-arrow-owner (keydown)="onArrow($event)">
                        @for (ware of shop.shown(); track ware.id) {
                            @let count = shop.countOf(ware);
                            <li class="ware" [class.on]="count > 0" [attr.data-ware]="ware.id">
                                <div class="line">
                                    @if (ware.most > 0 && ware.closed === null) {
                                        <label libGameChoice class="pick">
                                            <input type="checkbox" libGameCheckbox [checked]="count > 0" (change)="shop.toggle(ware)" />
                                            <ng-container [ngTemplateOutlet]="about" [ngTemplateOutletContext]="{ $implicit: ware }" />
                                        </label>
                                    } @else {
                                        <div class="pick still"><ng-container [ngTemplateOutlet]="about" [ngTemplateOutletContext]="{ $implicit: ware }" /></div>
                                    }
                                    <button type="button" libGameBtn variant="ghost" class="look" data-control="look" [attr.aria-label]="t('packRooms.wares.quick.look', { name: ware.name })" (click)="preview(ware)"><app-room-icon name="view" /></button>
                                </div>
                                @if (ware.most === 0 && ware.closed === null) {
                                    <button type="button" libGameBtn variant="secondary" class="choose" data-control="choose" (click)="choose(ware)">{{ t('story.camp.ware.browse') }}<span class="sr-only">{{ ware.name }}</span></button>
                                }
                                @if (count > 0 && ware.most > 1) {
                                    <lib-game-stepper class="many" [value]="count" (valueChange)="shop.take(ware, $event)" [min]="0" [max]="ware.most" [label]="t('packRooms.wares.whole.amount', { name: ware.name })" [decreaseLabel]="t('story.storage.qty.less')" [increaseLabel]="t('story.storage.qty.more')" [spinbuttonAttrs]="spinbuttonAttrs" />
                                }
                            </li>
                        }
                    </ul>
                </div>
            </app-pmd-scroll-shell>
            <div pmdDialogFooter class="till">
                <p class="notice" role="status" data-testid="quick-notice" [class.failed]="failed()">{{ said() }}</p>
                <p class="sums">
                    <span class="purse" data-testid="quick-purse">{{ shop.sale.purse() }}</span>
                    @if (shop.tab() !== 'ground' && shop.lines().length) {
                        <span data-testid="quick-count">{{ t('packRooms.wares.quick.ticked', { count: shop.number(shop.copies()) }) }}</span>
                        <span class="total" data-testid="quick-total">{{ t(shop.way() === 'sell' ? 'packRooms.wares.quick.get' : 'packRooms.wares.whole.total', { price: shop.number(shop.total()) }) }}</span>
                    }
                </p>
                @if (shop.tab() !== 'ground') {
                    <div class="ways">
                        @if (shop.lines().length) {
                            <button type="button" libGameBtn variant="secondary" data-testid="quick-untick" (click)="untick()">{{ t('packRooms.wares.quick.untick') }}</button>
                        }
                        <button #pay type="button" libGameBtn class="pay" data-testid="quick-pay" [attr.aria-disabled]="!shop.ready() || null" (click)="settle()"><app-room-icon name="buy" />{{ payText() }}</button>
                    </div>
                }
            </div>
            <ng-template #about let-ware>
                <app-ware-art [ware]="ware" [counter]="shop.counter" />
                <span class="words">
                    <span class="name">{{ ware.name }}</span>
                    <span class="price">{{ t('packRooms.wares.price', { price: shop.number(ware.price) }) }}</span>
                    <span class="facts">
                        @for (fact of factsOf(ware); track $index) {
                            <span>{{ fact }}</span>
                        }
                    </span>
                    @if (ware.closed ?? (shop.noSpace().has(ware.id) ? noSpaceText : null); as why) {
                        <span class="why">{{ why }}</span>
                    }
                </span>
            </ng-template>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            app-pmd-dialog-frame { font-size: max(var(--ui-text-floor, 0px), 12px); line-height: 1.3; }
            /* Not read through the panel over it, which lets a little through; still there to have the focus back. */
            .covered { opacity: 0; }
            p, ul { margin: 0; padding: 0; }
            button { font-size: inherit; line-height: 1.2; --lib-game-btn-min-height: var(--ui-target-min); }
            .head { display: flex; align-items: center; gap: var(--ui-space-4); }
            .tabs { flex: 1 1 0; min-width: 0; }
            .shell { flex: 1 1 0; min-height: 0; }
            .shelf { height: 100%; box-sizing: border-box; overflow-y: auto; display: flex; flex-direction: column; align-items: flex-start; gap: var(--ui-space-3); }
            .shelf > * { flex: none; max-width: 100%; }
            .aisle { align-self: stretch; display: flex; flex-direction: column; align-items: flex-start; gap: var(--ui-space-3); }
            /* A phone held sideways has the height for the wares or for these, one above the other. */
            @media (max-height: 480px) { .aisle { flex-direction: row; align-items: center; } .aisle .rooms { flex: 1 1 0; min-width: 0; align-self: auto; } .aisle .room { padding-inline: 10px; } .aisle img { display: none; } .aisle .whole { flex: none; } }
            .rooms { align-self: stretch; max-width: 100%; --lib-game-btn-padding: 3px 8px 3px 3px; }
            .room { flex: none; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
            .room img { width: 28px; height: 28px; border-radius: 3px; object-fit: contain; background: rgb(255 255 255 / 0.1); }
            .whole { display: inline-flex; align-items: center; gap: 6px; --room-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 4px 12px; }
            .note { color: var(--pmd-info); }
            .wares { align-self: stretch; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 178px), 1fr)); gap: var(--ui-space-2); }
            .ware { display: flex; flex-direction: column; min-width: 0; box-sizing: border-box; padding: 3px; border: 1px solid rgb(168 192 255 / 0.28); border-radius: var(--ui-radius-md); background: linear-gradient(160deg, rgb(255 255 255 / 0.09), rgb(255 255 255 / 0.03)); list-style: none; }
            .on { border-color: var(--pmd-gold); background: linear-gradient(160deg, rgb(255 215 106 / 0.2), rgb(255 215 106 / 0.05)); }
            .line { display: flex; align-items: center; gap: 2px; }
            .pick { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--ui-space-3); --lib-game-choice-padding: 2px 4px; }
            .still { min-height: 44px; padding: 2px 4px; }
            .words { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
            .price, .purse, .total { color: var(--pmd-gold); }
            .facts { display: flex; flex-wrap: wrap; column-gap: var(--ui-space-3); color: rgb(255 255 255 / 0.8); font-size: max(var(--ui-text-floor, 0px), 11px); }
            .why { color: var(--pmd-warn); font-size: max(var(--ui-text-floor, 0px), 11px); }
            .look { flex: none; min-width: max(var(--ui-target-min), 28px); --room-icon-size: 18px; --lib-game-btn-padding: 4px; }
            .choose { align-self: stretch; --lib-game-btn-padding: 4px 8px; }
            .many { align-self: flex-end; }
            .till { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--ui-space-2) var(--ui-space-4); }
            .notice { flex: 1 0 100%; color: var(--pmd-ok); }
            .notice:empty { display: none; }
            .notice.failed { color: var(--pmd-warn); }
            .sums { flex: 1 1 auto; display: flex; flex-wrap: wrap; gap: 0 var(--ui-space-4); }
            .ways { flex: 0 1 auto; display: flex; gap: var(--ui-space-2); margin-inline-start: auto; --lib-game-btn-padding: 6px 12px; }
            .pay { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 96px; --room-icon-size: var(--ui-icon-sm); }
        `,
    ],
})
export class WaresQuickDialogComponent {
    protected readonly shop = inject(QuickWares);
    protected readonly phone = inject(PmdPointerMediaService).phone;
    private readonly dialogs = inject(DialogService);
    private readonly translations = inject(TranslationService);
    private readonly shelf = viewChild.required<ElementRef<HTMLElement>>('shelf');
    private readonly pay = viewChild<string, ElementRef<HTMLElement>>('pay', { read: ElementRef });

    protected readonly looks = LOOKS_ROOM;
    /** The dialog walk leaves Up and Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = { 'data-pmd-arrow-owner': true } as const;
    protected readonly noSpaceText = this.t('packRooms.wares.quick.noSpace');
    /** The preview panel is over it. */
    protected readonly covered = signal(false);
    /** The last word of a window that was opened from here. */
    private readonly windowSaid = signal('');

    protected readonly tabs = computed<readonly PmdTab<QuickTab>[]>(() => QUICK_TABS.map(key => ({ key, label: this.t(TAB_LABELS[key]), badge: this.shop.ticked(key) || undefined })));
    /** The shelf that is open needs the day's stock, which cannot be had. */
    protected readonly closed = computed(() => this.shop.counter.state() === 'closed' && ['outfits', 'ground', 'seeds'].includes(this.shop.tab()));
    /** What is said in place of an empty shelf; '' while there is something on it. */
    protected readonly note = computed(() => {
        const tab = this.shop.tab();
        if (tab === 'furniture' && this.shop.missing()) return this.t('packRooms.wares.counterFailed');
        if (this.shop.shown().length) return '';
        if (this.closed()) return this.t('story.shop.wares.closed');
        if (tab === 'furniture') return this.t('packRooms.wares.counterComing');
        if (this.shop.counter.state() === 'loading') return this.t('packRooms.wares.counterComing');
        return tab === 'outfits' || tab === 'ground' ? this.shop.counter.empty('wardrobe') : tab === 'seeds' ? '' : this.shop.counter.empty(tab);
    });
    protected readonly payText = computed(() => {
        const verb = this.t(this.shop.way() === 'sell' ? 'story.market.action.sell' : 'packRooms.wares.buy');
        if (!this.shop.lines().length || this.shop.busy()) return verb;
        if (this.shop.noSpace().size) return this.t('packRooms.wares.whole.tooMany', { count: this.shop.noSpace().size });
        return this.shop.short() ? this.t('packRooms.wares.whyNot.money', { short: this.shop.number(this.shop.short()) }) : verb;
    });
    protected readonly failed = computed(() => !!this.shop.outcome()?.left.length);
    /** How the last press went, in a line. */
    protected readonly said = computed(() => {
        const outcome = this.shop.outcome();
        if (!outcome) return this.windowSaid();
        const { way, done, left } = outcome;
        if (!done.length) return left[0]?.why ?? '';
        if (left.length) return this.partOf(outcome);
        const count = this.shop.number(done.reduce((all, line) => all + line.count, 0));
        if (way !== 'sell') return this.t('packRooms.wares.quick.bought', { count });
        return this.t('packRooms.wares.quick.sold', { count, price: this.shop.number(done.reduce((all, line) => all + line.count * line.ware.price, 0)) });
    });

    constructor() {
        this.shop.start();
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected factsOf({ facts, owned }: QuickWare): readonly string[] {
        return [facts, owned ? this.t('packRooms.wares.have', { count: this.shop.number(owned) }) : ''].filter(Boolean);
    }

    /** Everything that was bought or sold, by name and number, and everything that was not. */
    private partOf({ way, done, left }: QuickOutcome): string {
        const names = (lines: QuickOutcome['done']): string => lines.map(({ ware, count }) => (count > 1 ? `${ware.name} ×${count}` : ware.name)).join(', ');
        return this.t(way === 'sell' ? 'packRooms.wares.quick.soldPart' : 'packRooms.wares.quick.boughtPart', { done: names(done), left: names(left), why: left[0].why });
    }

    protected open(tab: QuickTab): void {
        this.windowSaid.set('');
        this.shop.outcome.set(null);
        this.shop.tab.set(tab);
        this.shelf().nativeElement.scrollTop = 0;
    }

    protected hide({ target }: Event): void {
        (target as HTMLElement).hidden = true;
    }

    protected retry(): void {
        if (this.shop.missing()) void this.shop.read();
        else void this.shop.counter.retry();
    }

    protected preview(ware: QuickWare): void {
        const wares = this.shop.shown();
        this.covered.set(true);
        this.dialogs.open<WaresPreviewDialogComponent, WaresPreviewData, QuickWare>(WaresPreviewDialogComponent, { data: { shop: this.shop, wares, at: wares.indexOf(ware) } })
            .closed.subscribe(chosen => {
                this.covered.set(false);
                if (chosen) void this.choose(chosen);
            });
    }

    protected async choose({ id }: QuickWare): Promise<void> {
        this.windowSaid.set(await this.shop.counter.openWindow(id));
        this.shop.outcome.set(null);
    }

    protected untick(): void {
        this.shop.untick();
        // The button that was pressed goes.
        this.pay()?.nativeElement.focus();
    }

    protected async settle(): Promise<void> {
        await this.shop.settle();
        const outcome = this.shop.outcome();
        if (!outcome?.done.length || !outcome.left.length) return;
        // Money was spent, and not on everything: said where it cannot be missed.
        await this.dialogs.confirm(
            { title: this.t(outcome.way === 'sell' ? 'packRooms.wares.quick.soldPartTitle' : 'packRooms.wares.quick.boughtPartTitle'), body: this.partOf(outcome), confirmLabel: this.t('packRooms.converted.ok'), notice: true },
            { disableClose: false },
        );
    }

    /** Up and Down go to the thing above or below, on the same one of its buttons; Left and Right to the next button. */
    protected onArrow(event: KeyboardEvent): void {
        const by = ({ ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 } as const)[event.key];
        const on = event.target as HTMLElement;
        if (!by || event.defaultPrevented) return;
        const upright = event.key === 'ArrowUp' || event.key === 'ArrowDown';
        // The number under a ticked thing has Up and Down.
        if (upright && on.getAttribute('role') === 'spinbutton') return;
        const list = event.currentTarget as HTMLElement;
        const stops = [...list.querySelectorAll<HTMLElement>('input, button, [role="spinbutton"]')].filter(stop => stop.tabIndex >= 0);
        event.preventDefault();
        event.stopPropagation();
        let next: HTMLElement | undefined;
        if (upright) {
            const wares = [...list.children] as HTMLElement[];
            const from = on.closest<HTMLElement>('.ware')!;
            const here = from.getBoundingClientRect();
            const past = wares.filter(ware => (by === 1 ? ware.getBoundingClientRect().top >= here.bottom - 1 : ware.getBoundingClientRect().bottom <= here.top + 1));
            // The nearest row that way, and in it the one straight above or below.
            const off = (ware: HTMLElement): number => {
                const { top, left } = ware.getBoundingClientRect();
                return Math.abs(top - here.top) * 1000 + Math.abs(left - here.left);
            };
            const [to] = past.sort((a, b) => off(a) - off(b));
            const same = on.dataset['control'];
            next = to && ((same ? to.querySelector<HTMLElement>(`[data-control="${same}"]`) : null) ?? to.querySelector<HTMLElement>('input, button') ?? undefined);
        } else next = stops[stops.indexOf(on) + by];
        if (next) {
            next.focus();
            return;
        }
        // The walk goes on from the end of the shelf.
        (by === 1 ? stops.at(-1) : stops[0])?.focus();
        this.dialogs.walkFocus(by);
    }
}
