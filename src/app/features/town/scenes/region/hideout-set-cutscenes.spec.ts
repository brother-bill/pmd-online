import { describe, expect, it, vi } from 'vitest';

import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { Scenes } from '../../../../shared/enums/scenes';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES, BUYER_SHADOW, NIB_NICKNAME_CHOICE } from '../hub-world/act3-square-cutscenes';
import { STASH_LABEL_KEYS, stashLabelRows } from '../../lib/stash-labels/stash-labels';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import {
    REGION_STORY_HERO as HERO,
    REGION_STORY_PARTNER as PARTNER,
    regionStoryScript,
    regionStoryStaging,
    type FakeRegionActor,
} from '../../../../../testing/region-story-staging.fake';
import {
    HIDEOUT_SET_MAP,
    REGION_MAPS,
    STORY_SET_MAPS,
    regionBoardStation,
    regionSpringStation,
    regionTrailheadStation,
    regionZoneId,
} from './region-maps';
import { REGION_PAINTINGS } from './region-paintings';
import { isRegionSceneKey } from './region-scene-keys';
import { markFrom, type RegionStoryContext } from './region-story-staging';
import {
    HIDEOUT_GRAYPATCH,
    NIB_SET_MARKS,
    STASH_LABEL_ANCHORS,
    STASH_SET_MARKS,
    nibSetAnimations,
    playNibOnSet,
    playStashOnSet,
    setMark,
    stashSetAnimations,
    type HideoutAnchor,
    type SetMark,
} from './hideout-set-cutscenes';

/**
 * A3-3b, the stash, and A3-4a, Nib, on Team Rascal's hideout set (R85, doc
 * 70 §14 item 7; the file's `stage-audit` marker, and the staging kit's,
 * name this spec).
 *
 * - **The set:** a story set, not a region: no region names it, so the
 *   gate's Visit never offers it, and it has no board, trailhead or Spring.
 * - **Ground:** the real stage over the shipped map (`set-hideout.json`),
 *   from every arrival, with and without reduced motion.
 * - **Staging:** a recording stage, for what happens on cue.
 */

const HIDEOUT = regionCase(HIDEOUT_SET_MAP);
const anchorOf = (name: HideoutAnchor): StagePoint => regionAnchor(HIDEOUT, name);
const anchor = (name: string) => HIDEOUT.anchors.get(name) ?? null;
const markAt = (mark: SetMark): StagePoint => markFrom(anchorOf(mark.from), mark.by);
const C = ACT3_SQUARE_CAST;
const S = ACT3_SQUARE_LINES.stash;
const N = ACT3_SQUARE_LINES.nib;
const keys = (...blocks: readonly (readonly { key: string }[])[]) => blocks.flat().map(line => line.key);
const STASH_KEYS = keys(S.open, S.labels, S.bell, S.why, S.slips, S.decided);
const STASH_REPORT_KEYS = keys(S.open, S.labels, S.bell, S.why, S.slips, S.report, S.decided);
const NIB_KEYS = (heyYou: boolean) =>
    [...keys(N.open, N.shadow, N.shelf, N.taken, N.sit), NIB_NICKNAME_CHOICE.id, ...keys(heyYou ? N.heyYou : [], N.tried, N.after)];

describe('the hideout is a story set, not a region', () => {
    it('is no region\'s map: the gate\'s Visit never offers it', () => {
        expect(REGIONS.some(region => region.mapSceneKey === Scenes.SetHideout)).toBe(false);
        expect(REGIONS.some(region => region.id === HIDEOUT_SET_MAP.regionId)).toBe(false);
        expect(REGION_MAPS).not.toContain(HIDEOUT_SET_MAP);
        expect(STORY_SET_MAPS).toEqual([HIDEOUT_SET_MAP]);
    });

    it('is reached by the dev `enterRegion` hook, and reports itself as its own zone', () => {
        expect(isRegionSceneKey(Scenes.SetHideout)).toBe(true);
        expect(regionZoneId(HIDEOUT_SET_MAP.regionId)).toBe('region:set-hideout');
        expect(HIDEOUT_SET_MAP.descriptor.placeKey).toBeUndefined();
    });

    it('draws its own painting, and has no board, no trailhead and no Spring', () => {
        expect(HIDEOUT_SET_MAP.descriptor).toEqual(
            expect.objectContaining({ key: Scenes.SetHideout, mapJson: 'maps/set-hideout.json', image: 'feature/set/hideout.png' }),
        );
        expect(REGION_PAINTINGS[Scenes.SetHideout]).toBe('feature/set/hideout.png');
        expect([regionBoardStation(HIDEOUT_SET_MAP), regionTrailheadStation(HIDEOUT_SET_MAP), regionSpringStation(HIDEOUT_SET_MAP)]).toEqual([null, null, null]);
        expect(HIDEOUT_SET_MAP.pois).toEqual([]);
    });

    it('arrives just inside the door facing in, and leaves by the door into the square', () => {
        expect(anchorOf('spawn')).toEqual(HIDEOUT_SET_MAP.descriptor.spawnDefault);
        expect(HIDEOUT.arrivals).toEqual([anchorOf('spawn')]);
        expect(HIDEOUT_SET_MAP.descriptor.spawnFacings).toEqual({ gate: 'up' });
        expect(HIDEOUT_SET_MAP.descriptor.exits).toEqual({ mill: { to: Scenes.HubWorld, spawnOnArrival: 'region', intent: 'down' } });
    });
});

