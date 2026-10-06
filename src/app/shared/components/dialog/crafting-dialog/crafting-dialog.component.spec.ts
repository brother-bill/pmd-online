import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CraftingService } from '../../../../core/services/crafting/crafting.service';
import type { CraftResult } from '../../../../core/services/crafting/crafting.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { starterCraftRecipeIds } from '../../../config/craft-recipes.config';
import type { CraftRecipeDef } from '../../../config/craft-recipes.config';
import { CraftingDialogComponent } from './crafting-dialog.component';
import type { CraftingDialogData } from './crafting-dialog.component';

// The real English pack, so the spec reads the sentences a player hears.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const EN = JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8')) as object;

function instant(key: string, params?: Record<string, string | number>): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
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
const why = () => document.querySelector('.why')!.textContent!.trim();
const detailName = () => document.querySelector('.output-name')?.textContent?.trim();
const live = () => document.querySelector('.announce[role="status"]')!;
const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

describe('CraftingDialogComponent', () => {
    let pad: Subject<{ type: string; action: string }>;
    let bag: { itemId: string; qty: number; stickyQty?: number }[];
    let storage: { itemId: string; qty: number; lockedQty: number }[];
    let craftRecipe: ReturnType<typeof vi.fn>;
    let restoreVisibility: () => void;

    beforeEach(() => {
        pad = new Subject();
        bag = [];
        storage = [];
        craftRecipe = vi.fn(
            async (recipe: CraftRecipeDef): Promise<CraftResult> => ({ ok: true, recipe, delivery: 'bag' }),
        );
        // DialogService's walk skips what is not rendered; jsdom lays nothing out.
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get() {
                return this.parentElement;
            },
        });
        restoreVisibility = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        const known = signal<ReadonlySet<string>>(new Set(starterCraftRecipeIds()));
        TestBed.configureTestingModule({
            providers: [
                { provide: CraftingService, useValue: { known, load: async () => known(), craftRecipe } },
                { provide: SaveService, useValue: { getBag: async () => bag, getStorage: async () => storage } },
                { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
                { provide: TranslationService, useValue: { instant } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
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

    describe('layout', () => {
        it('opens on the station pressed, with a tab per station in table order', async () => {
            await open({ station: 'anvil' });
            expect(tabs().map(tab => tab.textContent!.trim())).toEqual([
                'Crafting Table',
                'Anvil',
                'Spinning Wheel',
                'Loom',
                'Sewing Machine',
                "Potter's Wheel",
            ]);
            const selected = tabs().find(tab => tab.getAttribute('aria-selected') === 'true');
            expect(selected?.textContent?.trim()).toBe('Anvil');
            expect(document.querySelector('cdk-dialog-container')!.getAttribute('aria-label')).toBe('Crafting');
        });

        it('tabs only the stations the caller names, always including the one pressed', async () => {
            await open({ station: 'loom', stations: ['potter', 'table'] });
            expect(tabs().map(tab => tab.textContent!.trim())).toEqual(['Crafting Table', 'Loom', "Potter's Wheel"]);
        });

        it('lists known recipes first, then focusable locked rows that say a scroll teaches them', async () => {
            await open();
            // The first window is all starters, in table order…
            expect(rowNames()).toEqual(['Plank', 'Nails x5', 'Hammer', 'Saw', 'Rustic Stool', 'Fiber Mat']);
            expect(rows().some(row => row.classList.contains('locked'))).toBe(false);
            // …and locked rows follow, each one a row of the list like any other.
            rows()[0].focus();
            key(rows()[0], 'End');
            await settle();
            const locked = rows().filter(row => row.classList.contains('locked'));
            expect(locked.length).toBeGreaterThan(0);
            for (const row of locked) {
                expect(row.textContent).toContain('Locked: from a recipe scroll');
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
            expect(rowNames()).toEqual(['Iron Ingot', 'Candle']);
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
            expect(document.querySelector('.source')?.textContent).toContain('A recipe scroll teaches it.');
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
                return { ok: true, recipe, delivery: 'bag' };
            });
            craftButton().click();
            await settle();
            expect(document.querySelector('.needs')!.textContent).toContain('2 of 2');
        });

        it('says the output went to storage, with no claim the bag was full', async () => {
            craftRecipe.mockImplementation(
                async (recipe: CraftRecipeDef): Promise<CraftResult> => ({ ok: true, recipe, delivery: 'storage' }),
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
});
