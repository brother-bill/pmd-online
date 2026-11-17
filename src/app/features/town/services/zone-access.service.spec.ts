import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { TestBed } from '@angular/core/testing';
import { ZoneAccessService } from './zone-access.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';

function configure(beats: Record<string, boolean> = {}): {
    service: ZoneAccessService;
    getProfile: ReturnType<typeof vi.fn>;
    whenLoaded: ReturnType<typeof vi.fn>;
} {
    const getProfile = vi.fn(async () => ({
        quizCompletedAt: '2026-10-13T00:00:00.000Z',
        rankPoints: 0,
        story: { beats, choices: {}, witnessed: {} },
    }));
    const whenLoaded = vi.fn(async () => {});
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { getProfile } },
            {
                provide: ProgressService,
                useValue: {
                    whenLoaded,
                    clearedIds: () => new Set<string>(),
                    arrivedRegionIds: () => new Set<string>(),
                },
            },
        ],
    });
    return { service: TestBed.inject(ZoneAccessService), getProfile, whenLoaded };
}

describe('ZoneAccessService', () => {
    it('keeps every classified, intro-candidate, unknown and non-place EOS export closed', async () => {
        const { service } = configure({ 'spine.act1.lugia': true });
        const eos = ZONE_REGISTRY.filter(row => row.source === 'explorers');
        expect(eos).toHaveLength(383);
        expect(eos.some(row => row.tags.includes('intro-candidate') && row.nameKey)).toBe(true);
        expect(eos.some(row => !row.nameKey)).toBe(true);
        for (const row of eos) expect(await service.canVisit(row.slug), row.slug).toBe(false);
    });

    it('opens the Plains on a fresh post-quiz save', async () => {
        const { service } = configure();
        for (const slug of [
            'beau-plains', 'sky-blue-plains', 'sacred-field', 'safari', 'wild-plains',
        ]) {
            expect(await service.canVisit(slug)).toBe(true);
        }
    });

    it('holds future-act zones even after Act 1', async () => {
        const { service } = configure({ 'spine.act1.lugia': true });
        for (const slug of [
            'ancient-ruins', 'aged-chamber-an', 'aged-chamber-o',
            'legendary-island', 'stratos-lookout', 'final-island',
            'enclosed-island', 'mt-faraway', 'silver-trench',
        ]) {
            expect(await service.canVisit(slug)).toBe(false);
        }
    });

    it('uses the shared snapshot mapping and refreshes after a beat changes', async () => {
        const beats: Record<string, boolean> = {};
        const { service } = configure(beats);
        expect(await service.canVisit('legendary-island')).toBe(false);
        beats['spine.act2.clash'] = true;
        expect(await service.canVisit('legendary-island')).toBe(true);
        expect(await service.canVisit('final-island')).toBe(false);
        beats['spine.act3.the-road-north'] = true;
        expect(await service.canVisit('final-island')).toBe(true);
    });

    it('closes unknown and inherited object keys without reading the save', async () => {
        const { service, getProfile, whenLoaded } = configure();
        for (const slug of ['unknown-zone', 'toString', '__proto__']) {
            expect(await service.canVisit(slug)).toBe(false);
        }
        expect(getProfile).not.toHaveBeenCalled();
        expect(whenLoaded).not.toHaveBeenCalled();
    });

    it('waits for progress to load before reading the save', async () => {
        const { service, getProfile, whenLoaded } = configure();
        let finishLoading!: () => void;
        whenLoaded.mockImplementation(() => new Promise<void>(resolve => {
            finishLoading = resolve;
        }));
        const visit = service.canVisit('beau-plains');
        expect(getProfile).not.toHaveBeenCalled();
        finishLoading();
        expect(await visit).toBe(true);
        expect(getProfile).toHaveBeenCalledOnce();
    });

    it('closes a zone when its save cannot be read', async () => {
        const { service, getProfile } = configure();
        getProfile.mockRejectedValue(new Error('save unavailable'));
        expect(await service.canVisit('beau-plains')).toBe(false);
    });

    it('closes a zone when progress cannot load', async () => {
        const { service, whenLoaded } = configure();
        whenLoaded.mockRejectedValue(new Error('progress unavailable'));
        expect(await service.canVisit('beau-plains')).toBe(false);
    });
});
