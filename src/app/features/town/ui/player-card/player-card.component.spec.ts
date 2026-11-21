import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PlayerProfileStats, WorldPlayerRelation } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { AssetService } from '../../../../core/services/asset.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, type InputDevice } from '../../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { FriendsService, type FriendsActionResult } from '../../../multiplayer/services/friends.service';
import {
    PlayerProfileService,
    type WorldPeerProfile,
    type WorldPeerProfileResult,
} from '../../../multiplayer/services/player-profile.service';
import { PlayerCardService, type PlayerCardOpenedBy } from '../../services/player-card/player-card.service';
import type { PlayerCardTarget } from '../../services/player-card/player-card-target';
import { PLAYER_CARD_PAD_CLOSE, PlayerCardComponent } from './player-card.component';
import { playerCardLevel, playerCardStatRows, playerCardTeamLine } from './player-card.model';

/**
 * The player card (parent #4541): what it shows for each kind of peer, what
 * it offers, and how it closes. The seam it draws from is the REAL
 * `PlayerCardService`; the server's answer (`PlayerProfileService.load`) is
 * stubbed per case.
 */

const STATS: PlayerProfileStats = { leaderLevel: 31, dungeonsCleared: 1204, registered: 87, joinedAt: '2026-03-14T10:00:00.000Z' };
const NO_STATS: PlayerProfileStats = { leaderLevel: null, dungeonsCleared: null, registered: null, joinedAt: null };

const target = (extra: Partial<PlayerCardTarget> = {}, presence: Partial<PlayerCardTarget['presence']> = {}): PlayerCardTarget => ({
    peerId: 'w-stranger',
    worldPeerId: 'w-stranger',
    figure: null,
    ...extra,
    presence: {
        name: 'Brave Charizard #4821', species: 'Charizard', shiny: false, accessories: [],
        badge: '', rankTier: 3, level: 24, ...presence,
    },
});

const profile = (extra: Partial<WorldPeerProfile> = {}): WorldPeerProfile => ({
    ok: true,
    card: { teamName: 'Team Blaze', alias: 'Brave Charizard #4821', aliasAvatar: 'Charizard', leaderSpecies: 'Charizard', rankTier: 3 },
    stats: STATS,
    relation: 'none',
    requestId: null,
    token: 'card.tok.en',
    ...extra,
});

interface Setup {
    profile?: WorldPeerProfileResult;
    portraitTouch?: boolean;
    portrait?: boolean;
}

