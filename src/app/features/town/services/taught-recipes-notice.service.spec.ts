import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../testing/en-pack';
import { CraftingService } from '../../../core/services/craft-bench/crafting.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { TaughtRecipesNoticeService } from './taught-recipes-notice.service';

/** The square's notice for recipes the story taught (doc 53 §3.3, §15). */
describe('TaughtRecipesNoticeService', () => {
    /** What the save has been taught and does not know yet: `learnTaught` answers it once. */
    let unlearned: string[];
    let service: TaughtRecipesNoticeService;
    let notices: ScreenNoticeService;

    beforeEach(() => {
        unlearned = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: CraftingService, useValue: { learnTaught: async () => unlearned.splice(0) } },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        service = TestBed.inject(TaughtRecipesNoticeService);
        notices = TestBed.inject(ScreenNoticeService);
    });

    afterEach(() => TestBed.resetTestingModule());

    it('says nothing when nothing is new', async () => {
        expect(await service.noticeIfTaught()).toBe(false);
        expect(notices.current()).toBeNull();
    });

    it('names several recipes in one notice, an item and a Wardrobe piece alike, and says them once', async () => {
        unlearned = ['guild_badge', 'watering_can_gold', 'scarf_red'];
        expect(await service.noticeIfTaught()).toBe(true);
        expect(notices.current()).toEqual(expect.objectContaining({
            text: '📜 Learned: Guild badge, Gold Watering Can, Red scarf',
            dismissLabel: 'OK',
        }));
        notices.dismiss();
        expect(await service.noticeIfTaught()).toBe(false);
        expect(notices.current()).toBeNull();
    });

    it("waits, learning nothing, while another service's notice is up", async () => {
        unlearned = ['watering_can_gold'];
        notices.show({ text: 'Your Egg is moving!', dismissLabel: 'OK' });
        expect(await service.noticeIfTaught()).toBe(false);
        expect(notices.current()?.text).toBe('Your Egg is moving!');
        expect(unlearned).toEqual(['watering_can_gold']);
        notices.dismiss();
        expect(await service.noticeIfTaught()).toBe(true);
        expect(notices.current()?.text).toBe('📜 Learned: Gold Watering Can');
    });

    it("leaves a notice that came up while it was learning, and names the recipes on the next call", async () => {
        unlearned = ['toolbox'];
        const asked = service.noticeIfTaught();
        notices.show({ text: 'Someone on an older version', dismissLabel: 'OK' });
        expect(await asked).toBe(false);
        expect(notices.current()?.text).toBe('Someone on an older version');
        expect(unlearned).toEqual([]);
        notices.dismiss();
        expect(await service.noticeIfTaught()).toBe(true);
        expect(notices.current()?.text).toBe('📜 Learned: Toolbox');
    });

    it('adds a recipe a beat teaches to its own notice still up, and starts over once that has gone', async () => {
        unlearned = ['scarf_red'];
        await service.noticeIfTaught();
        unlearned = ['watering_can_gold'];
        await service.noticeIfTaught();
        expect(notices.current()?.text).toBe('📜 Learned: Red scarf, Gold Watering Can');
        notices.dismiss();
        unlearned = ['net'];
        await service.noticeIfTaught();
        expect(notices.current()?.text).toBe('📜 Learned: Net');
    });
});
