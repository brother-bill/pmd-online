import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import {
    PartySessionService,
    type WorldSessionState,
} from '../../../services/party-session.service';
import { ChatService } from '../../../services/chat.service';
import { WorldDirectoryService } from '../../../services/world-directory.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { partyTag } from '../../../lib/party-tag';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import {
    PartyInviteService,
    type PartyInviteOutcome,
} from '../../../services/party-invite.service';
import { WorldRosterDialogComponent } from './world-roster-dialog.component';

/**
 * The world roster dialog: the rows a player reads (where, the tag, "Your
 * party", muted) and the one control each stranger's row has, Mute & hide.
 * The row logic itself is `world-roster-rows.spec.ts`; this pins what reaches
 * the screen and what a press does.
 */

const TAG = partyTag('QK7PW3');

class FakeSession {
    readonly worldState = signal<WorldSessionState>({ state: 'in' });
    readonly inWorld = signal(true);
    readonly worldId = signal<string | null>('zosma');
    readonly worldSelfId = signal<string | null>('me');
    readonly worldRoster = signal<WorldRosterEntry[]>([
        { id: 'me', alias: 'Quiet Eevee #0001', room: 'hub', pt: TAG },
        { id: 'mate', alias: 'Brave Charizard #4821', room: null, away: 'tiny-woods', pt: TAG },
        { id: 'home', alias: 'Calm Squirtle #0007', room: null },
        { id: 'x', alias: 'Bold Mudkip #0420', room: 'north' },
    ]);
    readonly peers = signal<{ peerId: string; wid?: string; name?: string; location?: string; placeKey?: string }[]>([
        { peerId: 'p1', wid: 'mate' },
    ]);
    readonly localPresence = signal<{ location?: string; placeKey?: string }>({ location: 'hub' });
    /** The Zosma row's reads (doc 50 §7a.2): the party is here, no move under way. */
    readonly partyWorld = signal<{ worldId: string; members: number } | null>({ worldId: 'zosma', members: 2 });
    readonly worldMove = signal<{ to: string; state: 'moving' | 'full' | 'failed' } | null>(null);
    joinWorld = vi.fn();
    moveWorld = vi.fn();
    leaveWorld = vi.fn();
}

class FakeChat {
    private readonly muted = signal(new Set<string>());
    isMuted(name: string): boolean {
        return this.muted().has(name);
    }
    toggleMute = vi.fn((name: string) => {
        const next = new Set(this.muted());
        if (next.has(name)) next.delete(name);
        else next.add(name);
        this.muted.set(next);
    });
}

class FakeInvites {
    readonly outcomes = signal<ReadonlyMap<string, PartyInviteOutcome>>(new Map());
    invite = vi.fn(async (id: string) => {
        this.outcomes.set(new Map([...this.outcomes(), [id, 'pending']]));
    });
}

