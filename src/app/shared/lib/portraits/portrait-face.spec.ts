import { describe, expect, it } from 'vitest';
import { pickCoatVariant, pickPortraitFace, portraitCoatKey, portraitCoatOf, portraitVariantCandidates } from './portrait-face';
import type { PortraitManifest } from './portrait-loader.service';

const ALL = ['Angry', 'Determined', 'Happy', 'Normal', 'Sad', 'Worried'];

/** Psyduck's live manifest shape (portraits/0054, 2026-10-23), trimmed. */
const PSYDUCK: PortraitManifest = {
    id: '0054',
    default_variant: '0000',
    variants: {
        '0000': { id: '0000', path: '0000', traits: ALL },
        '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ALL },
        '0001': { id: '0001', path: '0001', traits: [...ALL, 'Special0'] },
    },
};

describe('portraitVariantCandidates', () => {
    it('names nothing for the base coat', () => {
        expect(portraitVariantCandidates(undefined)).toEqual([]);
        expect(portraitVariantCandidates({})).toEqual([]);
    });

    it('takes a shiny to its form’s /0001', () => {
        expect(portraitVariantCandidates({ shiny: true })).toEqual(['0000/0001']);
    });

    it('tries a fixed variant’s own shiny, then the variant, then the base shiny', () => {
        expect(portraitVariantCandidates({ variantId: '0001' })).toEqual(['0001']);
        expect(portraitVariantCandidates({ shiny: true, variantId: '0001' })).toEqual(['0001/0001', '0001', '0000/0001']);
        // The square's blue Psyduck already names its shiny variant.
        expect(portraitVariantCandidates({ shiny: true, variantId: '0000/0001' })).toEqual(['0000/0001']);
    });
});

