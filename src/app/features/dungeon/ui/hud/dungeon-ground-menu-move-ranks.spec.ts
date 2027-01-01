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
import type { DungeonEntitySnapshot, MoveSlotSnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { MOVE_RANK_POINTS_CAP } from '../../../../shared/lib/pokemon-data';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * Move ranks on the ground menu (doc 87 §7, MR-6): the Moves page and a
 * partner's Moves page draw each rankable move's chip and exp bar in its
 * row, say its rank in the row's name, and give its bonuses in the info
 * line. The points ride the snapshot's slots (`MoveSlotSnapshot.rankPoints`,
 * set by the engine off the run's ledger), so the rows here are fed them
 * the same way. Over the REAL store and the en pack.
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
            { provide: DungeonRunService, useValue: { isActive: () => false, isPit: () => false, isDojo: () => false } },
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
    /** The move box's rank line (doc 85 §3), which took the info line's place under the list. */
    const info = () => host().querySelector('.menu-info.move-box .rank')?.textContent?.trim() ?? '';
    const hover = (name: string) => {
        row(name)!.dispatchEvent(new MouseEvent('mouseenter'));
        fixture.detectChanges();
    };
    return { host, key, click, rows, row, info, hover };
}

const LEADER: MoveSlotSnapshot[] = [
    { name: 'Thunderbolt', currentPp: 10, maxPp: 10, rankPoints: 32 },
    { name: 'Growl', currentPp: 20, maxPp: 20, rankPoints: 0 },
    { name: 'Quick Attack', currentPp: 20, maxPp: 22, rankPoints: MOVE_RANK_POINTS_CAP },
];

describe('the Moves page: a rank chip and exp bar on every rankable move (doc 87 §7)', () => {
    it('draws the chip and the bar in the row, filled to this rank\'s share', () => {
        const view = render(LEADER);
        view.key('Escape');
        view.click('Moves');
        const meter = view.row('Thunderbolt')!.querySelector('app-move-rank-meter')!;
        expect(meter.querySelector('.chip')!.textContent!.trim()).toBe('R2');
        expect((meter.querySelector('.fill') as HTMLElement).style.width).toBe('48.6%');
        const top = view.row('Quick Attack')!.querySelector('app-move-rank-meter')!;
        expect(top.querySelector('.chip')!.textContent!.trim()).toBe('R5');
        expect(top.querySelector('.max-word')!.textContent!.trim()).toBe('Max');
    });

    it('puts the rank\'s numbers in the row\'s name, and the row is the one control (no second meter)', () => {
        const view = render(LEADER);
        view.key('Escape');
        view.click('Moves');
        const thunderbolt = view.row('Thunderbolt')!;
        expect(thunderbolt.getAttribute('aria-label')).toBe(
            'Thunderbolt, Electric, Special, power 90, 10 of 10 PP, Rank 2 of 5, 32 of 50 points',
        );
        expect(view.row('Quick Attack')!.getAttribute('aria-label')).toContain('Rank 5 of 5, Max');
        expect(thunderbolt.querySelector('[role="meter"]')).toBeNull();
    });

    it('gives a move that does not rank no chip and no bar, and says so in its detail', () => {
        const view = render(LEADER);
        view.key('Escape');
        view.click('Moves');
        const growl = view.row('Growl')!;
        expect(growl.querySelector('app-move-rank-meter:not(.blank)')).toBeNull();
        expect(growl.getAttribute('aria-label')).toBe('Growl, Normal, Status, 20 of 20 PP');
        view.hover('Growl');
        expect(view.info()).toBe("Doesn't rank");
    });

    it('lists each bonus in the move box under the cursor, the points in text', () => {
        const view = render(LEADER);
        view.key('Escape');
        view.click('Moves');
        view.hover('Thunderbolt');
        expect(view.info()).toBe('Rank 2 (32 / 50): Power 92 (+2), PP 10');
    });

    it('shows no rank on a list whose slots carry no points (a dojo bout, an escort)', () => {
        const view = render([{ name: 'Thunderbolt', currentPp: 10, maxPp: 10 }]);
        view.key('Escape');
        view.click('Moves');
        expect(view.row('Thunderbolt')!.querySelector('app-move-rank-meter')).toBeNull();
        expect(view.row('Thunderbolt')!.getAttribute('aria-label')).toBe('Thunderbolt, Electric, Special, power 90, 10 of 10 PP');
        view.hover('Thunderbolt');
        expect(view.info()).not.toContain('Rank');
    });
});

describe('Team → a partner → Moves: the partner\'s moves rank too', () => {
    it('draws the chip and bar on the partner\'s rows, with the words in each row\'s name', () => {
        const view = render(LEADER, [
            { name: 'Ember', currentPp: 20, maxPp: 25, rankPoints: 50 },
            { name: 'Growl', currentPp: 40, maxPp: 40, rankPoints: 0 },
        ]);
        view.key('Escape');
        view.click('Team');
        view.click('Charmander');
        view.click('Moves');
        const ember = view.row('Ember')!;
        expect(ember.querySelector('app-move-rank-meter .chip')!.textContent!.trim()).toBe('R3');
        expect(ember.getAttribute('aria-label')).toContain('Rank 3 of 5, 50 of 120 points');
        expect(view.row('Growl')!.querySelector('app-move-rank-meter:not(.blank)')).toBeNull();
        view.hover('Ember');
        expect(view.info().startsWith('Rank 3 (50 / 120): ')).toBe(true);
    });
});
