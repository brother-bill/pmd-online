import { signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { Provider } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import type { Friend, MarketPage, VaultItem, VaultResponse, Withdrawal } from '@singularity/pmd-contracts';
import { NEVER, Subject } from 'rxjs';
import { TradePostDialogComponent } from '../app/features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component';
import { MarketService } from '../app/features/town/services/market.service';
import { SaveService } from '../app/core/services/save/save.service';
import { VaultWithdrawalService } from '../app/features/town/services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../app/features/town/services/vault-withdrawal.service';
import { DialogService } from '../app/core/services/dialog/dialog.service';
import { StoryStateService } from '../app/features/story/services/story-state.service';
import { PortraitLoaderService } from '../app/shared/lib/portraits/portrait-loader.service';
import { FriendsService } from '../app/features/multiplayer/services/friends.service';
import { PmdAuthService } from '../app/core/services/auth/pmd-auth.service';
import { EN_PACK, enText } from './en-pack';

/**
 * The Trade Post rendered whole, for the shell's spec and each counter's.
 * A counter only exists inside the shell (the store and its state are the
 * shell's providers), so every one of them is asserted on the dialog a
 * player opens, against the REAL en.json: a renamed or dropped
 * `story.market.*` key fails there as well as in validate:story-keys.
 */

/** Minimal ngx-translate stand-in: real en.json strings, `{{x}}` params. */
export const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

export const emptyMarketPage: MarketPage = { items: [], nextCursor: null, hasMore: false };
export const emptyVault: VaultResponse = {
    items: [],
    pokemon: [],
    wallet: 0,
    frozen: false,
    serverTime: '2026-09-11T00:00:00.000Z',
};

/** A vault item row, as the server mints one from a board mission. */
export function vaultItem(id: number, itemId: string, qty: number): VaultItem {
    return {
        id,
        itemId,
        qty,
        provenance: {
            mint: {
                source: 'board' as const,
                sourceId: 'mission-1',
                dayKey: '2026-09-10',
                mintedFor: 7,
                at: '2026-09-10T00:00:00.000Z',
            },
            chain: [],
        },
        updatedAt: '2026-09-10T00:00:00.000Z',
    };
}

export function marketStub(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        signedIn: false,
        rateLimited: () => false,
        refusal: () => null,
        browse: async () => ({ data: emptyMarketPage, source: 'local' as const }),
        myListings: async () => ({ data: emptyMarketPage, source: 'local' as const }),
        vault: async () => ({ data: emptyVault, source: 'local' as const }),
        imports: async () => ({
            data: { dayKey: '', serverTime: '', rows: [] },
            source: 'local' as const,
        }),
        parcels: async () => ({ data: { inbox: [], outbox: [] }, source: 'local' as const }),
        ...overrides,
    };
}

/**
 * A counter's tab, by the words on it. The strip owns the ids now, so
 * nothing outside it should be spelling one out — and a label lookup fails
 * loudly on a renamed key, which an id never did.
 */
export function tab(element: HTMLElement, key: string): HTMLButtonElement {
    const label = enText(`story.market.tabs.${key}`);
    return [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        button => button.textContent!.trim() === label,
    )!;
}

/** Let the component's async loads settle, then re-render. */
export async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}

/** The withdrawal door: nothing to recover, and every delivery lands and is acked. */
export function withdrawalsStub(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        recover: async (): Promise<WithdrawalDelivery[]> => [],
        deliver: async (withdrawal: Withdrawal): Promise<WithdrawalDelivery> => ({
            withdrawal,
            outcome:
                withdrawal.payload.kind === 'poke'
                    ? { applied: true, kind: 'poke', amount: withdrawal.payload.poke, bankMoney: 0 }
                    : { applied: true, kind: 'item', itemId: 'reviver_seed', toBag: 1, toStorage: 0 },
            ack: { acked: true },
        }),
        ...overrides,
    };
}

/** A friend as `GET /pmd/friends` answers one. */
export function friend(userId: number, teamName: string, leaderSpecies: string | null = 'eevee'): Friend {
    return {
        userId,
        teamName,
        alias: `Brave Charizard #${userId}`,
        aliasAvatar: 'charizard',
        leaderSpecies,
        rankTier: 1,
        since: '2026-09-01T00:00:00.000Z',
    };
}

/**
 * The friends list the Parcels counter reads: the list (null while unknown),
 * whether a read is out, and a `refresh` spy. Never the real service, which
 * would call api-time.
 */
export interface FriendsStub {
    friends: WritableSignal<Friend[] | null>;
    loading: WritableSignal<boolean>;
    refresh: () => Promise<void>;
}

export function friendsStub(friends: Friend[] | null = [], loading = false): FriendsStub {
    return { friends: signal(friends), loading: signal(loading), refresh: async () => undefined };
}

/**
 * The account session's stand-in, shaped as CLAUDE.md's account-session notes
 * ask of one (`sessionStarted$` and `sessionChangedElsewhere$` as `NEVER`,
 * `whenSettled`), so nothing that reads it reaches a real session.
 */
export function authStub(userId: number | null = 7) {
    return {
        isSignedIn: signal(userId !== null),
        user: signal(userId === null ? null : { id: userId, email: '' }),
        accountVersion: 0,
        sessionStarted$: NEVER,
        sessionChangedElsewhere$: NEVER,
        signedOut$: NEVER,
        accountChangedElsewhere$: NEVER,
        signedOutOnPurpose: () => false,
        whenSettled: async () => undefined,
    };
}

/** What a counter reads beyond the Post itself: the friends list and the session. */
export interface RenderExtras {
    friends?: FriendsStub;
    auth?: ReturnType<typeof authStub>;
}

