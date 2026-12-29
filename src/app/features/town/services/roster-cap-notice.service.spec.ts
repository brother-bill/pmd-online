import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../testing/en-pack';
import { DatabaseService, type PmdProfile } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ROSTER_CAP_WARNED_SETTING, RosterCapNoticeService } from './roster-cap-notice.service';

/** The square's roster cap notice (doc 93 §5.3 item 3) over the real save layer. */

const { belowCap, step } = BALANCE.rosterCapWarning;
/** Counted from the cap, as the code is, so raising it leaves this spec alone. */
const FIRST = BALANCE.rosterCap - belowCap;
const PLAYED_AT = '2026-12-20T10:00:00.000Z';

function setup(count: number) {
    const fake = fakeDatabaseService({
        profile: [
            { id: 'main', rankPoints: 0, money: 0, storyFlags: {}, settings: { townLook: 'mon-1' }, updatedAt: PLAYED_AT },
        ],
    });
    let used = count;
    /** A new page load over the same save: every service built again. */
    const session = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: RegistryService, useValue: {} },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        TestBed.inject(SaveService).getRosterCount = async () => used;
    };
    session();
    const notices = () => TestBed.inject(ScreenNoticeService);
    return {
        session,
        notices,
        count: (next: number) => {
            used = next;
        },
        /** Enter the square with `next` on the roster, the last notice long gone: the line shown, or null. */
        enter: async (next: number) => {
            used = next;
            notices().dismiss();
            const shown = await TestBed.inject(RosterCapNoticeService).noticeIfNear();
            const text = notices().current()?.text ?? null;
            expect(text !== null).toBe(shown);
            return text;
        },
        /** Another service's notice comes up while the next profile write is under way. */
        noticeDuringSave: (text: string) => {
            const profiles = fake.collections.pmdProfile;
            const upsert = profiles.upsert.bind(profiles);
            vi.spyOn(profiles, 'upsert').mockImplementationOnce(async doc => {
                const written = await upsert(doc);
                notices().show({ text, dismissLabel: 'OK' });
                return written;
            });
        },
        profile: () => fake.collections.pmdProfile.rows[0] as unknown as PmdProfile,
    };
}

const line = (used: number) =>
    enInstant('story.register.cap.notice.near', {
        used: used.toLocaleString(),
        cap: BALANCE.rosterCap.toLocaleString(),
    });

describe('RosterCapNoticeService', () => {
    it('says nothing, and writes nothing, below the first step', async () => {
        const h = setup(FIRST - 1);
        expect(await h.enter(FIRST - 1)).toBeNull();
        expect(h.profile().settings).toEqual({ townLook: 'mon-1' });
    });

    it('shows once at the first step, not again within it or in a new session, and again at the next', async () => {
        const h = setup(FIRST);
        expect(await h.enter(FIRST)).toBe(line(FIRST));
        expect(await h.enter(FIRST)).toBeNull();
        expect(await h.enter(FIRST + step / 2)).toBeNull();
        h.session();
        expect(await h.enter(FIRST + step / 2)).toBeNull();
        expect(await h.enter(FIRST + step)).toBe(line(FIRST + step));
    });

    it('names the roster and the cap as they are, and the cap is the last step', async () => {
        const h = setup(BALANCE.rosterCap);
        const text = await h.enter(BALANCE.rosterCap);
        expect(text).toContain(`${BALANCE.rosterCap.toLocaleString()} of ${BALANCE.rosterCap.toLocaleString()}`);
        expect(await h.enter(BALANCE.rosterCap + 1)).toBeNull();
    });

    it('forgets in silence below the first step, and warns again on the way back', async () => {
        const h = setup(FIRST);
        await h.enter(FIRST);
        expect(await h.enter(FIRST - 1)).toBeNull();
        expect(h.profile().settings).toEqual({ townLook: 'mon-1' });
        expect(await h.enter(FIRST)).toBe(line(FIRST));
    });

    it('lowers the step in silence when the count drops to an earlier one', async () => {
        const h = setup(FIRST + 2 * step);
        await h.enter(FIRST + 2 * step);
        expect(await h.enter(FIRST + step)).toBeNull();
        expect(h.profile().settings?.[ROSTER_CAP_WARNED_SETTING]).toBe(FIRST + step);
        expect(await h.enter(FIRST + 2 * step)).toBe(line(FIRST + 2 * step));
    });

    it('waits for the next entry, unrecorded, while another notice is up', async () => {
        const h = setup(FIRST);
        h.notices().show({ text: 'Togepi joined your team!', dismissLabel: 'OK' });
        expect(await TestBed.inject(RosterCapNoticeService).noticeIfNear()).toBe(false);
        expect(h.notices().current()?.text).toBe('Togepi joined your team!');
        expect(h.profile().settings).toEqual({ townLook: 'mon-1' });
        expect(await h.enter(FIRST)).toBe(line(FIRST));
    });

    it('leaves a notice that came up while it saved, and warns at the next entry, a new session included', async () => {
        const h = setup(FIRST);
        h.noticeDuringSave('Someone on an older version');
        expect(await TestBed.inject(RosterCapNoticeService).noticeIfNear()).toBe(false);
        expect(h.notices().current()?.text).toBe('Someone on an older version');
        expect(h.profile().settings).toEqual({ townLook: 'mon-1' });
        h.session();
        expect(await h.enter(FIRST)).toBe(line(FIRST));
        expect(await h.enter(FIRST)).toBeNull();
    });

    it('goes back to the step told before, not to none, when a later step met another notice', async () => {
        const h = setup(FIRST);
        await h.enter(FIRST);
        h.notices().dismiss();
        h.noticeDuringSave('Someone on an older version');
        h.count(FIRST + step);
        expect(await TestBed.inject(RosterCapNoticeService).noticeIfNear()).toBe(false);
        expect(h.profile().settings?.[ROSTER_CAP_WARNED_SETTING]).toBe(FIRST);
        expect(await h.enter(FIRST)).toBeNull();
        expect(await h.enter(FIRST + step)).toBe(line(FIRST + step));
    });

    it('keeps the other settings, and does not stamp the save as played', async () => {
        const h = setup(FIRST);
        await h.enter(FIRST);
        expect(h.profile().settings).toEqual({ townLook: 'mon-1', [ROSTER_CAP_WARNED_SETTING]: FIRST });
        expect(h.profile().updatedAt).toBe(PLAYED_AT);
    });
});