async function setup() {
    const session = new FakeSession();
    const chat = new FakeChat();
    const invites = new FakeInvites();
    await TestBed.configureTestingModule({
        imports: [WorldRosterDialogComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: ChatService, useValue: chat },
            { provide: PartyInviteService, useValue: invites },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: WorldDirectoryService, useValue: { load: async () => null, worlds: signal(null), stale: signal(false) } },
            { provide: PmdAuthService, useValue: { isSignedIn: () => true } },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false, open: vi.fn() } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(WorldRosterDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rowOf = (alias: string) =>
        [...root.querySelectorAll<HTMLLIElement>('li.row')].find(li => li.textContent?.includes(alias))!;
    return { fixture, root, session, chat, invites, rowOf };
}

describe('WorldRosterDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists everyone, ourselves first, with where they are', async () => {
        const { root, rowOf } = await setup();
        const names = [...root.querySelectorAll('.name')].map(el => el.textContent?.trim());
        expect(names).toEqual(['Quiet Eevee #0001', 'Brave Charizard #4821', 'Bold Mudkip #0420', 'Calm Squirtle #0007']);
        expect(rowOf('Quiet Eevee').querySelector('.where')?.textContent).toContain('story.party.location.hub');
        expect(rowOf('Bold Mudkip').querySelector('.where')?.textContent).toContain('story.party.location.north');
        expect(rowOf('Brave Charizard').querySelector('.where')?.textContent).toContain(
            'story.zosma.roster.away {"dungeon":"Tiny Woods"}',
        );
        expect(rowOf('Calm Squirtle').querySelector('.where')?.textContent).toContain('story.zosma.roster.home');
    });

    it('names a party-mate by the team name their party presence carries (owner, 2026-12-04)', async () => {
        const { fixture, root, session, rowOf } = await setup();
        session.peers.set([{ peerId: 'p1', wid: 'mate', name: 'Eternal Dawn' }]);
        fixture.detectChanges();
        const names = [...root.querySelectorAll('.name')].map(el => el.textContent?.trim());
        expect(names).toEqual(['Quiet Eevee #0001', 'Eternal Dawn', 'Bold Mudkip #0420', 'Calm Squirtle #0007']);
        expect(rowOf('Eternal Dawn').textContent).toContain('story.zosma.roster.your-party');
        // The name Zosma knows them by (their display name) is the row's
        // second line, under the team name (Discord 2026-12-19); nobody
        // else's row has one.
        const shown = [...root.querySelectorAll('.display-name')].map(el => el.textContent?.trim());
        expect(shown).toEqual(['story.zosma.roster.display-name {"name":"Brave Charizard #4821"}']);
        expect(rowOf('Eternal Dawn').querySelector('.display-name')).not.toBeNull();
    });

    it('shows no second line while a party-mate has no team name in hand', async () => {
        const { root } = await setup();
        expect(root.querySelector('.display-name')).toBeNull();
    });

    it('shows the party tag in words, with the coloured shape as decoration', async () => {
        const { rowOf } = await setup();
        const tag = rowOf('Brave Charizard').querySelector('.tag')!;
        expect(tag.textContent).toContain('story.zosma.roster.tag');
        expect(tag.querySelector('.tag-shape')?.getAttribute('aria-hidden')).toBe('true');
        expect(rowOf('Calm Squirtle').querySelector('.tag')).toBeNull();
    });

    it('says "Staff" in words on the row of a player wearing the owner-granted helper badge (#5812)', async () => {
        const { fixture, session, rowOf } = await setup();
        session.worldRoster.set(session.worldRoster().map(e => (e.id === 'x' ? { ...e, helper: 1 as const } : e)));
        fixture.detectChanges();
        expect(rowOf('Bold Mudkip').querySelector('.helper')?.textContent?.trim()).toBe('story.zosma.roster.helper');
        expect(rowOf('Calm Squirtle').querySelector('.helper')).toBeNull();
    });

    it('marks ourselves and our party, and offers neither a Mute & hide', async () => {
        const { rowOf } = await setup();
        expect(rowOf('Quiet Eevee').textContent).toContain('story.zosma.roster.you');
        expect(rowOf('Brave Charizard').textContent).toContain('story.zosma.roster.your-party');
        expect(rowOf('Bold Mudkip').textContent).not.toContain('story.zosma.roster.your-party');
        expect(rowOf('Quiet Eevee').querySelector('.mute')).toBeNull();
        expect(rowOf('Brave Charizard').querySelector('.mute')).toBeNull();
    });

    it('mutes and hides a stranger by their pseudonym, and says so', async () => {
        const { fixture, chat, rowOf } = await setup();
        const button = rowOf('Bold Mudkip').querySelector<HTMLButtonElement>('button.mute')!;
        expect(button.getAttribute('aria-pressed')).toBe('false');
        expect(button.getAttribute('aria-label')).toContain('Bold Mudkip #0420');

        button.click();
        fixture.detectChanges();
        expect(chat.toggleMute).toHaveBeenCalledWith('Bold Mudkip #0420');
        const muted = rowOf('Bold Mudkip');
        expect(muted.classList).toContain('muted');
        expect(muted.textContent).toContain('story.zosma.roster.muted');
        expect(muted.querySelector('button.mute')?.getAttribute('aria-pressed')).toBe('true');

        muted.querySelector<HTMLButtonElement>('button.mute')!.click();
        fixture.detectChanges();
        expect(rowOf('Bold Mudkip').classList).not.toContain('muted');
    });

    it('offers Invite on a stranger, and none on ourselves or our party', async () => {
        const { rowOf } = await setup();
        const button = rowOf('Bold Mudkip').querySelector<HTMLButtonElement>('button.invite')!;
        expect(button.textContent).toContain('story.zosma.invite.button');
        expect(button.getAttribute('aria-label')).toContain('Bold Mudkip #0420');
        expect(rowOf('Quiet Eevee').querySelector('.invite')).toBeNull();
        expect(rowOf('Brave Charizard').querySelector('.invite')).toBeNull();
    });

    it('takes Invite away from a row the moment it is muted', async () => {
        const { fixture, rowOf } = await setup();
        rowOf('Bold Mudkip').querySelector<HTMLButtonElement>('button.mute')!.click();
        fixture.detectChanges();
        expect(rowOf('Bold Mudkip').querySelector('.invite')).toBeNull();
    });

    it('invites that row\'s world peer, and reads the answer on the row', async () => {
        const { fixture, invites, rowOf } = await setup();
        rowOf('Bold Mudkip').querySelector<HTMLButtonElement>('button.invite')!.click();
        fixture.detectChanges();
        expect(invites.invite).toHaveBeenCalledWith('x');
        const row = rowOf('Bold Mudkip');
        expect(row.querySelector('button.invite')?.getAttribute('aria-disabled')).toBe('true');
        const status = row.querySelector('.invite-status')!;
        expect(status.getAttribute('role')).toBe('status');
        expect(status.textContent).toContain('story.zosma.invite.status.pending {"name":"Bold Mudkip #0420"}');

        const said: Record<PartyInviteOutcome, string> = {
            pending: 'status.pending',
            joined: 'status.joined',
            declined: 'status.declined',
            busy: 'status.busy',
            full: 'status.full',
            'no-answer': 'status.no-answer',
        };
        for (const [outcome, key] of Object.entries(said)) {
            invites.outcomes.set(new Map([['x', outcome as PartyInviteOutcome]]));
            fixture.detectChanges();
            expect(rowOf('Bold Mudkip').querySelector('.invite-status')?.textContent).toContain(`story.zosma.invite.${key}`);
        }
        expect(rowOf('Calm Squirtle').querySelector('.invite-status')).toBeNull();
    });

    it('says, when it lists only you, who shows up here and how to play with a friend (owner 2026-12-02)', async () => {
        const { fixture, root, session } = await setup();
        expect(root.querySelector('.only-you')).toBeNull();
        session.worldRoster.set([{ id: 'me', alias: 'Quiet Eevee #0001', room: 'hub', pt: TAG }]);
        session.peers.set([]);
        fixture.detectChanges();
        expect(root.querySelectorAll('li.row')).toHaveLength(1);
        expect(root.querySelector('.only-you')?.textContent?.trim()).toBe('story.zosma.roster.only-you');
    });

    it('says how to see anyone when not in a world', async () => {
        const { fixture, root, session } = await setup();
        session.inWorld.set(false);
        session.worldState.set({ state: 'off' });
        fixture.detectChanges();
        expect(root.querySelector('li.row')).toBeNull();
        expect(root.querySelector('.notice')?.textContent).toContain('story.zosma.roster.not-in');
    });

    it('names a room this build does not list (a region room) without crashing or showing the key', async () => {
        const { fixture, session, rowOf } = await setup();
        session.worldRoster.set([
            ...session.worldRoster(),
            { id: 'r', alias: 'Keen Lotad #0101', room: 'region:the-sealed-coast' } as unknown as WorldRosterEntry,
            { id: 'q', alias: 'Odd Natu #0102', room: 'region:nowhere' } as unknown as WorldRosterEntry,
        ]);
        fixture.detectChanges();
        expect(rowOf('Keen Lotad').querySelector('.where')?.textContent?.trim()).toBe(
            'dungeon_select.region.the-sealed-coast.name',
        );
        expect(rowOf('Odd Natu').querySelector('.where')?.textContent?.trim()).toBe('story.zosma.roster.exploring');
    });

    it('reads a party-mate or ourselves in a zone as away, not at home', async () => {
        const { fixture, session, rowOf } = await setup();
        session.worldRoster.set([
            { id: 'me', alias: 'Quiet Eevee #0001', room: null, pt: TAG },
            { id: 'mate', alias: 'Brave Charizard #4821', room: null, pt: TAG },
            { id: 'home', alias: 'Calm Squirtle #0007', room: null },
        ]);
        session.localPresence.set({ location: 'zone' });
        session.peers.set([{ peerId: 'p1', wid: 'mate', location: 'zone', placeKey: 'the-sealed-coast' }]);
        fixture.detectChanges();
        expect(rowOf('Quiet Eevee').querySelector('.where')?.textContent).toContain(
            'story.zosma.roster.away {"dungeon":"story.party.location.zone"}',
        );
        expect(rowOf('Brave Charizard').querySelector('.where')?.textContent).toContain(
            'story.zosma.roster.away {"dungeon":"dungeon_select.region.the-sealed-coast.name"}',
        );
        expect(rowOf('Brave Charizard').querySelector('.where')?.textContent).not.toContain('story.zosma.roster.home');
        // A stranger's entry says nothing more than "no room", so it stays home.
        expect(rowOf('Calm Squirtle').querySelector('.where')?.textContent).toContain('story.zosma.roster.home');
    });
});
