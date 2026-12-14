import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enNode } from '../../../../../testing/en-pack';
import '../../../story/lib/campaigns';
import { storyCampaigns } from '../../../story/lib/campaign-registry';
import { isBeatBuilt } from '../../../story/lib/campaign';
import { ledgerTitleKey } from '../../../story/lib/scene-ledger';
import type { LedgerCast, LedgerEntry, LedgerSpeaker } from '../../../story/lib/scene-ledger';
import { TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import { isScriptChoice, isScriptConditional, isScriptLine, STORY_SCRIPT } from './story-script-catalog';
import type { ScriptEntry, ScriptSection } from './story-script-catalog';
import { ledgerChorus, ledgerSpeaker, sceneLedgerScripts } from './scene-ledger-scripts';

/** The scene ledger's scripts (R86), held to the registry, the packs and the portraits. */

const scripts = sceneLedgerScripts();
const builtBeats = storyCampaigns().flatMap(campaign => campaign.beats.filter(isBeatBuilt).map(beat => beat.id));

function pack(lang: 'es' | 'ja'): Record<string, unknown> {
    return JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', `${lang}.json`), 'utf-8')) as Record<string, unknown>;
}

function node(root: Record<string, unknown>, key: string): unknown {
    return key.split('.').reduce<unknown>((at, part) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined), root);
}

/** Every key a script entry names, replies and both sides of every variant included. */
function keysOf(entries: readonly LedgerEntry[]): string[] {
    return entries.flatMap(entry => {
        if (entry.kind === 'line') return [entry.key];
        if (entry.kind === 'branch') return [...keysOf(entry.then), ...keysOf(entry.otherwise ?? [])];
        return [entry.promptKey, ...entry.options.flatMap(option => [option.labelKey, ...keysOf(option.replies)])];
    });
}

