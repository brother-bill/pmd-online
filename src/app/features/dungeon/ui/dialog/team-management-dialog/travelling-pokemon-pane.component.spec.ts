import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TRAVEL_RULES } from '@singularity/pmd-contracts';
import type { MinecraftTraveller, TravellingPokemon } from '@singularity/pmd-contracts';
import { DialogService, type DialogInputClaim } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { BrobotTransferService } from '../../../../../core/services/transfer/brobot-transfer.service';
import type {
    TransferOutcome,
    TravellingListState,
} from '../../../../../core/services/transfer/brobot-transfer.service';
import { MinecraftTransferService } from '../../../../../core/services/transfer/minecraft-transfer.service';
import type {
    MinecraftListState,
    MinecraftOutcome,
} from '../../../../../core/services/transfer/minecraft-transfer.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type {
    PortraitManifest,
    PortraitVariant,
} from '../../../../../shared/lib/portraits/portrait-loader.service';
import { FusionService, type FusionOutcome } from '../../../services/fusion/fusion.service';
import { TravellingPokemonPaneComponent } from './travelling-pokemon-pane.component';
import { TRAVELLING_FILTER_KEY } from './travelling-rows';

/**
 * The Travelling tab: brobot's Pokémon and Minecraft's travellers in one
 * list (owner, 2026-10-20), which until then were two tabs with a spec each.
 *
 * jsdom has no layout, so the measured list falls back to its default
 * window — plenty for these rows. What this proves is the wiring a
 * screenshot cannot: the badge and the filter, which action each origin's
 * row offers in which state, that a blocked action says why instead of
 * acting, that the picker lists only registered entries and counts the
 * rest, that a move changes the list by the server's answer rather than a
 * second request, and that a player with no Minecraft travel sees brobot's
 * list exactly as before.
 */

const brobotMon = (overrides: Partial<TravellingPokemon>): TravellingPokemon => ({
    brobotId: '6f1c2f9e-3a4b-4c5d-8e9f-0a1b2c3d4e5f',
    species: 'Bulbasaur',
    dexNo: 1,
    shiny: false,
    gender: null,
    brobotLevel: 40,
    pmdLevel: 40,
    levelCapped: false,
    moves: [],
    state: 'in-brobot',
    registerId: null,
    canMove: true,
    blockedReason: null,
    ...overrides,
});

/** A brobot Pokémon that went on from PMD to Minecraft. */
const BROBOT_IN_MINECRAFT = brobotMon({
    species: 'Pikachu',
    dexNo: 25,
    state: 'in-minecraft',
    registerId: 'a1b2c3d4-e5f6-4789-8abc-def012345678',
    canMove: false,
    blockedReason: 'in-minecraft',
});
const BROBOT_HOME = brobotMon({ brobotId: '7f1c2f9e-3a4b-4c5d-8e9f-0a1b2c3d4e5f' });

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

/** Two that are fused, and could travel otherwise. */
const KYUREM = entry({ id: 'kyurem', species: 'Kyurem', fusedWith: { id: 'zekrom', species: 'Zekrom' } });
const ZEKROM = entry({ id: 'zekrom', species: 'Zekrom' });

const linked = (travellers: MinecraftTraveller[]): MinecraftListState => ({
    kind: 'linked',
    minecraftName: 'Steve',
    travellers,
});
const brobotLinked = (pokemon: TravellingPokemon[]): TravellingListState => ({ kind: 'linked', pokemon });

