import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { By } from '@angular/platform-browser';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameMenuComponent } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JuiceBarDialogComponent } from './juice-bar-dialog.component';
import type { JuiceBarPile } from './juice-bar.model';
import { SaveService, type BagRow } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import {
    StatItemFeedService,
    type StatItemFeedOutcome,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import { enText } from '../../../../../../testing/en-pack';

/**
 * Spinda's Café juice bar at the component level, against the REAL en.json:
 * a row is the words a player picks by, so a stub dictionary would pass
 * with the copy deleted. The feed is a stand-in here; its rules are
 * `stat-item-feed.service.spec.ts`'s, over the real save.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = enText(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
    },
};

const member = (id: string, species: string, partySlot: number, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species,
    dexNo: 1,
    level: 12,
    xp: 0,
    moves: ['Tackle'],
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-12-09T00:00:00.000Z',
    ...extra,
});

interface Internals {
    itemOptions(): { label: string; description?: string; value?: number; disabled?: boolean }[];
    memberOptions(): { label: string; description?: string; value?: string; disabled?: boolean; refused?: boolean }[];
    notice(): string;
    pile(): JuiceBarPile | null;
    qty: { (): number; set(value: number): void };
    onItem(event: { index: number; option: { label: string; value?: number; disabled?: boolean } }): void;
    onMember(event: { index: number; option: { label: string; value?: string; disabled?: boolean; refused?: boolean } }): void;
    feedTo(memberId: string): Promise<StatItemFeedOutcome | undefined>;
    choose(pile: JuiceBarPile): void;
    loaded: Promise<void>;
}

interface Stock {
    bag: BagRow[];
    storage: { itemId: string; qty: number; lockedQty: number }[];
    roster: PmdRosterEntry[];
}

function open(stock: Stock, outcome?: (qty: number) => StatItemFeedOutcome) {
    const state = structuredClone(stock);
    const feed = vi.fn(async (memberId: string, itemId: string, source: string, opts: { qty?: number } = {}) => {
        const qty = opts.qty ?? 1;
        if (source === 'bag') {
            const row = state.bag.find(r => r.itemId === itemId);
            if (row) row.qty -= qty;
            state.bag = state.bag.filter(r => r.qty > 0);
        } else {
            const row = state.storage.find(r => r.itemId === itemId);
            if (row && source === 'storage') row.qty -= qty;
            if (row && source === 'storageLocked') row.lockedQty -= qty;
        }
        return outcome?.(qty) ?? ({ kind: 'refused', reason: 'missing' } as const);
    });
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    getBag: async () => state.bag.map(row => ({ ...row })),
                    getStorage: async () => state.storage.map(row => ({ ...row })),
                    getRoster: async () => state.roster.map(row => ({ ...row })),
                },
            },
            { provide: StatItemFeedService, useValue: { feed } },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(JuiceBarDialogComponent);
    const component = fixture.componentInstance as unknown as Internals;
    const el = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        component,
        el,
        feed,
        close,
        async ready() {
            await component.loaded;
            await fixture.whenStable();
            fixture.detectChanges();
        },
        /** Pick the item list's row whose label starts with `label`. */
        pickItem(label: string) {
            const options = component.itemOptions();
            const index = options.findIndex(option => option.label.startsWith(label));
            if (index < 0) throw new Error(`no item row ${label}: ${options.map(o => o.label).join(' | ')}`);
            component.onItem({ index, option: options[index] });
            fixture.detectChanges();
        },
    };
}

afterEach(() => TestBed.resetTestingModule());

const roster = [
    member('boxed', 'Abra', -1, { level: 30 }),
    member('partner', 'Bulbasaur', 1, { statBoosts: { atk: 3 } }),
    member('leader', 'Charmander', 0, { level: 100 }),
];

