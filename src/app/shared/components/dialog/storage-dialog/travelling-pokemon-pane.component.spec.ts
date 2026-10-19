import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import type { TravellingPokemon } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BrobotTransferService } from '../../../../core/services/transfer/brobot-transfer.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { TravellingPokemonPaneComponent } from './travelling-pokemon-pane.component';

/**
 * The brobot pane's one Minecraft case: a brobot Pokémon that went on from
 * PMD to Minecraft. Its row says where it is, and its action says why it
 * cannot run — bring it back to PMD first — instead of asking brobot.
 */

const IN_MINECRAFT: TravellingPokemon = {
    brobotId: '6f1c2f9e-3a4b-4c5d-8e9f-0a1b2c3d4e5f',
    species: 'Pikachu',
    dexNo: 25,
    shiny: false,
    gender: null,
    brobotLevel: 40,
    pmdLevel: 40,
    levelCapped: false,
    moves: [],
    state: 'in-minecraft',
    registerId: 'a1b2c3d4-e5f6-4789-8abc-def012345678',
    canMove: false,
    blockedReason: 'in-minecraft',
};

describe('TravellingPokemonPaneComponent — in Minecraft', () => {
    const confirm = vi.fn(async () => true);
    const bring = vi.fn();

    beforeEach(async () => {
        confirm.mockClear();
        bring.mockClear();
        await TestBed.configureTestingModule({
            imports: [TravellingPokemonPaneComponent],
            providers: [
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                {
                    provide: BrobotTransferService,
                    useValue: {
                        list: async () => ({ kind: 'linked', pokemon: [IN_MINECRAFT] }),
                        bring,
                    },
                },
                { provide: DialogService, useValue: { confirm } },
                {
                    provide: PortraitLoaderService,
                    useValue: { getTraitsForVariant: async () => ({ variant: null }) },
                },
            ],
        }).compileComponents();
    });

    it('says it is in Minecraft, and refuses with the reason rather than asking', async () => {
        const fixture = TestBed.createComponent(TravellingPokemonPaneComponent);
        const settle = async () => {
            for (let i = 0; i < 3; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
            }
        };
        fixture.detectChanges();
        await settle();
        const el = fixture.nativeElement as HTMLElement;

        expect(el.querySelector('li.row .chip')!.textContent!.trim()).toBe('transfer.state.inMinecraft');
        const button = el.querySelector<HTMLButtonElement>('li.row button')!;
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.getAttribute('aria-label')).toContain('transfer.refusal.inMinecraft');

        button.click();
        await settle();
        expect(confirm).not.toHaveBeenCalled();
        expect(bring).not.toHaveBeenCalled();
        expect(el.querySelector('.notice')!.textContent!.trim()).toBe('transfer.refusal.inMinecraft');
    });
});
