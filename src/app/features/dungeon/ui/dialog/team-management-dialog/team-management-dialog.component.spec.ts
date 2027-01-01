import { boostLimit } from '../../../../../shared/lib/permanent-boosts/boost-limits';
import { FRIEND_AREA_SLUGS, friendAreaNameKey } from '../../../../../shared/lib/camp-housing/camps.config';
import { habitatOf } from '../../../../../shared/lib/camp-housing/camp-housing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { DialogPageInputService } from '../../../../../core/services/input/dialog-page-input.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { TOWN_LOOK_SETTING } from '../../../../../core/services/save/town-look';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { FakeServerClock } from '../../../../../../testing/fake-server-clock';
import { RegistryService } from '../../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { SpriteManifestService } from '../../../../../shared/lib/sprites/sprite-manifest.service';
import type { RosterQueryStore } from '../../../../../shared/lib/roster/roster-query.store';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { applyRosterQuery, matchesRosterFilters } from '../../../../../shared/lib/roster/roster-query';
import type { RosterFilters } from '../../../../../shared/lib/roster/roster-query';
import { spareDuplicates } from '../../../../../shared/lib/roster/roster-duplicates';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../shared/config/item-registry';
import { PORTRAIT_DETAIL_QUERY } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { pullPageTrigger } from '../../../../../../testing/fake-gamepad';
import { WardrobeDialogComponent } from '../../../../../shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component';
import { FusionService } from '../../../services/fusion/fusion.service';
import { TeamManagementDialogComponent } from './team-management-dialog.component';
import { MAX_PARTY_SLOT } from '../../../../../core/services/save/party-slots';
import { openStatusPanel } from '../status-panel-dialog/status-panel-dialog.component';
import { rosterStatusSubject } from '../../../lib/status/describe-status';
// Direct file import: the turn-system barrel pulls Phaser into jsdom suites
import { createEntityStats, createRosterStats } from '../../../lib/turn-system/entity-stats-factory';
import { enText } from '../../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../../testing/forme-move-cases';
import { esInstant } from '../../../../../../testing/es-pack';
import { makeElementsVisible } from '../../../../../../testing/fakes/offset-parent';
import { eosAbilities, getPMDAbilityDesc, getPMDMove, unlockedIqSkills } from '../../../../../shared/lib/pokemon-data';
import { checkNickname } from '../../../../../shared/lib/team/pokemon-nickname';
import { NEVER, of } from 'rxjs';
import { ReleaseConfirmDialogComponent } from '../release-confirm-dialog/release-confirm-dialog.component';
import { MinecraftTransferService } from '../../../../../core/services/transfer/minecraft-transfer.service';
import type { MinecraftListState } from '../../../../../core/services/transfer/minecraft-transfer.service';
import type { ReleaseConfirmData } from '../release-confirm-dialog/release-confirm-dialog.component';

/**
 * The Team & Guild Register as a BOX — one grid of icons whose first cells
 * are the party, the way mainline box storage reads (doc 29 §6f; the party
 * moved into the grid at the owner's call, 2026-10-12).
 *
 * It was a list of rows, and before that a list nobody could leave: the
 * three playtest reports of 2026-09-14 ("Page 1/1 no matter how long the
 * list is", "the arrow keys stop moving … when it hits a checkbox", "we have
 * to tab through every list item") are still fenced below, against the
 * grid, because a box is exactly where each of them could come back.
 *
 * jsdom has no layout, so the grid never MEASURES here: its columns are
 * `BALANCE.iconGridColumns`, and the store's page is set the way a measured
 * `(windowFit)` would set it, through the same entry point. What the
 * measurement computes is fenced in `row-fit.spec.ts` and
 * `pmd-icon-grid.spec.ts`; what is fenced here is everything downstream of
 * the number.
 */

/** The real en.json, so a missing `story.register.*` key fails here. */
function enInstant(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
}

/**
 * Both translation services, over that pack. `get` and the change streams
 * are what ngx-translate's pipe reads, which the Info panel's move tooltip
 * (`app-move-info-tip`) renders with.
 */
const transStub = {
    instant: enInstant,
    get: (key: string, params?: Record<string, unknown>) => of(enInstant(key, params)),
    onTranslationChange: NEVER,
    onLangChange: NEVER,
    onDefaultLangChange: NEVER,
};

const SPECIES = [
    'Bulbasaur', 'Squirtle', 'Pikachu', 'Eevee', 'Machop', 'Unown',
    'Zubat', 'Gastly', 'Cubone', 'Magnemite', 'Psyduck', 'Poliwag',
];

const COLS = BALANCE.iconGridColumns;

/**
 * Twelve Pokémon: mon-0001 leads, mon-0002 is the party's second slot, the
 * other ten rest in the box. Pikachu (mon-0003) is the doc's example cell —
 * registered, shiny, holding an Oran Berry. Unown (mon-0006) came from
 * Minecraft as Unown-B (`arrivedAs`), so PMD shows it as an Unown. Eevee
 * (mon-0004, in storage) has drunk two Calcium and has 100 IQ, which at its
 * IQ group (C, by its dex number here) is Brick Tough: an IQ stat skill.
 */
function roster(): PmdRosterEntry[] {
    return SPECIES.map((species, i) => ({
        id: `mon-${String(i + 1).padStart(4, '0')}`,
        species,
        dexNo: i + 1,
        level: 10 + i,
        xp: 0,
        moves: ['Tackle'],
        heldItem: i === 2 ? 'oran_berry' : null,
        registered: i === 2,
        shiny: i === 2,
        partySlot: i === 0 ? 0 : i === 1 ? 1 : -1,
        isBossRecruit: false,
        recruitedAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
        ...(species === 'Unown' ? { arrivedAs: { id: 'unownb', name: 'Unown-B' }, origin: 'minecraft' as const } : {}),
        ...(species === 'Eevee' ? { iq: 100, statBoosts: { spAtk: 2 } } : {}),
        // Eevee's moveset is the reorder specs' (owner 2026-12-04): a linked
        // pair at the top, PP spent on Tackle, nothing saved for Bite.
        ...(species === 'Eevee'
            ? {
                  moves: ['Tackle', 'Quick Attack', 'Sand Attack', 'Bite'],
                  moveLinks: [true, false, false],
                  pp: [3, 30, 15],
              }
            : {}),
    }));
}

/** Storage's order: newest first, the two party members not in it. */
const BOX_ORDER = roster()
    .filter(r => r.partySlot < 0)
    .reverse()
    .map(r => r.id);

/** The party, in slot order: the first filled cells of every page. */
const PARTY = ['mon-0001', 'mon-0002'];
/**
 * The party's cells at the head of every page: the leader and each party
 * slot, filled or open (`MAX_PARTY_SLOT`). The two above, then `OPEN_SLOTS`
 * open ones (P2 since the team of three, owner 2026-12-19).
 */
const PARTY_CELLS = MAX_PARTY_SLOT + 1;
const OPEN_SLOTS = PARTY_CELLS - PARTY.length;
/** The party cells' member ids: the party, then an open slot's `undefined`. */
const PARTY_IDS: (string | undefined)[] = [...PARTY, ...Array.from({ length: OPEN_SLOTS }, () => undefined)];

/** Pages of storage behind a measured window of `window` cells. */
function pagesFor(window: number): number {
    return Math.ceil(BOX_ORDER.length / (window - PARTY_CELLS));
}

function tick(): void {
    TestBed.inject(ApplicationRef).tick();
}

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    tick();
}

function pane(): HTMLElement {
    return document.querySelector<HTMLElement>('cdk-dialog-container')!;
}

function box(): HTMLElement {
    return pane().querySelector<HTMLElement>('.box-grid')!;
}

function boxRows(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('[role="row"]')];
}

/** Every cell button of the page, party first, in reading order — what the grid focuses. */
function boxCells(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('.icon')];
}

/** The party's cells at the head of the page. */
function partyCells(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('.cell.party .icon')];
}

/** The page's resting Pokémon — the cells after the party's. */
function storageCells(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('.cell:not(.party) .icon')];
}

/** A cell by roster id, wherever it is — party or storage. */
function cell(id: string): HTMLElement {
    const found = [...pane().querySelectorAll<HTMLElement>('.icon')].find(
        el => el.dataset['memberId'] === id,
    );
    if (!found) throw new Error(`no cell for ${id}`);
    return found;
}

/** The open action menu — portaled OUT of the dialog, so search the document. */
function menu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.pmd-row-menu:not([hidden])');
}

