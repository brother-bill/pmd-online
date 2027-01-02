import { WORLD_PRESENCE_KEYS } from '@singularity/pmd-contracts';
import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { relative } from 'node:path';
import { parsePresence } from '../../multiplayer/lib/parse';

/**
 * Nobody else ever sees the story's two names (owner 2027-01-02): each player
 * may call their protagonist and Partner anything the nickname rule takes,
 * and a party or the town is never told.
 *
 * They leave `profile.story` through one service, `StoryStateService` (its
 * `cast`, `peekCast`, `storyNames`, `protagonistName`). So the proof is who
 * may ask it: every caller is listed with what it does with the answer, all
 * of it drawing on this screen, and no file that talks to other players is
 * among them. A new caller fails here until it is listed.
 */

const READS = /\b(?:storyState|story|this\.story(?:State)?)\s*\.\s*(?:cast|peekCast|storyNames|protagonistName)\(|\bstoryNamesOf\(/;

const READERS: Readonly<Record<string, string>> = {
    'features/story/services/story-state.service.ts': 'the one reader of the record',
    'features/story/lib/story-names.ts': 'parses the record',
    'features/story/services/reward-scene.service.ts': "a scene's script",
    'features/story/services/scene-ledger.service.ts': 'replayed lines, in the box and the Lines list',
    'features/story/services/story-quest.service.ts': "a story quest's lines",
    'features/story/services/story-director.service.ts': "the journal's and the clock's lines",
    'features/story/services/hub-chatter.service.ts': "the townsfolk's lines",
    'features/story/ui/dialog/lantern-dialog/lantern-dialog.component.ts': "the dialog's words; what it sends is a word id",
    'features/story/scenes/beach-intro/beach-intro.scene.ts': "the beach's script",
    'features/story/scenes/beach-intro/intro-owed.ts': 'asks whether there is a cast',
    'features/dungeon/scenes/dungeon.scene.ts': "a boss floor's script (`buildDungeonStoryScript`)",
    'features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts': "the gate banner's line",
    'features/home/services/home-deeds.service.ts': "the original Partner's species, never a name",
    'features/town/scenes/district/district.scene.ts': "a map scene's script",
    'features/town/services/story-stage/scene-ledger-stage.service.ts': "a replay's throwaway save, on this device",
    'features/player-stories/services/scene-pack-player.service.ts': "a player's story, on this client's own cast",
    'features/settings/ui/dialog/settings-dialog/story-settings-section.component.ts': 'the two fields',
    'features/dev-tools/services/story-dev/story-dev.service.ts': 'Dev tools',
    'features/dev-tools/ui/dialog/story-dev-dialog/story-script-reader.component.ts': 'Dev tools',
};

const files = appSourceFiles('src/app', { extensions: ['.ts'] });
const pathOf = (file: string) => relative('src/app', file).split('\\').join('/').replace(/^.*src\/app\//, '');

describe("the story's two names stay on this player's screen", () => {
    it('are read only by the files listed, each to draw here', () => {
        const readers = files.filter(file => READS.test(appSourceText(file))).map(pathOf);
        expect([...readers].sort()).toEqual(Object.keys(READERS).sort());
    });

    it('are out of reach of everything that builds a party, town or friend message', () => {
        const wire = files.filter(file => /^(?:features\/(?:multiplayer|player-notices|online-consent)|core|shared)\//.test(pathOf(file)));
        expect(wire.length).toBeGreaterThan(500);
        const reaching = wire.filter(file => /from '[^']*(?:story-state\.service|story-names|story-record)'/.test(appSourceText(file)));
        expect(reaching.map(pathOf)).toEqual([]);
    });

    it('have no place in presence: the town has no key for them and the party drops one', () => {
        const names = { player: 'Ash', partner: 'Misty' };
        const presence = { name: 'Ember', species: 'Riolu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0 };
        const parsed = parsePresence({ ...presence, names, storyNames: names, storyPlayer: 'Ash' });
        expect(parsed).not.toBeNull();
        expect(JSON.stringify(parsed)).not.toMatch(/Ash|Misty/);
        expect(WORLD_PRESENCE_KEYS.filter(key => /story|partner|^names$/i.test(key))).toEqual([]);
    });
});
