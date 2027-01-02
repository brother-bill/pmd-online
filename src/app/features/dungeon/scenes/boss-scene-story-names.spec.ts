import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../core/services/save/save.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import type { StoryScript } from '../../story/lib/story-script';
import { StoryStateService } from '../../story/services/story-state.service';
import { DungeonScene } from './dungeon.scene';

/**
 * A boss scene says the story's own two names (owner 2027-01-02), and in a
 * shared one each client builds its script from its own save: two players
 * with the same leader read two different names, and neither is told the
 * other's.
 */

const trans = { instant: (key: string, params?: Record<string, string>) => (key === 'line' ? `${params?.['player']} and ${params?.['partner']}` : key) };
const member = (id: string, species: string, dexNo: number, partySlot: number, nickname?: string) =>
    ({ id, species, dexNo, partySlot, moves: [], recruitedAt: `2026-12-0${dexNo % 9}`, ...(nickname ? { nickname } : {}) }) as unknown as PmdRosterEntry;

/** One client on the boss floor: its own save, and Lucario leading. */
function client(roster: PmdRosterEntry[], names?: { player?: string; partner?: string }): Promise<StoryScript> {
    TestBed.resetTestingModule();
    const profile = { heroRosterId: 'hero', partnerRosterId: 'pick', story: { beats: {}, choices: {}, witnessed: {}, ...(names ? { names } : {}) } };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { getProfile: async () => profile, getRoster: async () => roster, mutateProfile: async () => undefined } },
            { provide: UnlockLedgerStore, useValue: {} },
            { provide: TranslationService, useValue: { instant: (key: string) => key.replace(/^species\./, '') } },
        ],
    });
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        storyState: TestBed.inject(StoryStateService),
        trans,
        leaderEntry: roster.find(entry => entry.partySlot === 0),
        currentPokemonId: '0448',
    }) as { buildDungeonStoryScript(): Promise<StoryScript> };
    return scene.buildDungeonStoryScript();
}

const TEAM = [member('hero', 'Charmander', 4, -1), member('pick', 'Pikachu', 25, 1), member('luca', 'Lucario', 448, 0, 'Luca')];

describe('a boss scene says the story names', () => {
    it("each client's own, over the body that leads", async () => {
        const [ours, theirs] = [await client(TEAM, { player: 'Ash', partner: 'Misty' }), await client(TEAM, { player: 'Red' })];
        expect(ours.hero('line')).toMatchObject({ text: 'Ash and Misty', speaker: { name: 'Ash', species: 'Lucario', dexNo: 448 } });
        expect(theirs.hero('line')).toMatchObject({ text: 'Red and pikachu', speaker: { name: 'Red', species: 'Lucario', dexNo: 448 } });
    });

    it('on a save with no Partner, the leader stands in under the protagonist name', async () => {
        const script = await client([member('hero', 'Charmander', 4, 0, 'Sparky')]);
        expect(script.hero('line').speaker).toMatchObject({ name: 'Sparky', species: 'Charmander' });
    });
});