function menuItems(): HTMLElement[] {
    return [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}

function menuLabels(): string[] {
    return menuItems().map(item => item.querySelector('.item-label')!.textContent!.trim());
}

/** Everything a Tab press would visit inside the dialog, in DOM order. */
function tabbables(): HTMLElement[] {
    const selector =
        'a[href], button:not([disabled]), input:not([disabled]), ' +
        'select:not([disabled]), textarea:not([disabled]), [tabindex]';
    return [...pane().querySelectorAll<HTMLElement>(selector)].filter(el => el.tabIndex >= 0);
}

function press(target: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function detailText(): string {
    return pane().querySelector('.detail')!.textContent!.replace(/\s+/g, ' ');
}

/** Reach the component's own paging entry point and sub-panel state. */
interface DialogInternals {
    onWindowFit(size: number): void;
    panel(): string;
    hoverDetail(): { title: string; subtitle?: string } | null;
}

describe('team & guild register — the party as the first cells of one box of icons', () => {
    let dialog: DialogInternals;
    let save: SaveStub;
    let session: SessionStub;
    let media: FakeMediaMatcher;
    const registryFailure = signal<{ key: string; status: number; held?: true } | null>(null);
    const registrySyncStatus = signal({ pending: 0, retryAt: 0 });
    const release = vi.fn(() => Promise.resolve());
    const NOW = new Date('2026-12-22T17:00:00Z');
    const grant = vi.fn();
    const outcomeOf = vi.fn();
    /** Writes through, as the real one does: no note at all after it. */
    const separate = vi.fn();

    /** The party session, recorded: Make leader has to announce the switch. */
    interface SessionStub {
        isActive(): boolean;
        updateLocalStatus: ReturnType<typeof vi.fn>;
        reannounceIdentity: ReturnType<typeof vi.fn>;
    }

    /** The save calls the five actions make, recorded rather than stubbed blind. */
    interface SaveStub {
        setLeader: ReturnType<typeof vi.fn>;
        moveToParty: ReturnType<typeof vi.fn>;
        moveToStorage: ReturnType<typeof vi.fn>;
        releaseFromRoster: ReturnType<typeof vi.fn>;
        previewSpareThanks: ReturnType<typeof vi.fn>;
        [key: string]: unknown;
    }

    /** The roster the save stub reads and writes, for specs that rearrange one Pokémon. */
    let team: PmdRosterEntry[];
    /** The team's rank points, read once as the register opens. */
    let rankPoints: number;
    /** What api-time says about Minecraft travel when the travel tab opens. */
    let minecraftList: ReturnType<typeof vi.fn<() => Promise<MinecraftListState>>>;

    beforeEach(async () => {
        registryFailure.set(null);
        registrySyncStatus.set({ pending: 0, retryAt: 0 });
        release.mockClear();
        grant.mockReset().mockResolvedValue('bag');
        outcomeOf.mockReset().mockResolvedValue('storage');
        separate.mockReset().mockImplementation(async () => {
            const index = team.findIndex(e => e.fusedWith);
            const { fusedWith: _note, ...plain } = team[index];
            team[index] = plain;
            return { kind: 'separated', name: 'Necrozma', partner: 'Solgaleo' };
        });
        media = new FakeMediaMatcher();
        const entries = roster();
        team = entries;
        rankPoints = 0;
        const entry = (id: string) => entries.find(e => e.id === id)!;
        // The settings bag the Town look is kept in, written through below.
        const settings: Record<string, string | number | boolean> = {};
        save = {
            getProfile: () =>
                Promise.resolve({
                    heroRosterId: 'mon-0001',
                    partnerRosterId: 'mon-0002',
                    rankPoints,
                    settings: { ...settings },
                    // The team's move rank points (doc 87 §5), for the Info
                    // panel's rank meters.
                    moveRanks: { tackle: 32, bite: 250 },
                }),
            // Writes through, as the real one does: an id, or no key at all.
            setTownLook: vi.fn((id: string | null) => {
                if (id === null) delete settings[TOWN_LOOK_SETTING];
                else settings[TOWN_LOOK_SETTING] = id;
                return Promise.resolve(true);
            }),
            getTownLook: () => {
                const leader = entries.find(e => e.partySlot === 0);
                const id = settings[TOWN_LOOK_SETTING];
                const look = typeof id === 'string' ? entries.find(e => e.id === id) : undefined;
                return Promise.resolve({ leader, look: look ?? leader });
            },
            getRosterCount: () => Promise.resolve(entries.length),
            // Every camp owned: these specs are about the box, not doc 65.
            campHousing: () => Promise.resolve({ owned: new Set(FRIEND_AREA_SLUGS), anchors: new Set<string>() }),
            queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                Promise.resolve(applyRosterQuery(entries, query)),
            // Gummis only: the box offers none of them (the juice bar feeds them,
            // owner 2026-12-12), and none is a held item for Give.
            getBag: () =>
                Promise.resolve([
                    { itemId: 'grass_gummi', qty: 2 },
                    { itemId: 'water_gummi', qty: 7, stickyQty: 1 },
                ]),
            // The real rule over the whole roster, narrowed by the view, as the real one does.
            spareDuplicates: vi.fn((filters: RosterFilters) =>
                Promise.resolve(
                    spareDuplicates(entries, { heroRosterId: 'mon-0001', partnerRosterId: 'mon-0002' }).filter(e =>
                        matchesRosterFilters(e, filters),
                    ),
                ),
            ),
            // Give and Take read the member fresh (HeldItemService).
            getRoster: () => Promise.resolve(entries),
            setLeader: vi.fn(() => Promise.resolve()),
            moveToParty: vi.fn(() => Promise.resolve(true)),
            // Writes through, so the refresh that follows sees an open slot.
            moveToStorage: vi.fn((id: string) => {
                entry(id).partySlot = -1;
                return Promise.resolve();
            }),
            // Reports ids as freed (what the register's release is checked
            // against below) and the holders' items as stored.
            releaseFromRoster: vi.fn((ids: string[]) =>
                Promise.resolve({
                    freed: ids,
                    refused: [],
                    stored: ids.flatMap(id => entry(id).heldItem ?? []),
                    thanks: null,
                }),
            ),
            previewSpareThanks: vi.fn(() => Promise.resolve(null)),
            // Writes through, so the refresh after a reorder reads it back.
            updateRosterEntry: vi.fn((id: string, patch: Partial<PmdRosterEntry>) => {
                Object.assign(entry(id), patch);
                return Promise.resolve();
            }),
            // Writes through, as the real one does: true or no key at all.
            setFavorite: vi.fn((id: string, favorite: boolean) => {
                if (favorite) entry(id).favorite = true;
                else delete entry(id).favorite;
                return Promise.resolve(true);
            }),
            // Writes through, as the real one does: a list, or no key at all.
            // A NEW object, as a real read is: the panel's member is a
            // computed over the box's rows, and a row mutated in place is
            // one it cannot see change.
            setIqSkillOn: vi.fn((id: string, skill: string, on: boolean) => {
                const index = entries.findIndex(e => e.id === id);
                const { iqSkillsOff: former, ...rest } = entries[index];
                const kept = (former ?? []).filter(name => name !== skill);
                const off = on ? kept : [...kept, skill];
                entries[index] = off.length > 0 ? { ...rest, iqSkillsOff: off } : rest;
                return Promise.resolve(true);
            }),
            // Writes through, as the real one does: the suffix, or no key at all.
            setForme: vi.fn((id: string, forme: string | null) => {
                if (forme) entry(id).forme = forme;
                else delete entry(id).forme;
                return Promise.resolve(true);
            }),
            // Writes through, as the real one does: alt n, or no key at all.
            setLook: vi.fn((id: string, look: number | null) => {
                if (look) entry(id).look = look;
                else delete entry(id).look;
                return Promise.resolve(true);
            }),
            // Writes through, as the real one does, so the box re-reads the name.
            setNickname: vi.fn((id: string, raw: string | null) => {
                const check = checkNickname(raw ?? '');
                if (check.ok) {
                    if (check.nickname === null) delete entry(id).nickname;
                    else entry(id).nickname = check.nickname;
                }
                return Promise.resolve(check);
            }),
        };
        minecraftList = vi.fn(async (): Promise<MinecraftListState> => ({ kind: 'signed-out' }));
        session = {
            isActive: () => false,
            updateLocalStatus: vi.fn(),
            reannounceIdentity: vi.fn(() => Promise.resolve()),
        };
        TestBed.configureTestingModule({
            providers: [
                media.provider(),
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                // The hover card's pad hints read ngx-translate directly.
                { provide: TranslateService, useValue: transStub },
                { provide: SaveService, useValue: save },
                { provide: ItemGrantService, useValue: { grant, outcomeOf } },
                new FakeServerClock(NOW).provider(),
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: RegistryService,
                    useValue: {
                        pendingPrizes: () => Promise.resolve([]),
                        failure: registryFailure,
                        syncStatus: registrySyncStatus,
                        refreshSyncStatus: () => Promise.resolve(),
                        release,
                    },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                { provide: PartySessionService, useValue: session },
                { provide: FusionService, useValue: { separate } },
                { provide: MinecraftTransferService, useValue: { list: () => minecraftList() } },
                // No manifest: nothing is known of a shiny's sprite unless a spec says.
                { provide: SpriteManifestService, useValue: { drawsShiny: async () => null } },
                {
                    provide: PortraitLoaderService,
                    // Every species has its base portrait, as on the CDN, and
                    // Meloetta (0648) its Pirouette Forme's as well (0001), as
                    // Bulbasaur (0001) its alternate colors' (0001).
                    useValue: {
                        getManifest: async (id: string) => ({
                            id,
                            default_variant: '0000',
                            variants: {
                                '0000': { id: '0000', path: '0000', traits: ['Normal'] },
                                ...(id === '0648' || id === '0001'
                                    ? { '0001': { id: '0001', path: '0001', traits: ['Normal'] } }
                                    : {}),
                            },
                        }),
                        preloadTraits: async () => undefined,
                        buildImageUrl: (id: string, variant: { path: string }) =>
                            `https://cdn.test/portraits/${id}/${variant.path}/Normal.png`,
                    },
                },
            ],
        });

        const ref = TestBed.inject(DialogService).open(TeamManagementDialogComponent);
        tick();
        await settle();
        dialog = ref.componentInstance as unknown as DialogInternals;
    });

    it('says "no match" only when a filter narrowed storage to nobody, never under a box the party fills', async () => {
        const component = dialog as unknown as { store: RosterQueryStore };
        await windowOf(COLS);
        const empty = () => pane().querySelector('.box-empty');
        expect(empty()).toBeNull();

        await component.store.patchFilters({ species: 'Nobodymon' });
        await settle();
        expect(storageCells()).toHaveLength(0);
        expect(empty()?.textContent).toContain(enText('story.register.empty'));

        await component.store.clearFilters();
        await settle();
        expect(empty()).toBeNull();

        // Everyone is in the party (a new save: the leader and the partner):
        // storage is empty, but nothing failed to match, and the party's
        // cells are right there on the page (owner review, 2026-11-04).
        type Query = Parameters<typeof applyRosterQuery>[1];
        const original = save['queryRoster'] as (query: Query) => Promise<ReturnType<typeof applyRosterQuery>>;
        save['queryRoster'] = (query: Query) =>
            query.filters.shelf === 'storage' ? Promise.resolve(applyRosterQuery([], query)) : original(query);
        await component.store.reload();
        await settle();
        expect(storageCells()).toHaveLength(0);
        expect(partyCells()).toHaveLength(PARTY_CELLS);
        expect(empty()).toBeNull();
        expect(pane().textContent).not.toContain(enText('story.register.empty'));
    });

    it('the cap meter warns in color and in words from the first step to one below the cap (doc 93 §5.3)', async () => {
        const component = dialog as unknown as { refresh(): Promise<void> };
        const cap = BALANCE.rosterCap;
        const first = cap - BALANCE.rosterCapWarning.belowCap;
        const meterAt = async (count: number) => {
            save['getRosterCount'] = () => Promise.resolve(count);
            await component.refresh();
            await settle();
            const meter = pane().querySelector('.cap-meter')!;
            const hint = meter.querySelector('.cap-hint');
            // Plain text, so a screen reader reads the words the eye does.
            expect(hint?.closest('[aria-hidden]') ?? null).toBeNull();
            return {
                near: meter.classList.contains('near'),
                full: meter.classList.contains('full'),
                hint: hint?.textContent?.trim() ?? null,
            };
        };
        const near = { near: true, full: false, hint: enText('story.register.cap.near_hint') };
        const full = { near: false, full: true, hint: enText('story.register.cap.full_hint') };
        expect(await meterAt(first - 1)).toEqual({ near: false, full: false, hint: null });
        expect(await meterAt(first)).toEqual(near);
        expect(await meterAt(cap - 1)).toEqual(near);
        expect(await meterAt(cap)).toEqual(full);
        expect(await meterAt(cap + 1)).toEqual(full);
    });

    it('labels the art status as a row of the detail pane, like Type and Ability', async () => {
        await windowOf(COLS);
        cell('mon-0001').focus();
        await settle();
        const row = [...pane().querySelectorAll<HTMLElement>('.detail .detail-row')].find(el =>
            el.querySelector('app-species-art-note'),
        )!;
        expect(row.querySelector('.detail-key')?.textContent?.trim()).toBe(enText('story.register.detail.art'));
    });

    it('says on the detail pane and the Info page that a shiny’s sprite has not been drawn (owner, 2026-12-22)', async () => {
        // Pikachu (mon-0003) is the shiny one; its manifest is made to have no shiny.
        vi.spyOn(TestBed.inject(SpriteManifestService), 'drawsShiny').mockResolvedValue(false);
        const line = enText('speciesArt.shinyUndrawn');
        cell('mon-0003').focus();
        await settle();
        await settle();
        expect(detailText()).toContain(line);
        expect(detailText()).not.toContain('Full art');

        await chooseFromMenu(cell('mon-0003'), 'Info');
        await settle();
        expect(pane().querySelector('.panel')!.textContent).toContain(line);
    });

    it('says nothing of the kind for a Pokémon in its usual colors', async () => {
        const drawsShiny = vi.spyOn(TestBed.inject(SpriteManifestService), 'drawsShiny').mockResolvedValue(false);
        cell('mon-0004').focus();
        await settle();
        expect(detailText()).toContain('Full art');
        expect(drawsShiny).not.toHaveBeenCalled();
    });

    it('filters registration visibly, resets pagination and keeps sorting and party actions', async () => {
        const component = dialog as unknown as {
            store: RosterQueryStore;
            selectTab(tab: 'team' | 'register'): Promise<void>;
            clearFilters(): Promise<void>;
        };
        await windowOf(COLS);
        await component.store.setSort('species-asc');
        await component.store.nextPage();
        await settle();
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        expect(tabs().map(tab => tab.textContent!.trim())).toEqual([
            'All',
            'Registered',
            'Unregistered',
            'Favorites',
            'To register',
            'Traveling Pokémon',
        ]);
        tabs()[0].focus();
        tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await settle();
        expect(component.store.filters().registered).toBe('registered');
        expect(component.store.sort()).toBe('species-asc');
        expect(component.store.page()).toBe(0);
        expect(component.store.rows().map(row => row.id)).toEqual(['mon-0003']);
        expect(partyCells()).toHaveLength(PARTY_CELLS);
        expect(pane().querySelector('.guest-note')).not.toBeNull();
        const selected = pane().querySelector('[role="tab"][aria-selected="true"]')!;
        expect(pane().querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')).toBe(selected.id);
        await chooseFromMenu(boxCells()[PARTY_CELLS], 'Info');
        expect(pane().textContent).toContain('Registered');
        pane().querySelector<HTMLButtonElement>('.back')!.click();
        await settle();
        await selectMode();
        await pressCell(boxCells()[PARTY_CELLS]);
        tabs()[2].click();
        await settle();
        expect(pane().querySelector('.free')!.textContent).toContain('(1)');
        expect(component.store.rows().every(row => !row.registered)).toBe(true);
        expect(component.store.filters().registered).toBe('unregistered');
        await component.selectTab('team');
        await settle();
        expect(component.store.filters().registered).toBe('any');
        await component.selectTab('register');
        await settle();
        expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
        expect(boxCells()[PARTY_CELLS].getAttribute('aria-pressed')).toBe('true');
        await component.clearFilters();
        await settle();
        expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
        expect(component.store.sort()).toBe('species-asc');
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    /** The page a measured `(windowFit)` would have installed. */
    async function windowOf(size: number): Promise<void> {
        dialog.onWindowFit(size);
        await settle();
    }

    function counter(): string {
        return pane().querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim();
    }

    /** Activate a cell the way a click, Enter, Space or the pad's A does. */
    async function pressCell(target: HTMLElement): Promise<void> {
        target.focus();
        target.click();
        await settle();
    }

    /** Open a cell's menu and take one of its actions by label. */
    async function chooseFromMenu(target: HTMLElement, label: string): Promise<void> {
        await pressCell(target);
        const index = menuLabels().indexOf(label);
        expect(index, `no "${label}" in [${menuLabels().join(', ')}]`).toBeGreaterThanOrEqual(0);
        menuItems()[index].click();
        await settle();
    }

    async function selectMode(): Promise<void> {
        pane().querySelector<HTMLElement>('.select-toggle')!.click();
        await settle();
    }

    // ─── the registry's notice line (unchanged by the box) ───

    it('shows registry HTTP failures in the existing live status region and clears recovered failures', () => {
        registryFailure.set({ key: 'story.register.sync.http_error', status: 404 });
        tick();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        expect(notice.classList.contains('empty')).toBe(false);
        expect(notice.textContent).toContain('Guild Register could not sync (HTTP 404)');
        registryFailure.set(null);
        tick();
        expect(notice.classList.contains('empty')).toBe(true);
    });

    it('prefers the queue state over the HTTP code, and names the retry time', () => {
        // The prod symptom: a 429 with a queue behind it. The number the
        // player can act on is "3 waiting until 14:05", not "429".
        const retryAt = Date.now() + 60 * 60 * 1000;
        registryFailure.set({ key: 'story.register.sync.http_error', status: 429 });
        registrySyncStatus.set({ pending: 3, retryAt });
        tick();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        const clock = new Date(retryAt).toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
        });
        expect(notice.textContent).toContain('3 still to file');
        expect(notice.textContent).toContain(clock);
        expect(notice.textContent).not.toContain('429');

        registrySyncStatus.set({ pending: 3, retryAt: 0 });
        tick();
        expect(notice.textContent).toContain('3 still to file');
        expect(notice.textContent).not.toContain(clock);
    });

    it.each([
        ['story.register.sync.raid_account_banned', 'This account is banned from online play'],
        ['story.register.sync.raid_account_frozen', 'This account is under review'],
    ])('says why a raid prize has no seal before the queue it still waits in (%s)', (key, words) => {
        registryFailure.set({ key, status: 403, held: true });
        registrySyncStatus.set({ pending: 1, retryAt: 0 });
        tick();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        expect(notice.textContent).toContain(words);
        expect(notice.textContent).not.toContain('still to file');
    });

    // ─── the layout: the party's cells, then storage, in one grid ───

    it('puts the party in the box’s first cells — leader first — and everyone else after', () => {
        expect(boxCells().map(c => c.dataset['memberId'])).toEqual([...PARTY_IDS, ...BOX_ORDER]);
        expect(partyCells().map(c => c.dataset['memberId'])).toEqual(PARTY_IDS);
        // Chips in words on the face, not a coloured border.
        expect(partyCells()[0].querySelector('.slot')!.textContent).toContain('LEAD');
        expect(partyCells()[1].querySelector('.slot')!.textContent).toContain('P1');
        expect(storageCells()[0].querySelector('.slot')).toBeNull();
        // No strip of its own any more: one grid, and it is the box.
        expect(pane().querySelector('.party-strip')).toBeNull();
        expect(pane().querySelectorAll('[role="grid"]').length).toBe(1);
    });

    it('marks the party’s cells with a class the frame hangs on, not with colour alone', () => {
        const gridcells = [...box().querySelectorAll<HTMLElement>('[role="gridcell"]')];
        expect(gridcells.map(c => c.classList.contains('party'))).toEqual(
            gridcells.map((_, i) => i < PARTY_CELLS),
        );
        // The frame's rule is a different LINE (double), not just a tint.
        const styles = [...document.querySelectorAll('style')].map(n => n.textContent).join('');
        expect(styles).toMatch(/\.cell\.party[^{,]*\.icon[^{,]*\{\s*border:\s*3px double/);
    });

    it('draws every cell as a portrait with a level badge, chunked into rows', () => {
        expect(boxRows().length).toBe(Math.ceil((PARTY_CELLS + BOX_ORDER.length) / COLS));
        // Every Pokémon's cell; an open party slot has no portrait to draw.
        for (const c of boxCells().filter(icon => icon.dataset['memberId'])) {
            expect(c.querySelector('app-pokemon-icon')).not.toBeNull();
            expect(c.querySelector('.level')!.textContent).toMatch(/^Lv\d+$/);
        }
        // Pikachu: shiny, holding, sealed — three markers, none of them a tint.
        const pikachu = cell('mon-0003');
        expect(pikachu.querySelector('.shiny')).not.toBeNull();
        expect(pikachu.querySelector('.held app-item-icon')).not.toBeNull();
        expect(pikachu.querySelector('app-registered-seal')).not.toBeNull();
    });

    it('is framed full-size, the icon-grid frame (doc 29 §6c)', () => {
        expect(pane().querySelector('app-pmd-dialog-frame')!.classList).toContain('size-full');
    });

    // ─── "we have to tab through every list item to get past the list" ───

    it('is ONE tab stop for the party and the box, however many Pokémon are in it', () => {
        expect(box().querySelectorAll('[tabindex="0"]').length).toBe(1);
        // One control a cell — no checkbox column, no inline actions.
        expect(box().querySelectorAll('button, input').length).toBe(
            PARTY_CELLS + BOX_ORDER.length,
        );
        expect(box().querySelectorAll('.lib-game-btn.action').length).toBe(0);
    });

    it('tabs from the box to the FOOTER in one press', () => {
        const order = tabbables();
        const stop = order.findIndex(el => box().contains(el));
        expect(stop).toBeGreaterThanOrEqual(0);
        const next = order[stop + 1];
        expect(next).toBeTruthy();
        expect(pane().querySelector('.footer')!.contains(next)).toBe(true);
    });

    // ─── two-dimensional arrows ───

    it('walks Right along a row and Down between rows of the box', () => {
        const cells = boxCells();
        cells[0].focus();
        press(cells[0], 'ArrowRight');
        tick();
        expect(document.activeElement).toBe(cells[1]);
        press(cells[1], 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(cells[1 + COLS]);
        press(document.activeElement!, 'ArrowUp');
        tick();
        expect(document.activeElement).toBe(cells[1]);
    });

    it('crosses from the party into storage and back on the grid’s own arrows', () => {
        // Spied, not followed: the walk skips anything without an
        // offsetParent, and jsdom has no layout to give one.
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const cells = boxCells();
        cells[PARTY_CELLS - 1].focus();
        press(cells[PARTY_CELLS - 1], 'ArrowRight');
        tick();
        // The last party cell's neighbour is the first resting Pokémon…
        expect(document.activeElement).toBe(storageCells()[0]);
        press(document.activeElement!, 'ArrowLeft');
        tick();
        // …and back again; Down leaves the party for the row below.
        expect(document.activeElement).toBe(partyCells()[PARTY_CELLS - 1]);
        press(document.activeElement!, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(cells[PARTY_CELLS - 1 + COLS]);
        expect(walk).not.toHaveBeenCalled();

        // Up off the first row walks back to the header, there being no
        // page before — the party is no wall either.
        cells[0].focus();
        const up = press(cells[0], 'ArrowUp');
        expect(walk).toHaveBeenLastCalledWith(-1);
        expect(up.defaultPrevented).toBe(true);
        press(cells[0], 'ArrowLeft');
        expect(walk).toHaveBeenLastCalledWith(-1);
    });

    it('declares the box an arrow owner, so DialogService stops walking', () => {
        // `role="grid"` is what ARROW_OWNER_SELECTOR matches. The pad path IS
        // the key path: the d-pad reaches here as a re-dispatched keydown.
        expect(box().getAttribute('role')).toBe('grid');
    });

    // ─── "Page 1/1 no matter how long the list is" ───

    it('pages the box by the measured WINDOW, not the 50-row data page', async () => {
        expect(counter()).toBe('Page 1 / 1');
        await windowOf(COLS);
        // The window holds the party's cells AND a storage page that fills
        // the rest of it — the store pages storage by the window less them.
        expect(boxCells().length).toBe(COLS);
        expect(storageCells().length).toBe(COLS - PARTY_CELLS);
        expect(counter()).toBe(`Page 1 / ${pagesFor(COLS)}`);
    });

    it('heads EVERY page with the party’s cells, in party order', async () => {
        await windowOf(COLS);
        await turnPageDown();
        expect(counter()).toBe(`Page 2 / ${pagesFor(COLS)}`);
        expect(partyCells().map(c => c.dataset['memberId'])).toEqual(PARTY_IDS);
        expect(storageCells().map(c => c.dataset['memberId'])).toEqual(
            BOX_ORDER.slice(COLS - PARTY_CELLS, 2 * (COLS - PARTY_CELLS)),
        );
    });

    it('numbers rows against the WHOLE box, not the page', async () => {
        await windowOf(2 * COLS);
        // Storage, plus the party's cells once for every page they head.
        const pages = pagesFor(2 * COLS);
        expect(box().getAttribute('aria-rowcount')).toBe(
            String(Math.ceil((BOX_ORDER.length + pages * PARTY_CELLS) / COLS)),
        );
        expect(boxRows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['1', '2']);
        expect(boxCells()[1].closest('[role="gridcell"]')!.getAttribute('aria-colindex')).toBe(
            '2',
        );

        await turnPageDown();
        expect(boxRows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['3', '4']);
    });

    it('turns the page when the cursor runs off the bottom of the box', async () => {
        await windowOf(2 * COLS);
        await turnPageDown(PARTY_CELLS);
        expect(counter()).toBe('Page 2 / 2');
        // …and lands on the new page's FIRST row, in the column it left —
        // past the party's cells, the first storage cell of the new page.
        expect(document.activeElement).toBe(boxCells()[PARTY_CELLS]);
        expect(document.activeElement!.getAttribute('data-member-id')).toBe(
            BOX_ORDER[2 * COLS - PARTY_CELLS],
        );
    });

    it('backs over the party’s cells into the previous page on Left', async () => {
        await windowOf(COLS);
        await turnPageDown();
        // The first cell of page 2 is the leader; Left reads back, in text
        // order, to the last cell of page 1.
        const lead = boxCells()[0];
        lead.focus();
        press(lead, 'ArrowLeft');
        await settle();
        expect(counter()).toBe(`Page 1 / ${pagesFor(COLS)}`);
        expect(document.activeElement!.getAttribute('data-member-id')).toBe(
            BOX_ORDER[COLS - PARTY_CELLS - 1],
        );
    });

    it('backs into the previous page at its LAST row', async () => {
        await windowOf(2 * COLS);
        await turnPageDown();
        const top = boxCells()[0];
        top.focus();
        press(top, 'ArrowUp');
        await settle();
        expect(counter()).toBe('Page 1 / 2');
        expect(document.activeElement).toBe(boxCells()[COLS]);
    });

    it('hands the arrow back to the dialog walk when there is no page to turn', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const cells = boxCells();
        const last = cells[cells.length - 1];
        last.focus();
        press(last, 'ArrowDown');
        expect(walk).toHaveBeenCalledWith(1);
        press(last, 'ArrowRight');
        expect(walk).toHaveBeenLastCalledWith(1);
    });

    it('pages on LT/RT from anywhere in the dialog, with no focus step', async () => {
        await windowOf(COLS);
        // Focus is on the TAB — every tabbed dialog opens there — and the
        // trigger still pages the box (PageOwnerService, ticket 4).
        pane().querySelector<HTMLElement>('[role="tab"]')!.focus();
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        await settle();
        expect(counter()).toBe(`Page 2 / ${pagesFor(COLS)}`);
        expect(document.activeElement!.getAttribute('role')).toBe('tab');
    });

    it('pages on the rail chevron without taking focus off it', async () => {
        await windowOf(COLS);
        const next = pane().querySelectorAll<HTMLElement>('app-pmd-cursor-rail button.chev')[1];
        next.focus();
        next.click();
        await settle();
        expect(counter()).toBe(`Page 2 / ${pagesFor(COLS)}`);
        expect(document.activeElement).toBe(next);
    });

    // ─── names and details ───

    it('names every cell in words — the face draws nothing a label does not say', () => {
        expect(cell('mon-0003').getAttribute('aria-label')).toBe(
            'Pikachu, level 12, shiny, registered, holding Oran Berry',
        );
        expect(cell('mon-0001').getAttribute('aria-label')).toBe(
            'Bulbasaur, level 10, leading the party, not registered',
        );
        expect(cell('mon-0002').getAttribute('aria-label')).toBe(
            'Squirtle, level 11, in party, not registered',
        );
        expect(cell('mon-0001').getAttribute('aria-haspopup')).toBe('menu');
        expect(cell('mon-0001').getAttribute('aria-expanded')).toBe('false');
        // The face is a picture of the label, so it is not read twice.
        expect(cell('mon-0003').querySelector('app-pokemon-icon')!.getAttribute('aria-hidden')).toBe(
            'true',
        );
    });

    /**
     * A Minecraft arrival PMD shows as its species says what it came as, in
     * words, in the cell's accessible name (what a screen reader reads as the
     * grid's focus lands on it) and in the detail pane — never by its
     * portrait alone.
     */
    it('names what a Minecraft arrival came as, on the cell and in the detail pane', () => {
        const unown = cell('mon-0006');
        expect(unown.getAttribute('aria-label')).toBe(
            'Unown, level 15, Shown as Unown, arrived as Unown-B, Caught in Cobblemon, not registered',
        );
        unown.focus();
        tick();
        expect(document.activeElement).toBe(unown);
        const line = pane().querySelector<HTMLElement>('.detail [data-testid="arrived-as"]')!;
        expect(line.textContent!.trim()).toBe('Shown as Unown, arrived as Unown-B');
        expect(line.closest('[aria-hidden="true"]')).toBeNull();

        // Nobody else carries the line.
        cell('mon-0003').focus();
        tick();
        expect(pane().querySelector('.detail [data-testid="arrived-as"]')).toBeNull();
        expect(cell('mon-0003').getAttribute('aria-label')).not.toContain('arrived as');
    });

    /**
     * One caught in Cobblemon is marked so (owner 2026-12-06): in words on the
     * cell's accessible name (above) and in the detail pane, the icon beside
     * them decoration. A PMD origin carries no mark.
     */
    it('marks a Pokémon caught in Cobblemon in the detail pane, and nobody else', () => {
        cell('mon-0006').focus();
        tick();
        const mark = pane().querySelector<HTMLElement>('.detail [data-testid="origin-mark"]')!;
        expect(mark.textContent!.trim()).toBe('Caught in Cobblemon');
        expect(mark.closest('[aria-hidden="true"]')).toBeNull();
        expect(mark.querySelector('lib-icon')!.getAttribute('aria-hidden')).toBe('true');

        cell('mon-0003').focus();
        tick();
        expect(pane().querySelector('.detail [data-testid="origin-mark"]')).toBeNull();
        expect(cell('mon-0003').getAttribute('aria-label')).not.toContain('Cobblemon');
    });

    it('describes ONLY the cursor’s Pokémon, the leader until anyone is pointed at', () => {
        expect(pane().querySelectorAll('.detail').length).toBe(1);
        expect(detailText()).toContain('Bulbasaur');
        expect(detailText()).toContain('Lv 10');

        cell('mon-0003').focus();
        tick();
        const text = detailText();
        expect(text).toContain('Pikachu');
        expect(text).toContain('Lv 12');
        expect(text).toContain('Electric');
        expect(text).toContain('Static');
        expect(text).toContain('Oran Berry');
        expect(text).toContain('Registered');
        // What art it has, in words (owner, 2026-10-20).
        expect(text).toContain('Full art');
        expect(text).not.toContain('Bulbasaur');
        // The cursor cell is marked, alongside the focus ring — and it is
        // the ONLY marked cell, party and storage together.
        expect(cell('mon-0003').classList).toContain('pmd-cursor-active');
        expect(pane().querySelectorAll('.icon.pmd-cursor-active').length).toBe(1);
    });

    it('follows a mouse hover, but not a tap (doc 29 §3.4)', () => {
        const target = cell('mon-0004');
        const enter = (pointerType: string) => {
            const event = new Event('pointerenter');
            Object.defineProperty(event, 'pointerType', { value: pointerType });
            target.dispatchEvent(event);
            tick();
        };
        enter('touch');
        expect(detailText()).not.toContain('Eevee');
        enter('mouse');
        expect(detailText()).toContain('Eevee');
    });

    /** The card's stat lines, by stat: the value and the whole line's words. */
    function cardStat(stat: string): { value: number; text: string } {
        const row = pane().querySelector<HTMLElement>(`.detail app-status-sheet [data-stat="${stat}"]`);
        expect(row, `no ${stat} line on the card`).not.toBeNull();
        return {
            value: Number(row!.querySelector('.stat-value')!.textContent!.trim()),
            text: row!.textContent!.replace(/\s+/g, ' ').trim(),
        };
    }

    it('shows the Status panel\'s numbers on the card, vitamins and IQ included, for a storage member', async () => {
        const eevee = roster().find(e => e.id === 'mon-0004')!;
        expect(eevee.partySlot, 'a storage member, not in the party').toBe(-1);
        cell('mon-0004').focus();
        await settle();

        const roster_ = createRosterStats({ ...eevee, xp: 0 });
        const plain = createEntityStats(eevee.species, eevee.level);
        // The IQ skill is really on: Brick Tough's max HP is in the number.
        expect(roster_.maxHp).toBeGreaterThan(plain.maxHp);

        const spAtk = cardStat('spAtk');
        expect(spAtk.value).toBe(roster_.spAtk);
        expect(spAtk.value).toBe(plain.spAtk + 2);
        // Said in words, inside the stat's own line (its accessible name).
        expect(spAtk.text).toBe(`Sp. Atk ${roster_.spAtk} Vitamins: 2 of ${boostLimit(eevee.species, 'spAtk')}`);
        expect(cardStat('atk').text).toContain(`Vitamins: 0 of ${boostLimit(eevee.species, 'atk')}`);
        expect(cardStat('speed').text).not.toContain('Vitamins');
        for (const stat of ['atk', 'def', 'spDef', 'speed'] as const) {
            expect(cardStat(stat).value, stat).toBe(roster_[stat]);
        }
        expect(detailText()).toContain(`${roster_.maxHp} / ${roster_.maxHp} HP`);

        // The Status panel the town menu opens says the same, line for line.
        openStatusPanel(TestBed.inject(DialogService), rosterStatusSubject(eevee));
        tick();
        const panes = document.querySelectorAll<HTMLElement>('cdk-dialog-container');
        const status = panes[panes.length - 1];
        const panelLine = status.querySelector<HTMLElement>('[data-stat="spAtk"]')!;
        expect(panelLine.textContent!.replace(/\s+/g, ' ').trim()).toBe(spAtk.text);
        const lines = (root: Element) =>
            [...root.querySelectorAll('[data-stat]')].map(el => el.textContent!.replace(/\s+/g, ' ').trim());
        expect(lines(status)).toEqual(lines(pane().querySelector('.detail app-status-sheet')!));
        expect(status.querySelector('[data-testid="status-hp"]')!.textContent!.trim()).toBe(
            pane().querySelector('.detail [data-testid="status-hp"]')!.textContent!.trim(),
        );
    });

    it("counts the bag's exclusive items on the card and lists them on the Info panel, in storage too", async () => {
        await bagHolds('eevee_card', 1);
        const eevee = roster().find(e => e.id === 'mon-0004')!;
        const helped = rosterStatusSubject(eevee, { rows: [{ itemId: 'eevee_card', qty: 1 }], bindings: [] });
        cell('mon-0004').focus();
        await settle();
        for (const stat of ['atk', 'def', 'spAtk', 'spDef'] as const) expect(cardStat(stat).value, stat).toBe(helped.stats[stat]);
        const plain = createRosterStats({ ...eevee, xp: 0 });
        expect(helped.stats).not.toMatchObject({ atk: plain.atk, def: plain.def, spAtk: plain.spAtk, spDef: plain.spDef });

        await chooseFromMenu(cell('mon-0004'), 'Info');
        const list = pane().querySelector('.panel [data-testid="status-bag-items"]')!;
        expect(list.textContent).toContain('Eevee Card');
    });

    it('gives the Info panel the whole Status sheet: held item and IQ rows with their numbers', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const sheet = pane().querySelector<HTMLElement>('.panel app-status-sheet')!;
        expect(sheet).not.toBeNull();
        const text = sheet.textContent!.replace(/\s+/g, ' ');
        expect(text).toContain(enText('story.status.section.modifiers'));
        expect(text).toContain('Brick Tough');
        expect(text).toContain(`Vitamins: 2 of ${boostLimit('Eevee', 'spAtk')}`);
        // Under the panel's own h3, so its sections are level 4.
        expect(sheet.querySelector('[role="heading"]')!.getAttribute('aria-level')).toBe('4');
    });

    // ─── A held item's name in the player's language, and its picture (#7288) ───

    /** Everything from here on in Spanish, as the pack ships it. */
    function inSpanish(): void {
        const spy = vi.spyOn(transStub, 'instant').mockImplementation(esInstant);
        onTestFinished(() => spy.mockRestore());
    }

    /** One held item in the bag, for the give picker. */
    async function bagHolds(itemId: string, qty: number): Promise<void> {
        save['getBag'] = () => Promise.resolve([{ itemId, qty }]);
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
    }

    it('names a held item in Spanish in the pane, the cell, Take, Info and the release', async () => {
        inSpanish();
        const pikachu = cell('mon-0003');
        await pressCell(pikachu);
        expect(menuLabels()).toContain('Quitar: Baya Aranja');
        expect(detailText()).toContain('Baya Aranja');
        expect(pikachu.getAttribute('aria-label')).toContain('Baya Aranja');
        menuItems()[menuLabels().indexOf('Información')].click();
        await settle();

        const line = pane().querySelector<HTMLElement>('[data-testid="panel-held"]')!;
        // Only the effect is English: the name is the page's own language.
        const english = [...line.querySelectorAll<HTMLElement>('[lang]')];
        expect(english.map(el => el.lang)).toEqual(['en']);
        expect(english[0].textContent).toBe(describeItem('oran_berry'));
        expect(line.textContent).toContain(`Baya Aranja — ${describeItem('oran_berry')}`);
        expect(line.querySelectorAll('app-item-icon')).toHaveLength(1);
        // Not a TM: no move under it.
        expect(line.querySelector('app-move-box')).toBeNull();
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        const asked = answerRelease(true);
        await chooseFromMenu(cell('mon-0003'), 'Liberar');
        expect(asked[0].members[0]).toMatchObject({ heldItemId: 'oran_berry', heldItemName: 'Baya Aranja' });
        expect(pane().querySelector('.notice')!.textContent).toContain('Baya Aranja');
    });

    it('lists the give picker in Spanish, each row with one picture', async () => {
        inSpanish();
        await bagHolds('power_band', 2);
        await chooseFromMenu(cell('mon-0012'), 'Dar un objeto');
        const name = esInstant('item_names.id.power_band');
        expect(name).not.toBe('Power Band');
        const rows = [...pane().querySelectorAll<HTMLElement>('.give-picker button')];
        expect(rows.map(row => row.textContent!.trim())).toEqual([`${name} ×2`]);
        expect(rows[0].querySelectorAll('app-item-icon')).toHaveLength(1);
        // The visible name is in the spoken one (2.5.3).
        expect(rows[0].getAttribute('aria-label')).toContain(name);
    });

    it('draws one picture per held item: on the cell and in the pane, and none for empty hands', async () => {
        expect(box().querySelectorAll('app-item-icon')).toHaveLength(1);
        expect(cell('mon-0003').querySelectorAll('app-item-icon')).toHaveLength(1);
        cell('mon-0003').focus();
        tick();
        const pictures = pane().querySelectorAll<HTMLElement>('.detail app-item-icon');
        expect(pictures).toHaveLength(1);
        expect(pictures[0].querySelector('img')!.getAttribute('alt')).toBe('');

        // A picture that will not load leaves the name alone.
        pictures[0].querySelector('img')!.dispatchEvent(new Event('error'));
        await settle();
        expect(pane().querySelector('.detail app-item-icon img')).toBeNull();
        expect(pane().querySelector<HTMLElement>('.detail app-item-icon')!.style.display).toBe('contents');
        expect(detailText()).toContain('Oran Berry');

        cell('mon-0004').focus();
        tick();
        expect(pane().querySelector('.detail app-item-icon')).toBeNull();
    });

    it('takes no height for the picture: out of flow on the cell, inside the line beside a name', () => {
        // jsdom has no layout, so this is the arithmetic: the cell's marker
        // is absolute, and a line's picture is 1.2em tall less 1em of
        // margin, under any line height the pane sets.
        const marker = cell('mon-0003').querySelector('.held')!;
        expect(getComputedStyle(marker).position).toBe('absolute');
        cell('mon-0003').focus();
        tick();
        const art = getComputedStyle(pane().querySelector('.detail .held-art')!);
        expect(art.height).toBe('1.2em');
        expect(art.marginBlock).toBe('-0.5em');
        // The same row for empty hands, so the pane never moves under the cursor.
        const heldRow = () => pane().querySelector<HTMLElement>('.detail .held-row')!;
        expect(getComputedStyle(heldRow()).flexShrink).toBe('0');
        cell('mon-0004').focus();
        tick();
        expect(getComputedStyle(heldRow()).flexShrink).toBe('0');
    });

    // ─── The Info panel's moves as rows, and its matchups as badges (doc 85 §3, BM-5) ───

    /** The Info panel's move rows, in list order. */
    function moveRows(): HTMLElement[] {
        return [...pane().querySelectorAll<HTMLElement>('.panel [data-move-list] > li')];
    }

    function moveRow(move: string): HTMLElement {
        const found = moveRows().find(row => row.dataset['move'] === move);
        expect(found, `no move row for ${move}`).toBeDefined();
        return found!;
    }

    /** What a screen reader hears for the row. */
    const moveWords = (move: string) => moveRow(move).querySelector(':scope > .sr-only')!.textContent!.trim();

    /** The "i" beside the row: its bubble opens on focus, hover or a tap. */
    const moveInfo = (move: string) => moveRow(move).querySelector<HTMLButtonElement>('.lib-info-tip__trigger')!;

    /** The button after it: the wiki, open on this move. */
    const moveWiki = (move: string) => moveRow(move).querySelector<HTMLButtonElement>('app-wiki-move-button button')!;

    /** The open bubble's text by field, or null while none is open. */
    function openTip(): Record<string, string> | null {
        const panel = document.querySelector('.lib-info-tip-overlay .lib-info-tip__panel');
        if (!panel) return null;
        return Object.fromEntries(
            [...panel.querySelectorAll<HTMLElement>('[data-field]')].map(field => [
                field.dataset['field']!,
                (field.querySelector('dd') ?? field).textContent!.trim(),
            ]),
        );
    }

    it('draws each move as a row with its own "i", the row\'s words said for a screen reader', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        expect(moveRows().map(row => row.dataset['move'])).toEqual(['Tackle', 'Quick Attack', 'Sand Attack', 'Bite']);
        for (const row of moveRows()) {
            const name = row.dataset['move']!;
            const drawn = row.querySelector('app-move-row')!;
            expect(drawn.getAttribute('data-move'), name).toBe(name);
            expect(drawn.getAttribute('aria-hidden'), name).toBe('true');
            // Two controls a row, each named for its move: the "i" and the wiki.
            expect(row.querySelectorAll('button'), name).toHaveLength(2);
            expect(tabbables(), name).toContain(moveInfo(name));
            expect(moveInfo(name).getAttribute('aria-label'), name).toBe(`About: ${name}`);
        }
        // PP is now/max from the save; Bite saved none, so it is full.
        const ppOf = (move: string) => moveRow(move).querySelector('app-move-row .pp')!.textContent!.trim();
        expect(ppOf('Tackle')).toBe(`3/${getPMDMove('Tackle').maxPp}`);
        expect(ppOf('Bite')).toBe(`${getPMDMove('Bite').maxPp}/${getPMDMove('Bite').maxPp}`);
        expect(moveWords('Tackle')).toMatch(
            new RegExp(`^Tackle, Normal, Physical, power \\d+, 3 of ${getPMDMove('Tackle').maxPp} PP, Rank 2 of 5, 32 of 50 points$`),
        );
        expect(moveWords('Sand Attack')).toBe(`Sand Attack, Ground, Status, 15 of ${getPMDMove('Sand Attack').maxPp} PP`);
    });

    // Doc 101 §8, ticket 13.
    it('opens the wiki on a move from its row, and stays on the Info panel', async () => {
        const openMove = vi.spyOn(TestBed.inject(HANDBOOK), 'openMove');
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const button = moveWiki('Quick Attack');
        expect(button.textContent!.trim()).toBe('Wiki');
        // The name opens with the word drawn on it (WCAG 2.5.3).
        expect(button.getAttribute('aria-label')).toBe('Wiki: read more about Quick Attack');
        button.click();
        expect(openMove).toHaveBeenCalledExactlyOnceWith('Quick Attack');
        expect(dialog.panel()).toBe('details');
    });

    it.each(FORME_MOVES)('$move of $forme is $type in the row, in words and in its "i"', async c => {
        Object.assign(team.find(e => e.id === 'mon-0004')!, { species: c.species, heldItem: c.itemId, moves: [c.move, 'Growl'] });
        await chooseFromMenu(cell('mon-0004'), 'Info');
        expect(moveRow(c.move).querySelector('app-type-icon')!.getAttribute('data-type')).toBe(c.type);
        expect(moveWords(c.move).split(', ')[1]).toBe(c.type);
        moveInfo(c.move).focus();
        tick();
        expect(openTip()!['type']).toBe(c.type);
    });

    it('says No PP on a move with none left, in words and in the row', async () => {
        team.find(e => e.id === 'mon-0004')!.pp = [0, 30, 15];
        await chooseFromMenu(cell('mon-0004'), 'Info');
        expect(moveRow('Tackle').querySelector('app-move-row .state')!.textContent!.trim()).toBe(enText('dungeon.hud.moves.no_pp'));
        expect(moveWords('Tackle')).toContain(`0 of ${getPMDMove('Tackle').maxPp} PP, No PP`);
        expect(moveRow('Quick Attack').querySelector('app-move-row .state')).toBeNull();
    });

    it('stops a move\'s PP at its own max, when a dungeon\'s rank or IQ bonus saved more', async () => {
        const max = getPMDMove('Bite').maxPp;
        team.find(e => e.id === 'mon-0004')!.pp = [3, 30, 15, max + 2];
        await chooseFromMenu(cell('mon-0004'), 'Info');
        expect(moveRow('Bite').querySelector('app-move-row .pp')!.textContent!.trim()).toBe(`${max}/${max}`);
    });

    it('says a move\'s PP and rank once, on its row, and never in its "i" (owner 2026-12-23)', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        for (const row of moveRows()) {
            const move = row.dataset['move']!;
            expect(row.querySelectorAll('app-move-row .pp'), move).toHaveLength(1);
            const tip = row.querySelector('.lib-info-tip__panel')!.textContent!;
            expect(tip, move).not.toMatch(/\bPP\b/);
            expect(tip, move).not.toMatch(/\bRank \d|\bR\d\b/);
            // Nothing drawn under or beside the row but the "i" and the wiki's button.
            expect([...row.children].map(el => el.tagName), move).toEqual([
                'SPAN', 'APP-MOVE-ROW', 'APP-MOVE-INFO-TIP', 'APP-WIKI-MOVE-BUTTON',
            ]);
        }
        expect(moveRow('Tackle').querySelector('app-move-rank-meter .chip')!.textContent!.trim()).toBe('R2');
        expect(moveRow('Bite').querySelector('.max-word')!.textContent!.trim()).toBe('Max');
        // A move the team never used: rank 1, an empty bar. A status move: no meter.
        expect(moveWords('Quick Attack')).toContain('Rank 1 of 5, 0 of 15 points');
        expect(moveRow('Sand Attack').querySelector('app-move-rank-meter:not(.blank)')).toBeNull();
    });

    it('opens a move\'s "i" on focus, pad steps move it to the next move, and Escape or B closes only the bubble', async () => {
        // jsdom lays nothing out, and the dialog's walk skips what has no offsetParent.
        onTestFinished(makeElementsVisible());
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const pad = TestBed.inject(LibGamepadService);
        const pressPad = async (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
            await settle();
        };

        moveInfo('Tackle').focus();
        await settle();
        // What the row does not say: the pictures in words, and what rank 2 adds.
        expect(openTip()).toMatchObject({ type: 'Normal', category: 'Physical', power: '41 (+1)', 'next-rank': '32 / 50' });
        expect(openTip()!['description']).toBeTruthy();

        // The row's wiki button, then the next row's "i".
        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(moveWiki('Tackle'));
        expect(openTip()).toBeNull();
        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(moveInfo('Quick Attack'));
        // Rank 1 adds nothing, so the power is the row's alone.
        expect(openTip()).toMatchObject({ 'next-rank': '0 / 15' });
        expect(openTip()).not.toHaveProperty('power');

        await pressPad(LibGamepadButton.B);
        expect(openTip()).toBeNull();
        expect(dialog.panel()).toBe('details');
        expect(document.activeElement).toBe(moveInfo('Quick Attack'));

        await pressPad(LibGamepadButton.DPAD_DOWN);
        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(openTip()).toMatchObject({ category: 'Status', 'no-rank': "Doesn't rank" });
        press(document.activeElement!, 'Escape');
        await settle();
        expect(openTip()).toBeNull();
        expect(dialog.panel()).toBe('details');
    });

    it('B and Escape go back from a Pokémon\'s page to its cell, not out of the register', async () => {
        const pad = TestBed.inject(LibGamepadService);
        for (const back of [
            () => {
                pad.setVirtualButton(LibGamepadButton.B, true);
                pad.setVirtualButton(LibGamepadButton.B, false);
            },
            () => {
                const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
                // CDK reads the code.
                Object.defineProperty(event, 'keyCode', { value: 27 });
                document.activeElement!.dispatchEvent(event);
            },
        ]) {
            await chooseFromMenu(cell('mon-0004'), 'Info');
            pane().querySelector<HTMLElement>('.action.back')!.focus();
            back();
            await settle();
            expect(pane()).not.toBeNull();
            expect(dialog.panel()).toBe('list');
            await vi.waitFor(() => expect(document.activeElement).toBe(cell('mon-0004')));
        }
    });

    it('opens a move\'s "i" on a tap, for touch, and a second tap closes it', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        moveInfo('Bite').click();
        await settle();
        expect(openTip()).toMatchObject({ type: 'Dark' });
        // Rank 5: no next rank to count toward.
        expect(openTip()).not.toHaveProperty('next-rank');
        moveInfo('Bite').click();
        await settle();
        expect(openTip()).toBeNull();
    });

    it('reads the EXP of a recruit saved with 0 from the start of its level', async () => {
        // Lv 13 with xp 0, as every new recruit is saved: 13³ of 14³, never
        // "0 · 2744 to Lv 14".
        await chooseFromMenu(cell('mon-0004'), 'Info');
        expect(pane().querySelector('.panel')!.textContent).toContain('2197 · 547 to Lv 14');
    });

    it('draws a type badge beside each type and matchup, aria-hidden, the line\'s words unchanged', async () => {
        // Bulbasaur, Grass and Poison: a badge on each side of every line.
        await chooseFromMenu(cell('mon-0001'), 'Info');
        const line = (kind: string) => pane().querySelector<HTMLElement>(`.panel [data-matchups="${kind}"]`)!;
        // The words are what the line always said, label first, the PMD
        // chart's factors in words (1.4 and 0.7 a type, multiplied).
        expect(line('types').textContent).toBe('TypeGrass · Poison');
        expect(line('weak').textContent).toBe('Weak toFire ×1.4, Flying ×1.4, Ice ×1.4, Psychic ×1.4');
        expect(line('resist').textContent).toBe('ResistsBug ×0.98, Electric ×0.7, Fairy ×0.7, Fighting ×0.7, Grass ×0.49, Ground ×0.98, Poison ×0.98, Water ×0.7');
        for (const kind of ['types', 'weak', 'resist']) {
            const entries = [...line(kind).querySelectorAll<HTMLElement>('.matchup')];
            expect(entries.length, kind).toBeGreaterThan(0);
            for (const entry of entries) {
                const badge = entry.querySelector('app-type-icon')!;
                expect(badge.getAttribute('aria-hidden'), kind).toBe('true');
                // The badge draws the type its words name.
                expect(entry.textContent!.startsWith(badge.getAttribute('data-type')!), kind).toBe(true);
            }
        }
    });

    it('gives a one-type line one badge, beside its one word', async () => {
        // Eevee, Normal: weak to Fighting alone.
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const weak = pane().querySelector<HTMLElement>('.panel [data-matchups="weak"]')!;
        expect(weak.textContent).toBe('Weak toFighting ×1.4');
        expect([...weak.querySelectorAll('app-type-icon')].map(b => b.getAttribute('data-type'))).toEqual(['Fighting']);
        expect(weak.querySelector('.sep')).toBeNull();
    });

    // ─── IQ skills on and off (owner 2026-12-10) ───

    function iqToggles(): HTMLButtonElement[] {
        return [...pane().querySelectorAll<HTMLButtonElement>('.panel .iq-toggle')];
    }

    function iqToggle(skill: string): HTMLButtonElement {
        const found = iqToggles().find(b => b.firstChild!.textContent!.trim() === skill);
        expect(found, `no toggle for ${skill}`).toBeDefined();
        return found!;
    }

    it('lists every learned IQ skill as a toggle, all on, each described by its effect', async () => {
        // Eevee at 100 IQ, group C by its dex number here.
        await chooseFromMenu(cell('mon-0004'), 'IQ skills');
        expect(dialog.panel()).toBe('iq');
        expect(pane().querySelector('.box-grid')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain("Eevee's IQ skills");
        const learned = unlockedIqSkills(100, 'C');
        expect(pane().querySelector('.panel .empty-hint')).toBeNull();
        expect(iqToggles().map(b => b.firstChild!.textContent!.trim())).toEqual(learned.map(s => s.name));
        for (const button of iqToggles()) {
            expect(button.getAttribute('aria-pressed')).toBe('true');
            expect(button.querySelector('.iq-state')!.textContent!.trim()).toBe('On');
            const effect = document.getElementById(button.getAttribute('aria-describedby')!)!;
            expect(effect.textContent!.trim().length).toBeGreaterThan(0);
        }
        expect(iqToggle('Brick Tough').getAttribute('aria-describedby')).toBe(
            pane().querySelectorAll('.panel .iq-effect')[learned.findIndex(s => s.name === 'Brick Tough')].id,
        );
    });

    it('switches a skill off and back on, saved on the Pokémon and said in words, focus kept', async () => {
        await chooseFromMenu(cell('mon-0004'), 'IQ skills');
        const button = iqToggle('Item Catcher');
        button.focus();
        button.click();
        await settle();
        expect(save['setIqSkillOn']).toHaveBeenLastCalledWith('mon-0004', 'Item Catcher', false);
        expect(team.find(e => e.id === 'mon-0004')!.iqSkillsOff).toEqual(['Item Catcher']);
        // The same button, re-read in place: off, in words too.
        expect(iqToggle('Item Catcher')).toBe(button);
        expect(document.activeElement).toBe(button);
        expect(button.getAttribute('aria-pressed')).toBe('false');
        expect(button.querySelector('.iq-state')!.textContent!.trim()).toBe('Off');
        // The name never changes under a screen reader; the state is aria-pressed.
        expect(button.querySelector('.iq-state')!.getAttribute('aria-hidden')).toBe('true');
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            "Eevee's Item Catcher is off. It does nothing in dungeons until you switch it back on.",
        );
        expect(iqToggles().filter(b => b.getAttribute('aria-pressed') === 'false')).toEqual([button]);

        button.click();
        await settle();
        expect(save['setIqSkillOn']).toHaveBeenLastCalledWith('mon-0004', 'Item Catcher', true);
        expect('iqSkillsOff' in team.find(e => e.id === 'mon-0004')!).toBe(false);
        expect(button.getAttribute('aria-pressed')).toBe('true');
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            "Eevee's Item Catcher is on again.",
        );
    });

    it('marks a switched-off skill on the Info panel, and drops its number from the modifiers', async () => {
        team.find(e => e.id === 'mon-0004')!.iqSkillsOff = ['Brick Tough'];
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const sheet = pane().querySelector<HTMLElement>('.panel app-status-sheet')!;
        const brick = [...sheet.querySelectorAll('li.skill')].find(
            li => li.querySelector('.row-name')!.textContent!.trim() === 'Brick Tough',
        )!;
        expect(brick.querySelector('.skill-off')!.textContent!.trim()).toBe('(off)');
        const modifiers = [...sheet.querySelectorAll('.row-name')].filter(el => !el.closest('li.skill'));
        expect(modifiers.map(el => el.textContent!.trim())).not.toContain('Brick Tough');
    });

    it('says how to learn more IQ skills on a Pokémon at IQ 0, and Back returns to its cell', async () => {
        await chooseFromMenu(cell('mon-0012'), 'IQ skills');
        expect(iqToggles().map(b => b.firstChild!.textContent!.trim())).toEqual(['Item Gatherer']);
        expect(pane().querySelector('.panel .empty-hint')!.textContent!.trim()).toBe(
            enText('story.register.iq.none'),
        );
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();
        expect(dialog.panel()).toBe('list');
        await new Promise(resolve => setTimeout(resolve));
        tick();
        expect(document.activeElement).toBe(cell('mon-0012'));
    });

    // ─── Reorder on the Info panel (owner, 2026-12-04) ───

    function reorderNames(): string[] {
        return [...pane().querySelectorAll('.detail-reorder .move-name')].map(el => el.textContent!.trim());
    }

    function reorderArrows(row: number): HTMLButtonElement[] {
        return [...pane().querySelectorAll('.detail-reorder .reorder-row')[row]!.querySelectorAll<HTMLButtonElement>('.reorder-arrow')];
    }

    it('reorders a Pokémon\'s moves from its Info panel, chain and PP travelling together', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const toggle = pane().querySelector<HTMLButtonElement>('.reorder-toggle')!;
        expect(toggle.textContent!.trim()).toBe(enText('story.moves.reorder.toggle'));
        expect(toggle.getAttribute('aria-pressed')).toBe('false');
        toggle.click();
        await settle();
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        expect(reorderNames()).toEqual(['Tackle', 'Quick Attack', 'Sand Attack', 'Bite']);

        // Bite steps up past Sand Attack, then jumps the linked pair.
        reorderArrows(3)[0].click();
        await settle();
        reorderArrows(2)[0].click();
        await settle();
        expect(reorderNames()).toEqual(['Bite', 'Tackle', 'Quick Attack', 'Sand Attack']);
        const last = save['updateRosterEntry'] as ReturnType<typeof vi.fn>;
        expect(last).toHaveBeenLastCalledWith('mon-0004', {
            moves: ['Bite', 'Tackle', 'Quick Attack', 'Sand Attack'],
            moveLinks: [false, true, false],
            // Bite had no saved PP (rested): its full PP comes with it.
            pp: [getPMDMove('Bite').maxPp, 3, 30, 15],
        });
        expect(pane().querySelector('.detail-reorder [aria-live]')!.textContent!.trim()).toBe(
            transStub.instant('story.moves.reorder.moved', { move: 'Bite', slot: 1 }),
        );
    });

    it('leaves reorder mode on Escape without closing the dialog, and shows the saved order', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        pane().querySelector<HTMLButtonElement>('.reorder-toggle')!.click();
        await settle();
        const row = pane().querySelector<HTMLElement>('.detail-reorder .reorder-pick')!;
        // Enter on the row is its click: pick it up, then Down moves the chain.
        row.click();
        await settle();
        press(pane().querySelector('.detail-reorder .reorder-pick[aria-pressed="true"]')!, 'ArrowDown');
        await settle();
        expect(reorderNames()).toEqual(['Sand Attack', 'Tackle', 'Quick Attack', 'Bite']);
        press(pane().querySelector('.detail-reorder .reorder-pick')!, 'Escape');
        await settle();
        expect(pane()).not.toBeNull();
        expect(pane().querySelector('.detail-reorder')).toBeNull();
        expect(dialog.panel()).toBe('details');
        const listed = [...pane().querySelectorAll<HTMLElement>('.detail-moves > li')].map(el => el.dataset['move']);
        expect(listed).toEqual(['Sand Attack', 'Tackle', 'Quick Attack', 'Bite']);
    });

    // ─── Nicknames (owner, 2026-12-06) ───

    it('names a Pokémon from its Info panel, and the box calls it that everywhere after', async () => {
        const cubone = () => cell('mon-0009');
        expect(cubone().getAttribute('aria-label')).toBe('Cubone, level 18, not registered');
        await chooseFromMenu(cubone(), 'Info');
        const open = pane().querySelector<HTMLButtonElement>('button.nickname')!;
        expect(open.textContent!.trim()).toBe('Nickname');
        open.click();
        await settle();

        const field = document.querySelector<HTMLInputElement>('app-nickname-dialog input.field')!;
        expect(document.querySelector('app-nickname-dialog h2.title')!.textContent!.trim()).toBe('Nickname Cubone');
        field.value = 'Bones';
        field.dispatchEvent(new Event('input'));
        tick();
        document.querySelector<HTMLButtonElement>('app-nickname-dialog button.save')!.click();
        await settle();
        await settle();

        expect(save['setNickname']).toHaveBeenCalledWith('mon-0009', 'Bones');
        expect(document.querySelector('app-nickname-dialog')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain('Bones');
        expect(pane().querySelector('[data-testid="panel-nickname-species"]')!.textContent!.trim()).toBe(
            'Species: Cubone',
        );
        expect(pane().querySelector('.notice')!.textContent).toContain('Cubone is now called Bones.');

        pane().querySelector<HTMLButtonElement>('button.back')!.click();
        await settle();
        // The cell says the name AND the species, in words.
        expect(cubone().getAttribute('aria-label')).toBe('Bones, level 18, Species: Cubone, not registered');
        cubone().focus();
        tick();
        expect(detailText()).toContain('Bones');
        expect(pane().querySelector('.detail [data-testid="nickname-species"]')!.textContent!.trim()).toBe(
            'Species: Cubone',
        );
        expect(dialog.hoverDetail()!.title).toBe('Bones');
    });

    it('offers no Reorder for a Pokémon with one move', async () => {
        await chooseFromMenu(cell('mon-0005'), 'Info');
        expect(pane().querySelector('.reorder-toggle')).toBeNull();
    });

    it('puts the detail pane beside the box, and under it on a portrait phone', () => {
        const area = pane().querySelector<HTMLElement>('.box-area')!;
        expect(area.classList.contains('portrait')).toBe(false);
        media.set(PORTRAIT_DETAIL_QUERY, true);
        tick();
        expect(pane().querySelector('.box-area')!.classList.contains('portrait')).toBe(true);
        // Under, in DOM order too: the pane follows the box.
        const detail = pane().querySelector('.detail')!;
        expect(box().compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('lifts the portrait detail pane by the rows a short page leaves empty (hub UI audit 2026-11-06)', async () => {
        const unused = () =>
            pane().querySelector<HTMLElement>('.detail')!.style.getPropertyValue('--pmd-box-unused-rows');
        // Beside the box, the pane is never moved.
        expect(unused()).toBe('0');
        media.set(PORTRAIT_DETAIL_QUERY, true);
        tick();
        // The Registered tab holds one Pokémon, so its page is the party's
        // row and one more cell: most of the measured window is empty, and
        // the pane comes up by exactly those rows.
        const tabs = [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        tabs[0].focus();
        tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await settle();
        const rendered = boxRows().length;
        expect(rendered).toBeLessThan(BALANCE.iconGridRows);
        expect(unused()).toBe(String(BALANCE.iconGridRows - rendered));
        // Back beside the box (the phone rotated): no lift.
        media.set(PORTRAIT_DETAIL_QUERY, false);
        tick();
        expect(unused()).toBe('0');
    });

    it('hangs the hover card on the box, off the same cursor as the pane', () => {
        // The card itself (timers, the top layer) is fenced in the directive's
        // own spec and storage's; what this dialog owes it is the detail.
        expect(box().hasAttribute('data-pmd-page-owner')).toBe(true);
        cell('mon-0003').focus();
        tick();
        expect(dialog.hoverDetail()!.title).toBe('Pikachu');
        expect(dialog.hoverDetail()!.subtitle).toContain('Lv 12');
        expect(dialog.hoverDetail()!.subtitle).toContain('Registered');
    });

    it('drops the hover card when its Pokémon is paged off the screen', async () => {
        // Two rows: the party's cells and room for Psyduck, second in storage.
        await windowOf(2 * COLS);
        // A resting MOUSE on the cell, and a chevron press: focus is on the
        // chevron, so nothing follows the turn into the new page.
        const hover = new Event('pointerenter');
        Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
        cell(BOX_ORDER[1]).dispatchEvent(hover);
        tick();
        expect(dialog.hoverDetail()!.title).toBe('Psyduck');
        const next = pane().querySelectorAll<HTMLElement>('app-pmd-cursor-rail button.chev')[1];
        next.focus();
        next.click();
        await settle();
        // Not the leader in Psyduck's place: a card describing somebody else
        // where a cell used to be. Null is what dismisses it.
        expect(dialog.hoverDetail()).toBeNull();
        // The pane, which is not anchored to anything, still has a subject.
        expect(detailText()).toContain('Bulbasaur');
    });

    // ─── a cell's actions are a menu ───

    it('opens a menu of the nine actions, anchored to the cell that was pressed', async () => {
        expect(menu()).toBeNull();
        await pressCell(storageCells()[0]);

        expect(menu()).not.toBeNull();
        expect(menu()!.getAttribute('role')).toBe('menu');
        expect(menuLabels()).toEqual([
            'Info',
            'Wardrobe',
            'Make leader',
            'Join the party',
            'Give a held item',
            'IQ skills',
            'Favorite',
            'Town look',
            'Set free',
        ]);
        const heading = document.getElementById(menu()!.getAttribute('aria-labelledby')!)!;
        expect(heading.textContent).toContain('Poliwag');
        expect(storageCells()[0].getAttribute('aria-expanded')).toBe('true');
        expect(menu()!.closest('.cdk-overlay-container')).not.toBeNull();
        expect(pane().contains(menu())).toBe(false);
    });

    it('states the party size the slot rule allows, on the Team tab and on Join (players\' report 2026-12)', async () => {
        const followers = MAX_PARTY_SLOT;
        expect(pane().querySelector('.hint')!.textContent).toContain(
            `The leader and up to ${followers} more Pokémon enter dungeons together.`,
        );
        await pressCell(storageCells()[0]);
        expect(menuItems()[3].querySelector('.item-hint')!.textContent).toContain(
            `Leader + up to ${followers} more Pokémon`,
        );
    });

    it('focuses the first item on open and walks the rest with the arrows', async () => {
        await pressCell(storageCells()[0]);
        expect(document.activeElement).toBe(menuItems()[0]);
        press(document.activeElement!, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(menuItems()[1]);
        press(document.activeElement!, 'ArrowUp');
        tick();
        press(document.activeElement!, 'ArrowUp');
        tick();
        // Wraps, so a pad with no Tab can always reach the last item.
        expect(document.activeElement).toBe(menuItems()[menuItems().length - 1]);
    });

    it('Escape closes the menu and puts focus back on the CELL, not on the dialog', async () => {
        const target = storageCells()[3];
        await pressCell(target);
        press(document.activeElement!, 'Escape');
        await settle();

        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(target);
        expect(target.getAttribute('aria-expanded')).toBe('false');
        expect(pane().querySelector('.box-grid')).not.toBeNull();
    });

    /**
     * Traveling Pokémon (doc 46) moved here from Kangaskhan's counter
     * (owner, 2026-12-06): a page of its own, not a filter over the box.
     */
    it('puts the traveling Pokémon on their own tab, in place of the box', async () => {
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        // Opening the register asks nothing about Minecraft.
        expect(minecraftList).not.toHaveBeenCalled();
        tabs()[5].click();
        await settle();
        const panel = pane().querySelector('[role="tabpanel"]')!;
        expect(panel.querySelector('app-travelling-pokemon-pane')).not.toBeNull();
        expect(pane().querySelector('.box-grid')).toBeNull();
        // The box's controls are about the box.
        expect(pane().querySelector('.filter-toggle')).toBeNull();
        expect(pane().querySelector('.select-toggle')).toBeNull();
        expect(tabs()[5].getAttribute('aria-selected')).toBe('true');
        expect(minecraftList).toHaveBeenCalledTimes(1);

        tabs()[0].click();
        await settle();
        expect(pane().querySelector('app-travelling-pokemon-pane')).toBeNull();
        expect(pane().querySelector('.box-grid')).not.toBeNull();
        // Back again: the first answer stands.
        tabs()[5].click();
        await settle();
        expect(minecraftList).toHaveBeenCalledTimes(1);
    });

    it('picks a Town look from a Pokémon\'s menu, says it is cosmetic, and ends it again (owner 2026-12-06)', async () => {
        await windowOf(COLS * 3);
        const target = 'mon-0009';
        const note = () => pane().querySelector('[data-testid="town-look-note"]');
        expect(note()).toBeNull();

        await chooseFromMenu(cell(target), 'Town look');
        expect(save['setTownLook']).toHaveBeenCalledWith(target);
        // The party's ghost of us changes body at once.
        expect(session.reannounceIdentity).toHaveBeenCalled();
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'In town you now look like Cubone. Only the look changes: your leader still goes into dungeons.',
        );
        // Said in the header on every page, and in words on the cell.
        expect(note()!.textContent).toContain('Town look: Cubone (town only; dungeons use your leader)');
        expect(cell(target).getAttribute('aria-label')).toContain(enText('story.register.cell.town_look'));
        expect(cell('mon-0001').getAttribute('aria-label')).not.toContain(enText('story.register.cell.town_look'));
        // The pane on that Pokémon says what the look is.
        cell(target).focus();
        await settle();
        expect(detailText()).toContain(enText('story.register.detail.town_look'));
        // Nothing about the dungeon team moved.
        expect(save.setLeader).not.toHaveBeenCalled();

        await pressCell(cell(target));
        expect(menuLabels()).toContain('End town look');
        await chooseFromMenu(cell(target), 'End town look');
        expect(save['setTownLook']).toHaveBeenLastCalledWith(null);
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'In town you look like your leader again.',
        );
        expect(note()).toBeNull();
    });

    it('says on Make leader when the town still draws a Town look on another Pokémon, and where to end it (#7367)', async () => {
        await windowOf(COLS * 3);
        const notice = () => pane().querySelector('.notice[role="status"]')!.textContent!.trim();

        // No Town look: the plain line, nothing about the town.
        await chooseFromMenu(cell('mon-0012'), 'Make leader');
        expect(notice()).toBe('Poliwag is now the leader.');

        // A Town look on Cubone: the new leader is not what the town draws.
        await chooseFromMenu(cell('mon-0009'), 'Town look');
        await chooseFromMenu(cell('mon-0011'), 'Make leader');
        expect(save.setLeader).toHaveBeenLastCalledWith('mon-0011');
        expect(notice()).toBe(
            'Psyduck is now the leader. In town you still look like Cubone, your Town look. ' +
                'To change that, open Cubone\'s menu here and choose “End town look”.',
        );
        // The menu entry it names is the one Cubone's menu offers.
        await pressCell(cell('mon-0009'));
        expect(menuLabels()).toContain('End town look');
        await chooseFromMenu(cell('mon-0009'), 'End town look');

        // The Town look IS the new leader: the town draws the leader, so the
        // plain line again.
        await chooseFromMenu(cell('mon-0010'), 'Town look');
        await chooseFromMenu(cell('mon-0010'), 'Make leader');
        expect(notice()).toBe('Magnemite is now the leader.');
        // Only the words changed: the look was never touched by Make leader.
        expect(save['setTownLook']).toHaveBeenCalledTimes(3);
    });

    it('stars a Pokémon from its menu: a star on its face, first in storage, and on the Favorites tab', async () => {
        // Three rows: all ten resting Pokémon on one page.
        await windowOf(COLS * 3);
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        const storageIds = () => storageCells().map(el => el.dataset['memberId']);
        // Storage is newest first; Cubone (mon-0009) is not at its head.
        const target = 'mon-0009';
        expect(storageIds()[0]).not.toBe(target);
        expect(cell(target).querySelector('.favorite')).toBeNull();

        await chooseFromMenu(cell(target), 'Favorite');
        expect(save['setFavorite']).toHaveBeenCalledWith(target, true);
        expect(storageIds()[0]).toBe(target);
        expect(cell(target).querySelector('.favorite')?.textContent).toContain('★');
        // The face is aria-hidden; the cell says it in words.
        expect(cell(target).getAttribute('aria-label')).toContain(enText('story.register.cell.favorite'));
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain('Cubone is a favorite now.');

        // The Favorites tab: the party, then the starred alone.
        tabs()[3].click();
        await settle();
        expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
        expect(storageIds()).toEqual([target]);
        expect(partyCells()).toHaveLength(PARTY_CELLS);
        expect(pane().querySelector('.hint')!.textContent).toContain(enText('story.register.hint.favorites'));
        // Not a seal tab: no word about signing in to the register.
        expect(pane().querySelector('.guest-note')).toBeNull();

        await chooseFromMenu(cell(target), 'Remove favorite');
        expect(save['setFavorite']).toHaveBeenCalledWith(target, false);
        expect(storageCells()).toHaveLength(0);
        expect(pane().querySelector('.box-empty')!.textContent).toContain(
            enText('story.register.empty_favorites'),
        );

        // Back to All: a seal tab is every star, and the order is the sort's.
        tabs()[0].click();
        await settle();
        expect(storageIds()[0]).not.toBe(target);
        expect(pane().querySelector('.box-empty')).toBeNull();
    });

    // ─── the Duplicates filter (#7371) ───

    /** Give storage and the party copies: `species` for each id, in its usual coat unless `shiny`. */
    function become(species: string, ids: readonly string[], shiny = false): void {
        for (const id of ids) Object.assign(team.find(e => e.id === id)!, { species, shiny });
    }

    /** Tick (or untick) a filter checkbox the way a click or Space does. */
    async function toggleCheckbox(label: string): Promise<HTMLInputElement> {
        const input = [...pane().querySelectorAll<HTMLElement>('.filter.check')]
            .find(el => el.textContent!.trim() === label)!
            .querySelector('input')!;
        input.click();
        await settle();
        return input;
    }

    const storageIds = () => storageCells().map(el => el.dataset['memberId']);
    const badge = (id: string) => cell(id).querySelector('.copies')?.textContent?.trim() ?? null;
    /** The pane's row, its key and value run together (a margin parts them on screen). */
    const copiesRow = () => pane().querySelector('[data-testid="copies"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const filterToggle = () => pane().querySelector('.filter-toggle')!.textContent!.trim();
    const emptyNote = () => pane().querySelector('.box-empty')?.textContent?.trim() ?? null;

    it('narrows the box to duplicates, with the count on the face, in the name and in the pane', async () => {
        // Three Zubat in storage; the leader's Bulbasaur has one copy there.
        become('Zubat', ['mon-0008', 'mon-0009']);
        become('Bulbasaur', ['mon-0010']);
        await windowOf(COLS * 4);
        expect(pane().querySelector('.copies')).toBeNull();
        expect(copiesRow()).toBeNull();
        expect(cell('mon-0007').getAttribute('aria-label')).not.toContain('copies');

        await toggleCheckbox('Duplicates');
        expect(storageIds()).toEqual(['mon-0009', 'mon-0008', 'mon-0007', 'mon-0010']);
        expect(['mon-0009', 'mon-0008', 'mon-0007', 'mon-0010'].map(badge)).toEqual(['×3', '×3', '×3', '×2']);
        expect(cell('mon-0007').getAttribute('aria-label')).toContain('Zubat, level 16, 3 copies');
        expect(filterToggle()).toBe('Filters (1)');
        expect(pane().querySelector('.live')!.textContent).toContain('4 Pokémon match.');
        cell('mon-0007').focus();
        await settle();
        expect(copiesRow()).toBe('Copies3');

        // The party heads the page: the leader counts its copy in the box,
        // the partner has none and wears no badge.
        expect(badge('mon-0001')).toBe('×2');
        expect(cell('mon-0001').getAttribute('aria-label')).toContain('2 copies');
        expect(badge('mon-0002')).toBeNull();
        expect(cell('mon-0002').getAttribute('aria-label')).not.toContain('copies');
        cell('mon-0002').focus();
        await settle();
        expect(copiesRow()).toBe('Copies1');

        await toggleCheckbox('Duplicates');
        expect(storageCells()).toHaveLength(BOX_ORDER.length);
        expect(pane().querySelector('.copies')).toBeNull();
        expect(copiesRow()).toBeNull();
        expect(filterToggle()).toBe('Filters');
    });

    it('lists duplicate shinies with Duplicates and Shiny both on, and Clear turns both off', async () => {
        become('Zubat', ['mon-0008']);
        become('Zubat', ['mon-0009', 'mon-0010'], true);
        await windowOf(COLS * 4);
        const duplicates = await toggleCheckbox('Duplicates');
        const shiny = await toggleCheckbox('Shiny only');
        // Not Pikachu (mon-0003), the only shiny one of its species.
        expect(storageIds()).toEqual(['mon-0010', 'mon-0009']);
        expect(badge('mon-0010')).toBe('×2');
        expect(cell('mon-0010').getAttribute('aria-label')).toContain('shiny, 2 copies');
        expect(filterToggle()).toBe('Filters (2)');

        [...pane().querySelectorAll<HTMLButtonElement>('.filters button')]
            .find(b => b.textContent!.trim() === 'Clear filters')!
            .click();
        await settle();
        expect([duplicates.checked, shiny.checked]).toEqual([false, false]);
        expect(filterToggle()).toBe('Filters');
        expect(storageCells()).toHaveLength(BOX_ORDER.length);
        expect(pane().querySelector('.copies')).toBeNull();
    });

    it('says there are no duplicates only when that is why nobody matched', async () => {
        await windowOf(COLS * 4);
        await toggleCheckbox('Duplicates');
        expect(storageCells()).toHaveLength(0);
        expect(emptyNote()).toBe(enText('story.register.empty_duplicates'));
        // Still the reason on the Favorites tab.
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        tabs()[3].click();
        await settle();
        expect(emptyNote()).toBe(enText('story.register.empty_duplicates'));
        tabs()[0].click();
        await settle();

        // There are duplicates now, but no shiny ones, and none is starred.
        await toggleCheckbox('Duplicates');
        become('Zubat', ['mon-0008']);
        await toggleCheckbox('Duplicates');
        expect(storageCells()).toHaveLength(2);
        await toggleCheckbox('Shiny only');
        expect(emptyNote()).toBe(enText('story.register.empty'));
        await toggleCheckbox('Shiny only');
        tabs()[3].click();
        await settle();
        expect(emptyNote()).toBe(enText('story.register.empty'));
    });

    it('gives the empty line a row of its own in portrait, and keeps it through a reload', async () => {
        const component = dialog as unknown as { store: RosterQueryStore };
        await windowOf(COLS * 4);
        media.set(PORTRAIT_DETAIL_QUERY, true);
        await toggleCheckbox('Duplicates');
        const note = () => pane().querySelector<HTMLElement>('.box-empty');
        expect(pane().querySelectorAll('.box-empty')).toHaveLength(1);
        expect(note()!.nextElementSibling).toBe(pane().querySelector('.detail'));
        const lift = (el: HTMLElement) => el.style.getPropertyValue('--pmd-box-unused-rows');
        expect(Number(lift(note()!))).toBeGreaterThan(0);
        expect(lift(note()!)).toBe(lift(pane().querySelector<HTMLElement>('.detail')!));
        // The window it leaves is measured and reloaded: the line must not
        // come and go with that, or the two would chase each other.
        const reload = component.store.reload();
        tick();
        expect(component.store.loading()).toBe(true);
        expect(note()).not.toBeNull();
        await reload;
        // Open filters take the box's height, so nothing is lifted over them.
        pane().querySelector<HTMLElement>('.filter-toggle')!.click();
        await settle();
        expect(lift(note()!)).toBe('0');
        // Beside the box, it floats under the party's row again.
        media.set(PORTRAIT_DETAIL_QUERY, false);
        tick();
        expect(note()!.closest('.box-main')).not.toBeNull();
    });

    it('counts again after a Pokémon leaves the roster', async () => {
        become('Bulbasaur', ['mon-0009', 'mon-0010']);
        await windowOf(COLS * 4);
        await toggleCheckbox('Duplicates');
        expect(['mon-0001', 'mon-0009'].map(badge)).toEqual(['×3', '×3']);
        team.splice(team.findIndex(e => e.id === 'mon-0010'), 1);
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
        expect(['mon-0001', 'mon-0009'].map(badge)).toEqual(['×2', '×2']);
    });

    // ─── Meloetta's forme, picked in town (owner 2026-12-07) ───

    /**
     * Poliwag (mon-0012, at the head of storage) becomes a Meloetta with
     * `moves`, and `forme` stored when given, in the roster the box reads.
     */
    async function meloetta(moves: string[], forme?: string): Promise<HTMLElement> {
        const muse = team.find(e => e.id === 'mon-0012')!;
        Object.assign(muse, { species: 'Meloetta', dexNo: 648, moves });
        if (forme) muse.forme = forme;
        await windowOf(COLS * 3);
        return cell('mon-0012');
    }

    function menuItem(label: string): HTMLElement {
        const item = menuItems().find(i => i.querySelector('.item-label')!.textContent!.trim() === label);
        expect(item, `no "${label}" in [${menuLabels().join(', ')}]`).toBeDefined();
        return item!;
    }

    it('offers no forme switch on a species with one forme, and names no forme on its Info panel', async () => {
        await pressCell(cell('mon-0012'));
        expect(menuLabels()).toHaveLength(9);
        expect(menuLabels().some(label => label.startsWith('Switch to'))).toBe(false);
        press(document.activeElement!, 'Escape');
        await settle();

        await chooseFromMenu(cell('mon-0012'), 'Info');
        expect(pane().querySelector('[data-testid="panel-forme"]')).toBeNull();
    });

    it('shows Meloetta the switch before it knows Relic Song, refused, with the reason in the hint', async () => {
        await pressCell(await meloetta(['Round', 'Psychic']));
        // Tenth, before Set free (which stays last).
        expect(menuLabels()).toHaveLength(10);
        expect(menuLabels()[8]).toBe('Switch to Pirouette Forme');
        expect(menuLabels()[9]).toBe('Set free');
        const item = menuItem('Switch to Pirouette Forme');
        expect(item.getAttribute('aria-disabled')).toBe('true');
        expect(item.querySelector('.item-hint')!.textContent).toContain('Learns Relic Song first');

        pressActivationKey(item, 'Enter');
        await settle();
        expect(save['setForme']).not.toHaveBeenCalled();
        // A refused item keeps the menu open, as the leader's refusals do.
        expect(menu()).not.toBeNull();
    });

    it('switches a Meloetta that knows Relic Song on Enter, keeps it, and switches it back', async () => {
        const target = await meloetta(['Round', 'Relic Song']);
        const muse = () => team.find(e => e.id === 'mon-0012')!;

        await pressCell(target);
        const toPirouette = menuItem('Switch to Pirouette Forme');
        expect(toPirouette.getAttribute('aria-disabled')).toBeNull();
        expect(toPirouette.querySelector('.item-hint')!.textContent).toContain(
            'Enters dungeons in that forme. Relic Song still switches it in battle',
        );
        toPirouette.focus();
        expect(pressActivationKey(toPirouette, 'Enter')).toBe(true);
        await settle();
        // The roster keeps the dex suffix (schema v14).
        expect(save['setForme']).toHaveBeenCalledWith('mon-0012', 'Pirouette');
        expect(muse().forme).toBe('Pirouette');
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'Meloetta is in Pirouette Forme now and enters dungeons that way.',
        );
        // Nothing about the team or the town look moved.
        expect(save.setLeader).not.toHaveBeenCalled();
        expect(save['setTownLook']).not.toHaveBeenCalled();

        // The menu now offers the way back, by name.
        await pressCell(cell('mon-0012'));
        const toAria = menuItem('Switch to Aria Forme');
        toAria.focus();
        pressActivationKey(toAria, 'Enter');
        await settle();
        expect(save['setForme']).toHaveBeenLastCalledWith('mon-0012', null);
        expect('forme' in muse()).toBe(false);
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'Meloetta is in Aria Forme now and enters dungeons that way.',
        );
    });

    // Owner playtest 2026-12-10: after the switch the portrait stayed Aria.
    it('draws the face in the forme it is kept in, on the grid and in the detail strip, at once', async () => {
        const face = () => cell('mon-0012').querySelector('img')?.getAttribute('src');
        const detailFace = () => pane().querySelector('.detail-portrait img')?.getAttribute('src');
        await meloetta(['Round', 'Relic Song']);
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0648/0000/Normal.png'));

        await pressCell(cell('mon-0012'));
        const toPirouette = menuItem('Switch to Pirouette Forme');
        toPirouette.focus();
        pressActivationKey(toPirouette, 'Enter');
        await settle();
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0648/0001/Normal.png'));
        cell('mon-0012').focus();
        await settle();
        expect(detailFace()).toBe('https://cdn.test/portraits/0648/0001/Normal.png');

        await pressCell(cell('mon-0012'));
        const toAria = menuItem('Switch to Aria Forme');
        toAria.focus();
        pressActivationKey(toAria, 'Enter');
        await settle();
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0648/0000/Normal.png'));
    });

    it('draws Aria for a Meloetta that has forgotten Relic Song, whatever was stored', async () => {
        await meloetta(['Round', 'Psychic'], 'Pirouette');
        await vi.waitFor(() =>
            expect(cell('mon-0012').querySelector('img')?.getAttribute('src')).toBe(
                'https://cdn.test/portraits/0648/0000/Normal.png',
            ),
        );
    });

    it('names the forme it enters dungeons in on the Info panel, in words', async () => {
        await chooseFromMenu(await meloetta(['Round', 'Relic Song'], 'Pirouette'), 'Info');
        const line = () => pane().querySelector('[data-testid="panel-forme"]')!.textContent!.replace(/\s+/g, ' ');
        expect(line()).toContain(enText('story.register.detail.forme'));
        expect(line()).toContain('Pirouette Forme');
    });

    it('reads Aria on the Info panel for a Meloetta that has forgotten Relic Song, whatever was stored', async () => {
        await chooseFromMenu(await meloetta(['Round', 'Psychic'], 'Pirouette'), 'Info');
        expect(pane().querySelector('[data-testid="panel-forme"]')!.textContent).toContain('Aria Forme');
    });

    // ─── Alternate colors, picked at Chansey (player request 2026-12-15) ───

    it('offers no colors switch on a species without alternate colors', async () => {
        await pressCell(cell('mon-0012'));
        expect(menuLabels()).not.toContain('Alternate colors');
        expect(menuLabels()).not.toContain('Usual colors');
    });

    it("switches Bulbasaur to its alternate colors and back: saved, said, announced, and on its face", async () => {
        const bulb = () => team.find(e => e.id === 'mon-0001')!;
        const face = () => cell('mon-0001').querySelector('img')?.getAttribute('src');
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0001/0000/Normal.png'));

        await pressCell(cell('mon-0001'));
        // Tenth, after the forme switch's place and before Set free (still last).
        expect(menuLabels().slice(-2)).toEqual(['Alternate colors', 'Set free']);
        const toAlt = menuItem('Alternate colors');
        expect(toAlt.getAttribute('aria-disabled')).toBeNull();
        expect(toAlt.querySelector('.item-hint')!.textContent).toContain(enText('story.register.menu.colors_alt_hint'));
        toAlt.focus();
        expect(pressActivationKey(toAlt, 'Enter')).toBe(true);
        await settle();
        expect(save['setLook']).toHaveBeenCalledWith('mon-0001', 1);
        expect(bulb().look).toBe(1);
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'Bulbasaur now shows its alternate colors. Only the look changes.',
        );
        // The party's ghost of us repaints at once, as for the Town look.
        expect(session.reannounceIdentity).toHaveBeenCalled();
        // Only the look: nothing about the team moved.
        expect(save.setLeader).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0001/0001/Normal.png'));

        await pressCell(cell('mon-0001'));
        const toUsual = menuItem('Usual colors');
        expect(toUsual.querySelector('.item-hint')!.textContent).toContain(enText('story.register.menu.colors_usual_hint'));
        toUsual.focus();
        pressActivationKey(toUsual, 'Enter');
        await settle();
        expect(save['setLook']).toHaveBeenLastCalledWith('mon-0001', null);
        expect('look' in bulb()).toBe(false);
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            'Bulbasaur shows its usual colors again.',
        );
        await vi.waitFor(() => expect(face()).toBe('https://cdn.test/portraits/0001/0000/Normal.png'));
    });

    it("switches a shiny Magearna to its original colors: named by kind, saved, said (owner 2026-12-19)", async () => {
        const muse = team.find(e => e.id === 'mon-0012')!;
        Object.assign(muse, { species: 'Magearna', dexNo: 801, shiny: true });
        await windowOf(COLS * 3);

        await pressCell(cell('mon-0012'));
        expect(menuLabels()).not.toContain('Alternate colors');
        const toOriginal = menuItem('Original colors');
        expect(toOriginal.querySelector('.item-hint')!.textContent).toContain(
            enText('story.register.menu.colors_original_hint'),
        );
        toOriginal.focus();
        pressActivationKey(toOriginal, 'Enter');
        await settle();
        expect(save['setLook']).toHaveBeenCalledWith('mon-0012', 1);
        expect(muse.look).toBe(1);
        expect(pane().querySelector('.notice[role="status"]')!.textContent).toContain(
            enText('story.register.notice.colors_original').replace('{{name}}', 'Magearna'),
        );

        await pressCell(cell('mon-0012'));
        expect(menuItem('Usual colors')).toBeDefined();
    });

    it('puts who can be registered on a tab of its own, in place of the box, and says who it needs', async () => {
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        tabs()[4].click();
        await settle();
        const list = pane().querySelector('[role="tabpanel"] app-recruit-register-pane')!;
        // Signed out here: the desk says what an account is for.
        expect(list.textContent).toContain(enText('story.register.guest'));
        expect(pane().querySelector('.box-grid')).toBeNull();
        expect(pane().querySelector('.select-toggle')).toBeNull();
        expect(tabs()[4].getAttribute('aria-selected')).toBe('true');
        // Straight across to the other page, and back to the box.
        tabs()[5].click();
        await settle();
        expect(pane().querySelector('app-recruit-register-pane')).toBeNull();
        expect(pane().querySelector('app-travelling-pokemon-pane')).not.toBeNull();
        tabs()[0].click();
        await settle();
        expect(pane().querySelector('.box-grid')).not.toBeNull();
    });

    it('lists Minecraft travelers on the tab once api-time says travel is available', async () => {
        minecraftList.mockResolvedValue({ kind: 'unlinked' });
        pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')[5].click();
        await settle();
        const travel = pane().querySelector('app-travelling-pokemon-pane')!;
        expect(travel.textContent).toContain(enText('minecraftTravel.pane.unlinked'));
    });

    it('runs Info, Lead, Join and Give on the cell the menu was opened from', async () => {
        const resting = () => cell('mon-0012');

        await chooseFromMenu(resting(), 'Make leader');
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
        // Presence describes the LEADER; only the identity re-announce can
        // move its species, so without this a teammate keeps the old ghost.
        expect(session.reannounceIdentity).toHaveBeenCalled();

        await chooseFromMenu(resting(), 'Join the party');
        expect(save.moveToParty).toHaveBeenCalledWith('mon-0012');

        await chooseFromMenu(resting(), 'Give a held item');
        expect(dialog.panel()).toBe('give');
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        await chooseFromMenu(resting(), 'Info');
        expect(dialog.panel()).toBe('details');
        expect(pane().querySelector('.box-grid')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain('details');
        expect(pane().querySelector('.panel')!.textContent).toContain('Full art');
    });

    it('opens the Wardrobe from the menu, beside Info, for the Pokémon pressed; Info no longer carries it (owner 2026-12-23)', async () => {
        const dialogs = TestBed.inject(DialogService);
        const open = vi.spyOn(dialogs, 'open').mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<unknown>);
        await pressCell(cell('mon-0009'));
        const item = menuItems()[1];
        expect(item.querySelector('.item-label')!.textContent!.trim()).toBe(enText('story.wardrobe.title'));
        expect(item.querySelector('.item-hint')!.textContent!.trim()).toBe(enText('story.wardrobe.hint'));
        item.click();
        await settle();
        expect(open).toHaveBeenCalledExactlyOnceWith(WardrobeDialogComponent, {
            data: { rosterId: 'mon-0009', species: 'Cubone' },
        });
        // Over the box, not a panel of it: closing it finds the cell still focused.
        expect(dialog.panel()).toBe('list');
        expect(document.activeElement).toBe(cell('mon-0009'));
        open.mockRestore();

        await chooseFromMenu(cell('mon-0009'), 'Info');
        expect([...pane().querySelectorAll('.panel button')].map(b => b.textContent!.trim())).not.toContain(
            enText('story.wardrobe.title'),
        );
    });

    it('lays Info out as sections: the name with Nickname, facts as label and value, the sheet, the moves with Reorder', async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const panel = pane().querySelector<HTMLElement>('.panel')!;
        expect(panel.querySelector('.panel-title')!.closest('.info-head')!.querySelector('button.nickname')).not.toBeNull();

        // Every fact is a term and its value, so a wrapped value has a column of its own.
        const terms = [...panel.querySelectorAll<HTMLElement>('dl.facts')].map(list =>
            [...list.children].map(row => {
                expect([...row.children].map(el => el.tagName)).toEqual(['DT', 'DD']);
                return row.querySelector('dt')!.textContent!.trim();
            }),
        );
        const word = (key: string) => enText(`story.register.detail.${key}`);
        expect(terms).toEqual([
            [word('types'), word('ability'), word('iq'), word('exp'), word('art')],
            [word('weak'), word('resist')],
        ]);

        const moves = panel.querySelector<HTMLElement>('section.info-moves')!;
        expect(document.getElementById(moves.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe(
            enText('story.party.moves.title'),
        );
        expect(moves.querySelector('.info-head .reorder-toggle')).not.toBeNull();
        expect(moves.querySelector('[data-move-list]')).not.toBeNull();
        // In reading order: facts, sheet, moves.
        const order = [...panel.querySelectorAll('.info-facts, app-status-sheet, .info-moves')].map(el => el.className.split(' ')[0]);
        expect(order).toEqual(['info-facts', 'info-section', 'info-moves']);
    });

    it('splits the title line on a phone held upright, so the tabs leave the X\'s row (owner 2026-12-23)', () => {
        const row = pane().querySelector<HTMLElement>('[data-pmd-frame-split]')!;
        expect(row.querySelector(':scope > h2.title')).not.toBeNull();
        expect(row.querySelector(':scope > app-pmd-tab-strip')).not.toBeNull();
        // The rank line is a row of its own, not part of the split one.
        expect(row.querySelector('.cap-meter')).toBeNull();
    });

    // In-game report 2026-12-24: the left number restarted at every rank-up
    // beside a cumulative target, so 4,000 points read "0 RP · 7,500 RP".
    it.each([
        ['just after a rank-up', 4000, 'Super Rank', '· 4000 RP · 7500 RP for Ultra'],
        ['mid-tier', 5750, 'Super Rank', '· 5750 RP · 7500 RP for Ultra'],
        // Points still add up at the top rank, so the total stays (owner 2026-12-29).
        ['on reaching Guildmaster', 36000, 'Guildmaster Rank', '· 36000 RP'],
        ['past Guildmaster', 41250, 'Guildmaster Rank', '· 41250 RP'],
    ])('shows the total rank points, beside the total the next rank needs when there is one, %s', async (_when, points, rank, line) => {
        rankPoints = points;
        const ref = TestBed.inject(DialogService).open(TeamManagementDialogComponent);
        tick();
        await settle();
        const card = (ref.componentRef!.location.nativeElement as HTMLElement).querySelector('.rank-card')!;
        expect(card.textContent).toContain(rank);
        expect(card.querySelector('.rank-progress')?.textContent?.trim() ?? null).toBe(line);
    });

    it.each([
        // Eevee (mon-0004) can be either, so the row says what the save holds.
        { species: 'Eevee', gender: 'M', key: 'gender-male' },
        { species: 'Eevee', gender: 'F', key: 'gender-female' },
        // Saved before genders were kept: not the same as having none.
        { species: 'Eevee', gender: undefined, key: 'gender-unrecorded' },
        { species: 'Magnemite', gender: undefined, key: 'gender-none' },
        // One possible gender: known even when the save does not hold it.
        { species: 'Chansey', gender: undefined, key: 'gender-female' },
        { species: 'Tauros', gender: undefined, key: 'gender-male' },
        // A species the dex does not know: nothing to claim about it.
        { species: 'Notamon', gender: undefined, key: 'gender-unrecorded' },
    ] as const)('says the gender in words on Info: $species, saved as $gender, is $key', async ({ species, gender, key }) => {
        const member = team.find(e => e.id === 'mon-0004')!;
        member.species = species;
        if (gender) member.gender = gender;
        else delete member.gender;
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const word = enText(`story.register.detail.${key}`);
        expect(pane().querySelector('.info-head [data-testid="panel-gender"]')!.textContent!.trim()).toBe(
            enText('story.register.detail.gender').replace('{{gender}}', word),
        );
    });

    it("says an ability's text once on Info: the name in the facts, the sentence in the sheet", async () => {
        await chooseFromMenu(cell('mon-0004'), 'Info');
        const names = eosAbilities('Eevee');
        expect(names.length).toBeGreaterThan(0);
        expect(pane().querySelector('[data-testid="panel-ability"] dd')!.textContent!.trim()).toBe(names.join(' / '));
        const sheet = pane().querySelector('.panel app-status-sheet')!.textContent!;
        for (const name of names) {
            const desc = getPMDAbilityDesc(name)!;
            expect(desc, name).toBeTruthy();
            expect(sheet).toContain(desc);
        }
    });

    it('offers Rest, not Join, on a party member', async () => {
        await chooseFromMenu(cell('mon-0002'), 'Send to rest');
        expect(save.moveToStorage).toHaveBeenCalledWith('mon-0002');
    });

    it('keeps an OPEN party slot when a member rests, so the page size does not move', async () => {
        await windowOf(COLS);
        await chooseFromMenu(cell('mon-0002'), 'Send to rest');
        // Still two party cells: the leader, and P1 standing open.
        expect(partyCells().length).toBe(PARTY_CELLS);
        expect(partyCells()[0].dataset['memberId']).toBe('mon-0001');
        const open = partyCells()[1];
        expect(open.dataset['memberId']).toBeUndefined();
        expect(open.getAttribute('aria-label')).toBe('Open party slot (P1)');
        expect(open.textContent).toContain('P1');
        // The same window, the same storage page — now with one more in it.
        expect(boxCells().length).toBe(COLS);
        expect(counter()).toBe(`Page 1 / ${Math.ceil((BOX_ORDER.length + 1) / (COLS - PARTY_CELLS))}`);

        // Its press has no menu and nothing to mark: it says how it fills.
        await pressCell(open);
        expect(menu()).toBeNull();
        expect(pane().querySelector('.notice')!.textContent).toContain('Join the party');
        expect(detailText()).toContain('Open party slot (P1)');
        await selectMode();
        await pressCell(partyCells()[1]);
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (0)');
    });

    it('returns from Info to the cell the menu was opened from', async () => {
        await chooseFromMenu(storageCells()[5], 'Info');
        expect(dialog.panel()).toBe('details');

        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        expect(dialog.panel()).toBe('list');
        expect(document.activeElement).toBe(cell(BOX_ORDER[5]));
        expect(detailText()).toContain(SPECIES[Number(BOX_ORDER[5].slice(4)) - 1]);
    });

    it('returns from Info to the PAGE it was opened on', async () => {
        await windowOf(COLS);
        await turnPageDown();
        expect(counter()).toBe(`Page 2 / ${pagesFor(COLS)}`);
        await chooseFromMenu(storageCells()[0], 'Info');
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();
        expect(counter()).toBe(`Page 2 / ${pagesFor(COLS)}`);
        expect(document.activeElement).toBe(cell(BOX_ORDER[COLS - PARTY_CELLS]));
    });

    describe('two that are fused (doc 113 §3)', () => {
        const BASE = 'mon-0009';
        const INSIDE = 'mon-0008';

        /** Necrozma (mon-0009) with Solgaleo (mon-0008), both resting: Dusk Mane. */
        async function fused(size = COLS * 3): Promise<void> {
            Object.assign(team.find(e => e.id === BASE)!, {
                species: 'Necrozma', dexNo: 800, moves: ['Photon Geyser', 'Slash'], fusedWith: { id: INSIDE, species: 'Solgaleo' },
            });
            Object.assign(team.find(e => e.id === INSIDE)!, { species: 'Solgaleo', dexNo: 791, heldItem: 'oran_berry' });
            await (dialog as unknown as { refresh(): Promise<void> }).refresh();
            await windowOf(size);
        }
        const refusedItems = () => menuItems().filter(i => i.getAttribute('aria-disabled') === 'true').map(i => i.querySelector('.item-label')!.textContent!.trim());
        const hints = () => menuItems().filter(i => i.getAttribute('aria-disabled') === 'true').map(i => i.querySelector('.item-hint')!.textContent!.trim());
        const noticeLine = () => pane().querySelector('.notice[role="status"]')!.textContent!.trim();

        it('says so on both cells, in the pane and on both pages', async () => {
            await fused();
            expect(cell(BASE).getAttribute('aria-label')).toContain('fused with Solgaleo');
            expect(cell(INSIDE).getAttribute('aria-label')).toContain('fused with Necrozma');
            expect(cell('mon-0007').getAttribute('aria-label')).not.toContain('fused');
            cell(INSIDE).focus();
            await settle();
            expect(pane().querySelector('[data-testid="fusion"]')!.textContent).toBe('Fused with Necrozma');
            await chooseFromMenu(cell(INSIDE), 'Info');
            expect(pane().querySelector('[data-testid="panel-fusion"] dd')!.textContent).toBe('Fused with Necrozma');
        });

        it('shows the fused one as its form: its name, types, ability and moves, in both lists', async () => {
            await fused();
            cell(BASE).focus();
            await settle();
            expect(pane().querySelector('[data-testid="fusion"]')!.textContent).toBe('Dusk Mane Necrozma, fused with Solgaleo');
            expect(detailText()).toContain('Psychic / Steel');
            await chooseFromMenu(cell(BASE), 'Info');
            expect(pane().querySelector('[data-testid="panel-fusion"] dd')!.textContent).toBe('Dusk Mane Necrozma, fused with Solgaleo');
            expect(pane().querySelector('[data-matchups="types"]')!.textContent).toContain('Steel');
            const moves = () => [...pane().querySelectorAll<HTMLElement>('li[data-move]')].map(row => row.dataset['move']);
            expect(moves()).toEqual(['Sunsteel Strike', 'Slash']);
            pane().querySelector<HTMLElement>('.reorder-toggle')!.click();
            await settle();
            expect(pane().querySelector('app-move-reorder-list')!.textContent).toContain('Sunsteel Strike');
        });

        it('refuses the partner to lead, join, hand over its item, be the Town look or go free, each in words', async () => {
            await fused();
            await pressCell(cell(INSIDE));
            expect(refusedItems()).toEqual(['Make leader', 'Join the party', 'Take the Oran Berry', 'Town look', 'Set free']);
            expect(new Set(hints())).toEqual(new Set(['Solgaleo is fused with Necrozma. Separate them first.']));
            expect(menuLabels()).toContain('Separate from Necrozma');
        });

        it('refuses the fused one only to go free', async () => {
            await fused();
            await pressCell(cell(BASE));
            expect(refusedItems()).toEqual(['Set free']);
            expect(hints()).toEqual(['Necrozma is fused with Solgaleo. Separate them first.']);
            expect(menuLabels()).toContain('Separate from Solgaleo');
        });

        it('marks neither in select mode, by hand, by page or as a duplicate, and says why', async () => {
            await fused();
            await selectMode();
            for (const id of [BASE, INSIDE]) {
                expect(cell(id).getAttribute('aria-disabled')).toBe('true');
                expect(cell(id).getAttribute('aria-label')).toContain('cannot be set free while fused');
                cell(id).click();
                await settle();
                expect(noticeLine()).toMatch(/is fused with (Solgaleo|Necrozma)\. Separate them first\.$/);
            }
            pane().querySelector<HTMLElement>('.select-page')!.click();
            await settle();
            expect([BASE, INSIDE].map(id => cell(id).getAttribute('aria-pressed'))).toEqual([null, null]);
            expect(cell('mon-0007').getAttribute('aria-pressed')).toBe('true');
        });

        it('separates them from either one’s menu, and both can do everything again', async () => {
            await fused();
            await chooseFromMenu(cell(INSIDE), 'Separate from Necrozma');
            await settle();
            expect(separate).toHaveBeenCalledExactlyOnceWith(INSIDE);
            expect(noticeLine()).toBe('Necrozma and Solgaleo are two Pokémon again.');
            await pressCell(cell(INSIDE));
            expect(refusedItems()).toEqual([]);
            expect(menuLabels()).not.toContain('Separate from Necrozma');
        });

        it('separates them from the page by its button, and puts focus on the one beside it', async () => {
            await fused();
            await chooseFromMenu(cell(BASE), 'Info');
            const button = pane().querySelector<HTMLButtonElement>('button.separate')!;
            expect(button.textContent!.trim()).toBe('Separate from Solgaleo');
            button.focus();
            button.click();
            await settle();
            await settle();
            expect(pane().querySelector('button.separate')).toBeNull();
            expect(pane().querySelector('[data-testid="panel-fusion"]')).toBeNull();
            expect((document.activeElement as HTMLElement).classList).toContain('nickname');
        });

        it('says why they cannot be separated now, and nothing after a no', async () => {
            await fused();
            separate.mockResolvedValueOnce({ kind: 'fusion-refused', name: 'Necrozma', why: { key: 'story.fusion.refused.away' } });
            await chooseFromMenu(cell(BASE), 'Separate from Solgaleo');
            expect(noticeLine()).toBe("Necrozma: it's out on a saved run, so finish that run first.");
            separate.mockResolvedValueOnce({ kind: 'declined' });
            await chooseFromMenu(cell(BASE), 'Separate from Solgaleo');
            expect(menuLabels()).toEqual([]);
            expect(cell(BASE).getAttribute('aria-label')).toContain('fused with Solgaleo');
        });

        it('knows the pair when the other one is on another page', async () => {
            await fused(COLS);
            expect([...pane().querySelectorAll<HTMLElement>('.icon')].filter(el => el.getAttribute('aria-label')?.includes('fused with')).length).toBeLessThan(2);
            dialog.onWindowFit(COLS * 3);
            await settle();
            expect(cell(INSIDE).getAttribute('aria-label')).toContain('fused with Necrozma');
        });
    });

    it('refuses the leader its impossible actions without hiding them', async () => {
        await pressCell(cell('mon-0001'));
        // Ten: Bulbasaur has alternate colors to pick, too.
        expect(menuLabels().length).toBe(10);
        // Lead and Rest, and Set free: the hero anchors the story. The star
        // and the colors are the leader's like anyone's.
        expect(menuItems().map(i => i.getAttribute('aria-disabled'))).toEqual([
            null,
            null,
            'true',
            'true',
            null,
            null,
            null,
            null,
            null,
            'true',
        ]);
        expect(menuItems()[9].querySelector('.item-hint')!.textContent).toContain(
            'Bulbasaur anchors your story',
        );
        expect(menuItems()[2].querySelector('.item-hint')!.textContent).toContain(
            'Already leading',
        );
        menuItems()[2].click();
        await settle();
        expect(save.setLeader).not.toHaveBeenCalled();
        expect(menu()).not.toBeNull();
    });

    it('greys out a homeless resting member and refuses Join and Lead, naming the camp to buy (doc 65)', async () => {
        // Only the leader's camp is owned; Poliwag (mon-0012) lives elsewhere.
        save['campHousing'] = () =>
            Promise.resolve({ owned: new Set([habitatOf('Bulbasaur')]), anchors: new Set<string>() });
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
        const camp = enText(friendAreaNameKey(habitatOf('Poliwag')));
        const resting = cell('mon-0012');
        expect(resting.closest('.cell')!.classList).toContain('homeless');
        expect(resting.getAttribute('aria-label')).toContain(`needs a home in ${camp}`);
        // The party is never benched: mon-0002 stays bright.
        expect(cell('mon-0002').closest('.cell')!.classList).not.toContain('homeless');

        await pressCell(resting);
        expect(menuItems().map(i => i.getAttribute('aria-disabled'))).toEqual([null, null, 'true', 'true', null, null, null, null, null]);
        expect(menuItems()[3].querySelector('.item-hint')!.textContent).toContain(`Needs a home: buy ${camp}`);
        menuItems()[3].click();
        await settle();
        expect(save.moveToParty).not.toHaveBeenCalled();
        expect(detailText()).toContain(`Needs a home: buy ${camp}`);
    });

    it('opens, walks, chooses and closes from a controller alone', async () => {
        const pad = TestBed.inject(LibGamepadService);
        const pressPad = async (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
            await settle();
        };

        storageCells()[0].focus();
        await pressPad(LibGamepadButton.A);
        expect(menu()).not.toBeNull();
        expect(document.activeElement).toBe(menuItems()[0]);

        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(menuItems()[1]);

        // B closes the MENU. Without the claim it would close the dialog.
        await pressPad(LibGamepadButton.B);
        expect(menu()).toBeNull();
        expect(pane().querySelector('.box-grid')).not.toBeNull();
        expect(document.activeElement).toBe(storageCells()[0]);

        // Past Wardrobe, onto Make leader.
        await pressPad(LibGamepadButton.A);
        await pressPad(LibGamepadButton.DPAD_DOWN);
        await pressPad(LibGamepadButton.DPAD_DOWN);
        await pressPad(LibGamepadButton.A);
        expect(menu()).toBeNull();
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
    });

    it('declares the menu an arrow owner, so the dialog walk hands the keys over', async () => {
        await pressCell(storageCells()[0]);
        expect(menu()!.hasAttribute('data-pmd-arrow-owner')).toBe(true);
    });

    // ─── Set free: from a cell's menu, or a select mode; one confirm ───

    /**
     * Answer the release confirm without rendering it (its own spec renders
     * it): every other dialog opens for real.
     */
    function answerRelease(answer: boolean): ReleaseConfirmData[] {
        const asked: ReleaseConfirmData[] = [];
        const dialogs = TestBed.inject(DialogService);
        const open = dialogs.open.bind(dialogs);
        vi.spyOn(dialogs, 'open').mockImplementation(((component: unknown, config?: { data?: unknown }) => {
            if (component !== ReleaseConfirmDialogComponent) {
                return open(component as never, config as never);
            }
            asked.push(config!.data as ReleaseConfirmData);
            return { closed: of(answer) } as unknown as DialogRef<boolean>;
        }) as typeof dialogs.open);
        return asked;
    }

    it("sets one Pokémon free from its cell's menu, naming it and its item, which goes to storage", async () => {
        const asked = answerRelease(true);
        await chooseFromMenu(cell('mon-0003'), 'Set free');

        expect(asked).toEqual([
            {
                members: [
                    { species: 'Pikachu', level: 12, heldItemId: 'oran_berry', heldItemName: 'Oran Berry', registered: true, shiny: true },
                ],
                oneOfEachStays: false,
                thanks: null,
            },
        ]);
        expect(save.releaseFromRoster).toHaveBeenCalledWith(['mon-0003'], { thanksAt: NOW });
        expect(release).toHaveBeenCalledWith(['mon-0003']);
        expect(pane().querySelector('.notice')!.textContent).toContain(
            '1 Pokémon set free. Held items went to storage: Oran Berry.',
        );
    });

    it('keeps the Pokémon when the confirm is answered Keep', async () => {
        const asked = answerRelease(false);
        await chooseFromMenu(cell('mon-0005'), 'Set free');
        expect(asked).toHaveLength(1);
        expect(save.releaseFromRoster).not.toHaveBeenCalled();
        expect(pane().querySelector('.notice')!.textContent).toContain('Nobody was set free.');
    });

    it('shows Set free (n) only in select mode, where there are marks to set free', async () => {
        expect(pane().querySelector('.free')).toBeNull();
        await selectMode();
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (0)');
        await selectMode();
        expect(pane().querySelector('.free')).toBeNull();
    });

    it('marks cells in select mode instead of opening their menu', async () => {
        const free = () => pane().querySelector<HTMLButtonElement>('.free')!;

        await selectMode();
        expect(free().textContent!.trim()).toBe('Set free (0)');
        expect(free().disabled).toBe(true);
        expect(pane().querySelector('.select-toggle')!.getAttribute('aria-pressed')).toBe('true');
        expect(pane().querySelector('.hint')!.textContent).toContain('Select mode');
        const target = cell('mon-0005');
        expect(target.getAttribute('aria-pressed')).toBe('false');
        expect(target.getAttribute('aria-haspopup')).toBeNull();

        await pressCell(target);
        expect(menu()).toBeNull();
        expect(target.getAttribute('aria-pressed')).toBe('true');
        expect(target.getAttribute('aria-label')).toContain('selected to set free');
        // More than colour: a ✓ on the face and a frame (the face's spec).
        expect(target.querySelector('.check')!.textContent).toContain('✓');
        expect(free().textContent!.trim()).toBe('Set free (1)');

        await pressCell(target);
        expect(target.getAttribute('aria-pressed')).toBe('false');
        expect(free().textContent!.trim()).toBe('Set free (0)');
    });

    it('refuses to mark the story anchors, and says why on the cell and on the press', async () => {
        await selectMode();
        const hero = cell('mon-0001');
        expect(hero.getAttribute('aria-disabled')).toBe('true');
        expect(hero.getAttribute('aria-pressed')).toBeNull();
        expect(hero.getAttribute('aria-label')).toContain('anchors your story');
        expect(hero.querySelector('.check.anchor')!.textContent).toContain('⚓');

        await pressCell(hero);
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (0)');
        expect(pane().querySelector('.notice')!.textContent).toContain(
            'Bulbasaur anchors your story',
        );
    });

    it('keeps marks across a page turn, and confirms the lot', async () => {
        const asked = answerRelease(true);
        await windowOf(COLS);
        await selectMode();
        await pressCell(storageCells()[0]);
        await turnPageDown();
        await pressCell(storageCells()[0]);
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (2)');

        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        const marked = [BOX_ORDER[0], BOX_ORDER[COLS - PARTY_CELLS]];
        // ONE confirm, naming both marks (one of them off this page).
        expect(asked).toHaveLength(1);
        const species = (id: string) => SPECIES[Number(id.slice(4)) - 1];
        expect(asked[0].members.map(m => m.species)).toEqual(marked.map(species));
        expect(save.releaseFromRoster).toHaveBeenCalledWith(marked, { thanksAt: NOW });
        expect(release).toHaveBeenCalledWith(marked);
        // Done is done: the marks and the mode go together, and focus lands
        // on Select rather than on the Set free button that just went away.
        expect(pane().querySelector('.select-toggle')!.getAttribute('aria-pressed')).toBe('false');
        expect(pane().querySelector('.free')).toBeNull();
        expect(document.activeElement).toBe(pane().querySelector('.select-toggle'));
    });

    it('hands the confirm the seal and the item of a marked Pokémon, and frees nobody on Keep', async () => {
        const asked = answerRelease(false);
        await selectMode();
        await pressCell(cell('mon-0003'));
        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        expect(asked[0].members).toEqual([
            { species: 'Pikachu', level: 12, heldItemId: 'oran_berry', heldItemName: 'Oran Berry', registered: true, shiny: true },
        ]);
        expect(asked[0].oneOfEachStays).toBe(false);
        expect(save.releaseFromRoster).not.toHaveBeenCalled();
        // Kept: the mark and the mode stay, to adjust and ask again.
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (1)');
    });

    it('clears the marks when select mode is switched off', async () => {
        await selectMode();
        await pressCell(cell('mon-0005'));
        await selectMode();
        expect(pane().querySelector('.free')).toBeNull();
        expect(cell('mon-0005').querySelector('.check')).toBeNull();
        expect(cell('mon-0005').getAttribute('aria-pressed')).toBeNull();
    });

    // ─── Select this page: a page in one press (doc 93 §5.3 item 5) ───

    const selectPage = () => pane().querySelector<HTMLButtonElement>('.select-page');
    const freeLabel = () => pane().querySelector('.free')!.textContent!.trim();

    it('selects the storage page in one press, and frees it with one confirm', async () => {
        const asked = answerRelease(true);
        expect(selectPage()).toBeNull();
        await selectMode();
        // A footer button, so Tab, the pad's walk and a click all reach it,
        // and Enter and Space press it natively.
        expect(selectPage()!.textContent!.trim()).toBe('Select this page');
        expect(tabbables()).toContain(selectPage());

        selectPage()!.click();
        await settle();
        // The whole storage page, and none of the party's cells.
        expect(storageCells().every(c => c.getAttribute('aria-pressed') === 'true')).toBe(true);
        expect(partyCells().some(c => c.getAttribute('aria-pressed') === 'true')).toBe(false);
        expect(freeLabel()).toBe(`Set free (${BOX_ORDER.length})`);
        const said = `${BOX_ORDER.length} Pokémon on this page marked to set free.`;
        expect(pane().querySelector('.notice')!.textContent).toContain(said);
        expect(pane().querySelector('.live')!.textContent).toContain(said);
        expect(selectPage()!.textContent!.trim()).toBe('Unmark this page');

        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        expect(asked).toHaveLength(1);
        expect(asked[0].members).toHaveLength(BOX_ORDER.length);
        expect(save.releaseFromRoster).toHaveBeenCalledTimes(1);
        expect(save.releaseFromRoster).toHaveBeenCalledWith(BOX_ORDER, { thanksAt: NOW });
        expect(release).toHaveBeenCalledWith(BOX_ORDER);
    });

    it('adds a page to the marks on every press, and unmarks only the page in front', async () => {
        const perPage = COLS - PARTY_CELLS;
        await windowOf(COLS);
        await selectMode();
        selectPage()!.click();
        await settle();
        expect(freeLabel()).toBe(`Set free (${perPage})`);

        await turnPageDown();
        expect(selectPage()!.textContent!.trim()).toBe('Select this page');
        selectPage()!.click();
        await settle();
        const twoPages = Math.min(2 * perPage, BOX_ORDER.length);
        expect(freeLabel()).toBe(`Set free (${twoPages})`);

        // All marked here: the same press takes this page's marks back off,
        // and the first page's stay.
        selectPage()!.click();
        await settle();
        expect(freeLabel()).toBe(`Set free (${perPage})`);
        expect(pane().querySelector('.notice')!.textContent).toContain('Marks on this page cleared.');
        expect(storageCells().some(c => c.getAttribute('aria-pressed') === 'true')).toBe(false);
    });

    it('leaves the anchors, a party member and a starred Pokémon unmarked, and says so', async () => {
        // The hero rests in storage, Machop joins the party, Eevee is starred.
        team.find(e => e.id === 'mon-0001')!.partySlot = -1;
        team.find(e => e.id === 'mon-0002')!.partySlot = 0;
        team.find(e => e.id === 'mon-0005')!.partySlot = 1;
        team.find(e => e.id === 'mon-0004')!.favorite = true;
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
        await selectMode();

        selectPage()!.click();
        await settle();
        const kept = ['mon-0001', 'mon-0002', 'mon-0004', 'mon-0005'];
        for (const id of kept) expect(cell(id).getAttribute('aria-pressed')).not.toBe('true');
        const marked = team.filter(e => !kept.includes(e.id)).length;
        expect(freeLabel()).toBe(`Set free (${marked})`);
        expect(pane().querySelector('.notice')!.textContent).toContain(
            'Starred Pokémon were left unmarked',
        );
        // One by one, the party member and the starred one can still be marked.
        await pressCell(cell('mon-0004'));
        await pressCell(cell('mon-0005'));
        expect(freeLabel()).toBe(`Set free (${marked + 2})`);
    });

    it('says why when nobody on the page can be marked at once', async () => {
        for (const entry of team) if (entry.partySlot < 0) entry.favorite = true;
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
        await selectMode();
        selectPage()!.click();
        await settle();
        expect(freeLabel()).toBe('Set free (0)');
        expect(pane().querySelector('.notice')!.textContent).toContain(
            'Nobody on this page is marked at once.',
        );
    });

    // ─── Gummis for the spares (owner 2026-12-22) ───

    const THANKS = { points: 5, leftover: 0, itemId: 'electric_gummi', count: 1, withheld: 0, dayFull: false };
    /** Set mon-0003 free from its menu, owing one Gummi; the notice's words after. */
    async function freeOwing(): Promise<string> {
        answerRelease(true);
        save.releaseFromRoster.mockResolvedValueOnce({
            freed: ['mon-0003'],
            refused: [],
            stored: [],
            thanks: { grantId: 'spare-thanks:1', itemId: 'electric_gummi', qty: 1 },
        });
        await chooseFromMenu(cell('mon-0003'), 'Set free');
        await settle();
        const said = pane().querySelector('.notice')!.textContent!.trim();
        expect(pane().querySelector('.live')!.textContent!.trim()).toBe(said);
        return said;
    }

    it('tells the confirmation what comes back, asked for these ids at this instant', async () => {
        const asked = answerRelease(false);
        save.previewSpareThanks.mockResolvedValueOnce(THANKS);
        await chooseFromMenu(cell('mon-0003'), 'Set free');
        await settle();
        expect(save.previewSpareThanks).toHaveBeenCalledWith(['mon-0003'], NOW);
        expect(asked[0].thanks).toEqual(THANKS);
        expect(grant).not.toHaveBeenCalled();
    });

    it('delivers the Gummis under the release’s own grant id, and says where they went', async () => {
        expect(await freeOwing()).toBe('1 Pokémon set free. As thanks, Electric Gummi ×1 went to your bag.');
        expect(grant).toHaveBeenCalledWith({
            id: 'spare-thanks:1',
            itemId: 'electric_gummi',
            qty: 1,
            source: 'spares',
            interactive: true,
        });
    });

    it.each([
        ['storage', 'As thanks, Electric Gummi ×1 went to storage.'],
        ['already-granted', 'As thanks, Electric Gummi ×1 went to storage.'],
        ['pending', 'As thanks you get Electric Gummi ×1, but your bag and storage are full. It waits for you in town.'],
    ])('says so when the Gummis are %s', async (placed, words) => {
        grant.mockResolvedValue(placed);
        expect(await freeOwing()).toBe(`1 Pokémon set free. ${words}`);
    });

    it('says nothing of Gummis the player chose to leave', async () => {
        grant.mockResolvedValue('declined');
        expect(await freeOwing()).toBe('1 Pokémon set free.');
    });

    it('still sets the Pokémon free when the Gummis cannot be worked out', async () => {
        answerRelease(true);
        save.previewSpareThanks.mockRejectedValueOnce(new Error('read failed'));
        await chooseFromMenu(cell('mon-0003'), 'Set free');
        await settle();
        expect(save.releaseFromRoster).toHaveBeenCalledWith(['mon-0003'], { thanksAt: NOW });
    });

    // ─── the window closed while Set free is still working (PMD-ONLINE-93) ───

    describe('closing the window in the middle of Set free', () => {
        interface Freeing {
            setFree(): Promise<void>;
            releaseOne(member: PmdRosterEntry): Promise<void>;
        }
        const freeing = () => dialog as unknown as Freeing;

        /** `call` waits until `finish`, which lets it do what it did before. */
        function hold(call: ReturnType<typeof vi.fn>): () => void {
            const real = call.getMockImplementation() as (...args: unknown[]) => unknown;
            let finish!: () => void;
            const gate = new Promise<void>(resolve => (finish = resolve));
            call.mockImplementationOnce((...args: unknown[]) => gate.then(() => real(...args)));
            return finish;
        }

        async function closeWindow(): Promise<void> {
            TestBed.inject(DialogService).closeAll();
            await settle();
            expect(document.querySelector('cdk-dialog-container')).toBeNull();
        }

        async function markOne(): Promise<void> {
            await selectMode();
            await pressCell(cell('mon-0003'));
        }

        it('asks nothing and frees nobody when it closes while the spares are counted', async () => {
            const asked = answerRelease(true);
            await markOne();
            const finish = hold(save['spareDuplicates'] as ReturnType<typeof vi.fn>);
            const done = freeing().setFree();
            await closeWindow();
            finish();
            await expect(done).resolves.toBeUndefined();
            expect(save.previewSpareThanks).not.toHaveBeenCalled();
            expect(asked).toEqual([]);
            expect(save.releaseFromRoster).not.toHaveBeenCalled();
        });

        it.each([
            ['Set free (n)', () => freeing().setFree()],
            ["a cell's Set free", () => freeing().releaseOne(team.find(e => e.id === 'mon-0003')!)],
        ])('asks nothing and frees nobody when it closes while the thanks are worked out: %s', async (_, start) => {
            const asked = answerRelease(true);
            await markOne();
            const finish = hold(save.previewSpareThanks);
            const done = start();
            await settle();
            expect(save.previewSpareThanks).toHaveBeenCalledTimes(1);
            await closeWindow();
            finish();
            await expect(done).resolves.toBeUndefined();
            expect(asked).toEqual([]);
            expect(save.releaseFromRoster).not.toHaveBeenCalled();
        });

        it('finishes a release the player confirmed, seal and Gummis included, when it closes during the save', async () => {
            answerRelease(true);
            await markOne();
            save.releaseFromRoster.mockImplementation(() =>
                Promise.resolve({
                    freed: ['mon-0003'],
                    refused: [],
                    stored: [],
                    thanks: { grantId: 'spare-thanks:1', itemId: 'electric_gummi', qty: 1 },
                }),
            );
            const finish = hold(save.releaseFromRoster);
            const done = freeing().setFree();
            await settle();
            expect(save.releaseFromRoster).toHaveBeenCalledTimes(1);
            await closeWindow();
            finish();
            await expect(done).resolves.toBeUndefined();
            expect(release).toHaveBeenCalledWith(['mon-0003']);
            expect(grant).toHaveBeenCalledWith(expect.objectContaining({ id: 'spare-thanks:1', interactive: false }));
        });
    });

    // ─── every spare duplicate at once (#7371) ───

    const duplicatesButton = () => pane().querySelector<HTMLButtonElement>('.select-duplicates')!;
    const duplicatesLabel = () => duplicatesButton().textContent!.trim();
    const noticeText = () => pane().querySelector('.notice')!.textContent!.trim();
    const liveText = () => pane().querySelector('.live')!.textContent!.trim();
    const isMarked = (id: string) => cell(id).getAttribute('aria-pressed') === 'true';
    async function pressDuplicates(): Promise<void> {
        duplicatesButton().click();
        await settle();
    }
    async function reread(): Promise<void> {
        await (dialog as unknown as { refresh(): Promise<void> }).refresh();
        await settle();
    }
    /** Set free (n), pressed; the ids it handed the save. */
    async function setMarkedFree(): Promise<string[]> {
        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        return [...((save.releaseFromRoster.mock.calls.at(-1)?.[0] as string[] | undefined) ?? [])].sort();
    }

    /** Seven Zubat in storage: mon-0012 is the highest level, so it is the one that stays. */
    const ZUBATS = ['mon-0006', 'mon-0007', 'mon-0008', 'mon-0009', 'mon-0010', 'mon-0011', 'mon-0012'];
    const ZUBAT_SPARES = ZUBATS.slice(0, -1);
    async function sevenZubats(): Promise<void> {
        become('Zubat', ZUBATS);
        for (const id of ZUBATS) delete team.find(e => e.id === id)!.arrivedAs;
        await reread();
    }

    it('shows the duplicates, marks every spare on every page, and unmarks them again', async () => {
        await sevenZubats();
        await windowOf(COLS);
        expect(pane().querySelector('.select-duplicates')).toBeNull();
        await selectMode();
        expect(duplicatesLabel()).toBe('Show duplicates');
        expect(tabbables()).toContain(duplicatesButton());

        await pressDuplicates();
        expect(filterToggle()).toBe('Filters (1)');
        expect(freeLabel()).toBe('Set free (0)');
        expect(duplicatesLabel()).toBe('Select all duplicates');
        expect(pane().querySelector('.hint')!.textContent).toContain('press a marked Pokémon to keep it this time');

        // More of them than one page holds.
        expect(storageCells().length).toBeLessThan(ZUBATS.length);
        // On a phone the answer is a line below the fold: it is brought up.
        const scrollIntoView = vi.fn();
        Object.assign(pane().querySelector('.notice')!, { scrollIntoView });
        await pressDuplicates();
        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
        expect(freeLabel()).toBe('Set free (6)');
        expect(noticeText()).toBe('6 spare Pokémon marked to set free, on every page. One of each was left.');
        expect(liveText()).toBe(noticeText());
        expect(duplicatesLabel()).toBe('Unmark all duplicates');
        expect(isMarked('mon-0012')).toBe(false);
        await turnPageDown();
        expect(storageCells().every(c => c.getAttribute('aria-pressed') === 'true')).toBe(true);

        await pressDuplicates();
        expect(freeLabel()).toBe('Set free (0)');
        expect(noticeText()).toBe('6 spare Pokémon unmarked.');
        expect(liveText()).toBe(noticeText());
        expect(duplicatesLabel()).toBe('Select all duplicates');
    });

    it('marks only the shiny spares with Shiny on as well', async () => {
        await sevenZubats();
        become('Zubat', ['mon-0006', 'mon-0007'], true);
        await windowOf(COLS * 4);
        await selectMode();
        await pressDuplicates();
        await toggleCheckbox('Shiny only');
        await pressDuplicates();
        expect(freeLabel()).toBe('Set free (1)');
        expect(isMarked('mon-0006')).toBe(true);
        expect(isMarked('mon-0007')).toBe(false);
        // The wider view has spares that are not marked yet.
        await toggleCheckbox('Shiny only');
        expect(duplicatesLabel()).toBe('Select all duplicates');
    });

    it('leaves a starred, a party, a raid and a gift Pokémon unmarked, and always one copy', async () => {
        await sevenZubats();
        const of = (id: string) => team.find(e => e.id === id)!;
        of('mon-0006').partySlot = 2;
        of('mon-0007').favorite = true;
        of('mon-0008').origin = 'raid';
        of('mon-0009').origin = 'gift';
        await reread();
        await windowOf(COLS * 4);
        await selectMode();
        await pressDuplicates();
        await pressDuplicates();
        for (const id of ['mon-0006', 'mon-0007', 'mon-0008', 'mon-0009']) expect(isMarked(id), id).toBe(false);
        // The party's copy is the one that stays, so the best in storage may go.
        expect(['mon-0010', 'mon-0011', 'mon-0012'].every(isMarked)).toBe(true);
        expect(freeLabel()).toBe('Set free (3)');
    });

    it('refuses a retake starter by all three ways, says why, and still frees it from its menu', async () => {
        await sevenZubats();
        team.find(e => e.id === 'mon-0008')!.origin = 'quiz';
        team.find(e => e.id === 'mon-0009')!.origin = 'partner';
        await windowOf(COLS * 4);
        await selectMode();
        const starter = cell('mon-0008');
        expect(starter.getAttribute('aria-disabled')).toBe('true');
        expect(starter.getAttribute('aria-pressed')).toBeNull();
        expect(starter.getAttribute('aria-label')).toContain(enText('story.register.cell.anchor'));
        expect(starter.querySelector('.check.anchor')!.textContent).toContain('⚓');

        await pressCell(starter);
        expect(freeLabel()).toBe('Set free (0)');
        expect(noticeText()).toContain('Zubat joined you as a starter or a partner, so it can never be marked.');

        const line = enText('story.register.free.starters_left');
        selectPage()!.click();
        await settle();
        expect(freeLabel()).toBe(`Set free (${BOX_ORDER.length - 2})`);
        expect(noticeText()).toContain(line);
        selectPage()!.click();
        await settle();

        await pressDuplicates();
        await pressDuplicates();
        // A permanent copy is the one kept, so every other Zubat is a spare.
        expect(freeLabel()).toBe('Set free (5)');
        expect(noticeText()).toContain(line);
        expect([isMarked('mon-0008'), isMarked('mon-0009')]).toEqual([false, false]);

        await selectMode();
        const asked = answerRelease(true);
        await chooseFromMenu(cell('mon-0008'), 'Set free');
        expect(asked).toHaveLength(1);
        expect(save.releaseFromRoster).toHaveBeenCalledWith(['mon-0008'], { thanksAt: NOW });
    });

    it('marks the leader with the anchor as well, and says to change leader first', async () => {
        team.find(e => e.id === 'mon-0001')!.partySlot = 2;
        team.find(e => e.id === 'mon-0005')!.partySlot = 0;
        await reread();
        await selectMode();
        const leader = cell('mon-0005');
        expect(leader.querySelector('.check.anchor')).not.toBeNull();
        expect(leader.getAttribute('aria-pressed')).toBeNull();
        await pressCell(leader);
        expect(noticeText()).toBe(enText('story.register.free.refused_leader'));
    });

    it('keeps a mark made by hand, and frees exactly the marked ones, focus back on Select', async () => {
        const asked = answerRelease(true);
        await sevenZubats();
        await windowOf(COLS * 4);
        await selectMode();
        await pressCell(cell('mon-0005'));
        await pressDuplicates();
        await pressDuplicates();
        expect(freeLabel()).toBe('Set free (7)');
        expect(noticeText()).toContain('One of each was left. The marks you made on others stay.');
        // One taken back out by hand: the button would mark it again.
        await pressCell(cell('mon-0010'));
        expect(duplicatesLabel()).toBe('Select all duplicates');

        expect(await setMarkedFree()).toEqual(['mon-0005', ...ZUBAT_SPARES.filter(id => id !== 'mon-0010')]);
        // Machop is nobody's spare, so the confirmation cannot promise one of each.
        expect(asked.map(a => a.oneOfEachStays)).toEqual([false]);
        expect(document.activeElement).toBe(pane().querySelector('.select-toggle'));
    });

    it('unmarks the spares and leaves a mark made by hand', async () => {
        await sevenZubats();
        await windowOf(COLS * 4);
        await selectMode();
        await pressCell(cell('mon-0005'));
        await pressDuplicates();
        await pressDuplicates();
        await pressDuplicates();
        expect(freeLabel()).toBe('Set free (1)');
        await toggleCheckbox('Duplicates');
        expect(isMarked('mon-0005')).toBe(true);
    });

    it('tells the confirm that one of each stays when every mark is a spare, and frees nobody on Keep', async () => {
        const asked = answerRelease(false);
        await sevenZubats();
        await selectMode();
        await pressDuplicates();
        await pressDuplicates();
        expect(await setMarkedFree()).toEqual([]);
        expect(asked).toHaveLength(1);
        expect(asked[0].oneOfEachStays).toBe(true);
        expect(asked[0].members).toHaveLength(6);
        expect(save.releaseFromRoster).not.toHaveBeenCalled();
        expect(freeLabel()).toBe('Set free (6)');

        // The seventh too: nobody of that kind would be left.
        await pressCell(cell('mon-0012'));
        await setMarkedFree();
        expect(asked[1].oneOfEachStays).toBe(false);
    });

    it('asks once when Set free is pressed twice', async () => {
        const asked = answerRelease(false);
        await selectMode();
        await pressCell(cell('mon-0005'));
        const free = pane().querySelector<HTMLButtonElement>('.free')!;
        free.click();
        free.click();
        await settle();
        expect(asked).toHaveLength(1);
    });

    it('says why when there is no spare duplicate to mark', async () => {
        await selectMode();
        await pressDuplicates();
        await pressDuplicates();
        expect(freeLabel()).toBe('Set free (0)');
        expect(noticeText()).toBe(enText('story.register.free.select_duplicates_none'));
        expect(duplicatesLabel()).toBe('Select all duplicates');
    });

    // ─── helpers that need the DOM above ───

    /** Down off the page's last row, in `column`. */
    async function turnPageDown(column = 0): Promise<void> {
        const rows = boxRows();
        const lastRow = rows[rows.length - 1];
        const cells = [...lastRow.querySelectorAll<HTMLElement>('.icon')];
        const from = cells[Math.min(column, cells.length - 1)];
        from.focus();
        press(from, 'ArrowDown');
        await settle();
    }
});
