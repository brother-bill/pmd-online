import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { driveInputDevice } from '../../../../../../testing/input-device-drive';
import { RestaurantTutorialCoachComponent } from './restaurant-tutorial-coach.component';
import { RestaurantTutorialCoachStore } from './restaurant-tutorial-coach.store';

/**
 * Spinda's coach card says how to put itself away in the words of the device
 * the player last USED (`InputDeviceService`): Enter or a click, Ⓐ, or a tap.
 * Owner, 2026-11-01: a pad glyph must not show because a controller is
 * plugged in while the player is on mouse and keyboard.
 */
describe('RestaurantTutorialCoachComponent dismiss hint', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render() {
        TestBed.configureTestingModule({
            imports: [RestaurantTutorialCoachComponent],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const store = TestBed.inject(RestaurantTutorialCoachStore);
        store.show({ step: 'order', key: 'story.restaurant.tutorial.coach.order', params: { interact: 'E' } }, () => store.clear());
        const fixture = TestBed.createComponent(RestaurantTutorialCoachComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return { fixture, store, hint: () => host.querySelector('.hint')?.textContent?.trim() };
    }

    it('names the key for a mouse-and-keyboard player with an idle pad connected, Ⓐ after a button edge, and the key again after a key', () => {
        const view = render();
        const drive = driveInputDevice();
        drive.idlePad();
        drive.mouseMove();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.restaurant.tutorial.coach.hintKeys');
        drive.padEdge();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.restaurant.tutorial.coach.hintPad');
        drive.keyDown();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.restaurant.tutorial.coach.hintKeys');
        drive.touch();
        view.fixture.detectChanges();
        expect(view.hint()).toBe('story.restaurant.tutorial.coach.hintTouch');
    });
});
