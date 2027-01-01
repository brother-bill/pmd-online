import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { partyWaitLine } from '../../../multiplayer/lib/party-wait-lines';
import { DungeonTurnStore } from '../../lib/turn-system';
import { FloorWaitService, type FloorWait } from '../../services/floor-wait/floor-wait.service';
import { FloorWaitScreenComponent } from './floor-wait-screen.component';
import { HudAnnouncerService } from './hud-announcer.service';

describe('FloorWaitScreenComponent', () => {
    const FELL: FloorWait = { way: 'pitfall', names: ['Ana', 'Bo'], choosing: [], seconds: 7 };

    function screen() {
        TestBed.configureTestingModule({
            providers: [{ provide: TranslationService, useValue: { instant: enInstant } }],
        });
        const said = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce').mockImplementation(() => undefined);
        const fixture = TestBed.createComponent(FloorWaitScreenComponent);
        const host = fixture.nativeElement as HTMLElement;
        const show = (wait: FloorWait | null) => {
            TestBed.inject(FloorWaitService).show(wait);
            fixture.detectChanges();
        };
        const lines = () => [...host.querySelectorAll('h2, p')].map(line => line.textContent?.trim());
        fixture.detectChanges();
        return { host, show, lines, said, fixture };
    }

    it('draws nothing while nobody waits', () => {
        const { host, said } = screen();
        expect(host.querySelector('.dark')).toBeNull();
        expect(said).not.toHaveBeenCalled();
    });

    it('says what happened, who is still up there and the countdown, with nothing to press', () => {
        const { host, show, lines } = screen();
        show(FELL);
        expect(lines()).toEqual([
            'You fell through a hole!',
            'Your team is still on the floor above. The next floor starts when everyone comes down.',
            'Still up there: Ana, Bo',
            'The team leaves in 7s either way.',
        ]);
        expect(host.querySelector('section')?.getAttribute('aria-labelledby')).toBe(host.querySelector('h2')?.id);
        expect(host.querySelector('button, a, input, [tabindex]')).toBeNull();
        show(null);
        expect(host.querySelector('.dark')).toBeNull();
    });

    it('has its own title for the stairs, a stand-in for a name nobody told us, and the Pit\'s wait', () => {
        const { show, lines } = screen();
        show({ way: 'stairs', names: [logLine('dungeon.log.party.a-teammate')], choosing: [partyWaitLine(['Ana'])], seconds: null });
        expect(lines()).toEqual([
            'You took the stairs!',
            'Your team is still on the floor above. The next floor starts when everyone comes down.',
            'Still up there: A teammate',
            'Waiting for Ana to choose a move.',
        ]);
    });

    it('is read aloud once as it comes up, not each second', () => {
        const { show, said } = screen();
        show(FELL);
        show({ ...FELL, seconds: 6 });
        show({ ...FELL, names: ['Bo'], seconds: 5 });
        expect(said.mock.calls).toEqual([[
            'You fell through a hole! Your team is still on the floor above. The next floor starts when everyone comes down. Still up there: Ana, Bo',
            { urgent: true },
        ]]);
    });

    it('gives way to a scripted scene', () => {
        const { host, show, fixture } = screen();
        show(FELL);
        const store = TestBed.inject(DungeonTurnStore);
        store.setCutsceneActive(true);
        fixture.detectChanges();
        expect(host.querySelector('.dark')).toBeNull();
        store.setCutsceneActive(false);
    });
});
