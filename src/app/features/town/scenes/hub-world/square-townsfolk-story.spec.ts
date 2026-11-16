import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import type { PmdProfile } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { HubChatterService } from '../../../../core/services/story/hub-chatter.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { townsfolkInteractable, townsfolkLineSet } from './square-pois';
import type { SquareTownsfolk } from './square-pois';

/**
 * A townsfolk's line sets read the story the way the square does: a choice
 * recorded through `StoryStateService` reaches `townsfolkLineSet` through
 * `HubChatterService.conditions()`, the ambient chatter's own snapshot — the
 * real services over a save held in memory, nothing in between stubbed.
 */

/** A made-up neighbour, gated on the awakening's tone. Not a shipped row. */
const ROW: SquareTownsfolk = {
    id: 'psyduck',
    species: 'Psyduck',
    dexNo: 54,
    x: 0,
    y: 0,
    facing: 'down',
    response: {
        kind: 'talk',
        sets: [
            {
                requires: { choice: { id: 'act1.awakening', is: 'calm' } },
                lines: ['story.square.townsfolk.psyduck.3', 'story.square.townsfolk.psyduck.4'],
            },
            { lines: ['story.square.townsfolk.psyduck.1', 'story.square.townsfolk.psyduck.2'] },
        ],
    },
};

function setup() {
    let profile = { id: 'main', rankPoints: 0 } as PmdProfile;
    const save = {
        getProfile: async () => profile,
        getParty: async () => [{ id: 'r0', species: 'Pikachu' }],
        getRoster: async () => [],
        mutateProfile: async <T>(
            mutator: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T },
        ): Promise<T> => {
            const { patch, result } = mutator(profile);
            profile = { ...profile, ...patch };
            return result;
        },
        setStoryFlag: async () => undefined,
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: { snapshot: async () => ({}), record: async () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: ServerClock, useValue: { gameDay: () => '2026-10-13' } },
        ],
    });
    return { story: TestBed.inject(StoryStateService), chatter: TestBed.inject(HubChatterService) };
}

async function linesNow(chatter: HubChatterService): Promise<readonly string[]> {
    const def = townsfolkInteractable(ROW, townsfolkLineSet(ROW, await chatter.conditions()));
    return def.response.kind === 'talk' ? def.response.lines : [];
}

describe('square townsfolk line sets, against the story (owner brief 2026-10-13)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('speaks the gated set once StoryStateService holds the choice, the fallback before', async () => {
        const { story, chatter } = setup();
        expect(await linesNow(chatter)).toEqual(['story.square.townsfolk.psyduck.1', 'story.square.townsfolk.psyduck.2']);

        await story.setChoice('act1.awakening', 'calm');
        expect(await linesNow(chatter)).toEqual(['story.square.townsfolk.psyduck.3', 'story.square.townsfolk.psyduck.4']);
    });

    it('falls back when the recorded choice is a different one', async () => {
        const { story, chatter } = setup();
        await story.setChoice('act1.awakening', 'brave');
        expect(await linesNow(chatter)).toEqual(['story.square.townsfolk.psyduck.1', 'story.square.townsfolk.psyduck.2']);
    });

    it('bumps the story revision on every beat and choice written — the square re-picks on it', async () => {
        const { story } = setup();
        const before = story.revision();
        await story.setChoice('act1.awakening', 'calm');
        expect(story.revision()).toBe(before + 1);
        await story.markBeat('act1.lugia');
        expect(story.revision()).toBe(before + 2);
    });
});