describe('juice bar dialog — the item list', () => {
    it('lists every pile the bar can blend from the bag and storage, with its count and where it is', async () => {
        const ui = open({
            bag: [
                { itemId: 'protein', qty: 2, stickyQty: 0 },
                { itemId: 'oran_berry', qty: 5, stickyQty: 0 },
                { itemId: 'joy_seed', qty: 1, stickyQty: 0 },
            ],
            storage: [
                { itemId: 'protein', qty: 4, lockedQty: 1 },
                { itemId: 'doom_seed', qty: 3, lockedQty: 0 },
            ],
            roster,
        });
        await ui.ready();
        const options = ui.component.itemOptions();
        // A berry and a Doom Seed are not on the menu.
        expect(options.map(option => option.label)).toEqual(['Joy Seed ×1', 'Protein ×2', 'Protein ×4', 'Protein ×1']);
        expect(options.map(option => option.description)).toEqual([
            'in your bag · raises the level by 1',
            'in your bag · raises Attack by 1',
            'in storage · raises Attack by 1',
            'locked in storage · raises Attack by 1',
        ]);
        const text = ui.el.textContent ?? '';
        expect(text).toContain('Juice Bar');
        expect(text).toContain('Protein ×4');
        // Each row's second line is drawn, not only announced.
        const facts = [...ui.el.querySelectorAll('.row-fact')].map(node => node.textContent?.trim());
        expect(facts).toContain('locked in storage · raises Attack by 1');
    });

    it('says there is nothing to blend, in a row that cannot be picked', async () => {
        const ui = open({ bag: [{ itemId: 'apple', qty: 3, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        const options = ui.component.itemOptions();
        expect(options).toHaveLength(1);
        expect(options[0].disabled).toBe(true);
        expect(options[0].label).toBe(enText('story.restaurant.juice_bar.empty'));
    });

    it('closes with B or Escape (the menu\'s back) and with the X, from either step, with nothing', async () => {
        const ui = open({ bag: [{ itemId: 'protein', qty: 1, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        const back = () => ui.fixture.debugElement.query(By.directive(LibGameMenuComponent)).componentInstance.back.emit();
        back();
        expect(ui.close).toHaveBeenCalledWith();
        ui.close.mockClear();
        ui.pickItem('Protein');
        back();
        expect(ui.close).toHaveBeenCalledWith();
        ui.close.mockClear();
        ui.el.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        expect(ui.close).toHaveBeenCalledWith();
    });
});

describe('juice bar dialog — who drinks it', () => {
    it('lists the roster party first, each with the boost so far for a vitamin, and Other items goes back', async () => {
        const ui = open({ bag: [{ itemId: 'protein', qty: 1, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.pickItem('Protein');
        const options = ui.component.memberOptions();
        expect(options.map(option => option.value)).toEqual(['leader', 'partner', 'boxed']);
        expect(options[1].label).toBe('Bulbasaur  Lv. 12 (party)');
        expect(options[1].description).toBe('Attack +3 so far');
        expect(options[2].description).toBe('Attack +0 so far');
        // No cap on a vitamin: nobody is refused.
        expect(options.some(option => option.refused)).toBe(false);
        expect(ui.el.textContent).toContain('Who drinks the Protein juice?');
        expect(ui.el.textContent).toContain('1 left in your bag');
        ui.fixture.detectChanges();
        expect([...ui.el.querySelectorAll('.row-fact')].map(node => node.textContent?.trim())).toEqual([
            'Attack +0 so far',
            'Attack +3 so far',
            'Attack +0 so far',
        ]);

        const back = [...ui.el.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Other items');
        back!.click();
        ui.fixture.detectChanges();
        expect(ui.component.pile()).toBeNull();
        expect(ui.el.textContent).not.toContain('Other items');
    });

    it('a seed shows the level it reaches, and a Pokémon at Lv. 100 is listed but says why on press', async () => {
        const ui = open({ bag: [{ itemId: 'golden_seed', qty: 2, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.pickItem('Golden Seed');
        const options = ui.component.memberOptions();
        const leader = options.find(option => option.value === 'leader')!;
        expect(leader.refused).toBe(true);
        expect(leader.description).toBe('already at Lv. 100');
        expect(options.find(option => option.value === 'boxed')!.description).toBe('Lv. 30 → 35');

        ui.component.onMember({ index: 0, option: leader });
        ui.fixture.detectChanges();
        expect(ui.feed).not.toHaveBeenCalled();
        expect(ui.component.notice()).toBe(
            'Charmander is already at Lv. 100, so the Golden Seed would do nothing. Nothing was used.',
        );
        expect(ui.el.querySelector('[role="status"]')?.textContent).toContain('already at Lv. 100');
        // A seed is one at a time: two of them still get no stepper.
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
    });

    it('a feed says what rose and every move learned, stays open and re-reads the pile', async () => {
        const ui = open(
            { bag: [], storage: [{ itemId: 'joy_seed', qty: 2, lockedQty: 0 }], roster },
            () => ({
                kind: 'leveled',
                name: 'Abra',
                itemId: 'joy_seed',
                levelBefore: 30,
                levelAfter: 31,
                learned: ['Teleport'],
                replaced: [],
                kept: [],
            }),
        );
        await ui.ready();
        ui.pickItem('Joy Seed');
        await ui.component.feedTo('boxed');
        ui.fixture.detectChanges();
        expect(ui.feed).toHaveBeenCalledWith('boxed', 'joy_seed', 'storage', {});
        expect(ui.component.notice()).toBe(
            'Abra drank the Joy Seed juice. Its level rose from 30 to 31! Abra learned Teleport!',
        );
        expect(ui.el.querySelector('[role="status"]')?.textContent).toContain('Abra learned Teleport!');
        expect(ui.close).not.toHaveBeenCalled();
        expect(ui.el.textContent).toContain('1 left in storage');
    });

    it('a vitamin pile over one gets the stepper, and a press feeds that many in one go', async () => {
        const ui = open(
            { bag: [{ itemId: 'calcium', qty: 5, stickyQty: 0 }], storage: [], roster },
            qty => ({ kind: 'boosted', name: 'Bulbasaur', itemId: 'calcium', stat: 'spAtk', eaten: qty, amount: qty }),
        );
        await ui.ready();
        ui.pickItem('Calcium');
        expect(ui.el.querySelector('app-gummi-qty')).not.toBeNull();
        ui.component.qty.set(5);
        await ui.component.feedTo('partner');
        ui.fixture.detectChanges();
        expect(ui.feed).toHaveBeenCalledWith('partner', 'calcium', 'bag', { qty: 5 });
        expect(ui.component.notice()).toBe(
            'Bulbasaur drank 5 Calcium juices. Sp. Atk rose by 5! That was the last Calcium in your bag.',
        );
        // The pile is empty: no stepper, every row out of reach.
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
        expect(ui.component.memberOptions().every(option => option.disabled)).toBe(true);
    });

    it('a single vitamin, or a Life Seed pile of one, gets no stepper', async () => {
        const ui = open({ bag: [{ itemId: 'life_seed', qty: 1, stickyQty: 0 }], storage: [{ itemId: 'life_seed', qty: 3, lockedQty: 0 }], roster });
        await ui.ready();
        ui.pickItem('Life Seed ×1');
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
        expect(ui.component.memberOptions()[0].description).toBe('Max HP +0 so far');
        ui.component.choose({ itemId: 'life_seed', source: 'storage', count: 3 });
        ui.fixture.detectChanges();
        expect(ui.el.querySelector('app-gummi-qty')).not.toBeNull();
    });

    it('a refusal from the feed says why and spends nothing', async () => {
        const ui = open({ bag: [{ itemId: 'zinc', qty: 1, stickyQty: 0 }], storage: [], roster }, () => ({
            kind: 'refused',
            reason: 'stale',
        }));
        await ui.ready();
        ui.pickItem('Zinc');
        await ui.component.feedTo('partner');
        expect(ui.component.notice()).toBe("Bulbasaur's level or moves changed meanwhile. The Zinc wasn't used. Try again.");
    });
});
