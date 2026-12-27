import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import type { PackRoomSet } from '../../../view-3d/rooms/pack-room';
import { WARES_ROOMS } from '../../../view-3d/rooms/pack-room-wares';
import { roomLabel } from '../room-view/room-view.component';
import { RoomSwitcherComponent } from './room-switcher.component';

afterEach(() => TestBed.resetTestingModule());

const [FIRST, SECOND, THIRD] = WARES_ROOMS;

async function bar(selected: PackRoomSet): Promise<{ root: HTMLElement; picked: PackRoomSet[]; name: (set: PackRoomSet) => string }> {
    TestBed.configureTestingModule({ imports: [RoomSwitcherComponent], providers: [{ provide: TranslationService, useValue: enTranslation() }] });
    const fixture = TestBed.createComponent(RoomSwitcherComponent);
    fixture.componentRef.setInput('rooms', [FIRST, SECOND, THIRD]);
    fixture.componentRef.setInput('selected', selected);
    const picked: PackRoomSet[] = [];
    fixture.componentInstance.picked.subscribe(set => picked.push(set));
    await fixture.whenStable();
    const t = (key: string, params?: object): string => TestBed.inject(TranslationService).instant(key, params) as string;
    return { root: fixture.nativeElement as HTMLElement, picked, name: set => roomLabel(t, set) };
}

const button = (root: HTMLElement, id: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;

/** The layout itself is CSS by the view's width; what it leaves out must never be a button's name. */
describe('RoomSwitcherComponent', () => {
    it('names every button in words, whichever pictures the width leaves', async () => {
        const { root, name } = await bar(SECOND);
        expect(button(root, 'room-back').getAttribute('aria-label')).toContain(name(FIRST));
        expect(button(root, 'room-on').getAttribute('aria-label')).toContain(name(THIRD));
        expect(button(root, 'room-all').textContent?.trim()).toBe(name(SECOND));
    });

    it('has a picture to stand in for the name, which says nothing of its own', async () => {
        const { root } = await bar(SECOND);
        const standing = button(root, 'room-all').querySelectorAll('.stands-in');
        expect(standing).toHaveLength(1);
        expect(standing[0].getAttribute('alt') ?? '').toBe('');
        expect(standing[0].textContent?.trim()).toBe('');
    });

    it('goes to the room before and the one after', async () => {
        const { root, picked } = await bar(SECOND);
        button(root, 'room-back').click();
        button(root, 'room-on').click();
        expect(picked).toEqual([FIRST, THIRD]);
    });
});