function groundContext(parts: StageRunParts, still: boolean): RegionStoryContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: regionStoryScript(),
        speciesName: species => species,
        say: async () => ({}),
        anchor,
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('the stash and Nib keep to the hideout\'s floor', () => {
    for (const still of [false, true]) {
        it(`${still ? 'reduced motion: ' : ''}A3-3b's every walk and every spot is clear`, async () => {
            const run = (parts: StageRunParts) => playStashOnSet(groundContext(parts, still), { rascalReport: 'report' });
            expect(await regionSceneFaults(HIDEOUT, run)).toEqual([]);
            const staged = await playOnRegion(HIDEOUT, HIDEOUT.arrivals[0], run);
            expect(staged.cast.map(actor => actor.species)).toEqual(
                expect.arrayContaining([HERO.species, PARTNER.species, C.sableye.species, C.zangoose.species, C.nib.species, C.magnemite.species]),
            );
            const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
            if (still) expect(walked).toEqual([]);
            else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species, C.sableye.species, C.zangoose.species]));
        });

        it(`${still ? 'reduced motion: ' : ''}A3-4a's every walk and every spot is clear`, async () => {
            const run = (parts: StageRunParts) => playNibOnSet(groundContext(parts, still));
            expect(await regionSceneFaults(HIDEOUT, run)).toEqual([]);
            const staged = await playOnRegion(HIDEOUT, HIDEOUT.arrivals[0], run);
            expect(staged.cast.map(actor => actor.species)).toEqual(
                expect.arrayContaining([HERO.species, PARTNER.species, C.sableye.species, C.zangoose.species, C.nameless.species, BUYER_SHADOW.species]),
            );
            const walked = staged.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
            expect(walked).toEqual(still ? [] : [PARTNER.species]);
        });
    }

    it('marks every walker on floor the player can reach from the door; only Nib, Magnemite and the shadow float', () => {
        const grid = regionGrid(HIDEOUT);
        const floating = new Set(['open.nib', 'bell.nib', 'why.nib', 'magnemite', 'nameless', 'shadow']);
        const marks: [string, SetMark][] = [];
        for (const [block, row] of Object.entries(STASH_SET_MARKS)) {
            if ('from' in row) marks.push([block, row as SetMark]);
            else for (const [who, mark] of Object.entries(row as Record<string, SetMark>)) marks.push([`${block}.${who}`, mark]);
        }
        for (const [who, mark] of Object.entries(NIB_SET_MARKS)) marks.push([who, mark]);
        const off = marks.filter(([name, mark]) => !floating.has(name) && !onGround(grid, markAt(mark))).map(([name]) => name);
        expect(off).toEqual([]);
        // Nib sits ON the top shelf (the map's one perch), not on the floor.
        expect(markAt(NIB_SET_MARKS.nameless)).toEqual(anchorOf('nib-perch'));
        expect(onGround(grid, anchorOf('nib-perch'))).toBe(false);
    });

    it('reads a mark off the set\'s own point, and has none where the set has no such point', () => {
        expect(setMark(anchorOf, STASH_SET_MARKS.open.sableye)).toEqual(markAt(STASH_SET_MARKS.open.sableye));
        expect(setMark(() => null, STASH_SET_MARKS.open.sableye)).toBeNull();
    });

    it('reads each label at its own place on the shelves, the Partner\'s at the cushion', () => {
        expect(STASH_LABEL_ANCHORS).toEqual(['label-latias', 'label-whiscash', 'label-canal', 'cushion']);
        expect(STASH_LABEL_ANCHORS.map(name => HIDEOUT.anchors.has(name))).toEqual([true, true, true, true]);
    });
});