async function setup(options: Setup = {}) {
    const load = vi.fn(async (_id: string): Promise<WorldPeerProfileResult> => options.profile ?? { ok: false, reason: 'signed-out' });
    const forget = vi.fn();
    const pad = new Subject<LibGamepadButtonEvent>();
    const registerAction = vi.fn();
    const unregisterAction = vi.fn();
    const device = signal<InputDevice>('keyboard');
    const dialogsOpen = signal(false);
    const portraitTouch = signal(options.portraitTouch ?? false);
    const sendToWorldPeer = vi.fn(async (): Promise<FriendsActionResult> => ({ code: 'success', key: 'story.friends.outcome.success' }));
    const portraits = {
        getManifest: vi.fn(async () =>
            options.portrait ? { variants: new Proxy({}, { get: () => ({ traits: ['Normal'] }) }) } : null),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn(() => 'https://cdn.test/portrait.png'),
    };
    await TestBed.configureTestingModule({
        imports: [PlayerCardComponent],
        providers: [
            { provide: PlayerProfileService, useValue: { load, forget } },
            { provide: PortraitLoaderService, useValue: portraits },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${Object.values(params).join(' ')}` : key,
                    getCurrentLang: () => 'en',
                },
            },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen } },
            { provide: InputDeviceService, useValue: { device, padGlyph: () => 'Ⓑ' } },
            { provide: LibGamepadService, useValue: { registerAction, unregisterAction, buttonEvents: () => pad.asObservable() } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: portraitTouch } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(true), user: signal({ id: 1 }) } },
            {
                provide: FriendsService,
                useValue: {
                    friends: signal(null), incoming: signal(null), outgoing: signal(null), unknown: signal(true),
                    busy: signal([]), isWorldBusy: () => false, isRequestBusy: () => false,
                    sendToWorldPeer, accept: vi.fn(), decline: vi.fn(), send: vi.fn(),
                },
            },
        ],
    }).compileComponents();
    const card = TestBed.inject(PlayerCardService);
    const fixture: ComponentFixture<PlayerCardComponent> = TestBed.createComponent(PlayerCardComponent);
    fixture.detectChanges();

    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    const open = async (subject: PlayerCardTarget = target(), openedBy: PlayerCardOpenedBy = 'pointer') => {
        const opening = card.open(subject, openedBy);
        await settle();
        return opening;
    };
    const popover = () => document.querySelector<HTMLElement>('lib-game-popover.player-card');
    const text = () => popover()?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const buttons = () => [...(popover()?.querySelectorAll('button') ?? [])].map(b => b.textContent!.replace(/\s+/g, ' ').trim());
    const closeButton = () => popover()?.querySelector<HTMLButtonElement>('button.close') ?? null;
    const padAction = () => registerAction.mock.calls[0][0] as string;
    const sendPad = async (type: 'down' | 'up', device = LibGamepadInputDevice.GAMEPAD) => {
        pad.next({ type, action: padAction(), button: PLAYER_CARD_PAD_CLOSE, device, timestamp: 0 });
        await settle();
    };
    return {
        fixture, card, load, forget, open, settle, popover, text, buttons, closeButton, sendPad,
        registerAction, unregisterAction, device, dialogsOpen, portraitTouch, sendToWorldPeer, portraits,
    };
}

describe('PlayerCardComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('draws nothing with no card up', async () => {
        const { popover } = await setup();
        expect(popover()).toBeNull();
    });

    describe('a guest peer, or one with no world between us', () => {
        it('a signed-out answer: their presence alone, no friend control, no records', async () => {
            const h = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await h.open();
            expect(h.load).toHaveBeenCalledWith('w-stranger');
            expect(h.popover()!.querySelector('h2')!.textContent!.trim()).toBe('Brave Charizard #4821');
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
            expect(h.popover()!.querySelector('.team')).toBeNull();
            expect(h.buttons()).toEqual(['story.player-card.close']);
            // The presence's rank and level still show.
            expect(h.text()).toContain('story.player-card.level 24');
        });

        it('a pure-P2P party-mate: the server is never asked, and nothing is offered', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target({ peerId: 'party-1', worldPeerId: null }, { name: 'Team Ember' }));
            expect(h.load).not.toHaveBeenCalled();
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
        });

        it('an unavailable or rate-limited answer offers nothing either', async () => {
            for (const answer of [{ ok: false, reason: 'unavailable' }, { ok: false, reason: 'rate-limited', retryAt: 1 }] as const) {
                const h = await setup({ profile: answer });
                await h.open();
                expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
                expect(h.popover()!.querySelector('.stats')).toBeNull();
                TestBed.resetTestingModule();
                document.body.innerHTML = '';
            }
        });
    });

    describe('a stranger with a card', () => {
        it('shows their team name under the pseudonym, their records, and Add friend', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            const root = h.popover()!;
            expect(root.getAttribute('role')).toBe('dialog');
            expect(root.getAttribute('aria-labelledby')).toBe(root.querySelector('h2')!.id);
            expect(root.querySelector('.team')!.textContent!.trim()).toBe('story.player-card.team Team Blaze');
            const rows = [...root.querySelectorAll('.stat')].map(
                row => `${row.querySelector('dt')!.textContent!.trim()} ${row.querySelector('dd')!.textContent!.trim()}`,
            );
            expect(rows).toEqual([
                'story.player-card.stat.dungeons-cleared 1,204',
                'story.player-card.stat.registered 87',
                'story.player-card.stat.joined March 2026',
            ]);
            expect(root.querySelector('app-friend-action')).not.toBeNull();
            expect(h.buttons()).toEqual(['story.friends.action.add', 'story.player-card.close']);
        });

        it.each<[WorldPlayerRelation, number | null, string[], string | null]>([
            ['none', null, ['story.friends.action.add', 'story.player-card.close'], null],
            ['friend', null, ['story.player-card.close'], 'story.friends.action.friends'],
            ['outgoing', 9, ['story.player-card.close'], 'story.friends.action.sent'],
            ['incoming', 9, ['story.friends.action.accept', 'story.friends.action.decline', 'story.player-card.close'], null],
            ['self', null, ['story.player-card.close'], null],
        ])('relation %s: offers what that relation allows', async (relation, requestId, expected, status) => {
            const h = await setup({ profile: profile({ relation, requestId }) });
            await h.open();
            expect(h.buttons()).toEqual(expected);
            const shown = h.popover()!.querySelector('app-friend-action .status')?.textContent?.trim() ?? null;
            expect(shown).toBe(status);
        });

        it('speaks the friend outcome in its one polite live region, there from the first frame', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            const live = h.popover()!.querySelectorAll('[role="status"]');
            expect(live).toHaveLength(1);
            expect(live[0].textContent!.trim()).toBe('');
            h.popover()!.querySelector<HTMLButtonElement>('app-friend-action button')!.click();
            await h.settle();
            expect(h.sendToWorldPeer).toHaveBeenCalledWith('card.tok.en');
            expect(h.popover()!.querySelector('[role="status"]')).toBe(live[0]);
            expect(live[0].textContent!.trim()).toBe('story.friends.outcome.success');
            // The relation moved, so the cached card is dropped for the next open.
            expect(h.forget).toHaveBeenCalledWith('w-stranger');
        });

        it('hides every null record, and the record list with them', async () => {
            const h = await setup({ profile: profile({ stats: NO_STATS }) });
            await h.open();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
            // The friend action is still there: it rides the card, not the records.
            expect(h.popover()!.querySelector('app-friend-action')).not.toBeNull();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const some = await setup({ profile: profile({ stats: { ...NO_STATS, registered: 4 } }) });
            await some.open();
            const rows = [...some.popover()!.querySelectorAll('.stat dt')].map(dt => dt.textContent!.trim());
            expect(rows).toEqual(['story.player-card.stat.registered']);
        });

        it('a party-mate in the world: their team name is the heading already, so it is not repeated', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target({ peerId: 'party-1', worldPeerId: 'w-1' }, { name: 'Team Blaze' }));
            expect(h.load).toHaveBeenCalledWith('w-1');
            expect(h.popover()!.querySelector('.team')).toBeNull();
            expect(h.popover()!.querySelector('app-friend-action')).not.toBeNull();
        });

        it('an answer that lands after the card moved to someone else is dropped', async () => {
            let answer!: (result: WorldPeerProfileResult) => void;
            const h = await setup();
            h.load.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
            await h.open();
            await h.open(target({ peerId: 'party-1', worldPeerId: null }, { name: 'Team Ember' }));
            answer(profile());
            await h.settle();
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
        });
    });

    describe('the figure', () => {
        it("is the map's snapshot when there is one", async () => {
            const h = await setup({ portrait: true });
            await h.open(target({ figure: 'data:image/png;base64,AAAA' }));
            const img = h.popover()!.querySelector<HTMLImageElement>('.figure img')!;
            expect(img.getAttribute('src')).toBe('data:image/png;base64,AAAA');
            expect(img.classList).toContain('figure-art');
        });

        it('is the species portrait while there is no snapshot', async () => {
            const h = await setup({ portrait: true });
            await h.open();
            expect(h.popover()!.querySelector<HTMLImageElement>('.figure img.portrait')!.getAttribute('src'))
                .toBe('https://cdn.test/portrait.png');
            // …and the snapshot replaces it when the map has drawn it.
            h.card.setFigure(h.card.opening(), 'data:image/png;base64,BBBB');
            await h.settle();
            expect(h.popover()!.querySelector('.figure img')!.getAttribute('src')).toBe('data:image/png;base64,BBBB');
        });

        it('with no portrait either: the art note, never a placeholder picture', async () => {
            const h = await setup({ portrait: false });
            // A species with no sprites and no portrait reads "No art yet".
            await h.open(target({}, { species: 'NotASpeciesAtAll' }));
            expect(h.popover()!.querySelector('.figure img')).toBeNull();
            expect(h.popover()!.querySelector('app-species-art-note')!.textContent!.trim()).toBe('speciesArt.none');
            expect(h.popover()!.querySelector('.figure figcaption')!.textContent!.trim()).toBe('NotASpeciesAtAll');
        });
    });

    describe('focus and closing', () => {
        it('a pointer opening leaves focus with the game', async () => {
            const h = await setup();
            await h.open(target(), 'pointer');
            expect(h.popover()!.contains(document.activeElement)).toBe(false);
            expect(h.card.capturesInput()).toBe(false);
        });

        it('a key or pad opening moves focus in, and the card captures input', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(document.activeElement).toBe(h.closeButton());
            expect(h.card.capturesInput()).toBe(true);
        });

        it('Escape closes it and gives focus back to the game', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            h.closeButton()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
            expect(h.popover()).toBeNull();
            expect(document.activeElement).toBe(document.body);
            expect(h.card.capturesInput()).toBe(false);
        });

        it('pad B closes it, on the release, and gives focus back', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            await h.sendPad('down');
            expect(h.card.isOpen()).toBe(true);
            await h.sendPad('up');
            expect(h.card.isOpen()).toBe(false);
            expect(document.activeElement).toBe(document.body);
        });

        it('pad B leaves it up when it does not hold focus, or a dialog owns the pad', async () => {
            const h = await setup();
            await h.open(target(), 'pointer');
            await h.sendPad('down');
            await h.sendPad('up');
            expect(h.card.isOpen()).toBe(true);

            await h.open(target(), 'key');
            h.dialogsOpen.set(true);
            await h.sendPad('down');
            await h.sendPad('up');
            expect(h.card.isOpen()).toBe(true);
        });

        it('a B the keyboard sent is not the pad', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            await h.sendPad('down', LibGamepadInputDevice.KEYBOARD);
            await h.sendPad('up', LibGamepadInputDevice.KEYBOARD);
            expect(h.card.isOpen()).toBe(true);
        });

        it('the Close button closes it', async () => {
            const h = await setup();
            await h.open(target(), 'pointer');
            h.closeButton()!.click();
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
        });

        it('focus leaving the card stops it capturing input', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(h.card.capturesInput()).toBe(true);
            h.closeButton()!.blur();
            await h.settle();
            expect(h.card.capturesInput()).toBe(false);
            expect(h.card.isOpen()).toBe(true);
        });

        it('names the pad button on Close while a pad is in hand', async () => {
            const h = await setup();
            h.device.set('gamepad');
            await h.open();
            expect(h.closeButton()!.querySelector('.glyph[aria-hidden="true"]')!.textContent).toBe('Ⓑ');
        });

        it('lets go of its pad action when it goes', async () => {
            const h = await setup();
            const action = h.registerAction.mock.calls[0][0];
            h.fixture.destroy();
            expect(h.unregisterAction).toHaveBeenCalledWith(action);
        });
    });

    describe('where it stands', () => {
        it('at the ghost in client px, and where it was last seen when the ghost leaves the camera', async () => {
            const h = await setup();
            const opening = await h.open();
            h.card.setAnchor(opening, { left: 100, top: 200, right: 140, bottom: 260 });
            await h.settle();
            const root = h.popover()!;
            expect(root.classList).toContain('lib-game-popover--anchored');
            h.card.setAnchor(opening, null);
            await h.settle();
            expect(h.popover()!.classList).toContain('lib-game-popover--anchored');
        });

        it('on a portrait phone: a sheet in the band under the canvas, with its own Close', async () => {
            const h = await setup({ portraitTouch: true, profile: profile() });
            const opening = await h.open(target(), 'key');
            h.card.setAnchor(opening, { left: 100, top: 200, right: 140, bottom: 260 });
            await h.settle();
            const sheet = document.querySelector<HTMLElement>('.cdk-overlay-container .pmd-band-sheet-pane lib-game-popover.player-card');
            expect(sheet).not.toBeNull();
            expect(sheet!.classList).toContain('sheet');
            // Unanchored: the sheet docks itself.
            expect(sheet!.classList).not.toContain('lib-game-popover--anchored');
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).toBeNull();
            expect(sheet!.querySelector('button.close')).not.toBeNull();
            expect(sheet!.querySelector('app-friend-action')).not.toBeNull();
            sheet!.querySelector<HTMLButtonElement>('button.close')!.click();
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
            expect(document.querySelector('.pmd-band-sheet-pane lib-game-popover')).toBeNull();
        });

        it('turning the phone moves the card between the sheet and the anchor', async () => {
            const h = await setup();
            await h.open();
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).not.toBeNull();
            h.portraitTouch.set(true);
            await h.settle();
            expect(document.querySelector('.pmd-band-sheet-pane lib-game-popover.sheet')).not.toBeNull();
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).toBeNull();
        });
    });
});

describe('player-card.model', () => {
    it('the level is the presence first, then the server, else none', () => {
        expect(playerCardLevel(target(), STATS)).toBe(24);
        expect(playerCardLevel(target({}, { level: null }), STATS)).toBe(31);
        expect(playerCardLevel(target({}, { level: null }), NO_STATS)).toBeNull();
        expect(playerCardLevel(target({}, { level: null }), null)).toBeNull();
    });

    it('the team line only says what the heading does not', () => {
        expect(playerCardTeamLine(target(), 'Team Blaze')).toBe('Team Blaze');
        expect(playerCardTeamLine(target({}, { name: 'Team Blaze' }), 'Team Blaze')).toBeNull();
        expect(playerCardTeamLine(target(), '')).toBeNull();
        expect(playerCardTeamLine(target(), null)).toBeNull();
    });

    it('records: a fixed order, nulls and an unreadable date left out', () => {
        expect(playerCardStatRows(null, 'en')).toEqual([]);
        expect(playerCardStatRows(NO_STATS, 'en')).toEqual([]);
        expect(playerCardStatRows({ ...NO_STATS, dungeonsCleared: 0, joinedAt: 'not a date' }, 'en')).toEqual([
            { key: 'story.player-card.stat.dungeons-cleared', value: '0' },
        ]);
    });
});