/**
 * `providers` go after the harness's own, so a spec can stage what it needs
 * on top (a `FakeMediaMatcher` for a phone held sideways). `extras` are the
 * Parcels counter's friends list and session, which default to a signed-in
 * player 7 with no friends.
 */
export async function render(
    market: ReturnType<typeof marketStub>,
    confirm = false,
    withdrawals: ReturnType<typeof withdrawalsStub> = withdrawalsStub(),
    rankPoints = 0,
    providers: readonly Provider[] = [],
    extras: RenderExtras = {},
): Promise<ComponentFixture<TradePostDialogComponent>> {
    configure(market, confirm, withdrawals, rankPoints, providers, extras);
    const fixture = TestBed.createComponent(TradePostDialogComponent);
    fixture.detectChanges();
    await flush(fixture);
    return fixture;
}

/** The TestBed every rendering of the Post shares; see `render`. */
function configure(
    market: ReturnType<typeof marketStub>,
    confirm: boolean,
    withdrawals: ReturnType<typeof withdrawalsStub>,
    rankPoints: number,
    providers: readonly Provider[],
    extras: RenderExtras,
): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        // TranslateModule for the shared pieces that translate through the
        // pipe (the step header, app-pmd-trade-summary), on the real pack.
        imports: [TradePostDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: MarketService, useValue: market },
            { provide: SaveService, useValue: { getProfile: async () => ({ rankPoints }) } },
            { provide: VaultWithdrawalService, useValue: withdrawals },
            {
                provide: DialogService,
                // `drivesInput` is what the shared tab strip asks before it
                // answers a shoulder or its keyboard pair, and `inputPane`
                // what a page key asks (PageOwnerService); a stub without
                // them throws out of a document listener, where nothing
                // catches. The dialog is the surface being driven.
                useValue: {
                    confirm: async () => confirm,
                    open: () => ({ closed: { subscribe: () => undefined } }),
                    claimInput: () => () => undefined,
                    drivesInput: () => true,
                    inputPane: () => document.body,
                    // The Market's icon grid hands an arrow past its edge
                    // to the dialog's walk.
                    walkFocus: () => undefined,
                    // The item shelf drops a held A as focus moves to its pane.
                    ignoreHeldConfirm: () => undefined,
                },
            },
            // The Market's Pokémon tiles look their portraits up; no CDN
            // here, so every species has none (the tile's "?").
            {
                provide: PortraitLoaderService,
                useValue: {
                    getManifest: async () => null,
                    preloadTraits: async () => undefined,
                    buildImageUrl: () => '',
                },
            },
            { provide: StoryStateService, useValue: { speciesName: (s: string) => s } },
            // The Parcels counter names teams from the friends list and says
            // the player's own Player ID from the session.
            { provide: FriendsService, useValue: extras.friends ?? friendsStub() },
            { provide: PmdAuthService, useValue: extras.auth ?? authStub() },
            { provide: TranslationService, useValue: transStub },
            ...providers,
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
}

/**
 * The Post opened the way the game opens it: through the REAL
 * `DialogService`, in a CDK pane. `render` stubs the service, which is right
 * for what a counter shows and wrong for its keys: the service's
 * capture-phase keydown listener (the dialog's arrow walk) sees every key
 * before a widget in the pane does, so a spec about which control an arrow
 * reaches has to have it there. The pad is a `Subject` (`pad`), sound is
 * silent, and `offsetParent` follows the parent, because jsdom pins it to
 * null and the walk counts only controls that have one (dialog.service.spec.ts,
 * `makeElementsVisible`). Call `close()` in an `afterEach`.
 */
export async function openInDialogPane(
    market: ReturnType<typeof marketStub>,
    extras: RenderExtras = {},
): Promise<DialogPaneHarness> {
    const pad = new Subject<{ action: string; type: 'down' | 'up' }>();
    configure(market, false, withdrawalsStub(), 0, [
        DialogService,
        {
            provide: LibGamepadService,
            useValue: {
                registerAction: () => undefined,
                unregisterAction: () => undefined,
                armConfirmGrace: () => undefined,
                buttonEvents: () => pad.asObservable(),
            },
        },
        { provide: LibSoundFxService, useValue: { play: () => undefined } },
    ], extras);
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    const dialogs = TestBed.inject(DialogService);
    dialogs.open(TradePostDialogComponent);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            TestBed.tick();
        }
    };
    await settle();
    const pane = document.querySelector<HTMLElement>('cdk-dialog-container')!;
    return {
        pane,
        settle,
        pad: action => pad.next({ action, type: 'down' }),
        close: () => {
            dialogs.closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
            if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
            else delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
        },
    };
}

/** What `openInDialogPane` hands back. */
export interface DialogPaneHarness {
    /** The dialog's CDK container, the pane the dialog's walk is scoped to. */
    readonly pane: HTMLElement;
    /** Let the async loads land and render. */
    settle(): Promise<void>;
    /** A pad button pressed down, by the dialog bridge's action name (`pmdDialogRight`). */
    pad(action: string): void;
    close(): void;
}

/** Render the Post and open one counter's tab. */
export async function renderTab(
    key: string,
    market: ReturnType<typeof marketStub>,
    confirm = false,
    withdrawals: ReturnType<typeof withdrawalsStub> = withdrawalsStub(),
    rankPoints = 0,
    extras: RenderExtras = {},
): Promise<{ fixture: ComponentFixture<TradePostDialogComponent>; element: HTMLElement }> {
    const fixture = await render(market, confirm, withdrawals, rankPoints, [], extras);
    const element = fixture.nativeElement as HTMLElement;
    if (key !== 'market') {
        tab(element, key).click();
        await flush(fixture);
    }
    return { fixture, element };
}
