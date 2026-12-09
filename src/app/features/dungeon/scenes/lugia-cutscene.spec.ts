import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import JA from '../../../../../public/i18n/ja.json';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import { playLugiaIntro, playLugiaOutro } from './lugia-cutscene';
import type { LugiaCutsceneContext } from './lugia-cutscene';

function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

function harness(pack: typeof EN | typeof ES | typeof JA) {
    const said: StoryLine[] = [];
    // Only the reward's `{{money}}` is filled in: every other line is
    // compared to the pack as written.
    const script = new StoryScript({ instant: (key: string, params?: Record<string, string>) => {
        let value: unknown = pack;
        for (const part of key.split('.')) {
            if (!value || typeof value !== 'object') return key;
            value = (value as Record<string, unknown>)[part];
        }
        const money = params?.['money'];
        return typeof value === 'string' && money ? value.replace('{{money}}', money) : value ?? key;
    } }, {
        hero: { species: 'Riolu', dexNo: 447, name: 'Riolu' },
        partner: { species: 'Eevee', dexNo: 133, name: 'Eevee' },
    });
    const heal = vi.fn(async (_ms: number): Promise<void> => undefined);
    const money = vi.fn();
    const gray = vi.fn();
    const chest = vi.fn();
    const ctx = {
        director: noop(), music: noop(), sfx: noop(), script,
        player: { sprite: { x: 5, y: 5 }, turnLocked: false,
            cinematicWalkTo: async () => undefined, face: () => undefined },
        boss: { species: 'Lugia', dexNo: 249 },
        say: async (lines: (string | StoryLine)[]) => {
            said.push(...lines.filter((line): line is StoryLine => typeof line !== 'string'));
            return {};
        },
        spawnLoneBoss: async () => null,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 }, bossTile: { x: 5, y: 2 },
        setGraypatch: gray, healGraypatch: heal, awardMoney: money, placeGoldenChest: chest,
        // The Surrounded Sea's dungeon level: its reward is 940 on the curve.
        dungeonLevel: 12,
    } as unknown as LugiaCutsceneContext;
    return { ctx, said, heal, money, gray, chest };
}

describe('Lugia’s localized finale', () => {
    for (const [language, pack] of Object.entries({ en: EN, es: ES, ja: JA })) {
        it(`${language}: attributes the explanation to Lugia and the promise to the real Partner`, async () => {
            const h = harness(pack);
            await playLugiaIntro(h.ctx);
            expect(h.gray).toHaveBeenCalledExactlyOnceWith(true);
            expect(h.said[0].speaker?.dexNo).toBe(133);
            expect(h.said.slice(1).map(line => line.text)).toEqual(Object.values(pack.story.act1.lugia.challenge));
            expect(h.said.slice(1).every(line => line.speaker?.dexNo === 249)).toBe(true);
            h.said.length = 0;
            await playLugiaOutro(h.ctx);
            expect(h.said.slice(0, 5).map(line => line.text)).toEqual(
                Object.values(pack.story.act1.lugia.aftermath).slice(0, 5),
            );
            expect(h.said.slice(0, 5).every(line => line.speaker?.dexNo === 249)).toBe(true);
            // After the heal, Lugia names the graypatch and points at the other Keepers (#5072 R45).
            expect(h.said.slice(5, 9).map(line => line.text)).toEqual(Object.values(pack.story.act1.lugia.healed));
            expect(h.said.slice(5, 9).every(line => line.speaker?.dexNo === 249)).toBe(true);
            expect(h.said[9]).toMatchObject({ text: pack.story.act1.lugia.aftermath['6'], speaker: { dexNo: 133 } });
            expect(pack.story.act1.lugia.reward['1']).toContain('{{money}}');
            expect(h.said[10]).toEqual({ text: pack.story.act1.lugia.reward['1'].replace('{{money}}', '940') });
            expect(h.heal).toHaveBeenCalledExactlyOnceWith(3000);
            expect(h.money).toHaveBeenCalledExactlyOnceWith(940);
            expect(h.chest).not.toHaveBeenCalled();
        });
    }

    it('waits for the sea to heal before the Partner’s promise and quiet reward', async () => {
        const h = harness(EN);
        let release!: () => void;
        h.heal.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
        const outro = playLugiaOutro(h.ctx);
        await vi.waitFor(() => expect(h.heal).toHaveBeenCalled());
        expect(h.said).toHaveLength(5);
        expect(h.money).not.toHaveBeenCalled();
        release();
        await outro;
        expect(h.said.slice(5, 9).every(line => line.speaker?.dexNo === 249)).toBe(true);
        expect(h.said[9].speaker?.dexNo).toBe(133);
        expect(h.money).toHaveBeenCalledExactlyOnceWith(940);
    });
});
