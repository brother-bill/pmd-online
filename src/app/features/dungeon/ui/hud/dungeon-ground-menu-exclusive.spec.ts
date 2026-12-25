import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore, type ExclusiveTeamView } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enInstant } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * An exclusive item's bag row (doc 88 §6, EX-1f), over the REAL run store and
 * the REAL en.json: a "works from the bag" marker in glyph AND word (WCAG
 * 1.4.1), the word in the row's aria-label, and an Info line naming who the
 * item helps among the bodies the bag hook reaches (`store.exclusiveTeam`,
 * which the turn engine publishes; `exclusive-bag-hook.engine.spec.ts` pins
 * the publishing). The team: Bulbasaur leads, nicknamed Sprout; Charmander
 * and a hatched Elekid follow.
 */

const TEAM: ExclusiveTeamView = {
    set: [{ item: 'grass_silk' }, { item: 'red_silk' }, { item: 'yellow_jewel', rosterId: 'elekid-hatched' }],
    members: [
        { id: 'player', species: 'Bulbasaur', rosterId: 'lead' },
        { id: 'charmander-1', species: 'Charmander', rosterId: 'charmander-1' },
        { id: 'elekid-hatched', species: 'Elekid', rosterId: 'elekid-hatched' },
    ],
};

function body(id: string, speciesName: string, extra: Record<string, unknown>) {
    return {
        id, speciesName, pokemonId: '0000', position: { x: 1, y: 1 }, moves: ['Tackle'], statuses: [],
        heldItem: null, stats: createEntityStats(speciesName, 10), ...extra,
    } as never;
}

function render(bag: string[], team: ExclusiveTeamView = TEAM, portrait = false) {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: enInstant } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: signal(portrait), isTouchDevice: signal(portrait) } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        body('player', 'Bulbasaur', { isPlayer: true, isAlly: false, nickname: 'Sprout' }),
        body('charmander-1', 'Charmander', { isPlayer: false, isAlly: true }),
        body('elekid-hatched', 'Elekid', { isPlayer: false, isAlly: true }),
    ]);
    store.setPhase('player');
    for (const item of bag) store.addToInventory(item, 1);
    store.setExclusiveTeam(team);

    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    function key(name: string) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
        fixture.detectChanges();
    }
    function openBag() {
        key('Escape');
        const items = [...(portrait ? document : host()).querySelectorAll<HTMLButtonElement>('button')].find(b =>
            (b.textContent?.trim() ?? '').startsWith('Items'),
        );
        expect(items).toBeDefined();
        items!.click();
        fixture.detectChanges();
    }
    const rows = () => [...host().querySelectorAll<HTMLElement>('.item-entry')];
    // The item box's Helps line, then its description: what the info line
    // used to say, in that order (doc 85 §4 put the box in its place).
    const boxLine = (part: string) => host().querySelector(`app-item-box .${part}`)?.textContent?.trim() ?? '';
    const info = () => [boxLine('helps'), boxLine('desc')].filter(Boolean).join(' ');
    const who = () => host().querySelector('app-item-box .who')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return { fixture, store, key, openBag, rows, info, who };
}