describe('scene ledger scripts', () => {
    it('gives every built beat of every campaign a scene to replay', () => {
        expect(builtBeats.filter(beat => !scripts.has(beat))).toEqual([]);
    });

    it('keys only beats the registry declares', () => {
        expect([...scripts.keys()].filter(beat => !builtBeats.includes(beat))).toEqual([]);
    });

    it('titles every scene in en, es and ja', () => {
        const es = pack('es');
        const ja = pack('ja');
        for (const beat of scripts.keys()) {
            const key = ledgerTitleKey(beat);
            expect(typeof enNode(key), key).toBe('string');
            expect(typeof node(es, key), `${key} (es)`).toBe('string');
            expect(typeof node(ja, key), `${key} (ja)`).toBe('string');
        }
    });

    it('names only keys en.json holds', () => {
        const missing = [...scripts.values()].flatMap(keysOf).filter(key => typeof enNode(key) !== 'string');
        expect(missing).toEqual([]);
    });

    it('resolves every speaker of a scene that writes a beat to a portrait', () => {
        const unresolved = new Set<string>();
        const walk = (entries: readonly ScriptEntry[]): void => {
            for (const entry of entries) {
                if (isScriptLine(entry) && entry.chorus) {
                    // A chorus: every voice in its row has a face.
                    for (const member of entry.chorus) if (!ledgerSpeaker(member.speaker, member.cast)) unresolved.add(member.speaker);
                } else if (isScriptLine(entry)) {
                    if (!ledgerSpeaker(entry.speaker, entry.cast, entry.voice)) unresolved.add(entry.speaker);
                } else if (isScriptChoice(entry)) {
                    if (!ledgerSpeaker(entry.speaker ?? 'narrator')) unresolved.add(entry.speaker ?? 'narrator');
                    for (const option of entry.options) walk(option.replies);
                } else if (isScriptConditional(entry)) {
                    walk(entry.entries);
                    walk(entry.otherwise ?? []);
                }
            }
        };
        for (const scene of STORY_SCRIPT.flatMap(section => section.scenes)) {
            if (scene.beatId ?? scene.ledgerBeat) walk(scene.entries);
        }
        expect([...unresolved]).toEqual([]);
    });

    it('carries the emotion and the cast a scene file gives a line', () => {
        // A2-0a's table names Chimecho by species and gives lines emotions.
        const lines = (scripts.get('act2.sea-sound') ?? []).filter(entry => entry.kind === 'line');
        expect(lines.some(entry => entry.emotion !== undefined)).toBe(true);
        expect(lines.some(entry => typeof entry.who === 'object')).toBe(true);
    });

    it("carries the hero's thoughts from the scene files: a Keeper's (Latias) and a town scene's (the old well)", () => {
        const thoughts = (beat: string) => {
            const out: string[] = [];
            const walk = (entries: readonly LedgerEntry[]) => {
                for (const entry of entries) {
                    if (entry.kind === 'line' && entry.thought) out.push(entry.key);
                    if (entry.kind === 'branch') walk([...entry.then, ...(entry.otherwise ?? [])]);
                    if (entry.kind === 'choice') for (const option of entry.options) walk(option.replies);
                }
            };
            walk(scripts.get(beat) ?? []);
            return out;
        };
        expect(thoughts('act2.latias')).toEqual(['story.keeper.latias.first.outro.3']);
        expect(thoughts('act2.old-well')).toEqual(['story.act2.well.wish.4f', 'story.act2.well.unwish.2']);
    });

    it('keeps a variant the save can answer and drops one only a person can read', () => {
        const section: ScriptSection = {
            id: 'fixture',
            title: 'Fixture',
            scenes: [
                {
                    id: 'fixture-scene',
                    title: 'Fixture',
                    where: 'Nowhere.',
                    beatId: 'fixture.beat',
                    params: { species: 'Bidoof' },
                    entries: [
                        { direction: 'A stage direction.' },
                        { speaker: 'hero', key: 'k.hero', emotion: 'Happy' },
                        { condition: 'by input device', entries: [{ speaker: 'partner', key: 'k.device' }] },
                        {
                            condition: 'if you sided with Zapdos',
                            test: { choice: 'mt-blaze-quarrel', is: 'zapdos' },
                            entries: [{ speaker: 'Zapdos', key: 'k.zapdos' }],
                            otherwise: [{ speaker: 'Moltres', key: 'k.moltres' }],
                        },
                    ],
                },
                { id: 'planned', title: 'Planned', where: 'Later.', beatId: 'fixture.planned', status: 'planned', entries: [] },
                { id: 'beatless', title: 'Revisit', where: 'Again.', entries: [{ speaker: 'hero', key: 'k.again' }] },
            ],
        };
        const converted = sceneLedgerScripts([section]);
        expect([...converted.keys()]).toEqual(['fixture.beat']);
        expect(converted.get('fixture.beat')).toEqual([
            { kind: 'line', who: 'hero', key: 'k.hero', emotion: 'Happy', params: { species: 'Bidoof' } },
            {
                kind: 'branch',
                when: { choice: 'mt-blaze-quarrel', is: 'zapdos' },
                then: [{ kind: 'line', who: { species: 'Zapdos', dexNo: 145 }, key: 'k.zapdos', params: { species: 'Bidoof' } }],
                otherwise: [{ kind: 'line', who: { species: 'Moltres', dexNo: 146 }, key: 'k.moltres', params: { species: 'Bidoof' } }],
            },
        ]);
    });

    it('speaks A4-7a\'s "Everyone" as the scene does: a voice, the "?" face', () => {
        const names = (scripts.get('epilogue.names') ?? []).filter(entry => entry.kind === 'line');
        expect(names.some(entry => typeof entry.who === 'object' && 'voice' in entry.who && entry.who.voice === 'story.speaker.everyone')).toBe(true);
        expect(ledgerSpeaker('Everyone', undefined, 'story.speaker.everyone')).toEqual({ voice: 'story.speaker.everyone' });
    });

    it('replays the festival\'s Lamp oath as the scene says it: one chorus, every face in a row, each in its coat', () => {
        const lines = (entries: readonly LedgerEntry[]): LedgerEntry[] =>
            entries.flatMap(entry => (entry.kind === 'branch' ? [...lines(entry.then), ...lines(entry.otherwise ?? [])] : [entry]));
        const oath = lines(scripts.get('act4.festival') ?? []).find(entry => entry.kind === 'line' && entry.key === 'story.act4.festival.oath.1');
        expect(oath?.kind === 'line' && typeof oath.who === 'object' && 'chorus' in oath.who).toBe(true);
        const chorus = oath?.kind === 'line' && typeof oath.who === 'object' && 'chorus' in oath.who ? oath.who.chorus : [];
        expect(chorus.slice(0, 2)).toEqual(['hero', 'partner']);
        const cast = chorus.filter((who): who is LedgerCast => typeof who === 'object');
        expect(cast.map(who => who.species)).toContain('Whiscash');
        expect(cast.find(who => who.species === 'Kecleon' && who.variant)?.variant).toEqual(TM_KECLEON_COAT);
        // A chorus with nobody to draw is said as narration.
        expect(ledgerChorus([{ speaker: 'narrator' }, { speaker: 'Everyone', cast: undefined }])).toBeNull();
    });

    it('keeps a cast member\'s fixed coat: the purple TM Kecleon replays in his own portrait (R36)', () => {
        const whos = (entries: readonly LedgerEntry[]): LedgerSpeaker[] =>
            entries.flatMap(entry => {
                if (entry.kind === 'line') return [entry.who];
                if (entry.kind === 'branch') return [...whos(entry.then), ...whos(entry.otherwise ?? [])];
                return [entry.who, ...entry.options.flatMap(option => whos(option.replies))];
            });
        const kecleons = [...scripts.values()]
            .flatMap(whos)
            .filter((who): who is LedgerCast => typeof who === 'object' && 'species' in who && who.species === 'Kecleon');
        expect(kecleons.some(who => who.variant?.variantId === TM_KECLEON_COAT.variantId)).toBe(true);
        expect(kecleons.some(who => who.variant === undefined)).toBe(true);
    });

    it('names a proper-named speaker by its name, with its species portrait', () => {
        expect(ledgerSpeaker('Chime')).toEqual({ species: 'Chimecho', dexNo: 358, name: 'Chime' });
        expect(ledgerSpeaker('Nib', { species: 'Spheal', dexNo: 363, name: 'Nib' })).toEqual({ species: 'Spheal', dexNo: 363, name: 'Nib' });
        expect(ledgerSpeaker('Nobody In Particular')).toBeNull();
    });
});
