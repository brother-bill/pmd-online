import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitManifest } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf } from '../../../../../../shared/lib/portraits/species-portrait';
import { SetOutFooterComponent } from './set-out-footer.component';
import type { SettingOutMember } from './setting-out';

/**
 * The footer's party strip draws each member's OWN face (owner report
 * 2026-12-10: a shiny Groudon showed the plain Groudon portrait under a ✨).
 */
describe('SetOutFooterComponent faces', () => {
    const variant = (path: string) => ({ id: path, path, traits: ['Normal'] });
    let manifests: Record<string, PortraitManifest>;

    beforeEach(() => {
        manifests = {
            '0383': {
                id: '0383',
                default_variant: '0000',
                variants: { '0000': variant('0000'), '0000/0001': variant('0000/0001') },
            },
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getManifest: async (dexId: string) => manifests[dexId] ?? null,
                        preloadTraits: async () => undefined,
                        buildImageUrl: (dexId: string, found: { path: string }, trait: string) =>
                            `portraits/${dexId}/${found.path}/${trait}.png`,
                    },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    function member(shiny: boolean): SettingOutMember {
        return {
            id: 'g',
            species: 'Groudon',
            shiny,
            portrait: portraitOf({ species: 'Groudon', shiny }),
            name: '',
            level: 50,
            levelText: 'Lv 50',
            state: 'leader',
            stateText: 'Leader',
            goes: true,
            ariaLabel: 'Groudon',
        };
    }

    async function face(members: SettingOutMember[]): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(SetOutFooterComponent);
        fixture.componentRef.setInput('members', members);
        for (let i = 0; i < 6; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('.member app-pokemon-icon') as HTMLElement;
    }

    it("draws a shiny leader with its shiny portrait, the ✨ beside it", async () => {
        const icon = await face([member(true)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/0001/Normal.png');
        expect(icon.querySelector('.shiny')).not.toBeNull();
    });

    it('draws a plain leader with the plain portrait and no ✨', async () => {
        const icon = await face([member(false)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/Normal.png');
        expect(icon.querySelector('.shiny')).toBeNull();
    });

    it('falls back to the plain portrait under the ✨ only when the species has no recolor', async () => {
        manifests['0383'] = { id: '0383', default_variant: '0000', variants: { '0000': variant('0000') } };
        const icon = await face([member(true)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/Normal.png');
        expect(icon.querySelector('.shiny')).not.toBeNull();
    });
});