describe('pickPortraitFace', () => {
    it('gives the blue Psyduck the blue face, for every emotion it has', () => {
        const coat = { shiny: true, variantId: '0000/0001' };
        expect(pickPortraitFace(PSYDUCK, coat, 'Normal')).toMatchObject({ variantId: '0000/0001', trait: 'Normal' });
        expect(pickPortraitFace(PSYDUCK, coat, 'Determined')).toMatchObject({ variantId: '0000/0001', trait: 'Determined' });
        expect(pickPortraitFace(PSYDUCK, { shiny: true }, 'Happy')).toMatchObject({ variantId: '0000/0001', trait: 'Happy' });
        expect(pickPortraitFace(PSYDUCK, coat, 'Normal')?.variant.path).toBe('0000_0001');
    });

    it('keeps the plain coat on the base face', () => {
        expect(pickPortraitFace(PSYDUCK, undefined, 'Angry')).toMatchObject({ variantId: '0000', trait: 'Angry' });
    });

    it('falls back to the SAME coat’s Normal before the base coat', () => {
        const manifest: PortraitManifest = {
            ...PSYDUCK,
            variants: { ...PSYDUCK.variants, '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Normal', 'Sad'] } },
        };
        // Base has Determined, the shiny does not: the shiny's calm face wins.
        expect(pickPortraitFace(manifest, { shiny: true }, 'Determined')).toMatchObject({
            variantId: '0000/0001',
            trait: 'Normal',
        });
        // An emotion the coat does have is still its own.
        expect(pickPortraitFace(manifest, { shiny: true }, 'sad')).toMatchObject({ variantId: '0000/0001', trait: 'Sad' });
    });

    it('uses an emotion alias inside the coat', () => {
        const manifest: PortraitManifest = {
            ...PSYDUCK,
            variants: { ...PSYDUCK.variants, '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Normal', 'Joyous'] } },
        };
        expect(pickPortraitFace(manifest, { shiny: true }, 'happy')).toMatchObject({ variantId: '0000/0001', trait: 'Joyous' });
    });

    it('falls back to the base coat only when the coat has no faces or no Normal', () => {
        const noShiny: PortraitManifest = { ...PSYDUCK, variants: { '0000': PSYDUCK.variants['0000'] } };
        expect(pickPortraitFace(noShiny, { shiny: true }, 'Sad')).toMatchObject({ variantId: '0000', trait: 'Sad' });
        const emptyShiny: PortraitManifest = {
            ...PSYDUCK,
            variants: { ...PSYDUCK.variants, '0000/0001': { id: '0000/0001', path: '0000_0001', traits: [] } },
        };
        expect(pickPortraitFace(emptyShiny, { shiny: true }, 'Sad')).toMatchObject({ variantId: '0000', trait: 'Sad' });
        const oddShiny: PortraitManifest = {
            ...PSYDUCK,
            variants: { ...PSYDUCK.variants, '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Pain'] } },
        };
        expect(pickPortraitFace(oddShiny, { shiny: true }, 'Sad')).toMatchObject({ variantId: '0000', trait: 'Sad' });
    });

    it('reads a manifest that writes its keys flat', () => {
        const flat: PortraitManifest = {
            ...PSYDUCK,
            variants: { '0000': PSYDUCK.variants['0000'], '0000_0001': { id: '0000_0001', path: '0000_0001', traits: ALL } },
        };
        expect(pickPortraitFace(flat, { shiny: true }, 'Normal')).toMatchObject({ variantId: '0000_0001' });
    });

    it('answers a fixed variant (the purple TM Kecleon) from its own folder', () => {
        const kecleon: PortraitManifest = {
            id: '0352',
            default_variant: '0000',
            variants: {
                '0000': { id: '0000', path: '0000', traits: ALL },
                '0001': { id: '0001', path: '0001', traits: ALL },
            },
        };
        expect(pickPortraitFace(kecleon, { variantId: '0001' }, 'Happy')).toMatchObject({ variantId: '0001', trait: 'Happy' });
    });

    it('still shows something for a species with no Normal, and nothing without faces', () => {
        const odd: PortraitManifest = { id: '0001', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Pain'] } } };
        expect(pickPortraitFace(odd, { shiny: true }, 'Happy')).toMatchObject({ variantId: '0000', trait: 'Pain' });
        expect(pickPortraitFace({ id: '0001', default_variant: '0000', variants: {} }, undefined, 'Happy')).toBeNull();
    });
});

describe('portraitCoatKey', () => {
    it('tells a shiny face from a plain one', () => {
        expect(portraitCoatKey(undefined)).toBe('');
        expect(portraitCoatKey({ shiny: true })).not.toBe(portraitCoatKey(undefined));
        expect(portraitCoatKey({ variantId: '0001' })).not.toBe(portraitCoatKey({ shiny: true }));
    });
});

describe('portraitCoatOf', () => {
    it("reads a sprite's coat as its face's: shiny, fixed variant, arrived form, never mega", () => {
        expect(portraitCoatOf(undefined)).toEqual({});
        expect(portraitCoatOf({ shiny: true })).toEqual({ shiny: true });
        expect(portraitCoatOf({ shiny: true, mega: 'Mega' })).toEqual({ shiny: true });
        expect(portraitCoatOf({ form: '0001' })).toEqual({ variantId: '0001' });
        expect(portraitCoatOf({ variantId: '0001', form: '0002' })).toEqual({ variantId: '0001' });
    });
});

describe('pickCoatVariant', () => {
    it("takes the coat's own variant, and the base only when the coat has none", () => {
        expect(pickCoatVariant(PSYDUCK, { shiny: true })?.variantId).toBe('0000/0001');
        expect(pickCoatVariant(PSYDUCK, undefined)?.variantId).toBe('0000');
        const { '0000/0001': _gone, ...rest } = PSYDUCK.variants;
        expect(pickCoatVariant({ ...PSYDUCK, variants: rest }, { shiny: true })?.variantId).toBe('0000');
        expect(pickCoatVariant({ ...PSYDUCK, variants: {} }, { shiny: true })).toBeNull();
    });
});
