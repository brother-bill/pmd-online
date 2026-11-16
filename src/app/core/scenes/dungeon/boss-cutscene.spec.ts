import type { StoryLine } from '../../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../features/story/lib/story-script';
import type { StoryScriptCast } from '../../../features/story/lib/story-script';
import { bossCutsceneCast, playBossIntro } from './boss-cutscene';
import type { BossCutsceneContext } from './boss-cutscene';

/**
 * Owner 2026-09-23: after a leader swap the boss cutscene still spoke with
 * the quiz starter's portrait. The dungeon casts `bossCutsceneCast(cast)`,
 * which must pick the party's pair — and the template's hero lines must
 * carry that pair's face.
 */

const ORIGINAL: StoryScriptCast = {
    hero: { rosterId: 'hero', species: 'Charmander', dexNo: 4, name: 'Charmander' },
    partner: { rosterId: 'pick', species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
};
const CURRENT: StoryScriptCast = {
    hero: { rosterId: 'recruit', species: 'Riolu', dexNo: 447, name: 'Riolu' },
    partner: { rosterId: 'buddy', species: 'Eevee', dexNo: 133, name: 'Eevee' },
};
const LEADER = { rosterId: 'recruit', species: 'Riolu', dexNo: 447, name: 'Riolu' };

const trans = {
    instant: (key: string, params?: Record<string, string>) =>
        `${key}|player=${params?.['player']}|partner=${params?.['partner']}`,
};

/** Every director/music/sfx call resolves at once — only the lines matter. */
function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

describe('bossCutsceneCast', () => {
    it('casts the current pair, not the recorded one', () => {
        expect(bossCutsceneCast({ original: ORIGINAL, current: CURRENT } as never, LEADER)).toBe(
            CURRENT,
        );
    });

    it('pre-cast, the leader stands in for both slots', () => {
        expect(bossCutsceneCast(null, LEADER)).toEqual({ hero: LEADER, partner: LEADER });
    });
});

describe('playBossIntro with a swapped leader', () => {
    it("speaks the hero lines with the current leader's portrait and names", async () => {
        const script = new StoryScript(
            trans,
            bossCutsceneCast({ original: ORIGINAL, current: CURRENT } as never, LEADER),
        );
        const said: StoryLine[] = [];
        const ctx = {
            director: noop(),
            music: noop(),
            sfx: noop(),
            player: {
                sprite: {},
                turnLocked: false,
                cinematicWalkTo: () => Promise.resolve(),
                face: () => undefined,
            },
            playerDexNo: LEADER.dexNo,
            boss: { species: 'Bidoof', dexNo: 399 },
            dungeonId: 'tiny-woods',
            script,
            say: async (lines: (string | StoryLine)[]) => {
                said.push(...lines.filter((l): l is StoryLine => typeof l !== 'string'));
                return {};
            },
            spawnLoneBoss: async () => null,
            placeGoldenChest: async () => null,
            awardMoney: () => undefined,
            walkAlliesTo: async () => undefined,
            walkInTarget: { x: 5, y: 5 },
            bossTile: { x: 5, y: 2 },
        } as unknown as BossCutsceneContext;

        await playBossIntro(ctx);

        const heroLines = said.filter(l => l.text.startsWith('story.guardian.intro.3'));
        expect(heroLines).toHaveLength(1);
        expect(heroLines[0].speaker).toEqual({ dexNo: 447, name: 'Riolu', emotion: 'Normal' });
        // No line anywhere wears the quiz starter's face, and the params
        // interpolate the party's names.
        expect(said.some(l => l.speaker?.dexNo === ORIGINAL.hero.dexNo)).toBe(false);
        expect(heroLines[0].text).toContain('player=Riolu');
        expect(heroLines[0].text).toContain('partner=Eevee');
    });
});
