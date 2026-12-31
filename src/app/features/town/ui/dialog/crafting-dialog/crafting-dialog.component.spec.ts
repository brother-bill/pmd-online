import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CraftingService } from '../../../../../core/services/craft-bench/crafting.service';
import type { CraftResult } from '../../../../../core/services/craft-bench/crafting.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { CRAFT_RECIPES, getCraftRecipe, offeredCraftRecipes, starterCraftRecipeIds } from '../../../../../shared/config/craft-recipes.config';
import type { CraftRecipeDef, CraftTableLevel } from '../../../../../shared/config/craft-recipes.config';
import { convertFurniture, usePacks } from '../../../../../shared/config/pack-assets';
import { PACK_HOME_MOST } from '../../../../home/view-3d/rooms/pack-home';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { CraftingDialogComponent } from './crafting-dialog.component';
import type { CraftingDialogData } from '../../../../../core/dialogs/crafting.dialog';
import { enNode } from '../../../../../../testing/en-pack';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';
import { switchablePack } from '../../../../../../testing/switchable-pack';

// The real English pack, so the spec reads the sentences a player hears.
function instant(key: string, params?: Record<string, string | number>): string {
    const node = enNode(key);
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
}

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    TestBed.inject(ApplicationRef).tick();
}

function key(element: Element | null, value: string): void {
    const event = new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true });
    element!.dispatchEvent(event);
    // jsdom omits native button key activation. Model it only if uncancelled.
    if (!event.defaultPrevented && (value === ' ' || value === 'Enter')) (element as HTMLElement).click();
}

const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.recipes .recipe')];
const rowNames = () => rows().map(row => row.querySelector('.recipe-name')!.textContent!.trim());
const craftButton = () => document.querySelector<HTMLButtonElement>('button.craft')!;
const answer = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')].find(button => button.textContent!.trim() === label)!;
const why = () => document.querySelector('.why')!.textContent!.trim();
const detailName = () => document.querySelector('.output-name')?.textContent?.trim();
const live = () => document.querySelector('.announce[role="status"]')!;
const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const filters = () => [...document.querySelectorAll<HTMLInputElement>('.filters input[type="radio"]')];
const filterLabels = () => [...document.querySelectorAll('.filters label')].map(label => label.textContent!.trim());
const amount = () => document.querySelector('.amount [role="spinbutton"]')?.textContent?.trim();
const more = () => document.querySelector<HTMLButtonElement>('.amount button[aria-label="One more"]')!;
const less = () => document.querySelector<HTMLButtonElement>('.amount button[aria-label="One fewer"]')!;
const need = (name: string) => [...document.querySelectorAll<HTMLElement>('.need')].find(line => line.querySelector('.need-name')?.textContent!.trim() === name)!;
/** A "Get it" line as it reads, its buttons' words in place. */
const from = (name: string) => need(name).querySelector('.from')?.textContent!.trim().replace(/\s+/g, ' ');

