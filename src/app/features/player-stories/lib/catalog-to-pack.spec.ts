import { describe, expect, it } from 'vitest';
import { checkScenePack, type ScenePackBlock } from '@singularity/pmd-contracts';
import { EN_PACK, enNode } from '../../../../testing/en-pack';
import type { LedgerEntry } from '../../story/lib/scene-ledger';
import { sceneLedgerScripts } from '../../town/lib/story-script/scene-ledger-scripts';
import { STORY_SCRIPT, type ScriptScene, type ScriptSection } from '../../town/lib/story-script/story-script-catalog';
import {
    builtCatalogScenes,
    CATALOG_CHORUS_NAME_KEY,
    CatalogConversionError,
    catalogSceneToPack,
    catalogScenePack,
    type CatalogConversion,
} from './catalog-to-pack';
import { gameScenePackRegistries } from './pack-registries';
import { validateScenePack } from './validate-pack';

/**
 * The catalog converter (doc 90 §1.6, PS-3): every built scene of the
 * story's screenplay converts to a pack scene at the line level, on a blank
 * stage, naming exactly the keys the scene ledger replays for it.
 */

const PACK_ID = '00000000-0000-4000-8000-000000000000';
const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });
const SCENES = builtCatalogScenes();
const CONVERTED: ReadonlyMap<string, CatalogConversion> = new Map(SCENES.map(scene => [scene.id, catalogSceneToPack(scene)]));

function converted(scene: ScriptScene): CatalogConversion {
    const out = CONVERTED.get(scene.id);
    if (!out) throw new Error(`${scene.id} did not convert`);
    return out;
}

/** Every key a pack scene's blocks name: lines, prompts and labels, both sides of every branch. */
function packKeys(blocks: readonly ScenePackBlock[]): string[] {
    return blocks.flatMap(block => {
        if (block.kind === 'line') return 'key' in block.say ? [block.say.key] : [];
        if (block.kind === 'branch') return [...packKeys(block.then), ...packKeys(block.otherwise ?? [])];
        if (block.kind === 'choice') {
            return [
                ...('key' in block.prompt ? [block.prompt.key] : []),
                ...block.options.flatMap(option => [...('key' in option.label ? [option.label.key] : []), ...packKeys(option.replies)]),
            ];
        }
        if (block.kind === 'direction' && block.do === 'prompt') {
            return [...('key' in block.say ? [block.say.key] : []), ...('key' in block.answer ? [block.answer.key] : [])];
        }
        return [];
    });
}

/** The same, over the ledger's entries (`scene-ledger-scripts.spec.ts`'s reading). */
function ledgerKeys(entries: readonly LedgerEntry[]): string[] {
    return entries.flatMap(entry => {
        if (entry.kind === 'line') return [entry.key];
        if (entry.kind === 'branch') return [...ledgerKeys(entry.then), ...ledgerKeys(entry.otherwise ?? [])];
        return [entry.promptKey, ...entry.options.flatMap(option => [option.labelKey, ...ledgerKeys(option.replies)])];
    });
}

/** The ledger's conversion of one scene alone: `sceneLedgerScripts` over a catalog of that scene, keyed by its id. */
function ledgerAlone(scene: ScriptScene): readonly LedgerEntry[] {
    const section: ScriptSection = { id: 'one', title: 'one', scenes: [{ ...scene, beatId: scene.id }] };
    return sceneLedgerScripts([section]).get(scene.id) ?? [];
}

function sorted(keys: readonly string[]): string[] {
    return [...keys].sort();
}

