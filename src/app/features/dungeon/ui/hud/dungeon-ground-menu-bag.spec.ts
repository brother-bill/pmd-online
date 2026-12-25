import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { tmItemId } from '../../../../shared/config/item-registry';
import { BAG_ROW_ART_PX } from '../../../../shared/config/list-rows.config';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { switchablePack } from '../../../../../testing/switchable-pack';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import { enNode } from '../../../../../testing/en-pack';
import { getItemDef } from '../../../../shared/config/item-registry';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The run bag as the ground menu shows it — rendered over the REAL run store
 * (not a signal stub), so the stacks on screen are the ones the store's own
 * stacking and Sticky-Trap rules produced, and a refusal lands in the store's
 * own message log. Copy comes from the REAL en.json, so "Stuck" and "stuck to
 * your bag" are the words a player reads.
 *
 * Two e2e specs were demoted to this file:
 * - `bag-stacking.spec.ts`: 120 Oran Berries are two ROWS (x99 and x21), and
 *   a stuck row is marked in words, announced `aria-disabled`, and answers
 *   activation with a reason instead of an action submenu.
 * - `dungeon-give.spec.ts`: Items → Power Band → Give → "(you)" submits the
 *   give to the leader. The engine's half (the equip, the stat bonus, the
 *   item leaving the bag) is `turn-system/give-held-item.spec.ts`.
 */

/** en.json's sentence for `key`, or the key itself when it has none. */
function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

function render(fill: (store: InstanceType<typeof DungeonTurnStore>) => void, extra: Provider[] = []) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                        String(params?.[name] ?? `{{${name}}}`),
                    ),
            } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            ...extra,
        ],
    });
    // The real store, in the state the dungeon scene leaves it in on the
    // player's turn: a run started, the bag capped by rank, the leader synced.
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        {
            id: 'player', speciesName: 'Charmander', pokemonId: '0004', isPlayer: true,
            isAlly: false, position: { x: 1, y: 1 }, moves: ['Scratch'], statuses: [],
            heldItem: null, stats: createEntityStats('Charmander', 10),
        } as never,
    ]);
    store.setPhase('player');
    fill(store);

    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const buttons = () => [...host().querySelectorAll<HTMLButtonElement>('button')];
    function key(key: string) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
    }
    function click(label: string | RegExp) {
        const button = buttons().find(b => {
            const text = b.textContent?.trim() ?? '';
            return typeof label === 'string' ? text.startsWith(label) : label.test(text);
        });
        expect(button, String(label)).toBeDefined();
        button!.click();
        fixture.detectChanges();
    }
    /** Tab → Items: the bag page, as the player opens it. */
    function openBag() {
        key('Escape');
        click('Items');
    }
    /** Bag rows by accessible name, the way a screen reader finds them. */
    const rowsNamed = (name: RegExp) =>
        [...host().querySelectorAll<HTMLElement>('.item-entry')].filter(row =>
            name.test(row.getAttribute('aria-label') ?? ''),
        );
    return { fixture, store, submitAction, key, click, openBag, rowsNamed, buttons };
}

