import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { LINK_BOX_ITEM_ID } from '../../../../shared/config/item-registry';
import { enNode } from '../../../../../testing/en-pack';
import { AppEvents, EventBus } from '../../../../shared/events';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * A partner's links, from the ground menu (owner, 2026-12-06, dec7 review:
 * "partners can hold and use links"). Team → the partner → Moves lists its
 * moves with its own chain bracket, then the same two rows the leader's
 * Moves page ends in, Link moves and Reorder moves. Both pages are the
 * leader's pages pointed at the partner: what they ask the engine carries
 * the partner's id (`memberId`), and the leader's own asks carry none.
 *
 * Over the REAL store and the en pack, as `dungeon-ground-menu-party.spec`
 * is, so labels are what a screen reader hears.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const PARTNER = 'roster-partner';

function snapshot(
    id: string,
    species: string,
    flags: { isPlayer?: boolean; isAlly?: boolean; moves: string[]; links: boolean[] },
): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: flags.isPlayer ? { x: 5, y: 5 } : { x: 6, y: 5 },
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: flags.moves,
        moveSlots: flags.moves.map((name, i) => ({
            name,
            currentPp: 10,
            maxPp: 20,
            ...(flags.links[i] ? { linkedToNext: true } : {}),
        })),
        isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false,
    };
}

function render(partnerLinks: boolean[] = [false, false]) {
    const pad = new Subject<{ type: string; action: string }>();
    const asked: { event: string; payload: unknown }[] = [];
    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, payload: unknown) => {
        if (event === AppEvents.TOGGLE_MOVE_LINK || event === AppEvents.MOVE_MOVE_SLOT || event === AppEvents.LINK_MOVES) {
            asked.push({ event, payload });
        }
        return true;
    }) as never);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), claimInput: () => () => undefined } },
            { provide: PARTY_ROSTER, useValue: { isActive: signal(false), peers: signal([]) } },
            { provide: DungeonRunService, useValue: { isActive: () => false, isPit: () => false, isDojo: () => false } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.addToInventory(LINK_BOX_ITEM_ID, 2);
    store.syncEntities([
        snapshot('player', 'Squirtle', { isPlayer: true, moves: ['Water Gun', 'Tackle'], links: [false] }),
        snapshot(PARTNER, 'Charmander', {
            isAlly: true,
            moves: ['Ember', 'Scratch', 'Growl'],
            links: partnerLinks,
        }),
    ]);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const key = (k: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const click = (label: string) => {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    };
    const rows = () => [...host().querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')];
    /** A move row's name (doc 85 §3), or a plain row's label. */
    const rowLabels = () =>
        rows().map(b => (b.querySelector('app-move-row .name') ?? b.querySelector('.item-name') ?? b).textContent?.trim());
    const openPartnerMoves = () => {
        key('Escape');
        click('Team');
        click('Charmander');
        click('Moves');
    };
    return { store, fixture, host, key, click, rows, rowLabels, asked, openPartnerMoves };
}

afterEach(() => vi.restoreAllMocks());

describe('Team → a partner → Moves arranges the partner links', () => {
    it('ends the partner moves with Link moves and Reorder moves', () => {
        const view = render();
        view.openPartnerMoves();
        expect(view.rowLabels()).toEqual(['Ember', 'Scratch', 'Growl', 'Link moves ▸', 'Reorder moves ▸']);
    });

    it('draws the partner own chain on its move rows, in words too', () => {
        const view = render([true, false]);
        view.openPartnerMoves();
        const [ember, scratch, growl] = view.rows();
        expect(ember.textContent).toContain('┌');
        expect(scratch.textContent).toContain('└');
        expect(growl.textContent).not.toMatch(/[┌├└]/);
        expect(ember.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 10 of 20 PP, On, linked to the next move');
        expect(scratch.getAttribute('aria-label')).toBe('Scratch, Normal, Physical, power 40, 10 of 20 PP, On, linked to the move before');
        expect(growl.getAttribute('aria-label')).toBe('Growl, Normal, Status, 10 of 20 PP, On');
    });

    it('links the partner moves, asking the engine with the partner id', () => {
        const view = render();
        view.openPartnerMoves();
        view.click('Link moves');
        expect(view.rowLabels()).toEqual(['Ember', 'Scratch', 'Growl']);
        view.click('Ember');
        expect(view.rowLabels()).toEqual(['Ember', 'Scratch', 'Growl']);
        // Ember with Growl, two slots apart: the engine brings Growl up.
        view.click('Growl');
        expect(view.asked).toEqual([
            { event: AppEvents.LINK_MOVES, payload: { first: 0, second: 2, memberId: PARTNER } },
        ]);
    });

    it('breaks a partner link with the partner id', () => {
        const view = render([true, false]);
        view.openPartnerMoves();
        view.click('Link moves');
        view.rows()[0].click();
        view.fixture.detectChanges();
        expect(view.asked).toEqual([
            { event: AppEvents.TOGGLE_MOVE_LINK, payload: { index: 0, memberId: PARTNER } },
        ]);
    });

    it('reorders the partner moves, asking with the partner id', () => {
        const view = render();
        view.openPartnerMoves();
        view.click('Reorder moves');
        const names = [...view.host().querySelectorAll('.move-name')].map(el => el.textContent?.trim());
        expect(names).toEqual(['Ember', 'Scratch', 'Growl']);
        const down = view.host().querySelectorAll('.reorder-row')[0]!
            .querySelectorAll<HTMLButtonElement>('.reorder-arrow')[1];
        down.click();
        view.fixture.detectChanges();
        expect(view.asked).toEqual([
            { event: AppEvents.MOVE_MOVE_SLOT, payload: { index: 0, step: 1, memberId: PARTNER } },
        ]);
    });

    it('the leader own Link moves page still asks for the leader, with no id', () => {
        const view = render();
        view.key('Escape');
        view.click('Moves');
        view.click('Link moves');
        expect(view.rowLabels()).toEqual(['Water Gun', 'Tackle']);
        view.click('Water Gun');
        view.click('Tackle');
        expect(view.asked).toEqual([{ event: AppEvents.LINK_MOVES, payload: { first: 0, second: 1 } }]);
    });
});
