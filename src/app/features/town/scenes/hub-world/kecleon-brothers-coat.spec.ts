import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { describe, expect, it } from 'vitest';
import { StoryScript } from '../../../story/lib/story-script';
import { castLines, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { pickPortraitFace } from '../../../../shared/lib/portraits/portrait-face';
import type { PortraitManifest } from '../../../../shared/lib/portraits/portrait-loader.service';
import {
    KECLEON_SPECIES,
    TM_KECLEON_CAST,
    TM_KECLEON_COAT,
    TM_KECLEON_VARIANT_ID,
} from '../../../../shared/config/shops/kecleon-shop.config';
import { ACT2_FESTIVAL_CAST, ACT2_FESTIVAL_LINES } from '../district/act2-festival-cutscene';
import { ACT4_FESTIVAL_BANK, ACT4_FESTIVAL_LINES } from '../district/act4-festival-cutscene';
import { ACT2_DINNER_CAST, ACT2_DINNER_LINES } from './act2-kecleon-dinner';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES } from './act3-square-cutscenes';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES } from './act4-square-cutscenes';
import { SQUARE_STATIONS } from './square-stations';
import { ACT2_SHORE_CAST } from './act2-shore-cutscenes';
import { KECLEON, KECLEON_STATION } from './jirachi-week-cutscene';
import { getStoryQuest, storyQuestClientVariant, storyQuestToMission } from '../../../story/config/story-quests';

/**
 * Each Kecleon brother speaks with his own face (owner, #5072 R36: "kecleon
 * shop dialogues use the same green kecleon portrait for both kecleons").
 *
 * The green brother keeps the provisions counter (`shop`) and is the base
 * coat; the purple one keeps the TM counter (`tmshop`) and is Kecleon's
 * manifest variant '0001', on the map (`npcVariant`) and in the box. The
 * portrait already knew the purple face (`pickPortraitFace`); what was
 * missing was the cast tables saying which brother spoke, so every `tmshop`
 * line spoke green. This file fails a `tmshop` speaker without the coat.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const script = () => new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });

type Cast = Readonly<Record<string, SceneCastMember>>;

/**
 * Every scene whose cast table names a brother, with that table and its
 * lines: the festivals (A2-4b, A4-4a), the dinner (A2-5e), the square's
 * skips (A3-0a) and Act 4's walk. In A4-4a the brothers only stand on the
 * bank and react (glyphs, no box line), so `silent` says there is no line
 * to count there today; a line added later is still checked.
 */
const SCENES: readonly { name: string; cast: Cast; lines: unknown; silent?: true }[] = [
    { name: 'A2-4b the Lantern Festival', cast: ACT2_FESTIVAL_CAST, lines: ACT2_FESTIVAL_LINES },
    { name: 'A4-4a Lantern Festival #2', cast: ACT4_FESTIVAL_BANK, lines: ACT4_FESTIVAL_LINES, silent: true },
    { name: "A2-5e the Kecleon brothers' dinner", cast: ACT2_DINNER_CAST, lines: ACT2_DINNER_LINES },
    { name: 'Act 3 square (A3-0a skips)', cast: ACT3_SQUARE_CAST, lines: ACT3_SQUARE_LINES },
    { name: 'Act 4 square (the walk)', cast: ACT4_SQUARE_CAST, lines: ACT4_SQUARE_LINES },
];

/** Every `SceneLine` anywhere under a scene's line export, however it is nested. */
function sceneLines(node: unknown): SceneLine[] {
    if (Array.isArray(node)) return node.flatMap(sceneLines);
    if (!node || typeof node !== 'object') return [];
    const record = node as Record<string, unknown>;
    if (typeof record['who'] === 'string' && typeof record['key'] === 'string') return [record as unknown as SceneLine];
    return Object.values(record).flatMap(sceneLines);
}

/** Kecleon's portrait folders as the CDN lays them out: the green base and the purple '0001'. */
const KECLEON_PORTRAITS: PortraitManifest = {
    variants: {
        '0000': { id: '0000', path: '0000', traits: ['Normal', 'Happy', 'Surprised'] },
        '0001': { id: '0001', path: '0001', traits: ['Normal', 'Happy', 'Surprised'] },
    },
} as unknown as PortraitManifest;