// ─── staging: a recording stage ───

/**
 * The recording stage, with what a silhouette needs of a body (a tint, an
 * alpha and a ground shadow), and the player's pick in the nickname box.
 */
function staging(opts: { still?: boolean; missing?: string[]; failOn?: string; pick?: string } = {}) {
    const run = regionStoryStaging({ anchor, ...opts });
    const tinted: string[] = [];
    const spawn = run.stage.spawn.getMockImplementation()!;
    run.stage.spawn.mockImplementation(async (...args: Parameters<typeof spawn>) => {
        const actor = (await spawn(...args)) as (FakeRegionActor & { shadow?: unknown }) | null;
        if (!actor) return actor;
        Object.assign(actor.sprite, { setTint: () => void tinted.push(actor.species), setAlpha: () => actor.sprite });
        actor.shadow = { setVisible: vi.fn() };
        return actor;
    });
    const say = run.raw.say.getMockImplementation()!;
    run.raw.say.mockImplementation(async (lines: (string | StoryLine)[]) => {
        const asked = lines.some(line => typeof line !== 'string' && line.choice?.id === NIB_NICKNAME_CHOICE.id);
        if (asked) {
            run.said.push(NIB_NICKNAME_CHOICE.id);
            return opts.pick ? { [NIB_NICKNAME_CHOICE.id]: opts.pick } : {};
        }
        return say(lines);
    });
    const stash = { show: vi.fn(), highlight: vi.fn(), hide: vi.fn() };
    run.ctx.stash = stash;
    return { ...run, tinted, stash };
}

