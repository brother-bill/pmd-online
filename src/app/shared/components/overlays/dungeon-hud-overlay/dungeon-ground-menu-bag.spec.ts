import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';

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

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

/** en.json's sentence for `key`, or the key itself when it has none. */
function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return typeof node === 'string' ? node : key;
}

function render(fill: (store: InstanceType<typeof DungeonTurnStore>) => void) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                        String(params?.[name] ?? `{{${name}}}`),
                    ),
            } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
                analog: () => new Subject(),
            } },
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
        key('Tab');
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
        expect(rows[0].textContent).toContain('x99');
        expect(rows[1].textContent).toContain('x21');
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
        // Marker + word, never colour alone (WCAG 1.4.1)
        expect(stuck[0].textContent).toMatch(/stuck/i);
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

    it('titles Items and Throw with slots used out of the cap, and a pickup moves it', () => {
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

        // Back to the main page, then the Throw list wears the same counter
        view.key('Backspace');
        view.click('Throw');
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
});