describe('ground menu — exclusive items in the bag (doc 88 §6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('marks an exclusive row in glyph and word, and says the word in its aria-label', () => {
        const view = render(['oran_berry', 'grass_silk']);
        view.openBag();
        const [berry, silk] = view.rows();
        expect(berry.querySelector('app-bag-row .mark.exclusive')).toBeNull();
        expect(berry.getAttribute('aria-label')).not.toMatch(/works from bag/i);
        // On the bag row (doc 85 §4): the glyph, hidden, beside the word.
        const mark = silk.querySelector('app-bag-row .mark.exclusive')!;
        expect(mark.querySelector('.glyph[aria-hidden="true"]')!.textContent).toBe('🎒');
        expect(mark.textContent?.replace('🎒', '').trim()).toBe('Works from bag');
        expect(silk.getAttribute('aria-label')).toBe('Grass Silk, 1, Works from bag');
    });

    it('keeps the Sticky marker beside it on a stuck exclusive pile, and says both words', () => {
        const view = render(['grass_silk']);
        // A Sticky Trap, bag side: the one pile is the target.
        view.store.makeRandomItemSticky();
        view.openBag();
        const [silk] = view.rows();
        const marks = [...silk.querySelectorAll('app-bag-row .mark')].map(mark => mark.classList[1]);
        expect(marks).toEqual(['sticky', 'exclusive']);
        expect(silk.querySelector('app-bag-row .mark.sticky')!.textContent!.trim()).toBe('Stuck');
        expect(silk.getAttribute('aria-disabled')).toBe('true');
        expect(silk.getAttribute('aria-label')).toBe('Grass Silk, 1, Stuck, Works from bag');
    });

    it('names who it helps first, by the name the party list uses', () => {
        const view = render(['grass_silk', 'red_silk', 'blue_silk']);
        view.openBag();
        // Bulbasaur goes by its nickname.
        expect(view.info().startsWith('Helps: Sprout. ')).toBe(true);
        // Then who can use it (owner 2026-12-22).
        expect(view.who()).toBe('Any Grass-type Pokémon can use it.');
        view.key('ArrowDown');
        expect(view.info().startsWith('Helps: Charmander. ')).toBe(true);
        view.key('ArrowDown');
        expect(view.info().startsWith('Helps nobody on this team. ')).toBe(true);
    });

    it('helps with an egg item only the member the hook reaches through its binding', () => {
        const view = render(['yellow_jewel']);
        view.openBag();
        expect(view.info().startsWith('Helps: Elekid. ')).toBe(true);

        // Without the binding in the hook's set, nobody.
        const unbound = render(['yellow_jewel'], { ...TEAM, set: [] });
        unbound.openBag();
        expect(unbound.info().startsWith('Helps nobody on this team. ')).toBe(true);
    });

    it('marks the Throw page rows too, and says nobody while the hook is off (a dojo bout)', () => {
        const view = render(['grass_silk'], { set: [], members: [] });
        view.key('Escape');
        (view.fixture.componentInstance as unknown as { openThrow(): void }).openThrow();
        view.fixture.detectChanges();
        expect(view.fixture.nativeElement.querySelector('.menu-title')?.textContent).toContain('Throw');
        expect(view.rows()[0].querySelector('app-bag-row .mark.exclusive')?.textContent?.replace('🎒', '').trim()).toBe('Works from bag');
        expect(view.rows()[0].getAttribute('aria-label')).toBe('Grass Silk, 1, Works from bag');
        expect(view.info().startsWith('Helps nobody on this team. ')).toBe(true);
    });
});

// Owner 2026-12-22: on a phone held upright the bag showed one item a page,
// in the 200px strip the game is there, and on 2026-12-25 the actions page was
// found taller than that strip. The rows are measured in a browser
// (e2e/tests/dungeon-menu-phone.spec.ts); this holds the wiring.
describe('ground menu — on a phone held upright', () => {
    afterEach(() => TestBed.resetTestingModule());
    const sheet = () => document.querySelector<HTMLElement>('.cdk-overlay-container .pmd-band-sheet-pane .ground-menu.sheet');

    it('opens the bag and the item’s own pages as a sheet out of the strip, with a Back of its own', () => {
        const view = render(['oran_berry'], TEAM, true);
        view.openBag();
        expect(view.rows(), 'still drawn in the strip').toEqual([]);
        expect(sheet()!.classList).toContain('bag-sheet');
        expect(sheet()!.querySelectorAll('app-bag-row').length).toBe(1);

        sheet()!.querySelector<HTMLButtonElement>('.item-entry')!.click();
        view.fixture.detectChanges();
        expect(sheet()!.querySelector('.menu-title')!.textContent).toContain('Oran Berry');

        // Back to the bag, then to the actions page: a sheet too, without the
        // bag's own box, and its button closes the menu.
        const back = () => {
            sheet()!.querySelector<HTMLButtonElement>('.sheet-dismiss')!.click();
            view.fixture.detectChanges();
        };
        back();
        expect(sheet()!.querySelectorAll('app-bag-row').length).toBe(1);
        expect(sheet()!.querySelector('.sheet-dismiss')!.textContent!.trim()).toBe('Back');
        back();
        expect(sheet()!.classList).not.toContain('bag-sheet');
        expect(sheet()!.querySelector('.menu-title')!.textContent).toContain('Actions');
        expect(sheet()!.querySelector('.sheet-dismiss')!.textContent!.trim()).toBe('Close');
        back();
        expect(sheet()).toBeNull();
        expect((view.fixture.nativeElement as HTMLElement).querySelector('.ground-menu')).toBeNull();
        view.fixture.destroy();
    });

    it('leaves Enter and Space on the sheet’s button to that button, never to the row under the cursor', () => {
        const view = render(['oran_berry'], TEAM, true);
        view.key('Escape');
        const press = (key: string) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            sheet()!.querySelector('.sheet-dismiss')!.dispatchEvent(event);
            view.fixture.detectChanges();
            return event.defaultPrevented;
        };
        expect([press('Enter'), press(' ')]).toEqual([false, false]);
        // Still the actions page: the first row (Moves) was not opened.
        expect(sheet()!.querySelector('.menu-title')!.textContent).toContain('Actions');
        view.fixture.destroy();
    });

    it('stays in place on a desktop or a phone on its side', () => {
        const view = render(['oran_berry']);
        view.openBag();
        expect(view.rows().length).toBe(1);
        expect(sheet()).toBeNull();
        expect(document.querySelector('.sheet-dismiss')).toBeNull();
    });
});
