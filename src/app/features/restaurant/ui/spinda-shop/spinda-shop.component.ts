import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent, type PmdTab } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import {
    CAFE_COSMETIC_SLOTS,
    MILESTONES,
    type CafeCosmeticDef,
    type MilestoneDef,
    type QuestDef,
} from '../../config/restaurant-quests.config';
import { cafeLevel } from '../../lib/economy/restaurant-records';
import { questRows, resolveQuestReward, type QuestRow } from '../../lib/economy/restaurant-quests';
import { cafeCosmeticsFor, cafeStyle, ownsCafeCosmetic } from '../../lib/economy/restaurant-rewards';
import {
    accessoryKey,
    cosmeticKey,
    milestoneKey,
    questKey,
    questParams,
    slotKey,
} from '../summary/restaurant-summary.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * How Spinda's board closes when it asks for more: "show me the records"
 * (the scene's dialog). Nothing more is the frame's X or Escape, which
 * close with undefined (#3392).
 */
export type SpindaShopChoice = 'records';

type SpindaTab = 'quests' | 'milestones' | 'cosmetics';

/**
 * Spinda's board (doc 45 §16.4): today's three quests and their claims, the
 * café's milestones, and her cosmetics shop — awning, tablecloth and sign,
 * bought with Poké and kept forever.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome with the one tab strip every
 * tabbed dialog uses (LB/RB, the keyboard's own cue, touch). Every action is
 * one button, so keyboard, pad and touch reach it the same way. Every rule
 * is in `restaurant-quests.ts` / `restaurant-rewards.ts` and every write in
 * `RestaurantRecordsService`; this component reads the record signal and
 * says what happened in a live region.
 */
@Component({
    selector: 'app-spinda-shop',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent, PmdTabStripComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.reward.boardTitle')">
            <h2 class="title" pmdDialogHeader>{{ t('story.restaurant.reward.boardTitle') }}</h2>
            <p class="head" pmdDialogHeader>
                {{ t('story.restaurant.reward.level', { level: level() }) }} ·
                {{ t('story.restaurant.cosmetic.purse', { money: money() }) }}
            </p>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                [ariaLabel]="t('story.restaurant.reward.tabs')" />

            @for (key of tabKeys; track key) { @if (tab() === key) {
            <div class="pane" role="tabpanel" [id]="strip.panelId(key)" [attr.aria-labelledby]="strip.tabId(key)">
                @switch (key) {
                    @case ('quests') {
                        <p class="hint">{{ t('story.restaurant.quest.intro') }}</p>
                        <ul class="rows">
                            @for (row of quests(); track row.def.id) {
                                <li class="row">
                                    <div class="what">
                                        <span>{{ questText(row.def) }}</span>
                                        <span class="note">
                                            {{ t('story.restaurant.quest.progress', { at: row.progress, n: row.def.target }) }}
                                            ·
                                            @if (rewardItemId(row.def); as itemId) {
                                                <app-item-icon class="item-icon" [itemId]="itemId" />
                                            }
                                            {{ rewardText(row.def) }}
                                        </span>
                                    </div>
                                    @if (row.claimed) {
                                        <span class="done">{{ t('story.restaurant.quest.claimed') }}</span>
                                    } @else {
                                        <button
                                            type="button"
                                            libGameBtn variant="secondary"
                                            [disabled]="!row.done || busy()"
                                            (click)="claim(row)">
                                            {{ t(row.done ? 'story.restaurant.quest.claim' : 'story.restaurant.quest.notYet') }}
                                        </button>
                                    }
                                </li>
                            }
                        </ul>
                    }
                    @case ('milestones') {
                        <ul class="rows">
                            @for (m of milestones; track m.id) {
                                <li class="row" [class.locked]="!hasMilestone(m.id)">
                                    <div class="what">
                                        <span>{{ t(milestoneKey(m.id)) }}</span>
                                        <span class="note">
                                            @for (f of m.furniture; track f.itemId) {
                                                <app-item-icon class="item-icon" [itemId]="f.itemId" />
                                            }
                                            {{ milestoneGives(m) }}
                                        </span>
                                    </div>
                                    <span class="done">{{
                                        t(hasMilestone(m.id) ? 'story.restaurant.reward.earned' : 'story.restaurant.reward.locked')
                                    }}</span>
                                </li>
                            }
                        </ul>
                    }
                    @case ('cosmetics') {
                        @for (slot of slots; track slot) {
                            <h3>{{ t(slotKey(slot)) }}</h3>
                            <ul class="rows">
                                @for (c of cosmeticsFor(slot); track c.id) {
                                    <li class="row">
                                        <span class="swatch" aria-hidden="true" [style.background]="swatch(c)"></span>
                                        <div class="what">
                                            <span>{{ t(cosmeticKey(c.id)) }}</span>
                                            @if (!owns(c)) {
                                                <span class="note">{{ t('story.restaurant.cosmetic.price', { money: c.price }) }}</span>
                                            }
                                        </div>
                                        @if (wearing(c)) {
                                            <span class="done">{{ t('story.restaurant.cosmetic.wearing') }}</span>
                                        } @else if (owns(c)) {
                                            <button type="button" libGameBtn variant="secondary" [disabled]="busy()" (click)="wear(c)">
                                                {{ t('story.restaurant.cosmetic.wear') }}
                                            </button>
                                        } @else {
                                            <button
                                                type="button"
                                                libGameBtn variant="secondary"
                                                [disabled]="busy() || money() < c.price"
                                                (click)="buy(c)">
                                                {{ t('story.restaurant.cosmetic.buy') }}
                                            </button>
                                        }
                                    </li>
                                }
                            </ul>
                        }
                    }
                }
            </div>
            } }

            <p class="status" role="status" aria-live="polite">{{ status() }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="close('records')">
                    {{ t('story.restaurant.reward.records') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(540px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .title {
                margin: 0 0 4px;
                font-size: 18px;
            }
            .head,
            .hint,
            .status {
                margin: 0;
                font-size: 12px;
                line-height: 1.4;
            }
            .status:empty {
                display: none;
            }
            .pane {
                display: grid;
                gap: 6px;
                font-size: 13px;
                line-height: 1.4;
                padding-top: 6px;
            }
            h3 {
                margin: 4px 0 0;
                font-size: 14px;
                font-weight: normal;
                color: var(--pmd-gold, #f8d030);
            }
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                gap: 4px;
            }
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 4px 6px;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }
            .row.locked {
                opacity: 0.65;
                border-style: dashed;
            }
            .what {
                flex: 1;
                display: grid;
            }
            .note {
                font-size: 12px;
                opacity: 0.8;
            }
            /* Decoration beside the item's name, on the text's own line. */
            .item-icon {
                display: inline-flex;
                width: 18px;
                height: 18px;
                margin-right: 4px;
                vertical-align: middle;
            }
            .done {
                color: var(--pmd-gold, #f8d030);
                font-size: 12px;
            }
            .swatch {
                width: 22px;
                height: 22px;
                border-radius: 3px;
                border: 1px solid rgba(0, 0, 0, 0.5);
                flex: none;
            }
            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class SpindaShopComponent {
    private readonly dialogRef = inject<DialogRef<SpindaShopChoice>>(DialogRef);
    private readonly records = inject(RestaurantRecordsService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly serverClock = inject(ServerClock);

    protected readonly tabKeys: readonly SpindaTab[] = ['quests', 'milestones', 'cosmetics'];
    protected readonly slots = CAFE_COSMETIC_SLOTS;
    protected readonly milestones = MILESTONES;
    protected readonly milestoneKey = milestoneKey;
    protected readonly cosmeticKey = cosmeticKey;
    protected readonly slotKey = slotKey;

    protected readonly tab = signal<SpindaTab>('quests');
    protected readonly money = signal(0);
    protected readonly busy = signal(false);
    protected readonly status = signal('');
    /** The game day the board was opened on — a board left open past the rollover keeps its day. */
    private readonly dayKey = this.serverClock.gameDay();

    protected readonly record = this.records.record;
    protected readonly level = computed(() => cafeLevel(this.record().xp));
    protected readonly quests = computed(() => questRows(this.record(), this.dayKey));
    protected readonly style = computed(() => cafeStyle(this.record()));

    protected readonly tabs = computed<PmdTab<SpindaTab>[]>(() => {
        const claimable = this.quests().filter(row => row.done && !row.claimed).length;
        return [
            {
                key: 'quests',
                label: this.t('story.restaurant.reward.tab.quests'),
                ...(claimable > 0 ? { badge: claimable } : {}),
            },
            { key: 'milestones', label: this.t('story.restaurant.reward.tab.milestones') },
            { key: 'cosmetics', label: this.t('story.restaurant.reward.tab.cosmetics') },
        ];
    });

    constructor() {
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        await this.records.load().catch(() => undefined);
        const profile = await this.save.getProfile().catch(() => null);
        if (profile) this.money.set(profile.money);
    }

    protected questText(def: QuestDef): string {
        return this.t(questKey(def.id), questParams(def, this.dayKey));
    }

    protected rewardText(def: QuestDef): string {
        const reward = resolveQuestReward(def, this.record(), this.dayKey);
        switch (reward.kind) {
            case 'poke':
                return this.t('story.restaurant.quest.rewardPoke', { money: reward.amount });
            case 'record':
                return this.t('story.restaurant.quest.rewardRecord');
            case 'item':
                return this.t('story.restaurant.quest.rewardItem', {
                    item: this.itemName(reward.itemId),
                    qty: reward.qty,
                });
        }
    }

    /** The item a quest hands over, for its picture; null for Poké or a record. */
    protected rewardItemId(def: QuestDef): string | null {
        const reward = resolveQuestReward(def, this.record(), this.dayKey);
        return reward.kind === 'item' ? reward.itemId : null;
    }

    protected hasMilestone(id: string): boolean {
        return (this.record().milestones ?? []).includes(id);
    }

    protected milestoneGives(m: MilestoneDef): string {
        const names = [
            ...m.furniture.map(f => (f.qty > 1 ? `${this.itemName(f.itemId)} ×${f.qty}` : this.itemName(f.itemId))),
            ...m.accessories.map(id => this.t(accessoryKey(id))),
        ];
        return this.t('story.restaurant.reward.gives', { items: names.join(', ') });
    }

    protected cosmeticsFor(slot: CafeCosmeticDef['slot']): CafeCosmeticDef[] {
        return cafeCosmeticsFor(slot);
    }

    protected owns(c: CafeCosmeticDef): boolean {
        return ownsCafeCosmetic(this.record(), c.id);
    }

    protected wearing(c: CafeCosmeticDef): boolean {
        return this.style()[c.slot].id === c.id;
    }

    /** The swatch: the two colours side by side (awning stripes, cloth, sign board and lettering). */
    protected swatch(c: CafeCosmeticDef): string {
        const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
        return 'linear-gradient(90deg, ' + hex(c.colours[0]) + ' 50%, ' + hex(c.colours[1]) + ' 50%)';
    }

    protected async claim(row: QuestRow): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        const result = await this.records.claimQuest(row.def.id);
        this.busy.set(false);
        if (!result.ok) {
            this.status.set(this.t('story.restaurant.quest.claimFailed'));
            return;
        }
        const reward = result.reward;
        this.status.set(
            reward.kind === 'poke'
                ? this.t('story.restaurant.quest.gotPoke', { money: result.paid })
                : reward.kind === 'record'
                  ? this.t('story.restaurant.quest.gotRecord')
                  : this.t('story.restaurant.quest.gotItem', { item: this.itemName(reward.itemId), qty: reward.qty }),
        );
        await this.refresh();
    }

    protected async buy(c: CafeCosmeticDef): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        const result = await this.records.buyCosmetic(c.id);
        this.busy.set(false);
        const name = this.t(cosmeticKey(c.id));
        this.status.set(
            result.ok
                ? this.t('story.restaurant.cosmetic.bought', { name })
                : result.reason === 'poor'
                  ? this.t('story.restaurant.cosmetic.poor')
                  : this.t('story.restaurant.cosmetic.failed'),
        );
        await this.refresh();
    }

    protected async wear(c: CafeCosmeticDef): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        const result = await this.records.wearCosmetic(c.id);
        this.busy.set(false);
        const name = this.t(cosmeticKey(c.id));
        this.status.set(
            result.ok ? this.t('story.restaurant.cosmetic.worn', { name }) : this.t('story.restaurant.cosmetic.failed'),
        );
    }

    protected close(choice: SpindaShopChoice): void {
        this.dialogRef.close(choice);
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
