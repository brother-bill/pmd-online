import { describe, expect, it } from 'vitest';
import { canonicalJson, SCENE_PACK_FORMAT, SCENE_PACK_VERSION, scenePackHash, type ScenePack, type ScenePackBlock } from '@singularity/pmd-contracts';
import { EN_PACK } from '../../../../testing/en-pack';
import { BALANCE } from '../../../shared/config/balance.config';
import { gameScenePackRegistries } from './pack-registries';
import { checkPartyPack, filterPackText, readPartyPack } from './party-pack';

/**
 * The receive path for a story a party member shows (doc 90 §9, PS-12):
 * the wire's checks (`parseScenePackOffer`: size, the contract's reader,
 * the hash), then this build's validator with its party rule, then the
 * chat word filter over the pack's own words. A refused pack is never
 * half played.
 */

const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });

const line = (text: string): ScenePackBlock => ({ kind: 'line', who: 'narrator', say: { text } });

function pack(blocks: ScenePackBlock[], extra: Partial<ScenePack> = {}): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000002',
        title: { text: 'Lanterns' },
        lang: 'en',
        cast: [],
        premises: [],
        images: [],
        acts: [
            {
                id: 'a',
                title: { text: 'A' },
                scenes: [
                    { id: 's', title: { text: 'S' }, stage: { blank: true }, blocks },
                    { id: 'other', title: { text: 'Other' }, stage: { blank: true }, blocks: [line('Elsewhere.')] },
                ],
            },
        ],
        start: { act: 'a', scene: 's' },
        ...extra,
    };
}

/** A choice with two options, the first replying with `replies`. */
function choice(replies: ScenePackBlock[], local: boolean): ScenePackBlock {
    return {
        kind: 'choice',
        id: 'pick',
        prompt: { text: 'Which way?' },
        ...(local ? { local: true as const } : {}),
        options: [
            { id: 'left', label: { text: 'Left' }, replies },
            { id: 'right', label: { text: 'Right' }, replies: [] },
        ],
    } as ScenePackBlock;
}

async function wire(story: ScenePack) {
    return { hash: await scenePackHash(story), pack: canonicalJson(story) };
}

describe('readPartyPack', () => {
    it('reads a story under its hash and keeps that hash', async () => {
        const story = pack([line('Hello.'), choice([line('You went left.')], true)]);
        const read = await readPartyPack(await wire(story), REGISTRIES);

        expect(read.ok).toBe(true);
        if (read.ok) {
            expect(read.hash).toBe(await scenePackHash(story));
            expect(read.pack).toEqual(story);
        }
    });

    it('refuses a local choice with a goto, so the party is never split across scenes', async () => {
        const story = pack([choice([{ kind: 'goto', act: 'a', scene: 'other' }], true)]);
        const read = await readPartyPack(await wire(story), REGISTRIES);

        expect(read).toMatchObject({ ok: false, reason: 'meaning' });
        if (!read.ok && read.reason === 'meaning') {
            expect(read.findings.map(finding => finding.code)).toContain('splitsParty');
            expect(read.findings.find(finding => finding.code === 'splitsParty')?.path).toBe('acts[0].scenes[0].blocks[0].options[0].replies[0]');
        }
    });

    it('refuses a local choice with an end, a set or a nested choice too', async () => {
        for (const reply of [{ kind: 'end' }, { kind: 'direction', do: 'set', flag: 'f' }, choice([], false)] as ScenePackBlock[]) {
            const story = pack([choice([reply], true)]);
            const read = await readPartyPack(await wire(story), REGISTRIES);
            expect(read.ok).toBe(false);
        }
    });

    it('lets a party choice (the vote) jump: every client follows the one verdict', async () => {
        const story = pack([choice([{ kind: 'goto', act: 'a', scene: 'other' }], false)]);
        expect((await readPartyPack(await wire(story), REGISTRIES)).ok).toBe(true);
    });

    it('refuses an oversize pack and a hash mismatch before the validator sees them', async () => {
        const story = pack([line('Hello.')]);
        expect(await readPartyPack({ hash: 'a'.repeat(64), pack: canonicalJson(story) }, REGISTRIES)).toEqual({ ok: false, reason: 'hashMismatch' });
        expect(await readPartyPack({ hash: 'a'.repeat(64), pack: 'x'.repeat(BALANCE.scenePackMaxBytes + 1) }, REGISTRIES)).toEqual({
            ok: false,
            reason: 'tooLarge',
        });
    });

    it('refuses a name this build does not know', async () => {
        const story = pack([{ kind: 'line', who: 'narrator', say: { key: 'story.no-such.line' } }]);
        expect(await readPartyPack(await wire(story), REGISTRIES)).toMatchObject({ ok: false, reason: 'meaning' });
    });
});

describe('the word filter on receive', () => {
    it('filters every one of the pack own words, and leaves our keys and the rest alone', () => {
        const story = pack(
            [
                { kind: 'line', who: 'cast:nib', say: { text: 'You bastard.', lang: 'en' } },
                { kind: 'line', who: 'narrator', say: { key: 'story.ledger.stories.play' } },
                choice([line('Bastard!')], true),
            ],
            {
                title: { text: 'bastard tales' },
                cast: [{ id: 'nib', species: 'Pikachu', name: { text: 'Bastard' }, place: { at: 'center' } }] as ScenePack['cast'],
            },
        );
        const filtered = filterPackText(story);
        const text = JSON.stringify(filtered).toLowerCase();

        expect(text).not.toContain('bastard');
        expect(filtered.acts[0]!.scenes[0]!.blocks[1]).toEqual({ kind: 'line', who: 'narrator', say: { key: 'story.ledger.stories.play' } });
        expect(filtered.acts[0]!.scenes[0]!.blocks[0]).toMatchObject({ say: { lang: 'en' } });
        expect(filtered.cast[0]!.species).toBe('Pikachu');
        // The pack handed in is not touched.
        expect(JSON.stringify(story)).toContain('bastard');
    });

    it('is what checkPartyPack hands back to play', () => {
        const checked = checkPartyPack(pack([line('Bastard.')]), REGISTRIES);
        expect(checked.ok && JSON.stringify(checked.pack).toLowerCase().includes('bastard')).toBe(false);
    });
});