describe('TravellingPokemonPaneComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<TravellingPokemonPaneComponent>>;
    let confirmAnswer: boolean;
    const brobot = {
        list: vi.fn<() => Promise<TravellingListState>>(),
        bring: vi.fn<(mon: TravellingPokemon) => Promise<TransferOutcome>>(),
        sendBack: vi.fn<(mon: TravellingPokemon) => Promise<TransferOutcome>>(),
        startTwitchLink: vi.fn(),
    };
    const minecraft = {
        list: vi.fn<() => Promise<MinecraftListState>>(),
        send: vi.fn<(id: string) => Promise<MinecraftOutcome>>(),
        bring: vi.fn<(t: MinecraftTraveller) => Promise<MinecraftOutcome>>(),
        cancel: vi.fn<(t: MinecraftTraveller) => Promise<MinecraftOutcome>>(),
    };
    const confirm = vi.fn(async () => confirmAnswer);
    /** What has taken B and Escape off the dialog, newest last. */
    let claims: DialogInputClaim[];
    let team: PmdRosterEntry[];
    const separate = vi.fn<(id: string, options: { leaving: boolean }) => Promise<FusionOutcome>>();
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
        claims = [];
        team = ROSTER;
        separate.mockReset();
        manifests = {};
        confirm.mockClear();
        for (const fn of [...Object.values(brobot), ...Object.values(minecraft)]) fn.mockReset();
        brobot.list.mockResolvedValue({ kind: 'signed-out' });
        await TestBed.configureTestingModule({
            imports: [TravellingPokemonPaneComponent],
            providers: [
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: BrobotTransferService, useValue: brobot },
                { provide: MinecraftTransferService, useValue: minecraft },
                {
                    provide: DialogService,
                    useValue: {
                        confirm,
                        claimInput: (claim: DialogInputClaim) => {
                            claims.push(claim);
                            return () => claims.splice(claims.indexOf(claim), 1);
                        },
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        getRoster: async () => team,
                        getProfile: async () => ({ heroRosterId: 'hero', partnerRosterId: null }),
                    },
                },
                { provide: PortraitLoaderService, useValue: portraits },
                { provide: FusionService, useValue: { separate } },
            ],
        }).compileComponents();
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    /** `minecraft` is the register's answer: null when travel is not available. */
    async function render(minecraftAnswer: MinecraftListState | null): Promise<HTMLElement> {
        fixture = TestBed.createComponent(TravellingPokemonPaneComponent);
        fixture.componentRef.setInput('minecraft', minecraftAnswer);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    const rowButtons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('li.row button')];
    const names = (el: HTMLElement) => [...el.querySelectorAll('li.row .name')].map(n => n.textContent!.trim());
    const badges = (el: HTMLElement) =>
        [...el.querySelectorAll('li.row .origin')].map(n => n.textContent!.trim());
    const chips = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.filters button')];
    const chip = (el: HTMLElement, label: string) => chips(el).find(c => c.textContent!.trim() === label)!;
    const notice = (el: HTMLElement) => el.querySelector('.notice')?.textContent?.trim() ?? '';
    const sendButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.actions.foot button');

    // ── one list, two origins ───────────────────────────────────────────────

    describe('the shared list', () => {
        it('lists both origins under All, each row badged where it is from', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(linked([ON_THE_WAY]));

            expect(names(el)).toEqual(['Bulbasaur', 'Eevee']);
            expect(badges(el)).toEqual(['transfer.origin.brobot', 'transfer.origin.minecraft']);
            // An icon AND the word: the icon is decoration.
            const icon = el.querySelector('li.row .origin svg')!;
            expect(icon.getAttribute('aria-hidden')).toBe('true');
            // Each row keeps its own counter's action.
            const [bring, cancel] = rowButtons(el);
            expect(bring.textContent!.trim()).toBe('transfer.action.bring');
            expect(cancel.textContent!.trim()).toBe('minecraftTravel.action.cancel');
            // Both origins' own lines, in their own words.
            expect(el.textContent).toContain('transfer.pane.capNote');
            expect(el.textContent).toContain('minecraftTravel.pane.capNote');
            expect(el.querySelector('ul.rows')!.getAttribute('aria-label')).toBe('transfer.pane.listLabelAll');
        });

        it('names the origin to AT, on the action and in the info line', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(linked([ARRIVED]));
            const [brobotAction, minecraftAction] = rowButtons(el);
            expect(brobotAction.getAttribute('aria-label')).toBe(
                'transfer.action.bringAria {"species":"Bulbasaur"} (transfer.origin.brobot)',
            );
            expect(minecraftAction.getAttribute('aria-label')).toContain('(transfer.origin.minecraft)');
            expect(el.querySelector('.info')!.textContent).toContain('transfer.origin.brobot');
        });

        it('offers a chip row, All lit by default, as plain buttons ahead of the list', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(linked([]));
            expect(chips(el).map(c => c.textContent!.trim())).toEqual([
                'transfer.filter.all',
                'transfer.origin.brobot',
                'transfer.origin.minecraft',
            ]);
            expect(chips(el).map(c => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
            expect(el.querySelector('.filters')!.getAttribute('role')).toBe('group');
            // In the dialog's focus walk: no roving tabindex to skip them, and
            // before the rows in DOM order.
            for (const c of chips(el)) expect(c.hasAttribute('tabindex')).toBe(false);
            const list = el.querySelector('ul.rows')!;
            expect(chips(el)[2].compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        it('filters by origin, and remembers the choice in this browser', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(linked([ON_THE_WAY]));

            chip(el, 'transfer.origin.brobot').click();
            await settle();
            expect(names(el)).toEqual(['Bulbasaur']);
            expect(chip(el, 'transfer.origin.brobot').getAttribute('aria-pressed')).toBe('true');
            expect(localStorage.getItem(TRAVELLING_FILTER_KEY)).toBe('brobot');
            // Minecraft's lines and its Send go with its rows.
            expect(el.textContent).not.toContain('minecraftTravel.pane.capNote');
            expect(sendButton(el)).toBeNull();

            chip(el, 'transfer.origin.minecraft').click();
            await settle();
            expect(names(el)).toEqual(['Eevee']);
            expect(el.textContent).not.toContain('transfer.pane.capNote');
            expect(sendButton(el)!.textContent!.trim()).toBe('minecraftTravel.pane.send');
            expect(localStorage.getItem(TRAVELLING_FILTER_KEY)).toBe('minecraft');
        });

        it('opens on the chip this browser last lit', async () => {
            localStorage.setItem(TRAVELLING_FILTER_KEY, 'minecraft');
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(linked([ON_THE_WAY]));
            expect(names(el)).toEqual(['Eevee']);
            expect(chip(el, 'transfer.origin.minecraft').getAttribute('aria-pressed')).toBe('true');
        });

        it("says each origin's own empty line", async () => {
            brobot.list.mockResolvedValue(brobotLinked([]));
            const el = await render(linked([]));
            expect(el.querySelector('li.row.empty')!.textContent!.trim()).toBe('transfer.pane.emptyAll');
            chip(el, 'transfer.origin.brobot').click();
            await settle();
            expect(el.querySelector('li.row.empty')!.textContent!.trim()).toBe('transfer.pane.empty');
        });

        it("shows one origin's status beside the other's rows", async () => {
            brobot.list.mockResolvedValue({ kind: 'unlinked' });
            const el = await render(linked([ON_THE_WAY]));
            expect(el.textContent).toContain('transfer.pane.unlinked');
            expect(el.textContent).toContain('transfer.link.button');
            expect(names(el)).toEqual(['Eevee']);

            chip(el, 'transfer.origin.minecraft').click();
            await settle();
            expect(el.textContent).not.toContain('transfer.pane.unlinked');
        });

        /**
         * Listed by BOTH services under one register row. Shown once, as the
         * Minecraft traveller (whose action is live), badged brobot, and
         * under either chip — each chip still shows what its old tab did.
         */
        describe('a brobot Pokémon that went on to Minecraft', () => {
            const SAME = traveller({
                registerId: BROBOT_IN_MINECRAFT.registerId!,
                transferId: 'tx-pika',
                state: 'on-the-way',
                nickname: null,
                level: 40,
                pmdLevel: 40,
                levelCapped: false,
            });

            it('is one row, with Minecraft’s action and the brobot badge, under either chip', async () => {
                brobot.list.mockResolvedValue(brobotLinked([BROBOT_IN_MINECRAFT]));
                const el = await render(linked([SAME]));
                expect(names(el)).toEqual(['Pikachu']);
                expect(badges(el)).toEqual(['transfer.origin.brobot']);
                expect(rowButtons(el)[0].textContent!.trim()).toBe('minecraftTravel.action.cancel');

                chip(el, 'transfer.origin.brobot').click();
                await settle();
                expect(names(el)).toEqual(['Pikachu']);
                chip(el, 'transfer.origin.minecraft').click();
                await settle();
                expect(names(el)).toEqual(['Pikachu']);
            });

            it('asks brobot where it is once the Minecraft move brings it home', async () => {
                brobot.list.mockResolvedValueOnce(brobotLinked([BROBOT_IN_MINECRAFT]));
                brobot.list.mockResolvedValueOnce(
                    brobotLinked([{ ...BROBOT_IN_MINECRAFT, state: 'here', canMove: true, blockedReason: null }]),
                );
                minecraft.cancel.mockResolvedValue({ ok: true, entry: null, traveller: null });
                const el = await render(linked([SAME]));
                rowButtons(el)[0].click();
                await settle();

                expect(minecraft.cancel).toHaveBeenCalledWith(SAME);
                expect(brobot.list).toHaveBeenCalledTimes(2);
                expect(el.querySelector('li.row .chip')!.textContent!.trim()).toBe('transfer.state.here');
                expect(rowButtons(el)[0].textContent!.trim()).toBe('transfer.action.sendBack');
                expect(notice(el)).toContain('minecraftTravel.done.cancelled');
            });
        });
    });

    // ── without Minecraft travel: brobot's list, as it always was ───────────

    describe('when Minecraft travel is not available', () => {
        it('has no chip row and lists brobot alone, whatever was stored', async () => {
            localStorage.setItem(TRAVELLING_FILTER_KEY, 'minecraft');
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            const el = await render(null);
            expect(el.querySelector('.filters')).toBeNull();
            expect(names(el)).toEqual(['Bulbasaur']);
            expect(el.textContent).not.toContain('minecraftTravel');
            expect(sendButton(el)).toBeNull();
            expect(el.querySelector('ul.rows')!.getAttribute('aria-label')).toBe('transfer.pane.listLabel');
            expect(minecraft.list).not.toHaveBeenCalled();
            // Not overwritten either: the next counter with Minecraft obeys it.
            expect(localStorage.getItem(TRAVELLING_FILTER_KEY)).toBe('minecraft');
        });

        it.each([
            ['account-banned', 'transfer.refusal.accountBanned'],
            ['account-frozen', 'transfer.refusal.accountFrozen'],
        ] as const)('says a Send back was refused because of the account (%s)', async (reason, key) => {
            brobot.list.mockResolvedValue(brobotLinked([brobotMon({ state: 'here' })]));
            brobot.sendBack.mockResolvedValue({ ok: false, reason });
            const el = await render(null);
            rowButtons(el)[0].click();
            await settle();
            expect(brobot.sendBack).toHaveBeenCalledOnce();
            expect(notice(el)).toContain(key);
        });

        it('says a brobot Pokémon is in Minecraft, and refuses with the reason rather than asking', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_IN_MINECRAFT]));
            const el = await render(null);

            expect(el.querySelector('li.row .chip')!.textContent!.trim()).toBe('transfer.state.inMinecraft');
            const button = rowButtons(el)[0];
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(button.getAttribute('aria-label')).toContain('transfer.refusal.inMinecraft');

            button.click();
            await settle();
            expect(confirm).not.toHaveBeenCalled();
            expect(brobot.bring).not.toHaveBeenCalled();
            expect(notice(el)).toBe('transfer.refusal.inMinecraft');
        });

        it('brings a brobot Pokémon after the confirm, and shows the row the server returned', async () => {
            brobot.list.mockResolvedValue(brobotLinked([BROBOT_HOME]));
            brobot.bring.mockResolvedValue({
                ok: true,
                entry: null,
                travelling: { ...BROBOT_HOME, state: 'here' },
            });
            const el = await render(null);
            rowButtons(el)[0].click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(
                expect.objectContaining({ confirmLabel: 'transfer.action.bring' }),
            );
            expect(brobot.bring).toHaveBeenCalledWith(BROBOT_HOME);
            expect(brobot.list).toHaveBeenCalledTimes(1);
            expect(rowButtons(el)[0].textContent!.trim()).toBe('transfer.action.sendBack');
            expect(notice(el)).toContain('transfer.done.brought');
        });

        it("names the day's limit when brobot's sends are used up, and the Pokémon stays", async () => {
            const here = { ...BROBOT_HOME, state: 'here' as const };
            brobot.list.mockResolvedValue(brobotLinked([here]));
            brobot.sendBack.mockResolvedValue({ ok: false, reason: 'daily-limit' });
            const el = await render(null);
            rowButtons(el)[0].click();
            await settle();
            expect(brobot.sendBack).toHaveBeenCalledWith(here);
            expect(notice(el)).toBe(
                `transfer.refusal.dailyLimit {"species":"Bulbasaur","count":${TRAVEL_RULES.sendsPerDay}}`,
            );
            expect(rowButtons(el)[0].textContent!.trim()).toBe('transfer.action.sendBack');
        });

        it('offers to separate a fused one before it is sent back to brobot (doc 113 §3)', async () => {
            team = [KYUREM, ZEKROM];
            separate.mockResolvedValueOnce({ kind: 'declined' }).mockResolvedValueOnce({ kind: 'separated', name: 'Kyurem', partner: 'Zekrom' });
            brobot.list.mockResolvedValue(brobotLinked([brobotMon({ species: 'Zekrom', state: 'here', registerId: 'zekrom' })]));
            brobot.sendBack.mockResolvedValue({ ok: false, reason: 'offline' });
            const el = await render(null);
            rowButtons(el)[0].click();
            await settle();
            expect(notice(el)).toBe('transfer.refusal.fused {"species":"Zekrom"}');
            expect(confirm).not.toHaveBeenCalled();
            expect(brobot.sendBack).not.toHaveBeenCalled();
            rowButtons(el)[0].click();
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(brobot.sendBack).toHaveBeenCalledTimes(1);
        });

        it('says signed out in brobot’s own words', async () => {
            const el = await render(null);
            expect(el.textContent).toContain('transfer.pane.signedOut');
            expect(el.querySelector('ul.rows')).toBeNull();
        });
    });

    /** The art line and the Bring here confirm's note (owner, 2026-10-20). */
    it('shows a brobot forme portrait, says it plays as a Substitute, and says so on Bring here', async () => {
        confirmAnswer = false;
        manifests['0931'] = {
            id: '0931',
            default_variant: '0000',
            variants: { '0001': { id: '0001', path: '0001', traits: ['Normal'] } },
        };
        brobot.list.mockResolvedValue(
            brobotLinked([brobotMon({ species: 'Squawkabilly-Blue', dexNo: 931 })]),
        );
        const el = await render(null);

        expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
            'https://cdn.test/portraits/0931/0001/Normal.png',
        );
        expect(el.querySelector('.art-line')!.textContent!.trim()).toBe('speciesArt.portraitOnly');

        rowButtons(el)[0].click();
        await settle();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ note: 'speciesArt.portraitOnly' }));
    });

    // ── Minecraft's rows, under the Minecraft chip ──────────────────────────

    describe("Minecraft's counter", () => {
        beforeEach(() => {
            localStorage.setItem(TRAVELLING_FILTER_KEY, 'minecraft');
        });

        it('points an unlinked player at Settings, and checks again on request', async () => {
            const el = await render({ kind: 'unlinked' });
            expect(el.textContent).toContain('minecraftTravel.pane.unlinked');
            expect(minecraft.list).not.toHaveBeenCalled();

            minecraft.list.mockResolvedValue(linked([]));
            el.querySelector<HTMLButtonElement>('.actions button')!.click();
            await settle();
            expect(minecraft.list).toHaveBeenCalledTimes(1);
            expect(el.textContent).toContain('minecraftTravel.pane.empty');
        });

        it('offers each state its own action, with the nickname and the level cap', async () => {
            const el = await render(linked([ARRIVED, ON_THE_WAY, IN_MINECRAFT]));
            expect(el.textContent).toContain('minecraftTravel.pane.capNote');
            expect(el.textContent).toContain('minecraftTravel.pane.deliverTo {"name":"Steve"}');

            const rowNames = names(el);
            expect(rowNames[0]).toContain('minecraftTravel.row.nicknamed');
            expect(rowNames[0]).toContain('"nickname":"Sparky"');
            expect(rowNames[1]).toBe('Eevee');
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
                expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
                    'https://cdn.test/portraits/0931/0001/Normal.png',
                );
                expect(el.querySelector('.art-line')!.textContent!.trim()).toBe('speciesArt.portraitOnly');
            });

            it('shows a shiny its forme recolour', async () => {
                const el = await render(linked([{ ...BLUE, shiny: true }]));
                expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
                    'https://cdn.test/portraits/0931/0001_0001/Normal.png',
                );
                // The shared face's ✨ (doc 29 §6f), where a ★ after the
                // name used to say it: on the icon, ★ means a favorite.
                expect(el.querySelector('li.row app-pokemon-icon .shiny')!.textContent!.trim()).toBe('✨');
                expect(el.querySelector('li.row .name')!.textContent).not.toContain('★');
            });

            it('says the art status on the Bring here confirm too', async () => {
                minecraft.bring.mockResolvedValue({ ok: true, entry: null, traveller: null });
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

        /**
         * A Cobblemon form the species catalogue lacks travels as its species
         * with `arrivedAs` naming the form (pmd-contracts' travel
         * `originalForm`). Its portrait is the form's, and the row SAYS so in
         * words: in the action's accessible name (what a screen reader reads
         * when the keyboard lands on the row) and in the info line.
         */
        describe('a traveller shown as its species, that arrived as another form', () => {
            const ARRIVED_AS_LINE = 'speciesArt.arrivedAs {"shown":"Unown","arrived":"Unown-B"}';
            const UNOWN_B = traveller({
                registerId: 'reg-unown',
                transferId: 'tx-unown',
                species: 'Unown',
                dexNo: 201,
                level: 10,
                pmdLevel: 10,
                levelCapped: false,
                nickname: null,
                arrivedAs: { id: 'unownb', name: 'Unown-B' },
            });
            const plain = (path: string) => ({ id: path, path, traits: ['Normal'] });

            beforeEach(() => {
                manifests['0201'] = {
                    id: '0201',
                    default_variant: '0000',
                    variants: { '0000': plain('0000'), '0001': plain('0001') },
                };
            });

            it("shows the form's portrait, not the plain species'", async () => {
                const el = await render(linked([UNOWN_B]));
                expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
                    'https://cdn.test/portraits/0201/0001/Normal.png',
                );
            });

            it("puts the line in the row's accessible name, reached by keyboard focus", async () => {
                const el = await render(linked([UNOWN_B]));
                const [bring] = rowButtons(el);
                expect(bring.getAttribute('aria-label')).toBe(
                    `minecraftTravel.action.bringAria {"name":"Unown"} (transfer.origin.minecraft) — ${ARRIVED_AS_LINE}`,
                );
                // The row's one control is in the tab order, so Tab lands on it
                // and a screen reader announces that name.
                expect(bring.tabIndex).toBe(0);
                bring.focus();
                expect(document.activeElement).toBe(bring);
            });

            it('shows the line as text in the info line, not as an icon or a colour', async () => {
                const el = await render(linked([UNOWN_B]));
                const info = el.querySelector('.info')!;
                expect(info.textContent).toContain(ARRIVED_AS_LINE);
                expect(info.closest('[aria-hidden="true"]')).toBeNull();
            });

            it('says it on the Bring here confirm too', async () => {
                minecraft.bring.mockResolvedValue({ ok: true, entry: null, traveller: null });
                const el = await render(linked([UNOWN_B]));
                rowButtons(el)[0].click();
                await settle();
                expect(confirm).toHaveBeenCalledWith(
                    expect.objectContaining({ note: expect.stringContaining(ARRIVED_AS_LINE) }),
                );
            });

            it('says nothing of the kind for a traveller shown as itself', async () => {
                const el = await render(linked([{ ...UNOWN_B, arrivedAs: null }]));
                expect(rowButtons(el)[0].getAttribute('aria-label')).not.toContain('speciesArt.arrivedAs');
                expect(el.querySelector('.info')!.textContent).not.toContain('speciesArt.arrivedAs');
                expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
                    'https://cdn.test/portraits/0201/0000/Normal.png',
                );
            });

            it('names it on a roster entry in the Send picker as well', async () => {
                vi.spyOn(TestBed.inject(SaveService), 'getRoster').mockResolvedValue([
                    entry({ id: 'unown', species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }),
                ]);
                const el = await render(linked([]));
                sendButton(el)!.click();
                await settle();
                const [send] = rowButtons(el);
                expect(send.getAttribute('aria-label')).toBe(
                    `minecraftTravel.action.sendAria {"name":"Unown"} — ${ARRIVED_AS_LINE}`,
                );
                expect(el.querySelector('.info')!.textContent).toContain(ARRIVED_AS_LINE);
                expect(el.querySelector<HTMLImageElement>('li.row app-pokemon-icon img.art')!.src).toBe(
                    'https://cdn.test/portraits/0201/0001/Normal.png',
                );
            });
        });

        it('says why, and asks nobody, when the Pokémon is in Minecraft', async () => {
            const el = await render(linked([IN_MINECRAFT]));
            rowButtons(el)[0].click();
            await settle();
            expect(confirm).not.toHaveBeenCalled();
            expect(minecraft.bring).not.toHaveBeenCalled();
            expect(notice(el)).toBe('minecraftTravel.info.inMinecraft');
        });

        it('brings an arrival after a confirm that explains the cap, and drops it from the list', async () => {
            minecraft.bring.mockResolvedValue({ ok: true, entry: null, traveller: null });
            const el = await render(linked([ARRIVED, ON_THE_WAY]));
            rowButtons(el)[0].click();
            await settle();

            expect(confirm).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.stringContaining('minecraftTravel.confirm.bringBodyCapped'),
                }),
            );
            expect(minecraft.bring).toHaveBeenCalledWith(ARRIVED);
            expect(rowButtons(el)).toHaveLength(1);
            expect(notice(el)).toContain('minecraftTravel.done.brought');
            // Not a brobot Pokémon: brobot is not asked again.
            expect(brobot.list).toHaveBeenCalledTimes(1);
        });

        it('cancels a delivery on its way, and nothing moves without the confirm', async () => {
            confirmAnswer = false;
            const el = await render(linked([ON_THE_WAY]));
            rowButtons(el)[0].click();
            await settle();
            expect(minecraft.cancel).not.toHaveBeenCalled();

            confirmAnswer = true;
            minecraft.cancel.mockResolvedValue({ ok: true, entry: null, traveller: null });
            rowButtons(el)[0].click();
            await settle();
            expect(minecraft.cancel).toHaveBeenCalledWith(ON_THE_WAY);
            expect(el.textContent).toContain('minecraftTravel.pane.empty');
            expect(notice(el)).toContain('minecraftTravel.done.cancelled');
        });

        it('says a refusal, and re-reads the list when it was out of date', async () => {
            minecraft.cancel.mockResolvedValue({ ok: false, reason: 'claimed' });
            minecraft.list.mockResolvedValue(
                linked([{ ...ON_THE_WAY, state: 'in-minecraft', transferId: null }]),
            );
            const el = await render(linked([ON_THE_WAY]));
            rowButtons(el)[0].click();
            await settle();
            expect(notice(el)).toContain('minecraftTravel.refusal.claimed');
            expect(minecraft.list).toHaveBeenCalledTimes(1);
            expect(rowButtons(el)[0].getAttribute('aria-disabled')).toBe('true');
        });

        describe('the Send picker', () => {
            async function openPicker(el: HTMLElement): Promise<void> {
                sendButton(el)!.click();
                await settle();
            }

            it('lists registered entries only, sendable first, and counts the unsealed ones', async () => {
                const el = await render(linked([]));
                await openPicker(el);

                expect(names(el)).toEqual(['Gible', 'Charmander', 'Shinx']);
                expect(el.textContent).toContain('minecraftTravel.picker.unregistered {"count":1}');
                // The picker is Minecraft's alone: no chips over it.
                expect(el.querySelector('.filters')).toBeNull();

                const [gible, hero, holder] = rowButtons(el);
                expect(gible.getAttribute('aria-disabled')).toBeNull();
                expect(hero.getAttribute('aria-disabled')).toBe('true');
                expect(hero.getAttribute('aria-label')).toContain('minecraftTravel.refusal.anchor');
                expect(holder.getAttribute('aria-label')).toContain('minecraftTravel.refusal.holding');
            });

            it('takes B and Escape for one page back while it is up', async () => {
                const el = await render(linked([]));
                expect(claims).toHaveLength(0);
                await openPicker(el);
                expect(claims).toMatchObject([{ escape: true }]);
                claims[0].cancel();
                await settle();
                expect(sendButton(el)!.textContent!.trim()).toBe('minecraftTravel.pane.send');
                expect(claims).toHaveLength(0);
            });

            it('says why a blocked entry cannot go, without asking', async () => {
                const el = await render(linked([]));
                await openPicker(el);
                rowButtons(el)[2].click();
                await settle();
                expect(confirm).not.toHaveBeenCalled();
                expect(minecraft.send).not.toHaveBeenCalled();
                expect(notice(el)).toContain('minecraftTravel.refusal.holding');
            });

            it('offers to separate either one of a fusion, and then it can go (doc 113 §3)', async () => {
                team = [KYUREM, ZEKROM];
                separate.mockImplementation(async () => {
                    team = [{ ...KYUREM, fusedWith: undefined }, ZEKROM];
                    return { kind: 'separated', name: 'Kyurem', partner: 'Zekrom' };
                });
                const el = await render(linked([]));
                await openPicker(el);
                for (const button of rowButtons(el)) {
                    expect(button.getAttribute('aria-disabled')).toBe('true');
                    expect(button.getAttribute('aria-label')).toContain('minecraftTravel.refusal.fused');
                }
                rowButtons(el)[1].click();
                await settle();
                expect(separate).toHaveBeenCalledExactlyOnceWith('zekrom', { leaving: true });
                expect(minecraft.send).not.toHaveBeenCalled();
                expect(notice(el)).toBe('story.fusion.done.separated {"name":"Kyurem","partner":"Zekrom"}');
                expect(rowButtons(el).map(button => button.getAttribute('aria-disabled'))).toEqual([null, null]);
            });

            it('says why it cannot go when the player would rather not separate them', async () => {
                team = [KYUREM, ZEKROM];
                separate.mockResolvedValue({ kind: 'declined' });
                const el = await render(linked([]));
                await openPicker(el);
                rowButtons(el)[0].click();
                await settle();
                expect(notice(el)).toContain('minecraftTravel.refusal.fused');
                expect(minecraft.send).not.toHaveBeenCalled();
            });

            it('sends after the confirm, and shows the traveller on its way', async () => {
                minecraft.send.mockResolvedValue({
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

                expect(minecraft.send).toHaveBeenCalledWith('gible');
                expect(notice(el)).toContain('minecraftTravel.done.sent');
                // Back on the travellers, with the new one on its way.
                const [row] = rowButtons(el);
                expect(row.textContent!.trim()).toBe('minecraftTravel.action.cancel');
                expect(names(el)[0]).toBe('Gible');
                expect(el.querySelector('.filters')).not.toBeNull();
            });

            it('stays on the picker and says why when the server refuses', async () => {
                minecraft.send.mockResolvedValue({ ok: false, reason: 'unknown-species' });
                const el = await render(linked([]));
                await openPicker(el);
                rowButtons(el)[0].click();
                await settle();
                expect(notice(el)).toContain('minecraftTravel.refusal.unknownSpecies');
                expect(el.textContent).toContain('minecraftTravel.picker.intro');
            });

            it("names the day's limit from the shared rule, and keeps the Pokémon", async () => {
                minecraft.send.mockResolvedValue({ ok: false, reason: 'daily-limit' });
                const el = await render(linked([]));
                await openPicker(el);
                rowButtons(el)[0].click();
                await settle();
                expect(notice(el)).toBe(
                    `minecraftTravel.refusal.dailyLimit {"name":"Gible","count":${TRAVEL_RULES.sendsPerDay}}`,
                );
                expect(names(el)).toContain('Gible');
            });

            it.each([
                ['account-banned', 'minecraftTravel.refusal.accountBanned'],
                ['account-frozen', 'minecraftTravel.refusal.accountFrozen'],
            ] as const)('says a Send was refused because of the account (%s)', async (reason, key) => {
                minecraft.send.mockResolvedValue({ ok: false, reason });
                const el = await render(linked([]));
                await openPicker(el);
                rowButtons(el)[0].click();
                await settle();
                expect(notice(el)).toContain(key);
            });
        });
    });
});
