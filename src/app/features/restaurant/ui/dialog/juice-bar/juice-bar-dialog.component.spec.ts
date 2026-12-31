import { boostLimit } from '../../../../../shared/lib/permanent-boosts/boost-limits';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JuiceBarDialogComponent } from './juice-bar-dialog.component';
import type { JuiceBarPile } from './juice-bar.model';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService, type BagRow } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import {
    StatItemFeedService,
    type StatItemFeedOutcome,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import { GummiFeedService, type GummiFeedOutcome } from '../../../../dungeon/services/gummi-feed/gummi-feed.service';
import { BerryJuiceService, type BerryJuiceOutcome } from '../../../services/berry-juice/berry-juice.service';
import type { BerryPile } from '../../../lib/berry-juice/berry-juice';
import { enText } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';

/**
 * Spinda's Café juice bar at the component level, against the REAL en.json:
 * a tile is the words and symbols a player picks by, so a stub dictionary
 * would pass with the copy deleted. The feeds are stand-ins here; their
 * rules are `stat-item-feed.service.spec.ts`'s and the Gummi feed's
 * (`gummi-feed.service.spec.ts`, `gummi-feed.spec.ts`), over the real save.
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

/** No art lookups leave the spec: every species draws the face's "?". */
const portraits = {
    getManifest: async () => null,
    preloadTraits: async () => undefined,
    buildImageUrl: () => '',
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

interface Detail {
    label: string;
    title: string;
    sub: string;
    description: string;
    kind?: string;
}

interface Internals {
    notice(): string;
    pile(): JuiceBarPile | null;
    qty: { (): number; set(value: number): void };
    itemDetail(): Detail | null;
    memberDetail(): Detail | null;
    memberCursor: { set(value: number): void };
    setMixed(key: string, count: number): void;
    berryRoom(): number;
    feedTo(memberId: string): Promise<StatItemFeedOutcome | GummiFeedOutcome | BerryJuiceOutcome | undefined>;
    choose(pile: JuiceBarPile): void;
    loaded: Promise<void>;
}

interface Stock {
    bag: BagRow[];
    storage: { itemId: string; qty: number; lockedQty: number }[];
    roster: PmdRosterEntry[];
    /** Berries the day still takes; a full day when absent. */
    dayLeft?: number;
}

/**
 * The IQ one Gummi gives in these specs: +5 to a Bulbasaur (a Grass Gummi's
 * own type), nothing to a Glitch (no species data), +3 to anyone else.
 */
const gummiGain = (entry: PmdRosterEntry) => (entry.species === 'Bulbasaur' ? 5 : entry.species === 'Glitch' ? 0 : 3);

function open(
    stock: Stock,
    outcome?: (qty: number) => StatItemFeedOutcome,
    gummiOutcome?: (qty: number) => GummiFeedOutcome,
) {
    const state = structuredClone(stock);
    const spend = (itemId: string, source: string, qty: number) => {
        if (source === 'bag') {
            const row = state.bag.find(r => r.itemId === itemId);
            if (row) row.qty -= qty;
            state.bag = state.bag.filter(r => r.qty > 0);
        } else {
            const row = state.storage.find(r => r.itemId === itemId);
            if (row && source === 'storage') row.qty -= qty;
            if (row && source === 'storageLocked') row.lockedQty -= qty;
        }
    };
    const feed = vi.fn(async (memberId: string, itemId: string, source: string, opts: { qty?: number } = {}) => {
        const qty = opts.qty ?? 1;
        spend(itemId, source, qty);
        return outcome?.(qty) ?? ({ kind: 'refused', reason: 'missing' } as const);
    });
    const feedGummis = vi.fn(async (memberId: string, itemId: string, source: string, asked: number) => {
        const result = gummiOutcome?.(asked) ?? ({ kind: 'refused', reason: 'missing' } as const);
        if (result.kind === 'fed') spend(itemId, source, result.eaten);
        return result;
    });
    const drink = vi.fn(async (memberId: string, mix: readonly BerryPile[]): Promise<BerryJuiceOutcome> => {
        const used = mix.reduce((sum, part) => sum + part.count, 0);
        for (const part of mix) spend(part.itemId, part.source, part.count);
        state.dayLeft = (state.dayLeft ?? 30) - used;
        return { kind: 'drank', name: memberId, used, gain: used / 3, iq: used / 3, skills: [] };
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
            { provide: GummiFeedService, useValue: { feed: feedGummis, gainFor: gummiGain } },
            { provide: BerryJuiceService, useValue: { drink, leftToday: async () => state.dayLeft ?? 30 } },
            { provide: TranslationService, useValue: transStub },
            // The shelf's key hint reads ngx-translate directly.
            { provide: TranslateService, useValue: transStub },
            { provide: PortraitLoaderService, useValue: portraits },
            { provide: DialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(JuiceBarDialogComponent);
    const component = fixture.componentInstance as unknown as Internals;
    const el = fixture.nativeElement as HTMLElement;
    const ui = {
        fixture,
        component,
        el,
        feed,
        feedGummis,
        drink,
        close,
        async ready() {
            await component.loaded;
            await fixture.whenStable();
            fixture.detectChanges();
        },
        /** The item tiles, as a player sees them. */
        itemTiles() {
            return [...el.querySelectorAll<HTMLButtonElement>('button.tile.item')];
        },
        /** The roster tiles, as a player sees them. */
        memberTiles() {
            return [...el.querySelectorAll<HTMLButtonElement>('button.tile.member')];
        },
        /** Press the item tile whose name starts with `name` (the nth such, for two piles of one item). */
        pickItem(name: string, nth = 0) {
            const tiles = ui.itemTiles().filter(tile => tile.querySelector('.name')?.textContent?.trim().startsWith(name));
            if (!tiles[nth]) throw new Error(`no item tile ${name}: ${ui.itemTiles().map(t => t.getAttribute('aria-label')).join(' | ')}`);
            tiles[nth].click();
            fixture.detectChanges();
        },
        /** Put the roster cursor on this Pokémon (a focus, as the grid's arrows do). */
        pointAt(id: string) {
            const tile = ui.memberTiles().find(candidate => candidate.dataset['memberId'] === id);
            if (!tile) throw new Error(`no roster tile ${id}`);
            tile.dispatchEvent(new FocusEvent('focus'));
            fixture.detectChanges();
        },
        give() {
            return el.querySelector<HTMLButtonElement>('button.give');
        },
    };
    return ui;
}

afterEach(() => TestBed.resetTestingModule());

const roster = [
    member('boxed', 'Abra', -1, { level: 30 }),
    member('partner', 'Bulbasaur', 1, { statBoosts: { atk: 3 }, favorite: true }),
    member('leader', 'Charmander', 0, { level: 100 }),
];

const most = (species: string) => boostLimit(species, 'atk');

const text = (node: Element | null | undefined) => node?.textContent?.trim() ?? '';

describe('juice bar dialog — the item shelf', () => {
    it('draws every pile the bar can blend as a tile: icon, count badge, source glyph and the effect as a chip', async () => {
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
        const tiles = ui.itemTiles();
        // A berry and a Doom Seed are not on the menu.
        expect(tiles.map(tile => tile.getAttribute('aria-label'))).toEqual([
            'Joy Seed ×1, in your bag · raises the level by 1',
            'Protein ×2, in your bag · raises Attack by 1',
            'Protein ×4, in storage · raises Attack by 1',
            'Protein ×1, locked in storage · raises Attack by 1',
        ]);
        expect(tiles.map(tile => text(tile.querySelector('.detail')))).toEqual([
            '▲ Lv. +1',
            '▲ Attack +1',
            '▲ Attack +1',
            '▲ Attack +1',
        ]);
        expect(tiles.map(tile => text(tile.querySelector('.qty')))).toEqual(['×1', '×2', '×4', '×1']);
        expect(tiles.map(tile => text(tile.querySelector('.mark')))).toEqual(['🎒', '🎒', '📦', '🔒']);
        // Each tile draws the item's own bag icon.
        expect(tiles.every(tile => tile.querySelector('app-item-icon') !== null)).toBe(true);
        // The locked bin is the shelf's gold locked tile, beside its glyph and words.
        expect(tiles.map(tile => tile.classList.contains('locked'))).toEqual([false, false, false, true]);
        expect(text(ui.el.querySelector('h2.title'))).toBe('Juice Bar');
    });

    it('names a pile in Spanish on its tile, in its label and in the pane', async () => {
        TestBed.overrideProvider(TranslationService, { useValue: { instant: esInstant } });
        const ui = open({ bag: [{ itemId: 'protein', qty: 2, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        const [tile] = ui.itemTiles();
        expect(text(tile.querySelector('.name'))).toBe('Proteína');
        expect(tile.getAttribute('aria-label')).toMatch(/^Proteína ×2, en tu bolsa/);
        expect(ui.component.itemDetail()?.title).toBe('Proteína');
    });

    it('the pane tells the cursor pile in words: where it is, how many, what it does', async () => {
        const ui = open({ bag: [{ itemId: 'calcium', qty: 3, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        expect(ui.component.itemDetail()).toEqual({
            label: 'What the Calcium juice does',
            kind: 'In your bag',
            title: 'Calcium',
            sub: '×3 · raises Sp. Atk by 1 each',
            description: 'It raises Sp. Atk for good, just as it would in a dungeon.',
        });
        expect(text(ui.el.querySelector('.panel-title'))).toBe('Calcium');
        expect(text(ui.el.querySelector('.panel-kind'))).toBe('In your bag');
    });

    it('opens with focus on the first pile, not the frame\'s X', async () => {
        const ui = open({ bag: [{ itemId: 'zinc', qty: 1, stickyQty: 0 }, { itemId: 'iron', qty: 1, stickyQty: 0 }], storage: [], roster });
        document.body.appendChild(ui.el);
        try {
            await ui.ready();
            await ui.fixture.whenStable();
            expect(document.activeElement).toBe(ui.itemTiles()[0]);
        } finally {
            ui.el.remove();
        }
    });

    it('steps back from the pane to the pile it shows on Escape', async () => {
        const ui = open({ bag: [{ itemId: 'zinc', qty: 1, stickyQty: 0 }, { itemId: 'iron', qty: 1, stickyQty: 0 }], storage: [], roster });
        document.body.appendChild(ui.el);
        try {
            await ui.ready();
            await ui.fixture.whenStable();
            ui.itemTiles()[1].focus();
            ui.fixture.detectChanges();
            // The pane has no button here; its text takes focus once it scrolls.
            const pane = ui.el.querySelector<HTMLElement>('.panel-body')!;
            pane.tabIndex = 0;
            pane.focus();
            expect(document.activeElement).toBe(pane);
            pane.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await ui.fixture.whenStable();
            expect(document.activeElement).toBe(ui.itemTiles()[1]);
            expect(ui.close).not.toHaveBeenCalled();
        } finally {
            ui.el.remove();
        }
    });

    it('says there is nothing to blend in the empty grid, with no pane', async () => {
        const ui = open({ bag: [{ itemId: 'apple', qty: 3, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        expect(ui.itemTiles()).toHaveLength(0);
        expect(text(ui.el.querySelector('.cell.empty'))).toBe(enText('story.restaurant.juice_bar.empty'));
        expect(ui.component.itemDetail()).toBeNull();
        expect(ui.el.querySelector('.panel')).toBeNull();
    });

    it('closes with the X, from either step, with nothing', async () => {
        const ui = open({ bag: [{ itemId: 'protein', qty: 1, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.el.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        expect(ui.close).toHaveBeenCalledWith();
        ui.close.mockClear();
        ui.pickItem('Protein');
        ui.el.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        expect(ui.close).toHaveBeenCalledWith();
    });
});

describe('juice bar dialog — who drinks it', () => {
    it('draws the roster party first as portrait tiles, each with the boost so far, and Other items goes back', async () => {
        const ui = open({ bag: [{ itemId: 'protein', qty: 1, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.pickItem('Protein');
        const tiles = ui.memberTiles();
        expect(tiles.map(tile => tile.dataset['memberId'])).toEqual(['leader', 'partner', 'boxed']);
        expect(tiles.map(tile => text(tile.querySelector('.name')))).toEqual(['Charmander', 'Bulbasaur', 'Abra']);
        expect(tiles.map(tile => text(tile.querySelector('.detail')))).toEqual([
            `Attack 0/${most('Charmander')}`,
            `Attack 3/${most('Bulbasaur')}`,
            `Attack 0/${most('Abra')}`,
        ]);
        expect(tiles[1].getAttribute('aria-label')).toBe(`Bulbasaur  Lv. 12 (party), Attack boost: 3 of ${most('Bulbasaur')}`);
        // The register's face: a portrait with the level badge, and the star of a favorite.
        const face = tiles[1].querySelector('app-pokemon-icon')!;
        expect(text(face.querySelector('.level'))).toBe('Lv12');
        expect(face.querySelector('.favorite')).not.toBeNull();
        // No cap on a vitamin: nobody is blocked.
        expect(tiles.some(tile => tile.classList.contains('blocked'))).toBe(false);
        expect(text(ui.el.querySelector('h2.title'))).toBe('Who drinks the Protein juice?');
        expect(ui.el.textContent).toContain('1 left in your bag');

        const back = [...ui.el.querySelectorAll<HTMLButtonElement>('button')].find(b => text(b) === 'Other items');
        back!.click();
        ui.fixture.detectChanges();
        expect(ui.component.pile()).toBeNull();
        expect(ui.el.textContent).not.toContain('Other items');
        expect(ui.itemTiles()).toHaveLength(1);
    });

    it('the pane names the cursor Pokémon, its role and the deciding fact, and Give says who', async () => {
        const ui = open({ bag: [{ itemId: 'protein', qty: 1, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.pickItem('Protein');
        ui.pointAt('partner');
        expect(ui.component.memberDetail()).toEqual({
            label: 'Bulbasaur and the Protein juice',
            kind: 'In your party',
            title: 'Bulbasaur',
            sub: `Lv. 12 · Attack boost: 3 of ${most('Bulbasaur')}`,
            description: 'It raises Attack for good, just as it would in a dungeon.',
        });
        expect(text(ui.give())).toBe('Give Bulbasaur the juice');
        expect(ui.give()!.getAttribute('aria-disabled')).toBeNull();
        ui.pointAt('leader');
        expect(ui.component.memberDetail()?.kind).toBe("Your team's leader");
        ui.pointAt('boxed');
        expect(ui.component.memberDetail()?.kind).toBeUndefined();
    });

    it('a press on a roster tile puts focus on the pane\'s Give', async () => {
        const ui = open({ bag: [{ itemId: 'joy_seed', qty: 1, stickyQty: 0 }], storage: [], roster });
        document.body.appendChild(ui.el);
        try {
            await ui.ready();
            ui.pickItem('Joy Seed');
            await ui.fixture.whenStable();
            const tile = ui.memberTiles().find(candidate => candidate.dataset['memberId'] === 'boxed')!;
            tile.click();
            ui.fixture.detectChanges();
            await ui.fixture.whenStable();
            expect(document.activeElement).toBe(ui.give());
            expect(text(ui.give())).toBe('Give Abra the juice');
        } finally {
            ui.el.remove();
        }
    });

    it('a seed shows the level it reaches, and a Pokémon at Lv. 100 is a blocked tile whose Give says why', async () => {
        const ui = open({ bag: [{ itemId: 'golden_seed', qty: 2, stickyQty: 0 }], storage: [], roster });
        await ui.ready();
        ui.pickItem('Golden Seed');
        const tiles = ui.memberTiles();
        const leader = tiles.find(tile => tile.dataset['memberId'] === 'leader')!;
        expect(leader.classList.contains('blocked')).toBe(true);
        expect(text(leader.querySelector('.detail'))).toBe('already at Lv. 100');
        expect(text(tiles.find(tile => tile.dataset['memberId'] === 'boxed')!.querySelector('.detail'))).toBe('Lv. 30 → 35');

        ui.pointAt('leader');
        expect(ui.component.memberDetail()?.description).toBe(
            'Charmander is already at Lv. 100, so the Golden Seed would do nothing.',
        );
        const give = ui.give()!;
        expect(give.getAttribute('aria-disabled')).toBe('true');
        give.click();
        ui.fixture.detectChanges();
        expect(ui.feed).not.toHaveBeenCalled();
        expect(ui.component.notice()).toBe(
            'Charmander is already at Lv. 100, so the Golden Seed would do nothing. Nothing was used.',
        );
        expect(ui.el.querySelector('[role="status"]')?.textContent).toContain('already at Lv. 100');
        // A seed is one at a time: two of them still get no stepper.
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
    });

    it('a Give feeds, says what rose and every move learned, stays open and re-reads the pile', async () => {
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
        ui.pointAt('boxed');
        ui.give()!.click();
        await vi.waitFor(() => expect(ui.component.notice()).not.toBe(''));
        ui.fixture.detectChanges();
        expect(ui.feed).toHaveBeenCalledWith('boxed', 'joy_seed', 'storage', {});
        expect(ui.component.notice()).toBe(
            'Abra drank the Joy Seed juice. Its level rose from 30 to 31! Abra learned Teleport!',
        );
        expect(ui.el.querySelector('[role="status"]')?.textContent).toContain('Abra learned Teleport!');
        expect(ui.close).not.toHaveBeenCalled();
        expect(ui.el.textContent).toContain('1 left in storage');
    });

    it('a vitamin pile over one gets the stepper, Give names the count, and a press feeds that many in one go', async () => {
        const ui = open(
            { bag: [{ itemId: 'calcium', qty: 5, stickyQty: 0 }], storage: [], roster },
            qty => ({ kind: 'boosted', name: 'Bulbasaur', itemId: 'calcium', stat: 'spAtk', asked: qty, eaten: qty, amount: qty }),
        );
        await ui.ready();
        ui.pickItem('Calcium');
        ui.pointAt('partner');
        expect(ui.el.querySelector('app-gummi-qty')).not.toBeNull();
        ui.component.qty.set(5);
        ui.fixture.detectChanges();
        expect(text(ui.give())).toBe('Give Bulbasaur 5 juices');
        await ui.component.feedTo('partner');
        ui.fixture.detectChanges();
        expect(ui.feed).toHaveBeenCalledWith('partner', 'calcium', 'bag', { qty: 5 });
        expect(ui.component.notice()).toBe(
            'Bulbasaur drank 5 Calcium juices. Sp. Atk rose by 5! That was the last Calcium in your bag.',
        );
        // The pile is empty: no stepper, every tile blocked, and Give says so.
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
        expect(ui.memberTiles().every(tile => tile.classList.contains('blocked'))).toBe(true);
        expect(ui.give()!.getAttribute('aria-disabled')).toBe('true');
        ui.give()!.click();
        expect(ui.feed).toHaveBeenCalledTimes(1);
        expect(ui.component.notice()).toBe("There's no Calcium left there. Nothing was used.");
    });

    it('a single vitamin, or a Life Seed pile of one, gets no stepper', async () => {
        const ui = open({ bag: [{ itemId: 'life_seed', qty: 1, stickyQty: 0 }], storage: [{ itemId: 'life_seed', qty: 3, lockedQty: 0 }], roster });
        await ui.ready();
        ui.pickItem('Life Seed');
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
        expect(text(ui.memberTiles()[0].querySelector('.detail'))).toBe(`Max HP 0/${boostLimit('Charmander', 'maxHp')}`);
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

/**
 * Gummis (owner 2026-12-12, #6337): fed here now, not at Chansey's register.
 * Same rule and the same summary as the register's feed (`GummiFeedService`),
 * in the bar's words.
 */
describe('juice bar dialog — Gummis', () => {
    const fed = (name: string, eaten: number, asked: number, extra: Partial<Extract<GummiFeedOutcome, { kind: 'fed' }>> = {}) =>
        (): GummiFeedOutcome => ({ kind: 'fed', name, eaten, asked, gain: eaten * 5, iq: eaten * 5, atCap: false, skills: [], ...extra });

    it('draws a Gummi pile as a tile that raises IQ, the loose bag copies only, and a flat Gummi says how much', async () => {
        const ui = open({
            bag: [
                { itemId: 'grass_gummi', qty: 4, stickyQty: 1 },
                { itemId: 'wonder_gummi', qty: 1, stickyQty: 0 },
            ],
            storage: [{ itemId: 'grass_gummi', qty: 0, lockedQty: 2 }],
            roster,
        });
        await ui.ready();
        const labels = ui.itemTiles().map(tile => tile.getAttribute('aria-label'));
        expect(labels).toEqual(
            expect.arrayContaining([
                'Grass Gummi ×3, in your bag · raises IQ (most for a Pokémon of its type)',
                'Grass Gummi ×2, locked in storage · raises IQ (most for a Pokémon of its type)',
                'Wonder Gummi ×1, in your bag · raises IQ by 15',
            ]),
        );
        expect(labels).toHaveLength(3);
        const wonder = ui.itemTiles().find(tile => tile.getAttribute('aria-label')!.startsWith('Wonder'))!;
        expect(text(wonder.querySelector('.detail'))).toBe('▲ IQ +15');
        const grass = ui.itemTiles().find(tile => tile.getAttribute('aria-label')!.startsWith('Grass'))!;
        expect(text(grass.querySelector('.detail'))).toBe('▲ IQ');
        grass.dispatchEvent(new FocusEvent('focus'));
        ui.fixture.detectChanges();
        expect(ui.component.itemDetail()).toEqual({
            label: 'What the Grass Gummi juice does',
            kind: 'In your bag',
            title: 'Grass Gummi',
            sub: '×3 · raises IQ (most for a Pokémon of its type) each',
            description: enText('story.restaurant.juice_bar.hint.iq'),
        });
    });

    it('each roster tile says the IQ now and what one gives it; the stepper\'s count moves where it ends up', async () => {
        const ui = open({ bag: [{ itemId: 'grass_gummi', qty: 6, stickyQty: 0 }], storage: [], roster: [
            ...roster.slice(0, 2),
            member('leader', 'Charmander', 0, { iq: 997 }),
        ] });
        await ui.ready();
        ui.pickItem('Grass Gummi');
        const tiles = ui.memberTiles();
        expect(tiles.map(tile => text(tile.querySelector('.detail')))).toEqual(['IQ 997 ▲3', 'IQ 0 ▲5', 'IQ 0 ▲3']);
        // Never refused at any IQ, as the register's feed never was.
        expect(tiles.some(tile => tile.classList.contains('blocked'))).toBe(false);
        expect(ui.el.querySelector('app-gummi-qty')).not.toBeNull();
        ui.pointAt('partner');
        expect(ui.component.memberDetail()?.sub).toBe('Lv. 12 · IQ 0 → 5 (+5 each)');
        expect(ui.component.memberDetail()?.description).toBe(enText('story.restaurant.juice_bar.hint.iq'));
        ui.component.qty.set(4);
        ui.fixture.detectChanges();
        expect(ui.component.memberDetail()?.sub).toBe('Lv. 12 · IQ 0 → 20 (+5 each)');
        expect(text(ui.give())).toBe('Give Bulbasaur 4 juices');
        // A handful stops at the cap: 997 + 3 is 999 after one.
        ui.pointAt('leader');
        expect(ui.component.memberDetail()?.sub).toBe('Lv. 12 · IQ 997 → 999 (+3 each)');
    });

    it('a Give feeds the count in one go and says what it came to, with the IQ skills learned', async () => {
        const ui = open(
            { bag: [{ itemId: 'grass_gummi', qty: 5, stickyQty: 0 }], storage: [], roster },
            undefined,
            fed('Bulbasaur', 3, 3, { skills: ['Status Checker'] }),
        );
        await ui.ready();
        ui.pickItem('Grass Gummi');
        ui.pointAt('partner');
        ui.component.qty.set(3);
        ui.fixture.detectChanges();
        // Several at once are asked about, and No spends none of them.
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValueOnce(false).mockResolvedValue(true);
        ui.give()!.click();
        await ui.fixture.whenStable();
        expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: "Give Bulbasaur Grass Gummi ×3? You can't take it back.", defaultTo: 'cancel' }));
        expect(ui.feedGummis).not.toHaveBeenCalled();
        ui.give()!.click();
        await vi.waitFor(() => expect(ui.component.notice()).not.toBe(''));
        ui.fixture.detectChanges();
        expect(ui.feedGummis).toHaveBeenCalledTimes(1);
        expect(ui.feedGummis).toHaveBeenCalledWith('partner', 'grass_gummi', 'bag', 3);
        expect(ui.feed).not.toHaveBeenCalled();
        expect(ui.component.notice()).toBe(
            'Bulbasaur drank 3 Grass Gummi juices. IQ +15 (now 15)! New IQ skill: Status Checker.',
        );
        expect(ui.el.textContent).toContain('2 left in your bag');
        expect(ui.close).not.toHaveBeenCalled();
    });

    it('a feed that reaches the cap stops there and says so, spending only what was eaten', async () => {
        const ui = open(
            { bag: [], storage: [{ itemId: 'grass_gummi', qty: 5, lockedQty: 0 }], roster },
            undefined,
            fed('Abra', 1, 5, { gain: 2, iq: 999, atCap: true }),
        );
        await ui.ready();
        ui.pickItem('Grass Gummi');
        ui.component.qty.set(5);
        await ui.component.feedTo('boxed');
        expect(ui.feedGummis).toHaveBeenCalledWith('boxed', 'grass_gummi', 'storage', 5);
        expect(ui.component.notice()).toBe(
            "Abra drank the Grass Gummi juice. IQ +2 (now 999)! It stopped after 1: its IQ can't go any higher.",
        );
        expect(ui.component.pile()?.count).toBe(4);
    });

    it('a Gummi that gives a Pokémon nothing is a blocked tile whose Give says why and spends nothing', async () => {
        const ui = open({ bag: [{ itemId: 'grass_gummi', qty: 1, stickyQty: 0 }], storage: [], roster: [member('odd', 'Glitch', 0)] });
        await ui.ready();
        ui.pickItem('Grass Gummi');
        const [tile] = ui.memberTiles();
        expect(tile.classList.contains('blocked')).toBe(true);
        ui.pointAt('odd');
        expect(ui.component.memberDetail()?.description).toBe('The Grass Gummi does nothing for Glitch.');
        ui.give()!.click();
        ui.fixture.detectChanges();
        expect(ui.feedGummis).not.toHaveBeenCalled();
        expect(ui.component.notice()).toBe('The Grass Gummi does nothing for Glitch. Nothing was used.');
    });
});

/** Berry juice (owner 2026-12-23, doc 45 §21): the mix is the player's, and so is every berry in it. */
describe('juice bar dialog — berry juice', () => {
    const stock = (extra: Partial<Stock> = {}): Stock => ({
        bag: [
            { itemId: 'cheri_berry', qty: 6, stickyQty: 2 },
            { itemId: 'protein', qty: 1, stickyQty: 0 },
        ],
        storage: [{ itemId: 'pecha_berry', qty: 40, lockedQty: 8 }],
        roster,
        ...extra,
    });
    const berryTiles = (ui: ReturnType<typeof open>) => [...ui.el.querySelectorAll<HTMLButtonElement>('button.tile.berry')];
    const next = (ui: ReturnType<typeof open>) => ui.el.querySelector<HTMLButtonElement>('button.next')!;
    const put = (ui: ReturnType<typeof open>, key: string, count: number) => {
        ui.component.setMixed(key, count);
        ui.fixture.detectChanges();
    };

    it('is one tile for every loose berry, and says how many the day still takes', async () => {
        const ui = open(stock({ dayLeft: 12 }));
        await ui.ready();
        expect(ui.itemTiles().map(tile => tile.getAttribute('aria-label'))).toEqual([
            'Berry juice ×44, in your bag and storage · every 3 raise IQ by 1',
            'Protein ×1, in your bag · raises Attack by 1',
        ]);
        expect(ui.component.itemDetail()).toMatchObject({ title: 'Berry juice', sub: '×44 · 12 of 30 left to blend today' });
        expect(ui.el.querySelector('.mark')?.textContent).not.toContain('🔒');
    });

    it('starts with nothing in the mix, and a press before three berries takes nothing', async () => {
        const ui = open(stock());
        await ui.ready();
        ui.pickItem('Berry juice');
        expect(berryTiles(ui).map(tile => tile.getAttribute('aria-label'))).toEqual([
            'Pecha Berry ×40, in storage, In the mix: 0',
            'Cheri Berry ×4, in your bag, In the mix: 0',
        ]);
        expect(text(ui.el.querySelector('.panel-desc'))).toBe('Nothing is in the mix yet. You can blend 30 more berries today, out of 30.');
        put(ui, 'cheri_berry:bag', 2);
        expect(next(ui).getAttribute('aria-disabled')).toBe('true');
        next(ui).click();
        ui.fixture.detectChanges();
        expect(ui.component.notice()).toBe('One juice takes 3 berries. Nothing was used.');
        expect(ui.memberTiles()).toHaveLength(0);
        expect(ui.drink).not.toHaveBeenCalled();
    });

    it('blends what was put in, counts it against the day and comes back to the mix', async () => {
        const ui = open(stock());
        await ui.ready();
        ui.pickItem('Berry juice');
        put(ui, 'pecha_berry:storage', 5);
        put(ui, 'cheri_berry:bag', 1);
        expect(text(next(ui))).toBe('Choose who drinks it (IQ +2)');
        next(ui).click();
        ui.fixture.detectChanges();
        expect(text(ui.el.querySelector('h2.title'))).toBe('Who drinks the berry juice?');
        expect(ui.memberTiles().map(tile => text(tile.querySelector('.detail')))).toEqual(['IQ 0 ▲2', 'IQ 0 ▲2', 'IQ 0 ▲2']);
        ui.pointAt('partner');
        ui.give()!.click();
        await vi.waitFor(() => expect(ui.component.notice()).not.toBe(''));
        ui.fixture.detectChanges();
        expect(ui.drink).toHaveBeenCalledWith('partner', [
            { itemId: 'pecha_berry', source: 'storage', count: 5 },
            { itemId: 'cheri_berry', source: 'bag', count: 1 },
        ]);
        expect(ui.component.notice()).toBe(
            'partner drank the berry juice. IQ +2 (now 2)! Berries used: 6. You can blend 24 more berries today, out of 30.',
        );
        expect(berryTiles(ui).map(tile => text(tile.querySelector('.qty')))).toEqual(['×35', '×3']);
        expect(text(ui.el.querySelector('.panel-desc'))).toContain('Nothing is in the mix yet.');
    });

    it('holds the mix to what the day has room for, and says a spare berry is not used', async () => {
        const ui = open(stock({ dayLeft: 9 }));
        await ui.ready();
        ui.pickItem('Berry juice');
        expect(ui.component.berryRoom()).toBe(9);
        put(ui, 'cheri_berry:bag', 4);
        expect(ui.component.berryRoom()).toBe(5);
        expect(text(ui.el.querySelector('.panel-desc'))).toContain('Whole mix: 4, for IQ +1. Not used: 1.');
    });

    it('on a full day every pile is blocked, with no stepper, and the press says when to come back', async () => {
        const ui = open(stock({ dayLeft: 0 }));
        await ui.ready();
        ui.pickItem('Berry juice');
        expect(berryTiles(ui).every(tile => tile.classList.contains('blocked'))).toBe(true);
        expect(ui.el.querySelector('app-gummi-qty')).toBeNull();
        next(ui).click();
        expect(ui.component.notice()).toBe("That's all 30 berries for today. Come back tomorrow.");
    });

    it('blocks a Pokémon at the IQ cap, and the way back goes roster, mix, items', async () => {
        const ui = open(stock({ roster: [member('leader', 'Abra', 0, { iq: 999 })] }));
        await ui.ready();
        ui.pickItem('Berry juice');
        put(ui, 'pecha_berry:storage', 3);
        next(ui).click();
        ui.fixture.detectChanges();
        ui.give()!.click();
        expect(ui.drink).not.toHaveBeenCalled();
        expect(ui.component.notice()).toContain("Abra's IQ can't go any higher");
        const back = () => {
            ui.el.querySelector<HTMLButtonElement>('button.other')!.click();
            ui.fixture.detectChanges();
        };
        expect(text(ui.el.querySelector('button.other'))).toBe('Change the mix');
        back();
        expect(text(next(ui))).toBe('Choose who drinks it (IQ +1)');
        back();
        expect(ui.itemTiles()).toHaveLength(2);
        expect(ui.el.querySelector('button.other')).toBeNull();
    });
});
