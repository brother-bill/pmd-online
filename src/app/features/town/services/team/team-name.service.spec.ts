import { TestBed } from '@angular/core/testing';
import { TeamNameService } from './team-name.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { HomeService } from '../../../home/services/home.service';
import type { PmdProfile } from '../../../../core/services/database/database.service';
import type { ProfileMutation } from '../../../../core/services/save/save.service';
import { DEFAULT_TEAM_NAME, TEAM_NAMED_FLAG } from '../../../../shared/lib/team/team-name';

/**
 * The one writer of `teamName`: what it refuses, the one write it makes,
 * and the two it tells — the published home and the sync checkpoint.
 * Presence and chat follow the profile document themselves
 * (`SaveService.profileChanges`; chat.service.spec, party-session-identity.spec).
 */
function harness(profile: Partial<PmdProfile> = {}) {
    let saved: PmdProfile = {
        id: 'main',
        teamName: DEFAULT_TEAM_NAME,
        money: 0,
        rankPoints: 0,
        storyFlags: { 'act1-awakening': true },
        updatedAt: '',
        ...profile,
    };
    const writes: Partial<PmdProfile>[] = [];
    const save = {
        getProfile: async () => saved,
        mutateProfile: async <T>(mutate: (current: PmdProfile) => ProfileMutation<T>) => {
            const { patch, result } = mutate(saved);
            writes.push(patch);
            saved = { ...saved, ...patch };
            return result;
        },
        setStoryFlag: async (flag: string, value = true) => {
            writes.push({ storyFlags: { ...saved.storyFlags, [flag]: value } });
            saved = { ...saved, storyFlags: { ...saved.storyFlags, [flag]: value } };
        },
    };
    const sync = { markDirty: vi.fn() };
    const homes = { markDirty: vi.fn() };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: sync },
            { provide: HomeService, useValue: homes },
        ],
    });
    return {
        service: TestBed.inject(TeamNameService),
        saved: () => saved,
        writes,
        sync,
        homes,
    };
}

describe('TeamNameService', () => {
    it('saves the cleaned name and answers the prompt in ONE write, keeping the other flags', async () => {
        const h = harness();
        expect(await h.service.needsPrompt()).toBe(true);
        expect(await h.service.rename('  Team   Charm ')).toEqual({ ok: true, name: 'Team Charm' });
        expect(h.writes).toEqual([
            { teamName: 'Team Charm', storyFlags: { 'act1-awakening': true, [TEAM_NAMED_FLAG]: true } },
        ]);
        expect(await h.service.current()).toBe('Team Charm');
        expect(await h.service.needsPrompt()).toBe(false);
    });

    it('tells the sync checkpoint and the published home', async () => {
        const h = harness();
        await h.service.rename('Team Charm');
        expect(h.sync.markDirty).toHaveBeenCalledTimes(1);
        expect(h.homes.markDirty).toHaveBeenCalledTimes(1);
    });

    it('writes nothing and tells nobody when the name is refused', async () => {
        const h = harness();
        expect(await h.service.rename('   ')).toEqual({ ok: false, reason: 'empty' });
        expect(await h.service.rename('x'.repeat(33))).toEqual({ ok: false, reason: 'long' });
        expect(await h.service.rename('Team Fuck')).toEqual({ ok: false, reason: 'filtered' });
        expect(h.writes).toEqual([]);
        expect(h.sync.markDirty).not.toHaveBeenCalled();
        expect(h.homes.markDirty).not.toHaveBeenCalled();
    });

    it('keeping the default answers the prompt and leaves the name alone', async () => {
        const h = harness();
        await h.service.keepDefault();
        expect(h.saved().teamName).toBe(DEFAULT_TEAM_NAME);
        expect(await h.service.needsPrompt()).toBe(false);
        expect(h.sync.markDirty).not.toHaveBeenCalled();
    });

    it('does not prompt a team that already has a name of its own', async () => {
        const h = harness({ teamName: 'Team Charm', storyFlags: {} });
        expect(await h.service.needsPrompt()).toBe(false);
    });
});