describe('catalogSceneToPack', () => {
    it('reads a catalog of built scenes, and converts every one', () => {
        const all = STORY_SCRIPT.flatMap(section => section.scenes);
        expect(SCENES.length).toBe(all.filter(scene => scene.status !== 'planned').length);
        expect(SCENES.length).toBeGreaterThan(200);
        expect(SCENES.filter(scene => !CONVERTED.has(scene.id)).map(scene => scene.id)).toEqual([]);
    });

    it('puts every scene on the blank stage, unstaged', () => {
        for (const scene of SCENES) {
            const out = converted(scene).scene;
            expect(out.stage, scene.id).toEqual({ blank: true });
            expect(out.light, scene.id).toBeUndefined();
            expect(out.music, scene.id).toBeUndefined();
            expect(out.arrival, scene.id).toBeUndefined();
            expect(out.wash, scene.id).toBeUndefined();
        }
    });

    it('converts to lines, choices, branches and one-option prompts only, every line one of our keys', () => {
        const kinds = new Set<string>();
        const walk = (blocks: readonly ScenePackBlock[]): void => {
            for (const block of blocks) {
                kinds.add(block.kind === 'direction' ? `direction:${block.do}` : block.kind);
                if (block.kind === 'line') expect('key' in block.say).toBe(true);
                if (block.kind === 'branch') {
                    walk(block.then);
                    walk(block.otherwise ?? []);
                }
                if (block.kind === 'choice') block.options.forEach(option => walk(option.replies));
            }
        };
        for (const scene of SCENES) walk(converted(scene).scene.blocks);
        expect([...kinds].sort()).toEqual(['branch', 'choice', 'direction:prompt', 'line']);
    });

    it('names exactly the keys the ledger replays for every scene that writes a beat', () => {
        const byBeat = new Map<string, string[]>();
        for (const scene of SCENES) {
            const beat = scene.beatId ?? scene.ledgerBeat;
            if (!beat) continue;
            byBeat.set(beat, [...(byBeat.get(beat) ?? []), ...packKeys(converted(scene).scene.blocks)]);
        }
        const ledger = sceneLedgerScripts();
        expect(sorted([...byBeat].filter(([, keys]) => keys.length).map(([beat]) => beat))).toEqual(sorted([...ledger.keys()]));
        for (const [beat, entries] of ledger) {
            expect(sorted(byBeat.get(beat) ?? []), beat).toEqual(sorted(ledgerKeys(entries)));
        }
    });

    it('names exactly the keys the ledger conversion gives every other scene', () => {
        for (const scene of SCENES.filter(candidate => !(candidate.beatId ?? candidate.ledgerBeat))) {
            expect(sorted(packKeys(converted(scene).scene.blocks)), scene.id).toEqual(sorted(ledgerKeys(ledgerAlone(scene))));
        }
    });

    it('makes a pack the contract accepts from every scene', () => {
        const refused: string[] = [];
        for (const scene of SCENES) {
            const result = checkScenePack(catalogScenePack(converted(scene), PACK_ID));
            if (!result.ok) refused.push(`${scene.id}: ${result.issues.slice(0, 3).join('; ')}`);
        }
        expect(refused).toEqual([]);
    });

    it('makes a pack the game validator accepts from every scene: species, emotions, keys and references resolve', () => {
        const findings: string[] = [];
        for (const scene of SCENES) {
            for (const finding of validateScenePack(catalogScenePack(converted(scene), PACK_ID), REGISTRIES)) {
                findings.push(`${scene.id}: ${finding.path} ${finding.code} ${finding.subject}`);
            }
        }
        expect(findings).toEqual([]);
    });

    it('reads no save: every condition is a premise or a choice the same scene asked', () => {
        const leaves: string[] = [];
        const visit = (when: unknown): void => {
            const condition = when as Record<string, unknown>;
            if ('all' in condition) (condition['all'] as unknown[]).forEach(visit);
            else if ('not' in condition) visit(condition['not']);
            else leaves.push(Object.keys(condition).sort().join('+'));
        };
        const walk = (blocks: readonly ScenePackBlock[]): void => {
            for (const block of blocks) {
                if (block.kind === 'branch') {
                    visit(block.when);
                    walk(block.then);
                    walk(block.otherwise ?? []);
                }
                if (block.kind === 'choice') block.options.forEach(option => walk(option.replies));
            }
        };
        for (const scene of SCENES) walk(converted(scene).scene.blocks);
        expect(new Set(leaves)).toEqual(new Set(['is+premise', 'choice+is']));
    });

    it('asks a choice from another scene with its own prompt and labels', () => {
        const zapdos = SCENES.find(scene => scene.id === 'zapdos');
        expect(zapdos).toBeDefined();
        const premise = converted(zapdos!).premises.find(candidate => candidate.id === 'choice-mt-blaze-quarrel');
        expect(premise?.options.map(option => option.id)).toEqual(expect.arrayContaining(['zapdos', 'moltres']));
        expect(premise?.default).toBe(premise?.options[0]?.id);
    });

    it("asks a campaign's completion beat under the campaign's name: it has no ledger scene of its own", () => {
        const heard = SCENES.find(scene => scene.id === 'revisit-mewtwo-heard');
        expect(heard).toBeDefined();
        const prompts = converted(heard!).premises.map(premise => ('key' in premise.prompt ? premise.prompt.key : ''));
        expect(prompts).toContain('story.campaign.act4-epilogue.name');
    });

    it('reads a choice asked earlier in the same scene as the pack choice, not a premise', () => {
        const entei = SCENES.find(scene => scene.id === 'entei');
        expect(entei).toBeDefined();
        const out = converted(entei!);
        expect(out.premises.map(premise => premise.id)).not.toContain('choice-entei-fire');
        expect(JSON.stringify(out.scene.blocks)).toContain('{"choice":"entei-fire","is":"let"}');
    });

    it('counts what it leaves out', () => {
        const reports = SCENES.map(scene => converted(scene).report);
        expect(reports.some(report => report.directions > 0)).toBe(true);
        expect(reports.some(report => report.unreadVariants > 0)).toBe(true);
        expect(reports.some(report => report.params.length > 0)).toBe(true);
        for (const report of reports) {
            expect(report.empty, report.sceneId).toBe(converted(SCENES.find(scene => scene.id === report.sceneId)!).scene.blocks.length === 0);
        }
    });

    it('says a chorus as one faceless "Everyone", and counts it: a pack has no row of faces', () => {
        const festival = converted(SCENES.find(scene => scene.id === 'act4-festival')!);
        const lines = (blocks: readonly ScenePackBlock[]): ScenePackBlock[] =>
            blocks.flatMap(block =>
                block.kind === 'branch'
                    ? [...lines(block.then), ...lines(block.otherwise ?? [])]
                    : block.kind === 'choice'
                      ? block.options.flatMap(option => lines(option.replies))
                      : [block],
            );
        const oath = lines(festival.scene.blocks).find(block => block.kind === 'line' && 'key' in block.say && block.say.key === 'story.act4.festival.oath.1');
        expect(oath?.kind === 'line' ? oath.who : null).toEqual({ voice: { key: CATALOG_CHORUS_NAME_KEY } });
        expect(festival.report.choruses).toBe(1);
        expect(enNode(CATALOG_CHORUS_NAME_KEY)).toBe('Everyone');
        expect(SCENES.filter(scene => scene.id !== 'act4-festival').every(scene => converted(scene).report.choruses === 0)).toBe(true);
    });

    it('gives every choice and option an id a pack can hold, and reads an answer recorded under several options as any of them', () => {
        const scene: ScriptScene = {
            id: 'probe',
            title: 'Probe',
            where: 'A spec',
            entries: [
                {
                    choiceId: 'probe.ask',
                    promptKey: 'story.act3.offer.refusal.ask',
                    options: [
                        { id: 'story.act1.mew.offer.quiz', key: 'story.act1.mew.offer.quiz', replies: [] },
                        { id: 'well', key: 'story.act3.offer.refusal.ask-opt.well-unwish', replies: [] },
                        { id: 'well', key: 'story.act3.offer.refusal.ask-opt.well-met', replies: [] },
                    ],
                },
                { condition: 'answered well', test: { choice: 'probe.ask', is: 'well' }, entries: [{ speaker: 'hero', key: 'story.act1.title' }] },
                { condition: 'answered quiz', test: { choice: 'probe.ask', is: 'story.act1.mew.offer.quiz' }, entries: [{ speaker: 'hero', key: 'story.act1.title' }] },
            ],
        };
        const [choice, well, quiz] = catalogSceneToPack(scene, [{ id: 'probe', title: 'Probe', scenes: [scene] }]).scene.blocks;
        expect(choice).toMatchObject({ kind: 'choice', id: 'probe-ask' });
        expect(choice?.kind === 'choice' ? choice.options.map(option => option.id) : []).toEqual(['story-act1-mew-offer-quiz', 'well', 'well-2']);
        expect(well).toMatchObject({
            kind: 'branch',
            when: { not: { all: [{ not: { choice: 'probe-ask', is: 'well' } }, { not: { choice: 'probe-ask', is: 'well-2' } }] } },
        });
        expect(quiz).toMatchObject({ kind: 'branch', when: { choice: 'probe-ask', is: 'story-act1-mew-offer-quiz' } });
    });

    it('asks a choice whose answers share a value once per value, by the first label', () => {
        const pecharunt = SCENES.find(scene => scene.id === 'act4-pecharunt');
        expect(pecharunt).toBeDefined();
        const refusal = converted(pecharunt!).premises.find(premise => premise.id === 'choice-refusal');
        expect(refusal?.options.map(option => option.id)).toEqual(['trade', 'well', 'door']);
    });

    it('refuses a condition no key can ask, naming it', () => {
        const scene: ScriptScene = {
            id: 'probe',
            title: 'Probe',
            where: 'A spec',
            entries: [{ condition: 'a flag nobody sets', test: { flag: 'nobody_sets_this' }, entries: [{ speaker: 'hero', key: 'story.act1.title' }] }],
        };
        expect(() => catalogSceneToPack(scene, [{ id: 'probe', title: 'Probe', scenes: [scene] }])).toThrow(CatalogConversionError);
        expect(() => catalogSceneToPack(scene, [{ id: 'probe', title: 'Probe', scenes: [scene] }])).toThrow(/nobody_sets_this/);
    });
});
