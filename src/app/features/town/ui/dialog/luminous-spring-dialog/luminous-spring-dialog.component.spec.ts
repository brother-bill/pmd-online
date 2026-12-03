import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { LuminousSpringDialogComponent } from './luminous-spring-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import type { PmdProfile, PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { FakeCollection } from '../../../../../core/services/database/database.testing';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { EvolutionSceneService } from '../../../services/evolution-scene.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { RosterIdentityService } from '../../../../../core/services/save/roster-identity.service';

const shinyCharmander: PmdRosterEntry = {
    id: 'shiny-charmander',
    species: 'Charmander',
    dexNo: 4,
    level: 16,
    xp: 4096,
    moves: ['Scratch', 'Growl', 'Ember'],
    heldItem: 'power_band',
    partySlot: 0,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    shiny: true,
    gender: 'M',
};

const profile: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
};

/**
 * The spring's own path (owner 2026-11-04: does a shiny stay shiny when it
 * evolves?). The real SaveService over fake collections, the real button:
 * the row the spring writes is the one the save spec pins, coat included.
 */
describe('LuminousSpringDialogComponent — a shiny evolves into a shiny', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<LuminousSpringDialogComponent>>;
    let roster: FakeCollection<PmdRosterEntry & Record<string, unknown>>;
    let playRoster: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        roster = new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', [
            { ...shinyCharmander, moves: [...shinyCharmander.moves] } as PmdRosterEntry &
                Record<string, unknown>,
        ]);
        const collections = {
            pmdRoster: roster,
            pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
                profile as PmdProfile & Record<string, unknown>,
            ]),
            pmdBag: new FakeCollection('itemId', []),
            pmdStorage: new FakeCollection('itemId', []),
            pmdMissions: new FakeCollection('id', []),
            pmdTownRecords: new FakeCollection('id', []),
        };
        const translate = enTranslation();
        playRoster = vi.fn(async () => 'watched');
        await TestBed.configureTestingModule({
            imports: [LuminousSpringDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn(), closed: new Subject<void>() } },
                {
                    provide: DatabaseService,
                    useValue: { collections: async () => collections, listRunStates: async () => [] },
                },
                { provide: TranslateService, useValue: translate },
                { provide: TranslationService, useValue: translate },
                { provide: DialogService, useValue: { open: vi.fn() } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: EvolutionSceneService, useValue: { playRoster } },
            ],
        }).compileComponents();
    });

    afterEach(() => fixture?.destroy());

    /** The loads are untracked promises — drain the macrotask queue. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    it('keeps shiny, gender, moves, level and held item through the spring', async () => {
        const changes: Parameters<RosterIdentityService['publish']>[0][] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(change => changes.push(change));
        fixture = TestBed.createComponent(LuminousSpringDialogComponent);
        fixture.detectChanges();
        await settle();

        const el = fixture.nativeElement as HTMLElement;
        const button = el.querySelector<HTMLButtonElement>(
            'button[aria-label="Evolve Charmander into Charmeleon"]',
        );
        expect(button).not.toBeNull();
        button!.click();
        await settle();

        const kept = {
            id: 'shiny-charmander',
            shiny: true,
            gender: 'M',
            level: 16,
            xp: 4096,
            moves: ['Scratch', 'Growl', 'Ember'],
            heldItem: 'power_band',
            partySlot: 0,
        };
        expect(await TestBed.inject(SaveService).getRoster()).toEqual([
            { ...shinyCharmander, species: 'Charmeleon', dexNo: 5 },
        ]);
        expect(changes.map(c => c.after)).toEqual([
            expect.objectContaining({ species: 'Charmeleon', ...kept }),
        ]);
        // The scene plays once the evolution is saved, both forms shiny.
        expect(playRoster).toHaveBeenCalledTimes(1);
        expect(playRoster).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Charmander', shiny: true }),
            expect.objectContaining({ species: 'Charmeleon', shiny: true }),
        );
        // The row's button left with Charmander: once the scene closes, focus
        // is back inside the spring (its close button), never on <body>.
        await settle();
        expect(document.activeElement).toBe(el.querySelector('[data-pmd-frame-close]'));
    });
});