describe('ground menu — the run bag (doc 30 §1.4)', () => {
    it('shows 120 Oran Berries as two rows, each with its own count', () => {
        const view = render(store => {
            // The pickup path, in one grab
            expect(store.addToInventory('oran_berry', 120)).toBe(true);
        });
        view.openBag();

        const rows = view.rowsNamed(/oran berry/i);
        expect(rows).toHaveLength(2);
        expect(rows[0].querySelector('app-bag-row .count')?.textContent?.trim()).toBe('×99');
        expect(rows[1].querySelector('app-bag-row .count')?.textContent?.trim()).toBe('×21');
    });

    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);

        it("each pile and the item's box say its limit, and a lookalike its original's", () => {
            const view = render(store => {
                store.addToInventory('reviver_seed', 3);
                store.addToInventory('reviser_seed', 2);
                store.addToInventory('power_band', 1);
            });
            view.openBag();

            expect(view.rowsNamed(/^Reviver Seed, 3, 10 at most$/)).toHaveLength(1);
            expect(view.rowsNamed(/^Reviser Seed, 2, 10 at most$/)).toHaveLength(1);
            expect(view.rowsNamed(/^Power Band, 1$/)).toHaveLength(1);
            expect(view.fixture.nativeElement.querySelector('app-item-box .limit')?.textContent).toBe('10 at most');
        });

        it('a pile over its limit says so in words, stuck copies counted', () => {
            const view = render(store => {
                store.restoreInventory([
                    { itemKey: 'reviver_seed', count: 9 },
                    { itemKey: 'reviver_seed', count: 2, sticky: true },
                ]);
            });
            view.openBag();

            const rows = view.rowsNamed(/reviver seed/i);
            expect(rows).toHaveLength(2);
            for (const row of rows) {
                expect(row.getAttribute('aria-label')).toContain('Over the limit of 10');
                expect(row.querySelector('.limit.over')?.textContent).toBe('Over the limit of 10');
            }
        });
    });

    it("draws each row's item sprite beside its name in a 16px box, the stuck row too (doc 85 BM-4)", () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 3);
            store.addToInventory('blast_seed', 1);
            store.makeRandomItemSticky();
        });
        view.openBag();

        const rows = [...view.fixture.nativeElement.querySelectorAll('.item-entry')] as HTMLElement[];
        expect(rows).toHaveLength(2);
        for (const [row, id] of rows.map((r, i) => [r, ['oran_berry', 'blast_seed'][i]] as const)) {
            const src = row.querySelector('app-bag-row .art img')?.getAttribute('src') ?? '';
            expect(src, id).toContain(`item/${getItemDef(id)!.texture}.png`);
            // A fixed 16px box, so the rows keep nine a page (owner 2026-12-20)
            expect(row.querySelector<HTMLElement>('app-bag-row')!.style.getPropertyValue('--bag-row-art')).toBe(
                `${BAG_ROW_ART_PX}px`,
            );
            // Inside the row button, which keeps its own label and its words
            expect(row.querySelector('app-bag-row .name')).not.toBeNull();
            expect(row.querySelector('app-bag-row .count')?.textContent?.trim()).toMatch(/^×\d+$/);
        }
    });

    it('marks the stuck row in WORDS, announces it disabled, and refuses it with a reason', () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 120);
            // A Sticky Trap, bag side: either pile is a fair target
            store.makeRandomItemSticky();
        });
        view.openBag();

        // Found by the accessible name, not by position
        const stuck = view.rowsNamed(/oran berry.*stuck/i);
        expect(stuck).toHaveLength(1);
        // Marker + word, never colour alone (WCAG 1.4.1): the lock glyph
        // (doc 85 §6, the old 🔒 emoji) beside the word, on the bag row
        const mark = stuck[0].querySelector('app-bag-row .mark.sticky')!;
        expect(mark.querySelector('app-bag-mark-icon')!.getAttribute('data-mark')).toBe('sticky');
        expect(mark.textContent!.trim()).toBe('Stuck');
        expect(stuck[0].textContent).not.toContain('🔒');
        expect(stuck[0].getAttribute('aria-disabled')).toBe('true');
        // Still a focusable, activatable button — a `disabled` one would
        // drop out of keyboard order and explain nothing
        expect((stuck[0] as HTMLButtonElement).disabled).toBe(false);
        // The loose pile is not marked
        const loose = view.rowsNamed(/oran berry/i).filter(r => !stuck.includes(r));
        expect(loose).toHaveLength(1);
        expect(loose[0].getAttribute('aria-disabled')).toBeNull();

        const logBefore = view.store.messages().length;
        stuck[0].click();
        view.fixture.detectChanges();

        // Opens nothing: no Use / Give / Throw submenu, no action spent
        expect(view.buttons().some(b => /^use$/i.test(b.textContent?.trim() ?? ''))).toBe(false);
        expect(view.submitAction).not.toHaveBeenCalled();
        // …and says WHY, in the message log the engine refuses on
        const said = view.store.messages().slice(logBefore);
        expect(said.map(m => m.key)).toEqual(['story.bag.sticky.blocked']);
        expect(lookup(said[0].key)).toMatch(/stuck to your bag/i);
    });

    it('draws each stack as a bag row, and the cursor’s stack in the item box (doc 85 §4)', async () => {
        const tm = tmItemId('Flamethrower');
        const view = render(store => {
            store.addToInventory('oran_berry', 3);
            store.addToInventory(tm, 1);
        });
        view.openBag();
        const host = view.fixture.nativeElement as HTMLElement;
        const rows = [...host.querySelectorAll<HTMLButtonElement>('.item-entry')];
        expect(rows.map(row => row.querySelector('app-bag-row')?.getAttribute('data-item'))).toEqual(['oran_berry', tm]);
        // The sprite in a fixed 16px box, so the rows keep nine a page (owner question Q2, 2026-12-20).
        for (const row of rows) {
            expect(row.querySelector<HTMLElement>('app-bag-row')!.style.getPropertyValue('--bag-row-art')).toBe('16px');
        }
        // Never the town marker in a dungeon.
        expect(host.querySelector('app-bag-row .mark.town')).toBeNull();
        // The TM row: its move's type badge, and the type in its name.
        expect(rows[1].querySelector<HTMLElement>('app-type-icon')!.dataset['type']).toBe('Fire');
        expect(rows[1].getAttribute('aria-label')).toBe('TM Flamethrower, 1, Fire');
        expect(rows[0].getAttribute('aria-label')).toBe('Oran Berry, 3');

        // The box replaces the info line and describes the cursor row.
        const box = () => host.querySelector<HTMLElement>('app-item-box')!;
        expect(host.querySelector('.menu-info:not(.item-box)')).toBeNull();
        expect(box().classList).toContain('menu-info');
        expect(box().dataset['item']).toBe('oran_berry');
        expect(box().querySelector('.category')!.textContent!.trim()).toBe('Berry');
        expect(rows[0].getAttribute('aria-describedby')).toBe(box().id);
        expect(rows[1].getAttribute('aria-describedby')).toBeNull();

        view.key('ArrowDown');
        expect(box().dataset['item']).toBe(tm);
        expect(rows[1].getAttribute('aria-describedby')).toBe(box().id);
        expect(box().querySelector('app-type-chip')!.textContent!.trim()).toBe('Fire');
        expect(box().querySelector('.tm-category')!.textContent!.trim()).toBe('Special');
        expect(box().querySelector('.tm-power')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Power 90');
        // No town cue on a floor.
        expect(box().querySelector('.town')).toBeNull();
        // Who in the party can learn it, once the dex answers.
        await vi.waitFor(() => {
            view.fixture.detectChanges();
            expect(box().querySelector('.learners')?.textContent?.trim()).toBe('Can learn it: Charmander.');
        });

        // The item's own submenu keeps the box, on the same item.
        rows[1].click();
        view.fixture.detectChanges();
        expect(view.buttons().some(b => /^use$/i.test(b.textContent?.trim() ?? ''))).toBe(true);
        expect(box().dataset['item']).toBe(tm);
    });

    it('names every item in the language on screen, and follows a switch with the bag open (#7288)', () => {
        const pack = switchablePack('es');
        const tm = tmItemId('Flamethrower');
        const view = render(store => {
            store.addToInventory('oran_berry', 3);
            store.addToInventory(tm, 1);
        }, pack.providers);
        view.key('Escape');
        view.click(pack.instant('dungeon.hud.menu.items'));
        const host = view.fixture.nativeElement as HTMLElement;
        const rows = () => [...host.querySelectorAll<HTMLElement>('.item-entry')];
        const names = () => rows().map(row => row.querySelector('app-bag-row .name')!.textContent!.trim());
        const langs = () => rows().map(row => row.querySelector('app-bag-row .name')!.getAttribute('lang'));
        const box = () => host.querySelector('app-item-box .name')!;

        expect(names()).toEqual(['Baya Aranja', 'MT Flamethrower']);
        expect(langs()).toEqual([null, null]);
        expect(rows()[0].getAttribute('aria-label')).toBe('Baya Aranja, 3');
        expect(rows()[1].getAttribute('aria-label')).toBe('MT Flamethrower, 1, Fire');
        expect(box().textContent!.trim()).toBe('Baya Aranja');
        expect(box().hasAttribute('lang')).toBe(false);

        // Down to the TM: the switch keeps the cursor where it was.
        view.key('ArrowDown');
        pack.language.set('ja');
        view.fixture.detectChanges();
        expect(names()).toEqual(['Oran Berry', 'TM Flamethrower']);
        expect(langs()).toEqual(['en', 'en']);
        expect(rows()[0].getAttribute('aria-label')).toBe('Oran Berry, 3');
        expect(box().textContent!.trim()).toBe('TM Flamethrower');
        expect(box().getAttribute('lang')).toBe('en');

        pack.language.set('es');
        view.fixture.detectChanges();
        expect(names()).toEqual(['Baya Aranja', 'MT Flamethrower']);
        expect(box().textContent!.trim()).toBe('MT Flamethrower');
    });

    it('logs a stuck pile by a name the log can translate later', () => {
        const pack = switchablePack('es');
        const view = render(store => {
            store.addToInventory('oran_berry', 1);
            store.makeRandomItemSticky();
        }, pack.providers);
        view.key('Escape');
        view.click(pack.instant('dungeon.hud.menu.items'));
        const before = view.store.messages().length;
        view.rowsNamed(/baya aranja/i)[0].click();
        const [line] = view.store.messages().slice(before);
        expect(translateLine(line, pack.instant)).toBe('¡Baya Aranja se ha pegado a tu bolsa! No se despega.');
        pack.language.set('en');
        expect(translateLine(line, pack.instant)).toContain('Oran Berry');
    });

    it('points the cursor row of every item submenu at the item box (doc 85 §4)', () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 3);
            store.syncEntities([
                store.playerEntity()!,
                {
                    id: 'ally-1', speciesName: 'Squirtle', pokemonId: '0007', isPlayer: false,
                    isAlly: true, position: { x: 2, y: 1 }, moves: ['Tackle'], statuses: [],
                    heldItem: null, stats: createEntityStats('Squirtle', 10),
                } as never,
            ]);
        });
        const host = view.fixture.nativeElement as HTMLElement;
        const rows = () => [...host.querySelectorAll<HTMLElement>('.lib-game-menu-item')];
        /** The page is a submenu showing the box, and its cursor row, alone, is described by it. */
        const expectDescribed = (page: string) => {
            const box = host.querySelector<HTMLElement>('app-item-box')!;
            expect(box?.dataset['item'], page).toBe('oran_berry');
            expect(rows().length, page).toBeGreaterThan(1);
            const described = rows().filter(row => row.hasAttribute('aria-describedby'));
            expect(described, page).toHaveLength(1);
            expect(described[0].getAttribute('aria-describedby'), page).toBe(box.id);
            expect(described[0].matches('.active'), page).toBe(true);
        };

        // No box on the main page, so nothing to point at
        view.key('Escape');
        expect(host.querySelector('app-item-box')).toBeNull();
        expect(rows().some(row => row.hasAttribute('aria-describedby'))).toBe(false);

        view.click('Items');
        view.click(/oran berry/i);
        expectDescribed('item-action');
        view.key('ArrowDown');
        expect(rows()[1].hasAttribute('aria-describedby')).toBe(true);
        expectDescribed('item-action, one row down');

        for (const [action, page] of [
            ['Use', 'use-target'],
            ['Give', 'give-target'],
            ['Quick slot…', 'quick-slot'],
        ] as const) {
            view.click(action);
            expect(rows().some(row => row.textContent?.trim() === 'Throw'), page).toBe(false);
            expectDescribed(page);
            view.key('Escape');
            expectDescribed(`item-action, back from ${page}`);
        }
    });

    it('titles Items with slots used out of the cap, and a pickup moves it', () => {
        const view = render(store => {
            // Two rows' worth of berries is two slots, a held item is one
            store.addToInventory('oran_berry', 120);
            store.addToInventory('power_band', 1);
        });
        const counter = () => view.fixture.nativeElement.querySelector('.menu-title .capacity') as HTMLElement;
        view.openBag();
        // The glyphs are for the eye; a screen reader hears the sentence
        expect(counter().querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe('Bag 3/16');
        expect(counter().querySelector('.sr-only')!.textContent!.trim()).toBe('3 of 16 bag slots used');

        // A pickup mid-run: the open page follows the store, no reopen
        view.store.addToInventory('blast_seed', 1);
        view.fixture.detectChanges();
        expect(counter().querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe('Bag 4/16');
        // …and topping up a partial stack costs no slot
        view.store.addToInventory('oran_berry', 5);
        view.fixture.detectChanges();
        expect(counter().querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe('Bag 4/16');
    });

    it('bag → Power Band → Give → (you) submits the give to the leader', () => {
        const view = render(store => {
            store.addToInventory('power_band', 1);
        });
        view.openBag();
        view.click(/power band/i);
        view.click('Give');
        view.click(/\(you\)/i);

        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'giveItem',
            itemKey: 'power_band',
            targetId: 'player',
        });
    });

    describe('the stack picked is the stack spent (player report 2026-12-17)', () => {
        it('Use on the x1 of 100 Oran Berries sends that row, and the store spends it', () => {
            const view = render(store => {
                store.addToInventory('oran_berry', 100);
            });
            view.openBag();
            const rows = view.rowsNamed(/oran berry/i);
            expect(rows.map(row => row.getAttribute('aria-label'))).toEqual([
                'Oran Berry, 99',
                'Oran Berry, 1',
            ]);
            rows[1].click();
            view.fixture.detectChanges();
            view.click('Use');

            expect(view.submitAction).toHaveBeenCalledWith({
                type: 'useItem',
                itemKey: 'oran_berry',
                bagIndex: 1,
            });
            // The engine's half: the index chooses the stack the spend comes
            // off, and the bag is left as one full stack.
            view.store.chooseStack('oran_berry', 1);
            view.store.removeFromInventory('oran_berry');
            expect(view.store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 99 }]);
        });

        it('Throw on the second of two Power Bands sends that row', () => {
            const view = render(store => {
                store.addToInventory('power_band', 1);
                store.addToInventory('oran_berry', 3);
                store.addToInventory('power_band', 1);
            });
            view.openBag();
            const bands = view.rowsNamed(/power band/i);
            expect(bands).toHaveLength(2);
            bands[1].click();
            view.fixture.detectChanges();
            view.click('Throw');

            expect(view.submitAction).toHaveBeenCalledWith({
                type: 'throwItem',
                itemKey: 'power_band',
                bagIndex: 2,
            });
        });

        it('an item with one stack sends no index: there was nothing to choose', () => {
            const view = render(store => {
                store.addToInventory('oran_berry', 5);
            });
            view.openBag();
            view.click(/oran berry/i);
            view.click('Use');

            expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
        });
    });
});
