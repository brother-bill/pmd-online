import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import type { MinecraftTraveller } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { MinecraftTransferService } from '../../../../core/services/transfer/minecraft-transfer.service';
import type {
    MinecraftListState,
    MinecraftOutcome,
} from '../../../../core/services/transfer/minecraft-transfer.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import type {
    PortraitManifest,
    PortraitVariant,
} from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { MinecraftTravelPaneComponent } from './minecraft-travel-pane.component';

/**
 * The Minecraft tab's pane. jsdom has no layout, so the measured list falls
 * back to its default window — plenty for three rows. What this proves is
 * the wiring a screenshot cannot: which action each state offers, that a
 * blocked action says why instead of acting, that the picker lists only
 * registered entries and counts the rest, and that a move changes the list
 * by the server's answer, not a second request.
 */

const traveller = (overrides: Partial<MinecraftTraveller>): MinecraftTraveller => ({
    registerId: 'reg-arrived',
    transferId: 'tx-arrived',
    state: 'arrived',
    species: 'Pikachu',
    dexNo: 25,
    shiny: false,
    gender: null,
    level: 120,
    pmdLevel: 100,
    levelCapped: true,
    nickname: 'Sparky',
    ...overrides,
});

const ARRIVED = traveller({});
const ON_THE_WAY = traveller({
    registerId: 'reg-way',
    transferId: 'tx-way',
    state: 'on-the-way',
    species: 'Eevee',
    level: 30,
    pmdLevel: 30,
    levelCapped: false,
    nickname: null,
});
const IN_MINECRAFT = traveller({
    registerId: 'reg-there',
    transferId: null,
    state: 'in-minecraft',
    species: 'Riolu',
    level: 20,
    pmdLevel: 20,
    levelCapped: false,
    nickname: null,
});