describe('A3-3b, the stash, on the set', () => {
    it('says every line, in order, by day, and ends on the fade the set holds for the way home', async () => {
        const run = staging();
        await expect(playStashOnSet(run.ctx, { rascalReport: 'let' })).resolves.toBe(true);
        expect(run.said).toEqual(STASH_KEYS);
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(stashSetAnimations(run.raw.script));
        expect(run.grade).toEqual([]);
        expect(run.events.at(-3)).toBe('fade-out');
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });

    it('stands the pair inside the door, the gang by the middle shelf, and Nib floating', async () => {
        const run = staging();
        await playStashOnSet(run.ctx, { rascalReport: null });
        const spawned = (species: string) => run.stage.spawn.mock.calls.find(([name]) => name === species)!;
        expect(spawned(HERO.species)[1]).toEqual(markAt(STASH_SET_MARKS.open.hero));
        expect(spawned(PARTNER.species)[1]).toEqual(markAt(STASH_SET_MARKS.open.partner));
        expect(spawned(C.sableye.species)[1]).toEqual(markAt(STASH_SET_MARKS.open.sableye));
        expect((spawned(C.nib.species)[2] as { footing: string }).footing).toBe('air');
        expect(run.at('player:hidden')).toBeGreaterThan(run.at(`spawn:${HERO.species}`));
    });

    it('puts the labels\' panel up for the labels, singles out each as it is read, and takes the camera to it on the shelves', async () => {
        const run = staging({ still: true });
        await playStashOnSet(run.ctx, { rascalReport: null });
        expect(run.stash.show).toHaveBeenCalledTimes(1);
        expect(run.stash.show).toHaveBeenCalledWith(stashLabelRows(run.raw.script.cast.partner));
        expect(run.stash.highlight.mock.calls.map(([row]) => row)).toEqual([0, 1, 2, 3]);
        expect(STASH_LABEL_KEYS).toEqual(S.labels.map(line => line.key));
        // Under reduced motion each look is a cut: one onto each label's place, in reading order.
        const centered = run.camera.centerOn.mock.calls.map(([x, y]) => ({ x, y }));
        const labels = STASH_LABEL_ANCHORS.map(name => anchorOf(name));
        let from = 0;
        for (const label of labels) {
            const found = centered.findIndex((at, i) => i >= from && at.x === label.x && at.y === label.y);
            expect(found, `${label.x},${label.y}`).toBeGreaterThanOrEqual(0);
            from = found + 1;
        }
        // Down before the bell's lines.
        expect(run.stash.hide.mock.invocationCallOrder[0]).toBeGreaterThan(run.stash.highlight.mock.invocationCallOrder[3]);
        expect(run.at(`say:${S.bell[0].key}`)).toBeGreaterThan(run.at(`say:${S.labels.at(-1)!.key}`));
    });

    it('walks Sableye to the cushion for the bell, and over to the Partner to give it back', async () => {
        const run = staging();
        await playStashOnSet(run.ctx, { rascalReport: null });
        const sableye = run.find(C.sableye.species)!;
        const walks = sableye.walkTo.mock.calls.map(([to]) => to as StagePoint);
        expect(walks).toEqual([
            markAt(STASH_SET_MARKS.labels.sableye),
            markAt(STASH_SET_MARKS.bell.sableye),
            markAt(STASH_SET_MARKS.give.sableye),
            markAt(STASH_SET_MARKS.why.sableye),
        ]);
        expect(run.at(`emote:${PARTNER.species}:!`)).toBeLessThan(run.at(`say:${S.bell[3].key}`));
        expect(run.at(`emote:${PARTNER.species}:!`)).toBeGreaterThan(run.at(`say:${S.bell[2].key}`));
    });

    it('stands Magnemite in the doorway for `rascal-report` = report, and nobody there otherwise', async () => {
        const reported = staging();
        await expect(playStashOnSet(reported.ctx, { rascalReport: 'report' })).resolves.toBe(true);
        expect(reported.said).toEqual(STASH_REPORT_KEYS);
        const [, at, opts] = reported.stage.spawn.mock.calls.find(([species]) => species === C.magnemite.species)!;
        expect(at).toEqual(markAt(STASH_SET_MARKS.magnemite));
        expect((opts as { footing: string }).footing).toBe('air');
        expect(reported.at(`spawn:${C.magnemite.species}`)).toBeLessThan(reported.at(`say:${S.report[0].key}`));
        for (const said of ['let', null] as const) {
            const run = staging();
            await playStashOnSet(run.ctx, { rascalReport: said });
            expect(run.events).not.toContain(`spawn:${C.magnemite.species}`);
            expect(run.said).toEqual(STASH_KEYS);
        }
    });

    it('under reduced motion, places everyone and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playStashOnSet(run.ctx, { rascalReport: 'report' })).resolves.toBe(true);
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.find(C.sableye.species)!.position).toEqual(markAt(STASH_SET_MARKS.why.sableye));
        expect(run.said).toEqual(STASH_REPORT_KEYS);
    });

    it('keeps the lines of a body that will not load', async () => {
        const run = staging({ missing: [C.sableye.species, C.nib.species, PARTNER.species, C.magnemite.species] });
        await expect(playStashOnSet(run.ctx, { rascalReport: 'report' })).resolves.toBe(true);
        expect(run.said).toEqual(STASH_REPORT_KEYS);
    });

    it('strikes the set and takes the panel down in `finally` when a beat throws, and stands the walker where the hero stood', async () => {
        const run = staging({ failOn: S.labels[1].key });
        await expect(playStashOnSet(run.ctx, { rascalReport: null })).rejects.toThrow(/a beat threw/);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.stash.hide).toHaveBeenCalled();
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
        expect(run.raw.standPlayer).toHaveBeenCalledWith(run.find(HERO.species)!.position, 'up');
    });
});

