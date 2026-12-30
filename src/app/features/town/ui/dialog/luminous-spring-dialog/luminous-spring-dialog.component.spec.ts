import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject, of } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { packText, switchablePack } from '../../../../../../testing/switchable-pack';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { LuminousSpringDialogComponent, type LuminousSpringDialogData } from './luminous-spring-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import type { PmdProfile, PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { FakeCollection } from '../../../../../core/services/database/database.testing';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { EvolutionSceneService } from '../../../services/evolution-scene.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { RosterIdentityService } from '../../../../../core/services/save/roster-identity.service';
import { TownLightingService } from '../../../../../core/services/scene-lighting/town-lighting.service';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { MOVE_REPLACE_DIALOG } from '../../../../../core/dialogs/move-replace.dialog';
import { hourFormFixedFlag } from '../../../../../shared/config/hour-form-rule';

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

/** The rule line the Spring shows wherever a row depends on the hour (owner 2026-12-19). */
const FORM_RULE =
    "A Lycanroc's form is permanent: a Rockruff keeps the form it evolves into. A Lycanroc you had before this rule may change once, free, into the form of the hour.";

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
    /** The game clock the Spring reads (`TownLightingService.now()`): noon in New York, EST. */
    let springNow = new Date('2026-12-14T17:00:00Z');
    /** The answer the Spring's confirm gets (a Lycanroc's one change of form asks first). */
    let confirmAnswer = true;
    /** The profile's story flags the Spring opens over. */
    let springFlags: Record<string, boolean> = {};

    function member(id: string, species: string, dexNo: number, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
        return { ...shinyCharmander, id, species, dexNo, level: 30, shiny: false, partySlot: -1, ...extra };
    }

    async function open(
        members: PmdRosterEntry[],
        bag: { itemId: string; qty: number }[] = [],
        storage: { itemId: string; qty: number; lockedQty: number }[] = [],
        data: LuminousSpringDialogData | null = null,
        pack?: ReturnType<typeof switchablePack>,
    ): Promise<HTMLElement> {
        const collections = {
            pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
                'id',
                members as (PmdRosterEntry & Record<string, unknown>)[],
            ),
            pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
                { ...profile, storyFlags: { ...springFlags } } as PmdProfile & Record<string, unknown>,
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
                { provide: DialogService, useValue: { open: vi.fn(), confirm: vi.fn(async () => confirmAnswer) } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: EvolutionSceneService, useValue: { playRoster: vi.fn() } },
                { provide: DIALOG_DATA, useValue: data },
                { provide: TownLightingService, useValue: { now: () => springNow } },
                ...(pack
                    ? [
                          { provide: TranslateService, useValue: { instant: pack.instant } },
                          { provide: PAGE_LANGUAGE, useValue: pack.language },
                      ]
                    : []),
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

    afterEach(() => {
        fixture?.destroy();
        springNow = new Date('2026-12-14T17:00:00Z');
        confirmAnswer = true;
        springFlags = {};
    });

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

    it("names the item, its boxes and the cost in the player's language, through a switch", async () => {
        const pack = switchablePack('es');
        const el = await open(
            [
                member('skitty', 'Skitty', 300),
                member('gligar', 'Gligar', 207, { heldItem: 'razor_fang' }),
                member('eevee', 'Eevee', 133),
                member('woobat', 'Woobat', 527),
            ],
            [{ itemId: 'fire_stone', qty: 1 }],
            [],
            null,
            pack,
        );
        const itemNames = () => [...el.querySelectorAll('.need .item')].map(text);
        const costs = () => [...el.querySelectorAll('.cost')].map(text);
        const sources = () => [...el.querySelectorAll('.sources li')].map(text).join(' ');
        expect(itemNames()).toContain('Piedra Lunar');
        expect(itemNames()).toContain('Lazo Luminoso');
        expect(costs()).toContain(`(${packText('es', 'item_names.id.fire_stone')})`);
        expect(costs().join(' ')).toContain(packText('es', 'item_names.id.razor_fang'));
        expect(sources()).toContain(packText('es', 'item_names.id.box_pretty'));
        expect(sources()).not.toContain('Pretty Box');

        pack.language.set('en');
        fixture.detectChanges();
        expect(itemNames()).toContain('Moon Stone');
        expect(itemNames()).toContain('Luminous Ribbon');
        expect(costs()).toContain('(Fire Stone)');
        expect(sources()).toContain('Pretty Box');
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

    // In-game report on build d678648f8: "Sylveon and other eeveelutions only
    // get an eevee moveset". The level-up list has a move for evolving, and
    // nothing taught it.
    describe('the move a species learns on evolving', () => {
        const FOUR = ['Quick Attack', 'Swift', 'Bite', 'Copycat'];
        const eevee = (moves: string[], extra: Partial<PmdRosterEntry> = {}) =>
            member('eevee', 'Eevee', 133, { iq: 100, heldItem: 'luminous_ribbon', moves, ...extra });

        /** Presses Evolve into `species`, the keep-4 prompt answering `forget`. */
        async function evolveInto(el: HTMLElement, species: string, forget: string | null = null) {
            const openDialog = vi.fn(() => ({ closed: of(forget) }));
            Object.assign(TestBed.inject(DialogService), { openDialog });
            el.querySelector<HTMLButtonElement>(`button[aria-label="Evolve Eevee into ${species}"]`)!.click();
            for (let i = 0; i < 6; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
            }
            const [after] = await TestBed.inject(SaveService).getRoster();
            return { after, openDialog };
        }

        it.each([
            ['Vaporeon', 'water_stone', 'Water Gun'],
            ['Jolteon', 'thunderstone', 'Thunder Shock'],
            ['Flareon', 'fire_stone', 'Ember'],
            ['Espeon', 'luminous_ribbon', 'Confusion'],
            ['Umbreon', 'luminous_ribbon', 'Snarl'],
            ['Leafeon', 'mossy_rock', 'Razor Leaf'],
            ['Glaceon', 'frozen_rock', 'Icy Wind'],
            ['Sylveon', 'luminous_ribbon', 'Disarming Voice'],
        ])('teaches a new %s its own move in a free slot, asking nothing', async (species, heldItem, move) => {
            const el = await open([eevee(FOUR.slice(0, 3), { heldItem })]);
            const { after, openDialog } = await evolveInto(el, species);
            expect(after).toMatchObject({ species, moves: [...FOUR.slice(0, 3), move] });
            expect(openDialog).not.toHaveBeenCalled();
            expect(text(el.querySelector('[role="status"]'))).toBe(`${species} learned ${move}!`);
        });

        it('asks a full moveset which move to forget, and swaps it in place', async () => {
            const el = await open([eevee(FOUR, { pp: [1, 2, 3, 4], moveLinks: [true, false, false] })]);
            const { after, openDialog } = await evolveInto(el, 'Sylveon', 'Swift');
            expect(openDialog).toHaveBeenCalledExactlyOnceWith(
                MOVE_REPLACE_DIALOG,
                { data: { speciesName: 'Sylveon', newMove: 'Disarming Voice', currentMoves: FOUR } },
                { prompt: true },
            );
            expect(after.moves).toEqual(['Quick Attack', 'Disarming Voice', 'Bite', 'Copycat']);
            // The new move at its own full PP, the others as they were, the links on their gaps.
            expect(after.pp).toEqual([1, getPMDMove('Disarming Voice').pp, 3, 4]);
            expect(after.moveLinks).toEqual([true, false, false]);
            expect(text(el.querySelector('[role="status"]'))).toBe('Sylveon forgot Swift and learned Disarming Voice!');
        });

        it('keeps the four moves when the player turns it down, and says so', async () => {
            const el = await open([eevee(FOUR)]);
            const { after } = await evolveInto(el, 'Sylveon', null);
            expect(after).toMatchObject({ species: 'Sylveon', moves: FOUR });
            expect(text(el.querySelector('[role="status"]'))).toBe("Sylveon didn't learn Disarming Voice.");
        });

        it('writes nothing over moves another tab changed while the prompt was up', async () => {
            const el = await open([eevee(FOUR)]);
            const save = TestBed.inject(SaveService);
            const changed = ['Charm', 'Swift', 'Bite', 'Copycat'];
            const answer = new Subject<string | null>();
            Object.assign(TestBed.inject(DialogService), { openDialog: vi.fn(() => ({ closed: answer })) });
            el.querySelector<HTMLButtonElement>('button[aria-label="Evolve Eevee into Sylveon"]')!.click();
            const settle = async () => {
                for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0));
            };
            await settle();
            await save.updateRosterEntry('eevee', { moves: changed });
            answer.next('Swift');
            await settle();
            expect((await save.getRoster())[0]).toMatchObject({ species: 'Sylveon', moves: changed });
        });

        it('asks nothing about a move it already knows', async () => {
            const known = ['Disarming Voice', ...FOUR.slice(0, 3)];
            const el = await open([eevee(known)]);
            const { after, openDialog } = await evolveInto(el, 'Sylveon');
            expect(after).toMatchObject({ species: 'Sylveon', moves: known });
            expect(openDialog).not.toHaveBeenCalled();
            expect(el.querySelector('[role="status"]')).toBeNull();
        });
    });

    // Discord 2026-12-10 (epic #84): a regional form at its own region's Spring.
    describe('regional Springs', () => {
        const pikachu = () => member('pikachu', 'Pikachu', 25, { level: 20 });
        const stone = [{ itemId: 'thunderstone', qty: 1 }];

        it('offers Raichu and Alolan Raichu at Saltlight, and spends the stone on the one chosen', async () => {
            // Held, so the spend goes through the roster rather than the bag's save lock.
            const el = await open([{ ...pikachu(), heldItem: 'thunderstone' }], [], [], { regionId: 'the-sealed-coast' });
            expect(text(el)).toContain('Here, a Pokémon whose evolution has an Alolan form may take that form instead.');
            expect(el.querySelector('button[aria-label="Evolve Pikachu into Raichu"]')).not.toBeNull();
            const alolan = el.querySelector<HTMLButtonElement>('button[aria-label="Evolve Pikachu into Raichu-Alola"]');
            expect(text(alolan)).toContain('Electric/Psychic');
            expect(text(alolan)).toContain('(the Thunderstone it holds)');
            expect(el.querySelector('.need')).toBeNull();
            alolan!.click();
            for (let i = 0; i < 3; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
            }
            const save = TestBed.inject(SaveService);
            expect(await save.getRoster()).toEqual([
                expect.objectContaining({ id: 'pikachu', species: 'Raichu-Alola', dexNo: 26, level: 20, heldItem: null }),
            ]);
        });

        it('in town, offers only Raichu and names the Spring for the Alolan form', async () => {
            const el = await open([pikachu()], stone);
            expect(el.querySelector('button[aria-label="Evolve Pikachu into Raichu"]')).not.toBeNull();
            expect(el.querySelector('button[aria-label="Evolve Pikachu into Raichu-Alola"]')).toBeNull();
            expect([...el.querySelectorAll('.need-line')].map(text)).toEqual([
                '→ Raichu-Alola evolves only at the Luminous Spring in The Sealed Coast.',
            ]);
            expect(text(el)).not.toContain('Alolan form may take');
        });

        it('says nothing of a regional form a member is not ready for, anywhere but its own Spring', async () => {
            const cubone = member('cubone', 'Cubone', 104, { level: 12 });
            expect(text(await open([cubone]))).toContain('Nobody on the roster is ready to evolve yet.');
        });

        it('offers no other region’s forms: a Quilava at Saltlight gets Typhlosion and a pointer to Skyreach', async () => {
            const el = await open([member('quilava', 'Quilava', 156, { level: 36 })], [], [], { regionId: 'the-sealed-coast' });
            expect(el.querySelector('button[aria-label="Evolve Quilava into Typhlosion"]')).not.toBeNull();
            expect(el.querySelector('button[aria-label="Evolve Quilava into Typhlosion-Hisui"]')).toBeNull();
            expect(text(el.querySelector('.need-line'))).toBe(
                '→ Typhlosion-Hisui evolves only at the Luminous Spring in The Spine of the Sky.',
            );
        });

        // #6996: the Guild Register's table (pmd-contracts' EVOLUTION_EDGES)
        // carries each usual → regional pair without its region, so a
        // registered Pokémon is offered its region's form like any other.
        it('offers a registered Pokémon its regional form too, with no need line', async () => {
            const el = await open([{ ...pikachu(), registered: true }], stone, [], { regionId: 'the-sealed-coast' });
            expect(el.querySelector('button[aria-label="Evolve Pikachu into Raichu"]')).not.toBeNull();
            expect(el.querySelector('button[aria-label="Evolve Pikachu into Raichu-Alola"]')).not.toBeNull();
            expect(el.querySelector('.need-line')).toBeNull();
        });

        // The reported case (#6996): a registered quiz-starter Cubone at Saltlight.
        it('offers a registered level-28 Cubone Marowak and Alolan Marowak at Saltlight', async () => {
            const cubone = member('cubone', 'Cubone', 104, { level: 28, registered: true });
            const el = await open([cubone], [], [], { regionId: 'the-sealed-coast' });
            expect(el.querySelector('button[aria-label="Evolve Cubone into Marowak"]')).not.toBeNull();
            expect(el.querySelector('button[aria-label="Evolve Cubone into Marowak-Alola"]')).not.toBeNull();
            expect(el.querySelector('.need-line')).toBeNull();
        });

        it('in town, offers a registered level-28 Cubone Marowak only and names the Sealed Coast', async () => {
            const cubone = member('cubone', 'Cubone', 104, { level: 28, registered: true });
            const el = await open([cubone]);
            expect(el.querySelector('button[aria-label="Evolve Cubone into Marowak"]')).not.toBeNull();
            expect(el.querySelector('button[aria-label="Evolve Cubone into Marowak-Alola"]')).toBeNull();
            expect([...el.querySelectorAll('.need-line')].map(text)).toEqual([
                '→ Marowak-Alola evolves only at the Luminous Spring in The Sealed Coast.',
            ]);
        });
    });
    /**
     * Discord 2026-12 (owner design 2026-12-14): a Rockruff raised for
     * Midnight Lycanroc, evolved at midnight, became Midday Lycanroc, and
     * the Spring said nothing of a rule. Now the hour on the game clock
     * (New York time, the town sky's) decides the form, and the Spring
     * lists all three with their hours in the player's own time.
     */
    describe('the forms the hour decides: Rockruff', () => {
        // New York civil time in December is EST (UTC-5).
        const at = (iso: string) => new Date(iso);
        const local = (instant: string) =>
            new Intl.DateTimeFormat(documentLocale(), { hour: 'numeric', minute: '2-digit' }).format(at(instant));
        const rockruff = (level = 30) => member('rockruff', 'Rockruff', 744, { level });
        const settle = async () => {
            for (let i = 0; i < 3; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
            }
        };
        const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('li.hour')];

        it('at midnight, lists the three forms with their hours, and only Midnight is pickable', async () => {
            springNow = at('2026-12-15T05:00:00Z'); // 00:00 in New York
            const el = await open([rockruff()]);

            expect(text(el.querySelector('[data-testid="spring-clock"]'))).toBe(
                `Town time: Night, 12:00 AM (${local('2026-12-15T05:00:00Z')} your time). ` +
                    'A form that depends on the hour follows this clock. The hours below are in your own time.',
            );
            expect(rows(el).map(row => row.dataset['hour'])).toEqual(['day', 'dusk', 'night']);
            expect(rows(el).map(row => row.classList.contains('now'))).toEqual([false, false, true]);

            // Day and dusk: their next stretch, and when it opens.
            const [day, dusk, night] = rows(el);
            const dayWindow = `Day: ${local('2026-12-15T10:00:00Z')} to ${local('2026-12-16T00:00:00Z')}`;
            const duskWindow = `Dusk: ${local('2026-12-16T00:00:00Z')} to ${local('2026-12-16T02:00:00Z')}`;
            expect(text(day)).toBe(`Lycanroc Rock ${dayWindow} Opens at ${local('2026-12-15T10:00:00Z')}`);
            expect(text(dusk)).toBe(`Lycanroc-Dusk Rock ${duskWindow} Opens at ${local('2026-12-16T00:00:00Z')}`);
            expect(day.querySelector('button')).toBeNull();
            expect(dusk.querySelector('button')).toBeNull();

            // Night: the stretch it is in, as the one button.
            const nightWindow = `Night: ${local('2026-12-15T02:00:00Z')} to ${local('2026-12-15T10:00:00Z')}`;
            const button = night.querySelector<HTMLButtonElement>('button.action');
            expect(button?.getAttribute('aria-label')).toBe(`Evolve Rockruff into Lycanroc-Midnight, ${nightWindow}`);
            expect(text(button)).toBe(`→ Lycanroc-Midnight Rock ${nightWindow} Open now`);
            // No other evolution button, and no need line for the shut forms.
            expect(el.querySelectorAll('button.action')).toHaveLength(1);
            expect(el.querySelector('.need')).toBeNull();

            button!.click();
            await settle();
            expect(await TestBed.inject(SaveService).getRoster()).toEqual([
                expect.objectContaining({ id: 'rockruff', species: 'Lycanroc-Midnight', dexNo: 745, level: 30 }),
            ]);
        });

        it('says the form is permanent, and fixes the form of a Rockruff that evolves here, however long it has been on the team', async () => {
            springNow = at('2026-12-15T05:00:00Z'); // 00:00 in New York
            // Joined long before the hour rule: evolving now is still evolving under it.
            const el = await open([rockruff()]);
            expect(text(el.querySelector('[data-testid="spring-form-rule"]'))).toBe(FORM_RULE);
            el.querySelector<HTMLButtonElement>('li.hour[data-hour="night"] button.action')!.click();
            await settle();

            const save = TestBed.inject(SaveService);
            expect((await save.getProfile()).storyFlags).toEqual({ [hourFormFixedFlag('rockruff')]: true });
            // The new Lycanroc-Midnight has no row: no change of form at any hour.
            expect(el.querySelector('[data-testid="spring-form-change"]')).toBeNull();
            expect(el.querySelector('[data-testid="spring-form-current"]')).toBeNull();
            expect(el.querySelector('li.hour')).toBeNull();
        });

        it.each([
            ['2026-12-15T00:00:00Z', 'dusk', 'Lycanroc-Dusk'], // 19:00, dusk's first minute
            ['2026-12-15T01:59:00Z', 'dusk', 'Lycanroc-Dusk'], // 20:59, its last
            ['2026-12-15T02:00:00Z', 'night', 'Lycanroc-Midnight'], // 21:00
            ['2026-12-14T10:00:00Z', 'day', 'Lycanroc'], // 05:00
            ['2026-12-14T23:59:00Z', 'day', 'Lycanroc'], // 18:59
        ] as const)('at %s, the open form is %s: %s', async (instant, hour, form) => {
            springNow = at(instant);
            const el = await open([rockruff()]);
            const open_ = rows(el).filter(row => row.classList.contains('now'));
            expect(open_.map(row => row.dataset['hour'])).toEqual([hour]);
            expect(open_[0].querySelector('button')?.getAttribute('aria-label')).toContain(`into ${form},`);
            expect(el.querySelectorAll('button.action')).toHaveLength(1);
        });

        it('below level 25, shows the open window and the level every form still needs, with nothing to press', async () => {
            const el = await open([rockruff(20)]); // noon
            expect(el.querySelector('button.action')).toBeNull();
            const [day, dusk] = rows(el);
            expect(day.classList.contains('now')).toBe(true);
            expect([...day.querySelectorAll('.locked')].map(text)).toEqual(['Open now', 'Needs Lv 25']);
            expect([...dusk.querySelectorAll('.locked')].map(text)).toEqual([
                `Opens at ${local('2026-12-15T00:00:00Z')}`,
                'Needs Lv 25',
            ]);
        });

        it('when the hour turns between reading the rows and pressing, evolves nothing and shows the new hour', async () => {
            springNow = at('2026-12-15T01:59:00Z'); // 20:59, dusk
            const el = await open([rockruff()]);
            const dusk = el.querySelector<HTMLButtonElement>('li.hour[data-hour="dusk"] button.action');
            expect(dusk).not.toBeNull();

            springNow = at('2026-12-15T02:00:00Z'); // 21:00, night
            dusk!.click();
            await settle();
            expect(await TestBed.inject(SaveService).getRoster()).toEqual([
                expect.objectContaining({ id: 'rockruff', species: 'Rockruff' }),
            ]);
            expect(text(el)).toContain('The hour has turned: the Spring now offers a different form.');
            expect(el.querySelector('li.hour[data-hour="dusk"] button')).toBeNull();
            expect(el.querySelector('li.hour[data-hour="night"] button.action')).not.toBeNull();
        });

        it('shows no clock line when nobody on the roster evolves by the hour', async () => {
            const el = await open([member('skitty', 'Skitty', 300)], [{ itemId: 'moon_stone', qty: 1 }]);
            expect(el.querySelector('[data-testid="spring-clock"]')).toBeNull();
            expect(el.querySelector('[data-testid="spring-form-rule"]')).toBeNull();
            expect(el.querySelector('li.hour')).toBeNull();
        });
    });

    /**
     * Owner 2026-12-19 (option B): a Lycanroc's form is permanent. One from
     * before the hour rule (joined before `HOUR_RULE_SINCE`) gets ONE free
     * change into the form of the hour, and then its form is fixed too; one
     * from after gets none. The Spring says the rule.
     */
    describe('a Lycanroc and the form of the hour', () => {
        const at = (iso: string) => new Date(iso);
        const local = (instant: string) =>
            new Intl.DateTimeFormat(documentLocale(), { hour: 'numeric', minute: '2-digit' }).format(at(instant));
        /** Joined on 2026-09-01 (`member`'s default): before the hour rule. */
        const lycanroc = (species = 'Lycanroc', extra: Partial<PmdRosterEntry> = {}) =>
            member('lycanroc', species, 745, { level: 32, moves: ['Bite', 'Rock Throw', 'Howl'], iq: 60, ...extra });
        /** Joined after the hour rule shipped. */
        const newLycanroc = (species = 'Lycanroc') => lycanroc(species, { recruitedAt: '2026-12-19T15:00:00.000Z' });
        const settle = async () => {
            for (let i = 0; i < 3; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
            }
        };
        /** The stand-ins `open` provides, as spies. */
        const spy = <T>(token: new (...args: never[]) => T) => TestBed.inject(token) as unknown as Record<string, ReturnType<typeof vi.fn>>;
        // 00:00 in New York: the night window is 21:00 to 05:00.
        const MIDNIGHT = '2026-12-15T05:00:00Z';
        const NOON = '2026-12-15T17:00:00Z';
        const nightWindow = () => `Night: ${local('2026-12-15T02:00:00Z')} to ${local('2026-12-15T10:00:00Z')}`;
        const FIXED = hourFormFixedFlag('lycanroc');

        it('gives a Lycanroc from before the rule one free change, asked first, then refuses another', async () => {
            springNow = at(MIDNIGHT);
            const el = await open([lycanroc()], [{ itemId: 'luminous_ribbon', qty: 1 }]);
            const button = el.querySelector<HTMLButtonElement>('[data-testid="spring-form-change"]');
            expect(button?.getAttribute('aria-label')).toBe(
                `Change Lycanroc into Lycanroc-Midnight, ${nightWindow()}, free, its one change of form`,
            );
            expect(text(button)).toBe(`→ Lycanroc-Midnight Rock ${nightWindow()} Free, once`);
            expect(el.querySelectorAll('button.action')).toHaveLength(1);
            expect(text(el.querySelector('[data-testid="spring-form-rule"]'))).toBe(FORM_RULE);

            button!.click();
            await settle();
            // Asked first, opening on the answer that changes nothing.
            expect(spy(DialogService)['confirm']).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Change form for good?',
                    body: 'Lycanroc will become Lycanroc-Midnight. This is its one free change of form: after it, its form is permanent.',
                    defaultTo: 'cancel',
                }),
            );
            const save = TestBed.inject(SaveService);
            expect(await save.getRoster()).toEqual([
                expect.objectContaining({
                    id: 'lycanroc',
                    species: 'Lycanroc-Midnight',
                    dexNo: 745,
                    level: 32,
                    iq: 60,
                    moves: ['Bite', 'Rock Throw', 'Howl'],
                    heldItem: 'power_band',
                }),
            ]);
            // Free: the Ribbon is still in the bag. Spent: the flag is on the save.
            expect((await save.getBag()).find(entry => entry.itemId === 'luminous_ribbon')?.qty).toBe(1);
            expect((await save.getProfile()).storyFlags).toEqual({ [FIXED]: true });
            expect(spy(SyncService)['markDirty']).toHaveBeenCalled();
            expect(spy(EvolutionSceneService)['playRoster']).toHaveBeenCalledWith(
                expect.objectContaining({ species: 'Lycanroc' }),
                expect.objectContaining({ species: 'Lycanroc-Midnight' }),
                'form',
            );
            // Spent: no button and no line, not even the "already" one.
            expect(el.querySelector('[data-testid="spring-form-change"]')).toBeNull();
            expect(el.querySelector('[data-testid="spring-form-current"]')).toBeNull();
        });

        it('refuses a second change at another hour once the one change is spent', async () => {
            springNow = at(NOON); // Lycanroc-Midnight would be offered Midday by day
            springFlags = { [FIXED]: true };
            const el = await open([lycanroc('Lycanroc-Midnight')]);
            expect(el.querySelector('[data-testid="spring-form-change"]')).toBeNull();
            expect(el.querySelector('[data-testid="spring-form-current"]')).toBeNull();
            expect(el.querySelector('button.action')).toBeNull();
        });

        it('changes nothing and spends nothing when the player answers Not now', async () => {
            springNow = at(MIDNIGHT);
            confirmAnswer = false;
            const el = await open([lycanroc()]);
            el.querySelector<HTMLButtonElement>('[data-testid="spring-form-change"]')!.click();
            await settle();
            const save = TestBed.inject(SaveService);
            expect(await save.getRoster()).toEqual([expect.objectContaining({ id: 'lycanroc', species: 'Lycanroc' })]);
            expect((await save.getProfile()).storyFlags).toEqual({});
            expect(spy(EvolutionSceneService)['playRoster']).not.toHaveBeenCalled();
            expect(el.querySelector('[data-testid="spring-form-change"]')).not.toBeNull();
        });

        it('never spends the change twice: a press whose change another tab spent meanwhile changes nothing', async () => {
            springNow = at(MIDNIGHT);
            const el = await open([lycanroc()]);
            const button = el.querySelector<HTMLButtonElement>('[data-testid="spring-form-change"]');
            // Spent elsewhere after the rows were read.
            await TestBed.inject(SaveService).setStoryFlag(FIXED);
            button!.click();
            await settle();
            expect(await TestBed.inject(SaveService).getRoster()).toEqual([
                expect.objectContaining({ id: 'lycanroc', species: 'Lycanroc' }),
            ]);
            expect(spy(EvolutionSceneService)['playRoster']).not.toHaveBeenCalled();
            expect(el.querySelector('[data-testid="spring-form-change"]')).toBeNull();
        });

        it.each([
            ['midnight', MIDNIGHT],
            ['noon', NOON],
            ['dusk', '2026-12-15T00:30:00Z'],
        ])('gives a Lycanroc from after the rule no change at %s', async (_name, instant) => {
            springNow = at(instant);
            const el = await open([newLycanroc(), { ...newLycanroc('Lycanroc-Dusk'), id: 'dusk' }]);
            expect(el.querySelector('[data-testid="spring-form-change"]')).toBeNull();
            expect(el.querySelector('[data-testid="spring-form-current"]')).toBeNull();
            expect(el.querySelector('button.action')).toBeNull();
            // Nothing on the roster depends on the hour, so no clock and no rule line either.
            expect(el.querySelector('[data-testid="spring-clock"]')).toBeNull();
            expect(text(el)).toContain('Nobody on the roster is ready to evolve yet.');
        });

        it('gives a Lycanroc-Midnight from before the rule, at night, a quiet line about its one change, and no button', async () => {
            springNow = at(MIDNIGHT);
            const el = await open([lycanroc('Lycanroc-Midnight')]);
            expect(el.querySelector('button.action')).toBeNull();
            expect(text(el.querySelector('[data-testid="spring-form-current"]'))).toBe(
                `Already Lycanroc-Midnight, the form of this hour. Its one free change could make it Lycanroc from ${local('2026-12-15T10:00:00Z')} (Day).`,
            );
            // The rule still reads, and the clock beside it.
            expect(text(el.querySelector('[data-testid="spring-form-rule"]'))).toBe(FORM_RULE);
            expect(el.querySelector('[data-testid="spring-clock"]')).not.toBeNull();
            expect(text(el)).not.toContain('Nobody on the roster is ready to evolve yet.');
        });

        it('shows the clock line for a roster holding only a Lycanroc from before the rule', async () => {
            const el = await open([lycanroc()]); // noon: already Midday
            expect(text(el.querySelector('[data-testid="spring-clock"]'))).toContain('Town time: ');
            expect(el.querySelector('li.hour')).toBeNull();
        });

        it('when the hour turns between reading the rows and pressing, changes nothing and shows the new hour', async () => {
            springNow = at('2026-12-15T01:59:00Z'); // 20:59, dusk
            const el = await open([lycanroc()]);
            const dusk = el.querySelector<HTMLButtonElement>('[data-testid="spring-form-change"]');
            expect(dusk?.getAttribute('aria-label')).toContain('into Lycanroc-Dusk,');

            springNow = at('2026-12-15T02:00:00Z'); // 21:00, night
            dusk!.click();
            await settle();
            expect(await TestBed.inject(SaveService).getRoster()).toEqual([
                expect.objectContaining({ id: 'lycanroc', species: 'Lycanroc' }),
            ]);
            expect(spy(DialogService)['confirm']).not.toHaveBeenCalled();
            expect(spy(EvolutionSceneService)['playRoster']).not.toHaveBeenCalled();
            expect((await TestBed.inject(SaveService).getProfile()).storyFlags).toEqual({});
            expect(text(el)).toContain('The hour has turned: the Spring now offers a different form.');
            expect(el.querySelector('[data-testid="spring-form-change"]')?.getAttribute('aria-label')).toContain(
                'into Lycanroc-Midnight,',
            );
        });

        it('offers a registered Lycanroc from before the rule its change: the Guild Register accepts a form of the hour', async () => {
            springNow = at(MIDNIGHT);
            const el = await open([lycanroc('Lycanroc-Dusk', { registered: true })]);
            const button = el.querySelector<HTMLButtonElement>('[data-testid="spring-form-change"]');
            expect(button?.getAttribute('aria-label')).toBe(
                `Change Lycanroc-Dusk into Lycanroc-Midnight, ${nightWindow()}, free, its one change of form`,
            );
            expect(el.querySelector('.need')).toBeNull();
        });
    });
});