const entry = (overrides: Partial<PmdRosterEntry>): PmdRosterEntry => ({
    id: 'gible',
    species: 'Gible',
    dexNo: 443,
    level: 25,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    registered: true,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const ROSTER = [
    entry({ id: 'hero', species: 'Charmander', partySlot: 0 }),
    entry({ id: 'gible', species: 'Gible' }),
    entry({ id: 'wild', species: 'Zubat', registered: false }),
    entry({ id: 'holder', species: 'Shinx', heldItem: 'oran-berry' }),
];

describe('MinecraftTravelPaneComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<MinecraftTravelPaneComponent>>;
    let confirmAnswer: boolean;
    const transfers = {
        list: vi.fn<() => Promise<MinecraftListState>>(),
        send: vi.fn<(id: string) => Promise<MinecraftOutcome>>(),
        bring: vi.fn<(t: MinecraftTraveller) => Promise<MinecraftOutcome>>(),
        cancel: vi.fn<(t: MinecraftTraveller) => Promise<MinecraftOutcome>>(),
    };
    const confirm = vi.fn(async () => confirmAnswer);
    /** No CDN: every species has no portrait unless a test hands one over. */
    let manifests: Record<string, PortraitManifest>;
    const portraits = {
        getManifest: async (id: string) => manifests[id] ?? null,
        preloadTraits: async () => undefined,
        buildImageUrl: (id: string, variant: PortraitVariant, trait: string) =>
            `https://cdn.test/portraits/${id}/${variant.path}/${trait}.png`,
    };

    beforeEach(async () => {
        confirmAnswer = true;
        manifests = {};
        confirm.mockClear();
        for (const fn of Object.values(transfers)) fn.mockReset();
        await TestBed.configureTestingModule({
            imports: [MinecraftTravelPaneComponent],
            providers: [
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: MinecraftTransferService, useValue: transfers },
                { provide: DialogService, useValue: { confirm } },
                {
                    provide: SaveService,
                    useValue: {
                        getRoster: async () => ROSTER,
                        getProfile: async () => ({ heroRosterId: 'hero', partnerRosterId: null }),
                    },
                },
                {
                    provide: PortraitLoaderService,
                    useValue: portraits,
                },
            ],
        }).compileComponents();
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function render(initial: MinecraftListState): Promise<HTMLElement> {
        fixture = TestBed.createComponent(MinecraftTravelPaneComponent);
        fixture.componentRef.setInput('initial', initial);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    const linked = (travellers: MinecraftTraveller[]): MinecraftListState => ({
        kind: 'linked',
        minecraftName: 'Steve',
        travellers,
    });

    const rowButtons = (el: HTMLElement) =>
        [...el.querySelectorAll<HTMLButtonElement>('li.row button')];
    const notice = (el: HTMLElement) => el.querySelector('.notice')?.textContent?.trim() ?? '';

    it('points an unlinked player at Settings, and checks again on request', async () => {
        const el = await render({ kind: 'unlinked' });
        expect(el.textContent).toContain('minecraftTravel.pane.unlinked');
        expect(transfers.list).not.toHaveBeenCalled();

        transfers.list.mockResolvedValue(linked([]));
        el.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(transfers.list).toHaveBeenCalledTimes(1);
        expect(el.textContent).toContain('minecraftTravel.pane.empty');
    });

    it('offers each state its own action, with the nickname and the level cap', async () => {
        const el = await render(linked([ARRIVED, ON_THE_WAY, IN_MINECRAFT]));
        expect(el.textContent).toContain('minecraftTravel.pane.capNote');
        expect(el.textContent).toContain('minecraftTravel.pane.deliverTo {"name":"Steve"}');

        const names = [...el.querySelectorAll('li.row .name')].map(n => n.textContent!.trim());
        expect(names[0]).toContain('minecraftTravel.row.nicknamed');
        expect(names[0]).toContain('"nickname":"Sparky"');
        expect(names[1]).toBe('Eevee');
        expect(el.querySelector('li.row .level')!.textContent).toContain(
            'minecraftTravel.row.levelCapped {"level":100,"full":120}',
        );

        const [bring, cancel, there] = rowButtons(el);
        expect(bring.textContent!.trim()).toBe('minecraftTravel.action.bring');
        expect(bring.getAttribute('aria-disabled')).toBeNull();
        expect(cancel.textContent!.trim()).toBe('minecraftTravel.action.cancel');
        expect(there.getAttribute('aria-disabled')).toBe('true');
        expect(there.getAttribute('aria-label')).toContain('minecraftTravel.info.inMinecraft');
    });

    /**
     * Owner report 2026-10-20: a Squawkabilly-Blue (931, no overworld
     * sprites yet) showed Bulbasaur, the Substitute's portrait. Its own
     * portrait is the blue form's, and the pane says it plays as a
     * Substitute until SpriteCollab draws it.
     */
    describe('a traveller SpriteCollab has a portrait but no sprites for', () => {
        const BLUE = traveller({
            registerId: 'reg-blue',
            transferId: 'tx-blue',
            species: 'Squawkabilly-Blue',
            dexNo: 931,
            level: 33,
            pmdLevel: 33,
            levelCapped: false,
            nickname: null,
        });
        const plain = (path: string) => ({ id: path, path, traits: ['Normal'] });

        beforeEach(() => {
            manifests['0931'] = {
                id: '0931',
                default_variant: '0000',
                variants: {
                    '0000': plain('0000'),
                    '0001': plain('0001'),
                    '0001/0001': plain('0001_0001'),
                },
            };
        });

        it('shows the forme portrait and says it appears as a Substitute', async () => {
            const el = await render(linked([BLUE]));
            expect(el.querySelector<HTMLImageElement>('li.row img.portrait')!.src).toBe(
                'https://cdn.test/portraits/0931/0001/Normal.png',
            );
            expect(el.querySelector('.art-line')!.textContent!.trim()).toBe('speciesArt.portraitOnly');
        });

        it('shows a shiny its forme recolour', async () => {
            const el = await render(linked([{ ...BLUE, shiny: true }]));
            expect(el.querySelector<HTMLImageElement>('li.row img.portrait')!.src).toBe(
                'https://cdn.test/portraits/0931/0001_0001/Normal.png',
            );
        });

        it('says the art status on the Bring here confirm too', async () => {
            transfers.bring.mockResolvedValue({ ok: true, entry: null, traveller: null });
            const el = await render(linked([BLUE]));
            rowButtons(el)[0].click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(
                expect.objectContaining({ note: 'speciesArt.portraitOnly' }),
            );
        });

        it('keeps the "?" and says there is no art yet when the portrait is missing too', async () => {
            delete manifests['0931'];
            const el = await render(linked([BLUE]));
            expect(el.querySelector('li.row img')).toBeNull();
            expect(el.querySelector('li.row .placeholder')!.textContent!.trim()).toBe('?');
            expect(el.querySelector('.art-line')!.textContent!.trim()).toBe('speciesArt.none');
        });
    });

    it('says why, and asks nobody, when the Pokémon is in Minecraft', async () => {
        const el = await render(linked([IN_MINECRAFT]));
        rowButtons(el)[0].click();
        await settle();
        expect(confirm).not.toHaveBeenCalled();
        expect(transfers.bring).not.toHaveBeenCalled();
        expect(notice(el)).toBe('minecraftTravel.info.inMinecraft');
    });

    it('brings an arrival after a confirm that explains the cap, and drops it from the list', async () => {
        transfers.bring.mockResolvedValue({ ok: true, entry: null, traveller: null });
        const el = await render(linked([ARRIVED, ON_THE_WAY]));
        rowButtons(el)[0].click();
        await settle();

        expect(confirm).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining('minecraftTravel.confirm.bringBodyCapped'),
            }),
        );
        expect(transfers.bring).toHaveBeenCalledWith(ARRIVED);
        expect(rowButtons(el)).toHaveLength(1);
        expect(notice(el)).toContain('minecraftTravel.done.brought');
    });

    it('cancels a delivery on its way, and nothing moves without the confirm', async () => {
        confirmAnswer = false;
        const el = await render(linked([ON_THE_WAY]));
        rowButtons(el)[0].click();
        await settle();
        expect(transfers.cancel).not.toHaveBeenCalled();

        confirmAnswer = true;
        transfers.cancel.mockResolvedValue({ ok: true, entry: null, traveller: null });
        rowButtons(el)[0].click();
        await settle();
        expect(transfers.cancel).toHaveBeenCalledWith(ON_THE_WAY);
        expect(el.textContent).toContain('minecraftTravel.pane.empty');
        expect(notice(el)).toContain('minecraftTravel.done.cancelled');
    });

    it('says a refusal, and re-reads the list when it was out of date', async () => {
        transfers.cancel.mockResolvedValue({ ok: false, reason: 'claimed' });
        transfers.list.mockResolvedValue(linked([{ ...ON_THE_WAY, state: 'in-minecraft', transferId: null }]));
        const el = await render(linked([ON_THE_WAY]));
        rowButtons(el)[0].click();
        await settle();
        expect(notice(el)).toContain('minecraftTravel.refusal.claimed');
        expect(transfers.list).toHaveBeenCalledTimes(1);
        expect(rowButtons(el)[0].getAttribute('aria-disabled')).toBe('true');
    });

    describe('the Send picker', () => {
        async function openPicker(el: HTMLElement): Promise<void> {
            el.querySelector<HTMLButtonElement>('.actions.foot button')!.click();
            await settle();
        }

        it('lists registered entries only, sendable first, and counts the unsealed ones', async () => {
            const el = await render(linked([]));
            await openPicker(el);

            const names = [...el.querySelectorAll('li.row .name')].map(n => n.textContent!.trim());
            expect(names).toEqual(['Gible', 'Charmander', 'Shinx']);
            expect(el.textContent).toContain('minecraftTravel.picker.unregistered {"count":1}');

            const [gible, hero, holder] = rowButtons(el);
            expect(gible.getAttribute('aria-disabled')).toBeNull();
            expect(hero.getAttribute('aria-disabled')).toBe('true');
            expect(hero.getAttribute('aria-label')).toContain('minecraftTravel.refusal.anchor');
            expect(holder.getAttribute('aria-label')).toContain('minecraftTravel.refusal.holding');
        });

        it('says why a blocked entry cannot go, without asking', async () => {
            const el = await render(linked([]));
            await openPicker(el);
            rowButtons(el)[2].click();
            await settle();
            expect(confirm).not.toHaveBeenCalled();
            expect(transfers.send).not.toHaveBeenCalled();
            expect(notice(el)).toContain('minecraftTravel.refusal.holding');
        });

        it('sends after the confirm, and shows the traveller on its way', async () => {
            transfers.send.mockResolvedValue({
                ok: true,
                entry: ROSTER[1],
                traveller: traveller({
                    registerId: 'gible',
                    transferId: 'tx-gible',
                    state: 'on-the-way',
                    species: 'Gible',
                    nickname: null,
                    level: 25,
                    pmdLevel: 25,
                    levelCapped: false,
                }),
            });
            const el = await render(linked([]));
            await openPicker(el);
            rowButtons(el)[0].click();
            await settle();

            expect(transfers.send).toHaveBeenCalledWith('gible');
            expect(notice(el)).toContain('minecraftTravel.done.sent');
            // Back on the travellers, with the new one on its way.
            const [row] = rowButtons(el);
            expect(row.textContent!.trim()).toBe('minecraftTravel.action.cancel');
            expect(el.querySelector('li.row .name')!.textContent!.trim()).toBe('Gible');
        });

        it('stays on the picker and says why when the server refuses', async () => {
            transfers.send.mockResolvedValue({ ok: false, reason: 'unknown-species' });
            const el = await render(linked([]));
            await openPicker(el);
            rowButtons(el)[0].click();
            await settle();
            expect(notice(el)).toContain('minecraftTravel.refusal.unknownSpecies');
            expect(el.textContent).toContain('minecraftTravel.picker.intro');
        });
    });
});
