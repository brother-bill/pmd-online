import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    PartySessionService,
    type WorldSessionState,
} from '../../../../core/services/party/party-session.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { WorldDirectoryService } from '../../../../core/services/world/world-directory.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { partyTag } from '../../../lib/multiplayer/party-tag';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import {
    PartyInviteService,
    type PartyInviteOutcome,
} from '../../../../core/services/party/party-invite.service';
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
    readonly peers = signal([{ peerId: 'p1', wid: 'mate' }]);
    joinWorld = vi.fn();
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
            { provide: WorldDirectoryService, useValue: { load: async () => null } },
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
        const aliases = [...root.querySelectorAll('.alias')].map(el => el.textContent?.trim());
        expect(aliases).toEqual(['Quiet Eevee #0001', 'Brave Charizard #4821', 'Bold Mudkip #0420', 'Calm Squirtle #0007']);
        expect(rowOf('Quiet Eevee').querySelector('.where')?.textContent).toContain('story.party.location.hub');
        expect(rowOf('Bold Mudkip').querySelector('.where')?.textContent).toContain('story.party.location.north');
        expect(rowOf('Brave Charizard').querySelector('.where')?.textContent).toContain(
            'story.zosma.roster.away {"dungeon":"Tiny Woods"}',
        );
        expect(rowOf('Calm Squirtle').querySelector('.where')?.textContent).toContain('story.zosma.roster.home');
    });

    it('shows the party tag in words, with the coloured shape as decoration', async () => {
        const { rowOf } = await setup();
        const tag = rowOf('Brave Charizard').querySelector('.tag')!;
        expect(tag.textContent).toContain('story.zosma.roster.tag');
        expect(tag.querySelector('.tag-shape')?.getAttribute('aria-hidden')).toBe('true');
        expect(rowOf('Calm Squirtle').querySelector('.tag')).toBeNull();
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

    it('says how to see anyone when not in a world', async () => {
        const { fixture, root, session } = await setup();
        session.inWorld.set(false);
        session.worldState.set({ state: 'off' });
        fixture.detectChanges();
        expect(root.querySelector('li.row')).toBeNull();
        expect(root.querySelector('.notice')?.textContent).toContain('story.zosma.roster.not-in');
    });
});
