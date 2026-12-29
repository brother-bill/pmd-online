import { Injectable, inject } from '@angular/core';

import type { ShopDialogData } from '../../../../../core/dialogs/shop.dialog';
import { AssetService } from '../../../../../core/services/asset.service';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { WATERING_CAN_ID } from '../../../../../shared/config/item-registry';
import { warePicture } from '../../../../../shared/config/pack-assets';
import { campPicture } from '../../../../../shared/config/pack-seasons.config';
import { CAMP_WARE_ID, TERRAIN_WARE_ID, waresCategory, type ShopStockEntry, type WaresCategory } from '../../../../../shared/config/shops/shop.config';
import type { FriendAreaSlug } from '../../../../../shared/lib/camp-housing/camps.config';
import { ZONE_REGISTRY } from '../../../../../shared/config/zones/zone-registry';
import { isFlowerRow } from '../../../../../shared/config/flower-genetics';
import { cropOf } from '../../../../../shared/config/crops.config';
import { ShopCounter } from '../kecleon-shop-dialog/shop-counter';

/** Four Friend Areas as unlike each other as there are, for the card that sells all of them. */
const AREAS_SHOWN: readonly FriendAreaSlug[] = ['beau-plains', 'mushroom-forest', 'waterfall-lake', 'crater'];
/** The packs' watering can. */
const CAN_WARE = '10/R10_Watering_Can_1';

/** One copy bought, or what stopped it, in the counter's own words. */
export type CounterSale = { readonly ok: true } | { readonly ok: false; readonly why: string };

/**
 * Sudowoodo's counter with nobody drawing it: what is no furniture, for the
 * quick shop to list and to sell. Every sale is the counter's own
 * (`ShopCounter`), one copy at a time.
 */
@Injectable()
export class WaresCounter extends ShopCounter {
    readonly state = this.counter.asReadonly();
    readonly purse = this.money.asReadonly();
    readonly speaker = this.shownOn;
    readonly carried = this.held.asReadonly();
    readonly sellable = this.pricedBag;
    readonly returnable = this.buyback.asReadonly();
    readonly isOnline = this.online;
    private readonly clock = inject(GAME_CLOCK);
    private readonly assets = inject(AssetService);

    constructor() {
        super();
        this.openCounter();
    }

    protected override openedWith(): ShopDialogData {
        return { kind: 'wares' };
    }

    /** What is on one of its shelves; the emotes need no stock of the day's. */
    on(category: WaresCategory): readonly ShopStockEntry[] {
        if (this.counter() !== 'open' && category !== 'emotes') return [];
        return this.buyable().filter(({ itemKey }) => waresCategory(itemKey) === category);
    }

    /** A bed or its seeds is bought as often as is wanted; a hat, an emote or a can once. */
    isMany({ itemKey }: ShopStockEntry): boolean {
        return isFlowerRow(itemKey) || !!cropOf(itemKey);
    }

    nameOf(itemKey: string): string {
        return this.rowName(itemKey);
    }

    readonly artOf = (itemKey: string): 'emote' | 'icon' | 'worn' | 'glyph' =>
        this.isEmote(itemKey) ? 'emote' : this.previewFor(itemKey) ? 'worn' : this.hasIcon(itemKey) ? 'icon' : 'glyph';

    drawing = (itemKey: string) => this.previewFor(itemKey);
    worn = (itemKey: string) => this.pieceFor(itemKey);
    bloom = (itemKey: string) => this.flowerOf(itemKey);
    /** The pictures there are of a ware that is no item's: the camps as they look this week, some of the Friend Areas, the plain can. */
    pictures = (itemKey: string): readonly string[] => {
        if (itemKey === TERRAIN_WARE_ID) return this.terrains.options().flatMap(({ id }) => campPicture(id, this.clock.gameDay()) ?? []);
        if (itemKey === CAMP_WARE_ID) return AREAS_SHOWN.map(slug => this.assets.getAssetUrl(ZONE_REGISTRY.find(zone => zone.slug === slug)!.image));
        // Its icon is a bottle; the copper and the gold one have their own.
        return itemKey === WATERING_CAN_ID ? [warePicture(CAN_WARE)!] : [];
    };
    glyph = (itemKey: string): string => this.glyphFor(itemKey);
    noIcon = (itemKey: string): void => this.iconFailed(itemKey);
    empty = (key: 'wardrobe' | 'emotes' | 'buyback' | 'sell'): string =>
        this.say(({ wardrobe: 'story.shop.wardrobe.empty', emotes: 'story.shop.emotes.empty', buyback: 'story.shop.buyback.empty', sell: 'story.shop.sell_empty.wares' } as const)[key]);

    /** Ask for the day's stock again. */
    async retry(): Promise<void> {
        const answer = await this.waresStock.reload();
        if (!this.destroyRef.destroyed && answer.state !== 'closed') await this.reloadWares(answer);
    }

    /** Buy one press's worth of a ware that is on the shelf now. */
    async buyOne(itemKey: string): Promise<CounterSale> {
        const entry = this.buyable().find(each => each.itemKey === itemKey);
        return this.said(entry ? await this.buy(entry) : false);
    }

    async sellOne(itemKey: string): Promise<CounterSale> {
        const row = this.pricedBag().find(({ itemId }) => itemId === itemKey);
        return this.said(row ? await this.sell(row) : false);
    }

    async returnOne(itemKey: string): Promise<CounterSale> {
        const row = this.buyback().find(({ itemId }) => itemId === itemKey);
        return this.said(row ? await this.buyBack(row) : false);
    }

    /** The ground and the Friend Areas are chosen, and paid for, in a window of their own. Answers its last word. */
    async openWindow(itemKey: string): Promise<string> {
        this.notice.set('');
        if (itemKey === CAMP_WARE_ID) await this.openFriendAreas();
        else await this.buyGround();
        return this.notice();
    }

    /** After the last of a purchase: a first watering can has a guide to it. */
    settle(): void {
        if (this.plantingGuideDue) this.offerPlantingGuide();
    }

    private said(ok: boolean): CounterSale {
        const why = this.notice();
        this.notice.set('');
        return ok ? { ok } : { ok, why };
    }
}
