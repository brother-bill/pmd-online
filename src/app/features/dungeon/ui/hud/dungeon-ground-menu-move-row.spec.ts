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
import type { DungeonEntitySnapshot, MoveLockReason, MoveSlotSnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { MOVE_LOCK_REASON_KEYS, MOVE_LOCK_WORD_KEYS } from './move-cast';
import { enNode, enText } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The move pages' rows as `app-move-row` (doc 85 §3, BM-1): each state a
 * slot can be in is a WORD on the row and in the row's accessible name,
 * never color alone, and the name is in the move card's order. Over the
 * REAL store and the en pack.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const PARTNER = 'roster-partner';

function snapshot(id: string, species: string, isPlayer: boolean, moveSlots: MoveSlotSnapshot[]): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: isPlayer ? { x: 5, y: 5 } : { x: 6, y: 5 },
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: moveSlots.map(slot => slot.name),
        moveSlots,
        isPlayer,
        isAlly: !isPlayer,
    };
}

function render(leader: MoveSlotSnapshot[], partner: MoveSlotSnapshot[] = []) {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn(), claimInput: () => () => undefined } },
            { provide: PARTY_ROSTER, useValue: { isActive: signal(false), peers: signal([]) } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([
        snapshot('player', 'Pikachu', true, leader),
        ...(partner.length ? [snapshot(PARTNER, 'Charmander', false, partner)] : []),
    ]);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const key = (k: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const click = (label: string) => {
        const button = [...host().querySelectorAll('button')].find(b => b.textContent?.trim().startsWith(label));
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    };
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    const row = (name: string) => rows().find(r => r.querySelector('app-move-row .name')?.textContent?.trim() === name);
    /** Open the leader's Moves page. */
    const openMoves = () => {
        key('Escape');
        click('Moves');
    };
    return { host, key, click, rows, row, openMoves };
}

const EMBER = { name: 'Ember', currentPp: 22, maxPp: 25 };
/** "Ember, Fire, Special, power 40, 22 of 25 PP": the move card's order. */
const EMBER_WORDS = 'Ember, Fire, Special, power 40, 22 of 25 PP';

describe('the Moves page draws each move as its row (doc 85 §3)', () => {
    it('names a plain row in the move card\'s order, with its type, glyph, power and PP drawn', () => {
        const view = render([EMBER, { name: 'Growl', currentPp: 40, maxPp: 40 }]);
        view.openMoves();
        const ember = view.row('Ember')!;
        expect(ember.getAttribute('aria-label')).toBe(EMBER_WORDS);
        expect(ember.querySelector('app-type-icon')!.getAttribute('data-type')).toBe('Fire');
        expect(ember.querySelector('app-move-category-icon')!.getAttribute('data-category')).toBe('Special');
        expect(ember.querySelector('app-move-row .power')!.textContent!.trim()).toBe('40');
        expect(ember.querySelector('app-move-row .pp')!.textContent!.trim()).toBe('22/25');
        expect(ember.querySelector('app-move-row .state')).toBeNull();
        // A Status move has a dash for power, and says none.
        const growl = view.row('Growl')!;
        expect(growl.querySelector('app-move-row .power')!.textContent!.trim()).toBe('—');
        expect(growl.getAttribute('aria-label')).toBe('Growl, Normal, Status, 40 of 40 PP');
        // Link moves / Reorder moves stay plain rows.
        expect(view.rows().filter(r => r.querySelector('app-move-row')).length).toBe(2);
    });

    it('says No PP on a dry row, empties its PP, and names it as restorable', () => {
        const view = render([{ name: 'Ember', currentPp: 0, maxPp: 25 }]);
        view.openMoves();
        const ember = view.row('Ember')!;
        expect(ember.querySelector('app-move-row .state.alert')!.textContent!.trim()).toBe('No PP');
        expect(ember.querySelector('app-move-row .pp.empty')!.textContent!.trim()).toBe('0/25');
        expect(ember.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 0 of 25 PP, no PP, choose to restore');
    });

    it('says Sealed on a sealed row', () => {
        const view = render([{ ...EMBER, sealed: true }]);
        view.openMoves();
        const ember = view.row('Ember')!;
        expect(ember.querySelector('app-move-row .state.alert')!.textContent!.trim()).toBe('Sealed');
        expect(ember.getAttribute('aria-label')).toBe(`${EMBER_WORDS}, sealed`);
        expect(ember.getAttribute('aria-disabled')).toBe('true');
    });

    it.each(Object.keys(MOVE_LOCK_WORD_KEYS) as MoveLockReason[])('says the %s lock in its word, and its reason in the name', reason => {
        const view = render([{ ...EMBER, lockedBy: reason }]);
        view.openMoves();
        const ember = view.row('Ember')!;
        expect(ember.querySelector('app-move-row .state.alert')!.textContent!.trim()).toBe(enText(MOVE_LOCK_WORD_KEYS[reason]));
        expect(ember.getAttribute('aria-label')).toBe(`${EMBER_WORDS}, ${enText(MOVE_LOCK_REASON_KEYS[reason])}`);
    });

    it('tags a room-wide move Hits allies inside the row, armed while a teammate is in the blast', () => {
        const view = render([
            { name: 'Surf', currentPp: 20, maxPp: 20, hitsAllies: true },
            { name: 'Earthquake', currentPp: 10, maxPp: 10, hitsAllies: true, alliesInBlast: 1 },
        ]);
        view.openMoves();
        const surf = view.row('Surf')!;
        expect(surf.querySelector('app-move-row .marks .ally-warn:not(.armed)')!.textContent!.trim()).toBe('Hits allies');
        expect(surf.getAttribute('aria-label')).toBe('Surf, Water, Special, power 90, 20 of 20 PP, Hits allies');
        const quake = view.row('Earthquake')!;
        expect(quake.querySelector('app-move-row .marks .ally-warn.armed')).not.toBeNull();
        expect(quake.getAttribute('aria-label')).toBe(
            'Earthquake, Ground, Physical, power 100, 10 of 10 PP, Hits allies, Allies in range',
        );
    });

    it('keeps the chain bracket outside the row, and says the chain in words', () => {
        const view = render([
            { ...EMBER, linkedToNext: true },
            { name: 'Scratch', currentPp: 35, maxPp: 35 },
            { name: 'Growl', currentPp: 40, maxPp: 40 },
        ]);
        view.openMoves();
        const [ember, scratch, growl] = ['Ember', 'Scratch', 'Growl'].map(name => view.row(name)!);
        expect(ember.querySelector('.move-entry > .link-col > .link-mark')!.textContent).toBe('┌');
        expect(ember.querySelector('app-move-row .link-mark')).toBeNull();
        expect(scratch.querySelector('.move-entry > .link-col > .link-mark')!.textContent).toBe('└');
        expect(growl.querySelector('.link-mark')).toBeNull();
        expect(ember.getAttribute('aria-label')).toBe(`${EMBER_WORDS}, linked to the next move`);
        expect(scratch.getAttribute('aria-label')).toBe('Scratch, Normal, Physical, power 40, 35 of 35 PP, linked to the move before');
        expect(growl.getAttribute('aria-label')).toBe('Growl, Normal, Status, 40 of 40 PP');
    });

    it('carries the rank meter inside the row, and its words last in the name', () => {
        const view = render([{ name: 'Thunderbolt', currentPp: 10, maxPp: 10, rankPoints: 32, linkedToNext: true }, EMBER]);
        view.openMoves();
        const thunderbolt = view.row('Thunderbolt')!;
        expect(thunderbolt.querySelector('app-move-row .marks app-move-rank-meter')).not.toBeNull();
        expect(thunderbolt.getAttribute('aria-label')).toBe(
            'Thunderbolt, Electric, Special, power 90, 10 of 10 PP, linked to the next move, Rank 2 of 5, 32 of 50 points',
        );
    });
});