describe('CraftingDialogComponent', () => {
    let pad: Subject<{ type: string; action: string }>;
    let bag: { itemId: string; qty: number; stickyQty?: number }[];
    let storage: { itemId: string; qty: number; lockedQty: number }[];
    let bagCap: number;
    let storageCap: number;
    let craftRecipe: ReturnType<typeof vi.fn>;
    let learnTaught: ReturnType<typeof vi.fn<() => Promise<string[]>>>;
    let reported: ReturnType<typeof vi.fn<(where: string, error: unknown) => void>>;
    let known: ReturnType<typeof signal<ReadonlySet<string>>>;
    let restoreVisibility: () => void;
    /** The table's level: the top one, except where a test is about levels. */
    let level: ReturnType<typeof signal<CraftTableLevel>>;

    beforeEach(() => {
        pad = new Subject();
        bag = [];
        storage = [];
        bagCap = 20;
        storageCap = 200;
        craftRecipe = vi.fn(
            async (recipe: CraftRecipeDef, opts?: { count?: number }): Promise<CraftResult> => ({
                ok: true,
                recipe,
                delivery: 'bag',
                count: opts?.count ?? 1,
            }),
        );
        learnTaught = vi.fn(async () => []);
        reported = vi.fn();
        // DialogService's walk skips what is not rendered; jsdom lays nothing out.
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get() {
                return this.parentElement;
            },
        });
        // The question puts its focus on the safe answer only where that is on screen; jsdom lays nothing out.
        const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
        restoreVisibility = () => {
            rects.mockRestore();
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        };
        level = signal<CraftTableLevel>(3);
        known = signal<ReadonlySet<string>>(new Set(starterCraftRecipeIds()));
        TestBed.configureTestingModule({
            providers: [
                { provide: CraftingService, useValue: { known, level, load: async () => known(), learnTaught, craftRecipe } },
                {
                    provide: SaveService,
                    useValue: {
                        getBag: async () => bag,
                        getStorage: async () => storage,
                        getBagCap: async () => bagCap,
                        getStorageCaps: async () => ({ kangaskhan: storageCap, home: storageCap, materials: storageCap, exclusive: storageCap }),
                    },
                },
                { provide: CrashReportService, useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) } },
                { provide: TranslationService, useValue: { instant } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), armConfirmGrace: vi.fn(), buttonEvents: () => pad },
                },
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        restoreVisibility();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    async function open(data: CraftingDialogData = { station: 'table' }): Promise<void> {
        TestBed.inject(DialogService).open<CraftingDialogComponent, CraftingDialogData, void>(
            CraftingDialogComponent,
            { data },
        );
        TestBed.inject(ApplicationRef).tick();
        await settle();
    }

    it("names outputs, materials and tools in the player's language, through a switch", async () => {
        const pack = switchablePack('es');
        for (const provider of pack.providers) TestBed.configureTestingModule({ providers: [provider] });
        bag = [{ itemId: 'wood', qty: 1 }];
        await open();
        const needNames = () => [...document.querySelectorAll('.need-name')].map(node => node.textContent!.trim());
        expect(rowNames()[0]).toBe('Tablón');
        expect(detailName()).toBe('Tablón');
        expect(needNames()).toEqual(['Madera', 'Sierra']);
        expect(why()).toBe('Necesitas: Sierra. No tienes suficiente: Madera (1 de 2).');
        pack.language.set('en');
        await settle();
        expect(rowNames()[0]).toBe('Plank');
        expect(needNames()).toEqual(['Wood', 'Saw']);
        expect(why()).toContain('Saw');
    });

    /** Craft spends the materials and asks nothing first. */
    describe('a held press', () => {
        beforeEach(() => {
            // The real pad service: its repeat of a held button is the subject.
            TestBed.overrideProvider(LibGamepadService, { useFactory: () => new LibGamepadService(), deps: [] });
            TestBed.overrideProvider(LibSoundFxService, { useValue: { play: () => undefined } });
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        for (const press of HELD_CONFIRMS) {
            it(`${press.name} on a recipe stops at Craft, and each craft takes a press of its own`, async () => {
                bag = [{ itemId: 'wood', qty: 20 }, { itemId: 'saw', qty: 1 }];
                await open();
                rows()[0].focus();

                await press.hold();
                expect(document.activeElement).toBe(craftButton());
                expect(craftRecipe).not.toHaveBeenCalled();
                await press.letGo();

                await press.hold();
                expect(craftRecipe).toHaveBeenCalledTimes(1);
                await press.letGo();

                await press.hold();
                expect(craftRecipe).toHaveBeenCalledTimes(2);
                await press.letGo();
            });

            it(`${press.name} on "craft it under" stops at that recipe's row`, async () => {
                bag = [{ itemId: 'wood', qty: 20 }];
                await open();
                document.querySelector<HTMLButtonElement>('button.to-recipe')!.focus();

                await press.hold();
                expect(rows()).toContain(document.activeElement);
                expect(craftRecipe).not.toHaveBeenCalled();
                await press.letGo();
            });
        }
    });

    describe('furniture of the art packs', () => {
        beforeEach(() => {
            usePacks();
            convertFurniture();
            known.set(new Set(starterCraftRecipeIds()));
            bag = [{ itemId: 'plank', qty: 20 }, { itemId: 'twigs', qty: 16 }, { itemId: 'saw', qty: 1 }];
            // Full: the piece takes no room here, it goes home.
            bagCap = storageCap = 0;
        });
        afterEach(() => {
            usePacks(false);
            convertFurniture(false);
        });
        const choose = async (name: string) => {
            // The list draws only the rows in view: walk down to it.
            rows()[0].focus();
            for (let i = 0; i < 80 && detailName() !== name; i++) {
                key(document.activeElement, 'ArrowDown');
                await settle();
            }
            expect(detailName()).toBe(name);
        };

        it('shows its own picture and name, and says it went home', async () => {
            craftRecipe.mockImplementation(async (recipe: CraftRecipeDef, opts?: { count?: number }): Promise<CraftResult> => ({ ok: true, recipe, delivery: 'home', count: opts?.count ?? 1 }));
            await open();
            await choose('Low stool');
            expect(detailName()).toBe('Low stool');
            expect(document.querySelector<HTMLImageElement>('.recipe img.art[src*="R268_Stool_1"]')).not.toBeNull();
            more().click();
            await settle();
            expect(amount()).toContain('2');
            craftButton().click();
            await settle();
            answer('Craft').click();
            await settle();
            await settle();
            expect(live().textContent?.trim()).toBe('Crafted 2 Low stool. It is at your home now.');
        });

        it('says why when the home keeps no more kinds', async () => {
            craftRecipe.mockImplementation(async (recipe: CraftRecipeDef): Promise<CraftResult> => ({ ok: false, reason: 'home-full', recipe }));
            await open();
            await choose('Low stool');
            craftButton().click();
            await settle();
            expect(live().textContent?.trim()).toBe(`You own ${PACK_HOME_MOST.wares} kinds of furniture, the most a home can keep.`);
        });
    });

    describe('layout', () => {
        it('opens on the trade asked for, with a tab per trade in order', async () => {
            await open({ station: 'anvil' });
            expect(tabs().map(tab => tab.textContent!.trim())).toEqual([
                'Woodwork',
                'Metal',
                'Yarn',
                'Weaving',
                'Sewing',
                'Clay and glass',
            ]);
            const selected = tabs().find(tab => tab.getAttribute('aria-selected') === 'true');
            expect(selected?.textContent?.trim()).toBe('Metal');
            expect(document.querySelector('cdk-dialog-container')!.getAttribute('aria-label')).toBe('Crafting');
        });

        it('lists known recipes first, then focusable locked rows that say a scroll teaches them', async () => {
            await open();
            // Every recipe is a row: the starters first, in table order…
            expect(rows()).toHaveLength(offeredCraftRecipes().filter(recipe => recipe.station === 'table').length);
            expect(rowNames().slice(0, 6)).toEqual(['Plank', 'Nails x5', 'Hammer', 'Saw', 'Tongs', 'Axe']);
            expect(rows().slice(0, 6).some(row => row.classList.contains('locked'))).toBe(false);
            // …and locked rows follow, each one a row of the list like any other.
            const locked = rows().filter(row => row.classList.contains('locked'));
            expect(locked.length).toBeGreaterThan(0);
            for (const row of locked) {
                expect(row.textContent).toContain('Locked: from ');
                expect(row.hasAttribute('disabled')).toBe(false);
                expect(row.hasAttribute('aria-disabled')).toBe(false);
            }
            // One tab stop in the list: the cursor row.
            expect(document.querySelectorAll('.recipes [tabindex="0"]')).toHaveLength(1);
        });

        it('shows the output, have/need per input and the tools for the row under the cursor', async () => {
            bag = [{ itemId: 'wood', qty: 1 }];
            await open();
            expect(detailName()).toBe('Plank');
            const needs = [...document.querySelectorAll('.needs')];
            expect(needs[0].textContent).toContain('Wood');
            expect(needs[0].textContent).toContain('1 of 2');
            expect(needs[0].textContent).toContain('Short');
            expect(needs[1].textContent).toContain('Saw');
            expect(needs[1].textContent).toContain('Missing');
        });

        it('lists something at every station, so the empty line never shows', async () => {
            // The empty line is for a station added before its recipes; since
            // doc 53 §10's pieces landed, every station makes something.
            await open({ station: 'sewing' });
            for (const tab of tabs()) {
                tab.click();
                await settle();
                expect(rows().length, tab.textContent!).toBeGreaterThan(0);
                expect(document.querySelector('.empty'), tab.textContent!).toBeNull();
            }
        });
    });

    describe('focus order', () => {
        it('walks tab strip -> cursor row -> Craft, and a pressed row lands on Craft', async () => {
            await open();
            const selectedTab = tabs().find(tab => tab.getAttribute('aria-selected') === 'true')!;
            selectedTab.focus();
            key(selectedTab, 'ArrowDown');
            await settle();
            // The filter is one radio row: one press lands on its choice…
            expect(document.activeElement).toBe(filters()[0]);
            key(document.activeElement, 'ArrowDown');
            await settle();
            // …and one more steps over the rest of it, onto the list.
            expect(document.activeElement).toBe(rows()[0]);

            key(rows()[0], 'ArrowDown');
            await settle();
            expect(document.activeElement).toBe(rows()[1]);
            expect(detailName()).toBe('Nails');

            key(rows()[1], 'Enter');
            await settle();
            expect(document.activeElement).toBe(craftButton());
            expect(detailName()).toBe('Nails');
        });

        it('hands Left/Right back to the dialog walk, so the list is no trap', async () => {
            await open();
            rows()[0].focus();
            key(rows()[0], 'ArrowRight');
            await settle();
            expect(rows()).not.toContain(document.activeElement);
            expect(document.querySelector('cdk-dialog-container')!.contains(document.activeElement)).toBe(true);
        });

        it('switches station with the tab strip and puts the cursor on the first row', async () => {
            await open();
            rows()[0].focus();
            key(rows()[0], 'ArrowDown');
            key(document.activeElement, 'ArrowDown');
            await settle();
            expect(detailName()).toBe('Hammer');
            tabs()[1].click();
            await settle();
            // The ingot other recipes need is known; the next is a silhouette until it is learned.
            expect(rowNames()[0]).toBe('Iron Ingot');
            expect(rowNames()[1]).toMatch(/^Undiscovered /);
            expect(detailName()).toBe('Iron Ingot');
        });

        it('drives the same path from the pad: d-pad moves, A picks, A crafts', async () => {
            bag = [
                { itemId: 'wood', qty: 2 },
                { itemId: 'iron_ore', qty: 1 },
            ];
            await open();
            rows()[0].focus();
            pad.next({ type: 'down', action: 'pmdDialogDown' });
            await settle();
            pad.next({ type: 'down', action: 'pmdDialogDown' });
            await settle();
            expect(document.activeElement).toBe(rows()[2]);
            pad.next({ type: 'down', action: 'pmdDialogConfirm' });
            await settle();
            expect(document.activeElement).toBe(craftButton());
            pad.next({ type: 'down', action: 'pmdDialogConfirm' });
            await settle();
            expect(craftRecipe).toHaveBeenCalledOnce();
            expect(craftRecipe.mock.calls[0][0].id).toBe('hammer');
        });
    });

    describe('disabled reasons', () => {
        it('names every missing tool and short input, and points Craft at the reason', async () => {
            bag = [{ itemId: 'wood', qty: 1 }];
            await open();
            expect(rows()[0].textContent).toContain('Not ready');
            expect(craftButton().getAttribute('aria-disabled')).toBe('true');
            expect(craftButton().hasAttribute('disabled')).toBe(false);
            expect(why()).toBe('Needs Saw. Not enough Wood (1 of 2).');
            const describedBy = craftButton().getAttribute('aria-describedby')!;
            expect(document.getElementById(describedBy)?.textContent?.trim()).toBe(why());
        });

        it('a stuck bag copy is not "have"; a locked storage copy is', async () => {
            bag = [{ itemId: 'wood', qty: 2, stickyQty: 2 }];
            storage = [{ itemId: 'iron_ore', qty: 0, lockedQty: 1 }];
            await open();
            rows()[0].focus();
            for (let i = 0; i < 2; i++) {
                key(document.activeElement, 'ArrowDown');
                await settle();
            }
            expect(detailName()).toBe('Hammer');
            expect(why()).toBe('Not enough Wood (0 of 2).');
        });

        it('a locked row explains the scroll, and its Craft refuses without crafting', async () => {
            await open({ station: 'anvil' });
            const locked = rows().find(row => row.classList.contains('locked'))!;
            locked.focus();
            await settle();
            locked.click();
            await settle();
            expect(document.querySelector('.source')?.textContent).toContain("You have not learned this recipe yet. The Workshop shelf at Sudowoodo Wares sells its recipe scroll, and a clear in");
            expect(why()).toBe('Learn this recipe from a recipe scroll first.');
            expect(document.activeElement).toBe(craftButton());
            craftButton().click();
            await settle();
            expect(craftRecipe).not.toHaveBeenCalled();
            expect(live().textContent?.trim()).toBe('Learn this recipe from a recipe scroll first.');
        });

        it('a refused press says why in the live region and writes nothing', async () => {
            await open();
            craftButton().click();
            await settle();
            expect(craftRecipe).not.toHaveBeenCalled();
            expect(live().textContent?.trim()).toBe('Needs Saw. Not enough Wood (0 of 2).');
        });
    });

    describe('live announcement', () => {
        beforeEach(() => {
            bag = [
                { itemId: 'wood', qty: 4 },
                { itemId: 'saw', qty: 1 },
            ];
        });

        it('is always rendered, polite and atomic', async () => {
            await open();
            expect(live().getAttribute('aria-live')).toBe('polite');
            expect(live().getAttribute('aria-atomic')).toBe('true');
            expect(live().textContent?.trim()).toBe('');
        });

        it('announces "Crafted 1 Plank." and keeps focus on Craft', async () => {
            await open();
            expect(rows()[0].textContent).toContain('Ready');
            expect(craftButton().hasAttribute('aria-disabled')).toBe(false);
            expect(why()).toBe('');
            craftButton().focus();
            key(craftButton(), 'Enter');
            await settle();
            expect(craftRecipe).toHaveBeenCalledOnce();
            expect(craftRecipe.mock.calls[0][0].id).toBe('plank');
            expect(craftRecipe.mock.calls[0][1]).toEqual({ interactive: true });
            expect(live().textContent?.trim()).toBe('Crafted 1 Plank.');
            expect(document.activeElement).toBe(craftButton());
        });

        it('re-reads the stock after a craft, so the next press sees what is left', async () => {
            await open();
            craftRecipe.mockImplementationOnce(async (recipe: CraftRecipeDef): Promise<CraftResult> => {
                bag = [
                    { itemId: 'wood', qty: 2 },
                    { itemId: 'saw', qty: 1 },
                ];
                return { ok: true, recipe, delivery: 'bag', count: 1 };
            });
            craftButton().click();
            await settle();
            expect(document.querySelector('.needs')!.textContent).toContain('2 of 2');
        });

        it('says the output went to storage, with no claim the bag was full', async () => {
            craftRecipe.mockImplementation(
                async (recipe: CraftRecipeDef): Promise<CraftResult> => ({ ok: true, recipe, delivery: 'storage', count: 1 }),
            );
            await open();
            craftButton().click();
            await settle();
            // A plank is a base item: it goes to storage with room in the
            // bag (doc 53 §1.5), so the line must not blame a full bag.
            expect(live().textContent?.trim()).toBe('Crafted 1 Plank. It went to storage.');
        });

        it('announces the fresh shortfall when the stock moved under the craft', async () => {
            craftRecipe.mockImplementation(
                async (recipe: CraftRecipeDef): Promise<CraftResult> => ({
                    ok: false,
                    reason: 'short',
                    recipe,
                    craftability: {
                        ok: false,
                        unknown: false,
                        missingInputs: [{ itemId: 'wood', need: 2, have: 1 }],
                        missingTools: [],
                    },
                }),
            );
            await open();
            craftButton().click();
            await settle();
            expect(live().textContent?.trim()).toBe('Not enough Wood (1 of 2).');
        });
    });
    describe('the Crafting Table\'s level', () => {
        const title = () => document.querySelector('.table-level')!.textContent!.trim();

        it('leads the woodwork list with the next upgrade: its cost, what it opens, and Upgrade', async () => {
            level.set(1);
            await open();
            expect(title()).toBe('Crafting Table: level 1 of 3');
            expect(rowNames().slice(0, 2)).toEqual(['Upgrade to level 2', 'Plank']);
            expect(detailName()).toBe('Upgrade to level 2');
            expect(document.querySelector('.output-qty')!.textContent).toContain('Opens Metal, Yarn, Weaving, and Clay and glass.');
            expect(document.querySelector('.needs')!.textContent).toContain('Clay');
            expect(document.querySelector('.amount')).toBeNull();
            expect(craftButton().textContent!.trim()).toBe('Upgrade');
            expect(craftButton().getAttribute('aria-disabled')).toBe('true');
        });

        it('holds back a trade above the level, says which level, and shows the upgrade there too', async () => {
            level.set(1);
            await open({ station: 'anvil' });
            expect(rowNames()[0]).toBe('Upgrade to level 2');
            expect(rows()[1].textContent).toContain('Needs level 2');
            rows()[1].click();
            await settle();
            expect(why()).toBe('Upgrade the Crafting Table to level 2 first.');
            craftButton().click();
            await settle();
            expect(craftRecipe).not.toHaveBeenCalled();
        });

        it('upgrades from the list, says so, and offers the next one', async () => {
            level.set(1);
            bag = [['wood', 8], ['iron_ore', 4], ['clay', 6], ['hammer', 1], ['saw', 1]].map(([itemId, qty]) => ({ itemId: String(itemId), qty: Number(qty) }));
            craftRecipe.mockImplementation(async (recipe: CraftRecipeDef): Promise<CraftResult> => {
                level.set(2);
                return { ok: true, recipe, delivery: 'level', count: 1 };
            });
            await open();
            expect(why()).toBe('');
            craftButton().click();
            await settle();
            expect(craftRecipe.mock.calls[0][0].id).toBe('crafting_table_level_2');
            expect(live().textContent?.trim()).toBe('The Crafting Table is now level 2!');
            expect(title()).toBe('Crafting Table: level 2 of 3');
            expect(rowNames()[0]).toBe('Upgrade to level 3');
        });

        it('has no upgrade row at the top level, nor on a trade that is fully open', async () => {
            await open();
            expect(rowNames()[0]).toBe('Plank');
            level.set(2);
            tabs()[1].click();
            await settle();
            expect(rowNames()[0]).not.toContain('Upgrade');
            tabs()[5].click();
            await settle();
            expect(rowNames()[0]).toBe('Upgrade to level 3');
        });
    });

    describe('v2: filter, silhouettes, sources and amount (doc 53 §15)', () => {
        it('filters the list by what a recipe makes, with one radio per category the station has', async () => {
            await open();
            expect(filterLabels()).toEqual(['All', 'Furniture', 'Statues', 'Wardrobe', 'Power-ups', 'Tools', 'Materials']);
            expect(document.querySelector('.filters')!.getAttribute('role')).toBe('radiogroup');
            expect(filters()[0].checked).toBe(true);
            // All the radios share one name, so the walk treats them as one row.
            expect(new Set(filters().map(input => input.name)).size).toBe(1);
            filters()[5].click();
            await settle();
            expect(filters()[5].checked).toBe(true);
            expect(rowNames().slice(0, 2)).toEqual(['Hammer', 'Saw']);
            expect(detailName()).toBe('Hammer');
            // A station switch shows everything again.
            tabs()[1].click();
            await settle();
            expect(filters()[0].checked).toBe(true);
        });

        it('shows an undiscovered recipe as a silhouette: its kind, never its name', async () => {
            await open({ station: 'potter' });
            const locked = rows().filter(row => row.classList.contains('locked'));
            expect(locked.length).toBeGreaterThan(0);
            for (const row of locked) expect(row.querySelector('.recipe-name')!.textContent).toMatch(/^\s*Undiscovered /);
            expect(rowNames()).not.toContain('Escape Orb');
            rows()[0].focus();
            key(rows()[0], 'End');
            await settle();
            expect(document.querySelector('.output .thumb')!.classList.contains('silhouette')).toBe(true);
            expect(detailName()).toMatch(/^Undiscovered /);
            expect(document.querySelector('.source')!.textContent).toContain('dungeons can turn one up');
        });

        /** Every recipe but `id` learned, so `id` is the one locked row, at the end of its station. */
        async function openWithOnlyLocked(id: string): Promise<void> {
            known.set(new Set(CRAFT_RECIPES.map(recipe => recipe.id).filter(other => other !== id)));
            await open({ station: getCraftRecipe(id)!.station });
            rows()[0].focus();
            key(rows()[0], 'End');
            await settle();
        }

        it('says which rank teaches a rank recipe, on the row, in the detail and when Craft refuses', async () => {
            await openWithOnlyLocked('trophy_gold');
            expect(rows().at(-1)!.textContent).toContain('Locked: from a rank-up');
            expect(detailName()).toBe('Undiscovered statue');
            expect(document.querySelector('.source')!.textContent).toBe(
                'You have not learned this recipe yet. You learn it on reaching Gold rank.',
            );
            expect(why()).toBe('Reach Gold rank to learn this recipe first.');
        });

        it('says the story teaches a story recipe, and names neither the piece nor the beat', async () => {
            await openWithOnlyLocked('statue_lugia');
            expect(rows().at(-1)!.textContent).toContain('Locked: from the story');
            expect(document.querySelector('.source')!.textContent).toBe(
                'You have not learned this recipe yet. You learn it as the story goes on.',
            );
            expect(why()).toBe('You learn this recipe as the story goes on.');
            expect(document.querySelector('cdk-dialog-container')!.textContent).not.toContain('Lugia');
        });

        it('learns what the story and the ranks have taught when it opens', async () => {
            learnTaught.mockImplementation(async () => {
                known.update(ids => new Set([...ids, 'trophy_bronze']));
                return ['trophy_bronze'];
            });
            await open({ station: 'anvil' });
            expect(learnTaught).toHaveBeenCalledTimes(1);
            expect(rowNames().slice(0, 2)).toEqual(['Iron Ingot', 'Bronze Trophy']);
        });

        it('still opens the bench when that fails, and reports it', async () => {
            const error = new Error('no profile');
            learnTaught.mockRejectedValue(error);
            bag = [{ itemId: 'wood', qty: 2 }];
            await open();
            expect(reported).toHaveBeenCalledWith('crafting-dialog-taught', error);
            expect(document.querySelector('.needs')!.textContent).toContain('2 of 2');
        });

        it('says where a short input and a missing tool come from: the kind of place, never a dungeon', async () => {
            await open();
            // Plank: Wood is short and the Saw is missing.
            expect(from('Wood')).toBe("Get it: clears in forest, jungle, mountain, spooky dungeons; fishing at the pond; the Workshop shelf at Sudowoodo Wares");
            expect(from('Saw')).toBe("Get it: craft it under Woodwork; the Workshop shelf at Sudowoodo Wares");
            for (const dungeon of DUNGEON_REGISTRY) expect(document.querySelector('.detail')!.textContent).not.toContain(dungeon.displayName);
        });

        it('sends the player to the shop that sells it: Sudowoodo Wares for a watering can, Kecleon for a berry', async () => {
            known.set(new Set(CRAFT_RECIPES.map(recipe => recipe.id)));
            await open();
            const rowOf = (id: string) => rows().find(row => row.querySelector('.recipe-name')!.textContent!.trim() === id)!;
            rowOf('Copper Watering Can').click();
            await settle();
            expect(from('Watering Can')).toBe('Get it: Sudowoodo Wares');
            rowOf('Blue Berry Basket').click();
            await settle();
            expect(from('Oran Berry')).toContain("Kecleon's counter");
        });

        it('says nothing of the sort for an input the player has enough of, or a tool they own', async () => {
            bag = [{ itemId: 'wood', qty: 9 }, { itemId: 'saw', qty: 1 }];
            await open();
            expect(need('Wood').textContent).not.toContain('Short');
            expect(document.querySelector('.from')).toBeNull();
        });

        it('crafts several at once, up to what the materials cover', async () => {
            bag = [
                { itemId: 'wood', qty: 8 },
                { itemId: 'saw', qty: 1 },
            ];
            await open();
            expect(amount()).toBe('1');
            expect(less().getAttribute('aria-disabled')).toBe('true');
            for (let i = 0; i < 5; i++) {
                more().click();
                await settle();
            }
            // Four planks' worth of wood: the fifth press holds at four.
            expect(amount()).toBe('4');
            expect(more().getAttribute('aria-disabled')).toBe('true');
            expect(document.querySelector('.amount-note')!.textContent!.trim()).toBe('Your materials make up to 4.');
            expect(document.querySelector('.needs')!.textContent).toContain('8 of 8');
            expect(craftButton().textContent!.trim()).toBe('Craft 4');
            craftButton().click();
            await settle();
            expect(document.querySelector('app-confirm-dialog .body')!.textContent!.trim()).toBe('Craft Plank ×4? It uses up 8 materials.');
            expect(document.activeElement).toBe(answer('Not now'));
            answer('Not now').click();
            await settle();
            expect(craftRecipe).not.toHaveBeenCalled();
            craftButton().click();
            await settle();
            answer('Craft').click();
            await settle();
            await settle();
            expect(craftRecipe.mock.calls[0][1]).toEqual({ interactive: true, count: 4 });
            expect(live().textContent?.trim()).toBe('Crafted 4 Plank.');
        });

        it('stops at the room left, and still offers one craft when there is none', async () => {
            bag = [
                { itemId: 'wood', qty: 8 },
                { itemId: 'saw', qty: 1 },
            ];
            // Every bag slot taken by the stock itself, and no storage.
            bagCap = 2;
            storageCap = 0;
            await open();
            more().click();
            await settle();
            expect(amount()).toBe('1');
            expect(document.querySelector('.amount-note')!.textContent).toContain('No room in your bag or storage');
            expect(craftButton().hasAttribute('aria-disabled')).toBe(false);
        });

        it('the number answers its own keys, and Up and Down pass it by', async () => {
            bag = [{ itemId: 'wood', qty: 8 }, { itemId: 'saw', qty: 1 }];
            await open();
            const number = document.querySelector<HTMLElement>('.amount [role="spinbutton"]')!;
            number.focus();
            key(number, 'End');
            await settle();
            expect(amount()).toBe('4');
            key(number, 'ArrowDown');
            await settle();
            expect(document.activeElement).toBe(more());
            expect(amount()).toBe('4');
        });

        it('has no amount picker for a Wardrobe piece, which is made once', async () => {
            bag = [
                { itemId: 'plant_fiber', qty: 6 },
                { itemId: 'twigs', qty: 2 },
            ];
            await open();
            filters()[3].click();
            await settle();
            expect(document.querySelector('.amount')).toBeNull();
        });
    });

    describe('a material that is crafted', () => {
        it('goes to the recipe that makes a material, on its station, with focus on its row', async () => {
            await open();
            need('Saw').querySelector<HTMLButtonElement>('.to-recipe')!.click();
            await settle();
            expect(detailName()).toBe('Saw');
            expect(document.activeElement?.querySelector('.recipe-name')?.textContent!.trim()).toBe('Saw');
            // Plank from Nails: another recipe of the list, by its own row.
            key(document.activeElement, 'ArrowUp');
            key(document.activeElement, 'ArrowUp');
            await settle();
            expect(detailName()).toBe('Nails');
            need('Iron Ingot').querySelector<HTMLButtonElement>('.to-recipe')!.click();
            await settle();
            expect(tabs().find(tab => tab.getAttribute('aria-selected') === 'true')!.textContent!.trim()).toBe('Metal');
            expect(document.activeElement!.classList.contains('recipe')).toBe(true);
            expect(document.activeElement!.closest('.row')!.classList.contains('pmd-cursor-active')).toBe(true);
        });
    });

    describe('what scrolls, and what a pointer does (owner 2026-12-23)', () => {
        it('gives the list and the right side a scroll region each, with the amount and Craft outside both', async () => {
            await open();
            const regions = [...document.querySelectorAll('.tab-panel [data-pmd-scroll-region]')];
            expect(regions.map(region => region.classList[0])).toEqual(['recipe-scroll', 'about-body']);
            for (const region of regions) expect(region.parentElement!.tagName).toBe('APP-PMD-SCROLL-SHELL');
            expect(craftButton().closest('[data-pmd-scroll-region]')).toBeNull();
            expect(document.querySelector('.amount')!.closest('[data-pmd-scroll-region]')).toBeNull();
            expect(document.querySelector('app-pmd-cursor-rail')).toBeNull();
        });

        it('chooses a recipe with a press, never by passing over it', async () => {
            await open();
            rows()[3].dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
            await settle();
            expect(detailName()).toBe('Plank');
            rows()[3].click();
            await settle();
            expect(detailName()).toBe('Saw');
        });

        it('Craft is the one primary button', async () => {
            await open();
            const primary = [...document.querySelectorAll('app-crafting-dialog .lib-game-btn[data-variant="primary"]')];
            expect(primary).toEqual([craftButton()]);
        });
    });
});