describe('the Kecleon brothers each wear their own coat (#5072 R36)', () => {
    it('names the purple brother once, as Kecleon variant 0001', () => {
        expect(TM_KECLEON_VARIANT_ID).toBe('0001');
        expect(TM_KECLEON_COAT).toEqual({ variantId: '0001' });
        expect(TM_KECLEON_CAST).toEqual({ species: KECLEON_SPECIES, dexNo: 352, variant: { variantId: '0001' } });
    });

    it('stands the purple brother behind the TM counter and the green one behind the provisions counter', () => {
        const tms = SQUARE_STATIONS.find(station => station.key === 'tmshop');
        const shop = SQUARE_STATIONS.find(station => station.key === 'shop');
        expect(tms?.npcName).toBe(KECLEON_SPECIES);
        expect(tms?.npcVariant).toBe(TM_KECLEON_VARIANT_ID);
        expect(shop?.npcName).toBe(KECLEON_SPECIES);
        expect(shop?.npcVariant).toBeUndefined();
    });

    for (const scene of SCENES) {
        it(`${scene.name}: the TM brother is the purple cast row, the other Kecleon green`, () => {
            expect(scene.cast['tmshop'], 'tmshop').toBe(TM_KECLEON_CAST);
            expect(scene.cast['kecleon']?.species).toBe(KECLEON_SPECIES);
            expect(scene.cast['kecleon']?.variant, 'the provisions brother is the base coat').toBeUndefined();
        });

        it(`${scene.name}: every tmshop line shows the purple face, every kecleon line the green`, () => {
            const say = castLines(script(), scene.cast, species => species);
            const lines = sceneLines(scene.lines);
            const tms = lines.filter(line => line.who === 'tmshop');
            const green = lines.filter(line => line.who === 'kecleon');
            if (!scene.silent) expect(tms.length + green.length, 'the scene has a Kecleon line to check').toBeGreaterThan(0);
            for (const line of say(tms)) {
                expect(line.speaker?.dexNo, line.text).toBe(352);
                expect(line.speaker?.variant, line.text).toEqual({ variantId: '0001' });
                expect(pickPortraitFace(KECLEON_PORTRAITS, line.speaker?.variant, line.speaker?.emotion)?.variantId).toBe('0001');
            }
            for (const line of say(green)) {
                expect(line.speaker?.dexNo, line.text).toBe(352);
                expect(line.speaker?.variant, line.text).toBeUndefined();
                expect(pickPortraitFace(KECLEON_PORTRAITS, line.speaker?.variant, line.speaker?.emotion)?.variantId).toBe('0000');
            }
        });
    }

    it("the green brother's own scenes stay green: Jirachi's day 2 and A2-3 the weathers", () => {
        // Day 2 is the green brother wishing his brother's half of the stall would close:
        // he comes from his own counter, and only he speaks.
        expect(KECLEON_STATION).toBe('shop');
        expect(KECLEON).toEqual({ species: KECLEON_SPECIES, dexNo: 352 });
        const day2 = script().as({ ...KECLEON, name: KECLEON_SPECIES })('day2');
        expect(day2.speaker && 'variant' in day2.speaker).toBe(false);
        expect(ACT2_SHORE_CAST.kecleon).toEqual({ species: KECLEON_SPECIES, dexNo: 352 });
    });

    it('the board quest (kecleon-messages) meets the purple brother in his coat, the green one in his', () => {
        // The message goes out to the purple brother on his buying trip; the
        // reply comes back to the green one, foraging. Each client is the
        // brother the lines name, so each wears that brother's coat.
        const out = getStoryQuest('kecleon-messages-out')!;
        const back = getStoryQuest('kecleon-messages-back')!;
        expect(out.mission.client).toBe(KECLEON_SPECIES);
        expect(back.mission.client).toBe(KECLEON_SPECIES);
        expect(storyQuestClientVariant(storyQuestToMission(out))).toBe(TM_KECLEON_COAT);
        expect(storyQuestClientVariant(storyQuestToMission(back))).toBeUndefined();
    });

    it('passes a cast member coat to the box, and keeps a shiny on top of it', () => {
        const say = castLines(script(), { tmshop: TM_KECLEON_CAST, plain: { species: 'Persian', dexNo: 53 } }, species => species);
        const [purple, plain]: StoryLine[] = say([
            { who: 'tmshop', key: 'a' },
            { who: 'plain', key: 'b' },
        ]);
        expect(purple.speaker).toMatchObject({ dexNo: 352, name: 'Kecleon', variant: { variantId: '0001' } });
        expect(plain.speaker && 'variant' in plain.speaker).toBe(false);
        const both = script().as({ species: 'Kecleon', dexNo: 352, name: 'Kecleon', shiny: true, variant: TM_KECLEON_COAT })('c');
        expect(both.speaker?.variant).toEqual({ variantId: '0001', shiny: true });
    });
});

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const APP_ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

function sourceFiles(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

describe('no cast table writes its own TM brother', () => {
    it('every tmshop speaker row in src/app is TM_KECLEON_CAST, never a bare species row', () => {
        const offenders: string[] = [];
        for (const file of sourceFiles(join(APP_ROOT, 'src/app'))) {
            const text = appSourceText(file);
            const name = relative(APP_ROOT, file);
            // A row naming a species for the TM brother: that is the green face again.
            if (/\btmshop\s*:\s*\{[^}]*\bspecies\s*:/.test(text)) offenders.push(`${name}: a tmshop row with its own species`);
            // A private copy of the coat drifts from the one the map stands.
            if (/variantId\s*:\s*'0001'/.test(text) && !name.endsWith('kecleon-shop.config.ts')) {
                offenders.push(`${name}: a private '0001' coat (use TM_KECLEON_COAT)`);
            }
        }
        expect(offenders).toEqual([]);
    });
});