describe('A3-4a, Nib, on the set', () => {
    it('says every line, in order, and resolves with the nickname to record', async () => {
        const run = staging({ pick: 'tag' });
        await expect(playNibOnSet(run.ctx)).resolves.toEqual({ choice: { id: 'nib-nickname', value: 'tag' } });
        expect(run.said).toEqual(NIB_KEYS(false));
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(nibSetAnimations(run.raw.script));
        expect(run.events.at(-3)).toBe('fade-out');
    });

    it('is a keepsake when the box closed without a pick, and says Sableye\'s line for Hey You', async () => {
        const closed = staging();
        await expect(playNibOnSet(closed.ctx)).resolves.toEqual({ choice: { id: 'nib-nickname', value: 'keepsake' } });
        const heyYou = staging({ pick: 'hey-you' });
        await expect(playNibOnSet(heyYou.ctx)).resolves.toEqual({ choice: { id: 'nib-nickname', value: 'hey-you' } });
        expect(heyYou.said).toEqual(NIB_KEYS(true));
        // Sableye's ♪ comes up with its own line, after the question.
        const note = heyYou.events.lastIndexOf(`emote:${C.sableye.species}:♪`);
        expect(note).toBeLessThan(heyYou.at(`say:${N.heyYou[0].key}`));
        expect(note).toBeGreaterThan(heyYou.at(`say:${N.sit[0].key}`));
    });

    it('stands ▯▯▯ on its perch on the top shelf, floating, and walks the Partner over to sit under it', async () => {
        const run = staging();
        await playNibOnSet(run.ctx);
        const [, at, opts] = run.stage.spawn.mock.calls.find(([species]) => species === C.nameless.species)!;
        expect(at).toEqual(anchorOf('nib-perch'));
        expect((opts as { footing: string }).footing).toBe('air');
        const partner = run.find(PARTNER.species)!;
        expect(partner.walkTo).toHaveBeenCalledWith(markAt(NIB_SET_MARKS.sit));
        expect(partner.direction).toBe('up');
    });

    it('washes the set gray as the night is told, and takes the gray down at the end', async () => {
        const run = staging();
        await playNibOnSet(run.ctx);
        expect(run.grade).toHaveLength(1);
        expect(HIDEOUT_GRAYPATCH.peak).toBeGreaterThan(0);
        expect(run.grade[0].destroyed).toBe(true);
    });

    it('shows the buyer as a shadow between the far shelves, and has it gone before the shelf\'s lines', async () => {
        const run = staging();
        await playNibOnSet(run.ctx);
        const [, at] = run.stage.spawn.mock.calls.find(([species]) => species === BUYER_SHADOW.species)!;
        expect(at).toEqual(markAt(NIB_SET_MARKS.shadow));
        expect(run.tinted).toEqual([BUYER_SHADOW.species]);
        const shadow = run.find(BUYER_SHADOW.species)!;
        expect(run.removed).toContain(shadow);
        // Removed once, not again by the strike.
        expect(run.removed.filter(actor => actor === shadow)).toHaveLength(1);
        expect(run.stage.remove.mock.invocationCallOrder[0]).toBeLessThan(
            run.raw.say.mock.invocationCallOrder[run.raw.say.mock.calls.findIndex(([lines]) => (lines[0] as { text: string }).text === N.shelf[0].key)],
        );
    });

    it('puts the labels\' panel up for Nib\'s look along the shelves, and down on its next line', async () => {
        const run = staging();
        await playNibOnSet(run.ctx);
        expect(run.stash.show).toHaveBeenCalledTimes(1);
        expect(run.stash.show).toHaveBeenCalledWith(stashLabelRows(run.raw.script.cast.partner));
        expect(run.stash.hide.mock.invocationCallOrder[0]).toBeGreaterThan(run.stash.show.mock.invocationCallOrder[0]);
    });

    it('under reduced motion, places the Partner and cuts: no walk, no pan', async () => {
        const run = staging({ still: true, pick: 'tag' });
        await expect(playNibOnSet(run.ctx)).resolves.toEqual({ choice: { id: 'nib-nickname', value: 'tag' } });
        expect(run.events.filter(event => event.startsWith('walk:'))).toEqual([]);
        expect(run.events).not.toContain('pan');
        expect(run.find(PARTNER.species)!.position).toEqual(markAt(NIB_SET_MARKS.sit));
    });

    it('keeps the lines and the question of a body that will not load', async () => {
        const run = staging({ missing: [C.nameless.species, BUYER_SHADOW.species, C.sableye.species, PARTNER.species], pick: 'tag' });
        await expect(playNibOnSet(run.ctx)).resolves.toEqual({ choice: { id: 'nib-nickname', value: 'tag' } });
        expect(run.said).toEqual(NIB_KEYS(false));
    });

    it('strikes the set, the gray and the panel in `finally` when a beat throws, and resolves no choice', async () => {
        const run = staging({ failOn: N.taken[0].key, pick: 'tag' });
        await expect(playNibOnSet(run.ctx)).rejects.toThrow(/a beat threw/);
        expect(run.removed).toEqual(expect.arrayContaining(run.actors));
        expect(run.grade[0].destroyed).toBe(true);
        expect(run.stash.hide).toHaveBeenCalled();
        expect(run.said).not.toContain(NIB_NICKNAME_CHOICE.id);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        expect(run.events).not.toContain('fade-out');
    });
});
