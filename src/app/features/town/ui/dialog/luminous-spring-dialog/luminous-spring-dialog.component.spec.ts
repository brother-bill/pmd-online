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

/**
 * Player reports 2026-12-04: a Skitty never showed at the Spring and the
 * Luminous Ribbon would not take it, with nothing saying it needs a Moon
 * Stone. The Spring now lists what each member still needs, and for an item
 * where one comes from.
 */
describe('LuminousSpringDialogComponent — what an evolution still needs', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<LuminousSpringDialogComponent>>;

    function member(id: string, species: string, dexNo: number, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
        return { ...shinyCharmander, id, species, dexNo, level: 30, shiny: false, partySlot: -1, ...extra };
    }

    async function open(
        members: PmdRosterEntry[],
        bag: { itemId: string; qty: number }[] = [],
        storage: { itemId: string; qty: number; lockedQty: number }[] = [],
    ): Promise<HTMLElement> {
        const collections = {
            pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
                'id',
                members as (PmdRosterEntry & Record<string, unknown>)[],
            ),
            pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
                profile as PmdProfile & Record<string, unknown>,
            ]),
            pmdBag: new FakeCollection('itemId', bag),
            pmdStorage: new FakeCollection('itemId', storage),
            pmdMissions: new FakeCollection('id', []),
            pmdTownRecords: new FakeCollection('id', []),
        };
        const translate = enTranslation();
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
                { provide: EvolutionSceneService, useValue: { playRoster: vi.fn() } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(LuminousSpringDialogComponent);
        fixture.detectChanges();
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    afterEach(() => fixture?.destroy());

    const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('names the Moon Stone a Skitty needs, says the player has none, and where to find one', async () => {
        const el = await open([member('skitty', 'Skitty', 300, { gender: 'F' })]);
        const need = el.querySelector('.need');
        expect(text(need?.querySelector('.need-line'))).toBe('→ Delcatty needs: Moon Stone (you have none)');
        expect(need?.querySelector('.item app-item-icon')).not.toBeNull();
        const sources = [...(need?.querySelectorAll('.sources li') ?? [])].map(text);
        expect(sources[0]).toBe(
            'Kecleon evolution shops, on some floors of Crystal Crossing, Mystifying Forest, and Moonlit Courtyard',
        );
        // The Pretty Box lies on floors too since #5821.
        expect(sources).toContain(
            'Pretty Box, lying on dungeon floors or past a sealed staircase (Xatu opens it in town)',
        );
        // Nothing to press: the Skitty cannot evolve yet.
        expect(el.querySelector('button.action')).toBeNull();
        // The Ribbon's rule is on the page.
        expect(text(el)).toContain('It never replaces a stone or another evolution item');
    });

    it('points at storage when the stone is there, not in the bag', async () => {
        const el = await open([member('gligar', 'Gligar', 207)], [], [{ itemId: 'razor_fang', qty: 1, lockedQty: 0 }]);
        expect(text(el.querySelector('.need-line'))).toBe(
            '→ Gliscor needs: Razor Fang (1 in storage: take one out to your bag)',
        );
        expect(el.querySelector('.sources')).toBeNull();
    });

    it('offers the evolution, item and all, once the stone is in the bag', async () => {
        const el = await open([member('skitty', 'Skitty', 300)], [{ itemId: 'moon_stone', qty: 1 }]);
        const button = el.querySelector<HTMLButtonElement>('button[aria-label="Evolve Skitty into Delcatty"]');
        expect(text(button)).toContain('(Moon Stone)');
        expect(el.querySelector('.need')).toBeNull();
    });

    it('names the IQ a Buneary needs, and the Ribbon (with its sources) a Woobat needs', async () => {
        const el = await open([
            member('buneary', 'Buneary', 427, { iq: 120 }),
            member('woobat', 'Woobat', 527),
        ]);
        const lines = [...el.querySelectorAll('.need-line')].map(text);
        expect(lines).toEqual([
            '→ Lopunny needs IQ 200 (now 120). Feed it Gummis to raise its IQ.',
            '→ Swoobat needs: Luminous Ribbon (you have none)',
        ]);
        const ribbonSources = [...el.querySelectorAll('.need')[1].querySelectorAll('.sources li')].map(text);
        expect(ribbonSources).toContain('The Kecleon Shop in town, on some days');
    });

    // Player reports 2026-12-04 (dec7): a Gligar given its Razor Fang to
    // hold, as the main series has it, was told it had none.
    it('counts the Razor Fang a Gligar holds, and spends that copy', async () => {
        const el = await open([member('gligar', 'Gligar', 207, { heldItem: 'razor_fang' })], [{ itemId: 'razor_fang', qty: 1 }]);
        const button = el.querySelector<HTMLButtonElement>('button[aria-label="Evolve Gligar into Gliscor"]');
        expect(text(button)).toContain('(the Razor Fang it holds)');
        expect(el.querySelector('.need')).toBeNull();
        button!.click();
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        const save = TestBed.inject(SaveService);
        expect(await save.getRoster()).toEqual([
            expect.objectContaining({ id: 'gligar', species: 'Gliscor', heldItem: null }),
        ]);
        // The bag's copy is still there: the held one was spent.
        expect((await save.getBag()).find(entry => entry.itemId === 'razor_fang')?.qty).toBe(1);
    });

    it('never counts a held copy that is stuck fast', async () => {
        const el = await open([member('gligar', 'Gligar', 207, { heldItem: 'razor_fang', heldItemSticky: true })]);
        expect(el.querySelector('button.action')).toBeNull();
        expect(text(el.querySelector('.need-line'))).toBe('→ Gliscor needs: Razor Fang (you have none)');
    });

    it('names a teammate holding the item another member needs', async () => {
        const el = await open([
            member('gligar', 'Gligar', 207),
            member('pikachu', 'Pikachu', 25, { heldItem: 'razor_fang', nickname: 'Sparky' }),
        ]);
        const need = [...el.querySelectorAll('.need')].find(li => text(li).includes('Gliscor'));
        expect(text(need?.querySelector('.need-line'))).toBe(
            '→ Gliscor needs: Razor Fang (Sparky holds one: give it to this Pokémon or put it back in your bag)',
        );
        expect(need?.querySelector('.sources')).toBeNull();
    });

    it('takes the Ribbon an Eevee holds, and says the IQ Espeon and Umbreon still want', async () => {
        const el = await open([member('eevee', 'Eevee', 133, { iq: 40, heldItem: 'luminous_ribbon' })]);
        const button = el.querySelector<HTMLButtonElement>('button[aria-label="Evolve Eevee into Sylveon"]');
        expect(text(button)).toContain('(the Luminous Ribbon it holds)');
        const lines = [...el.querySelectorAll('.need-line')].map(text);
        expect(lines).toContain('→ Espeon needs IQ 100 (now 40) and: Luminous Ribbon (it holds one)');
        expect(lines).toContain('→ Umbreon needs IQ 100 (now 40) and: Luminous Ribbon (it holds one)');
    });
});
