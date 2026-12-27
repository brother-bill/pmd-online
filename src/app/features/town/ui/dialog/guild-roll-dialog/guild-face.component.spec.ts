import { TestBed } from '@angular/core/testing';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { GuildFaceComponent } from './guild-face.component';

/** A player's face on the Guild Roll: the leader's portrait, the avatar's, or the Guild's emblem. */

async function render(player: { leaderSpecies: string | null; aliasAvatar: string }) {
    const portraits = {
        getManifest: vi.fn(async (dexId: string) => (dexId === '0201' ? null : { id: dexId, default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } })),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: (dexId: string) => `stand-in/${dexId}.png`,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [GuildFaceComponent], providers: [{ provide: PortraitLoaderService, useValue: portraits }] });
    const fixture = TestBed.createComponent(GuildFaceComponent);
    fixture.componentRef.setInput('player', player);
    fixture.componentRef.setInput('emblem', { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const face = () => {
        fixture.detectChanges();
        return el.querySelector('img')?.getAttribute('src') ?? (el.querySelector('app-guild-emblem') ? 'emblem' : 'nothing');
    };
    return { el, face, portraits };
}

describe('GuildFaceComponent', () => {
    it('shows the party leader, and the avatar for a player with no leader', async () => {
        const leader = await render({ leaderSpecies: 'Pikachu', aliasAvatar: 'Snorlax' });
        await vi.waitFor(() => expect(leader.face()).toBe('stand-in/0025.png'));
        const avatar = await render({ leaderSpecies: null, aliasAvatar: 'Snorlax' });
        await vi.waitFor(() => expect(avatar.face()).toBe('stand-in/0143.png'));
    });

    it('shows the Guild\'s emblem with no look at all, and for a species with no portrait', async () => {
        const none = await render({ leaderSpecies: null, aliasAvatar: '' });
        expect(none.face()).toBe('emblem');
        expect(none.portraits.getManifest).not.toHaveBeenCalled();
        const missing = await render({ leaderSpecies: 'Unown', aliasAvatar: '' });
        await vi.waitFor(() => expect(missing.portraits.getManifest).toHaveBeenCalled());
        expect(missing.face()).toBe('emblem');
    });

    it('is decoration: the name is beside it', async () => {
        const { el } = await render({ leaderSpecies: null, aliasAvatar: '' });
        expect(el.getAttribute('aria-hidden')).toBe('true');
    });
});
