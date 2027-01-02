import { TestBed } from '@angular/core/testing';
import { CHAT_LAYOUT_MAX_EM, parseChatLayout, type ChatLayout } from './chat-layout-prefs';
import { UiSettingsService } from './ui-settings.service';

const STORAGE_KEY = 'pmd:ui-settings';

/** A fresh injector reads localStorage in its constructor, like a page load. */
function freshService(): UiSettingsService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(UiSettingsService);
}

function stored(): Record<string, unknown> {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
}

const MOVED: ChatLayout = { x: 0.25, y: 0.75, widthEm: 34, heightEm: 18.5 };

describe('chat layout prefs (#6128)', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => {
        localStorage.removeItem(STORAGE_KEY);
        vi.restoreAllMocks();
    });

    describe('parseChatLayout', () => {
        it('keeps a whole layout as it is', () => {
            expect(parseChatLayout(MOVED)).toEqual(MOVED);
            expect(parseChatLayout({ x: 0, y: 1, widthEm: CHAT_LAYOUT_MAX_EM, heightEm: 0.5 })).toEqual({
                x: 0,
                y: 1,
                widthEm: CHAT_LAYOUT_MAX_EM,
                heightEm: 0.5,
            });
        });

        it('keeps only the four fields', () => {
            expect(parseChatLayout({ ...MOVED, docked: true, px: 400 })).toEqual(MOVED);
        });

        it('keeps that it was sized on the bar with the corner alone', () => {
            expect(parseChatLayout({ ...MOVED, corner: true, overBar: true })).toEqual({ ...MOVED, corner: true, overBar: true });
            expect(parseChatLayout({ ...MOVED, overBar: true })).toEqual(MOVED);
        });

        it('refuses garbage', () => {
            for (const raw of [undefined, null, 'chat', 3, true, [], [0.5, 0.5, 30, 12], {}]) {
                expect(parseChatLayout(raw), JSON.stringify(raw)).toBeUndefined();
            }
        });

        it('refuses a partial layout', () => {
            const { x, y, widthEm, heightEm } = MOVED;
            expect(parseChatLayout({ x, y })).toBeUndefined();
            expect(parseChatLayout({ widthEm, heightEm })).toBeUndefined();
            expect(parseChatLayout({ x, y, widthEm })).toBeUndefined();
            expect(parseChatLayout({ y, widthEm, heightEm })).toBeUndefined();
        });

        it('refuses a field that is not a finite number', () => {
            for (const bad of [NaN, Infinity, -Infinity, '0.5', null, true, {}]) {
                for (const key of ['x', 'y', 'widthEm', 'heightEm'] as const) {
                    expect(parseChatLayout({ ...MOVED, [key]: bad }), `${key}: ${String(bad)}`).toBeUndefined();
                }
            }
        });

        it('clamps the position into 0..1', () => {
            expect(parseChatLayout({ ...MOVED, x: -0.4, y: 7 })).toEqual({ ...MOVED, x: 0, y: 1 });
            expect(parseChatLayout({ ...MOVED, x: 1.0001, y: -1e9 })).toEqual({ ...MOVED, x: 1, y: 0 });
        });

        it('refuses a size that is not positive or past the upper bound', () => {
            for (const size of [0, -1, -0.01, CHAT_LAYOUT_MAX_EM + 0.01, 1e6]) {
                expect(parseChatLayout({ ...MOVED, widthEm: size }), `width ${size}`).toBeUndefined();
                expect(parseChatLayout({ ...MOVED, heightEm: size }), `height ${size}`).toBeUndefined();
            }
        });
    });

    describe('UiSettingsService', () => {
        it('starts docked and stores nothing for the chat until it is moved', () => {
            const service = freshService();
            expect(service.chatLayout()).toBeUndefined();
            service.setScale(1.25);
            expect(stored()).not.toHaveProperty('chatLayout');
        });

        it('round-trips a layout through localStorage', () => {
            freshService().setChatLayout(MOVED);
            expect(stored()['chatLayout']).toEqual(MOVED);
            expect(freshService().chatLayout()).toEqual(MOVED);
        });

        it('keeps the other settings beside it', () => {
            const service = freshService();
            service.setScale(1.5);
            service.setChatUi('hide');
            service.setChatLayout(MOVED);
            const reloaded = freshService();
            expect(reloaded.scale()).toBe(1.5);
            expect(reloaded.chatUi()).toBe('hide');
            expect(reloaded.chatLayout()).toEqual(MOVED);
        });

        it('clamps what it writes, like what it reads', () => {
            const service = freshService();
            service.setChatLayout({ ...MOVED, x: 2, y: -1 });
            expect(service.chatLayout()).toEqual({ ...MOVED, x: 1, y: 0 });
            expect(stored()['chatLayout']).toEqual({ ...MOVED, x: 1, y: 0 });
        });

        it('ignores a malformed layout and keeps the last good one', () => {
            const service = freshService();
            service.setChatLayout(MOVED);
            service.setChatLayout({ ...MOVED, widthEm: NaN });
            service.setChatLayout(null as never);
            expect(service.chatLayout()).toEqual(MOVED);
            expect(freshService().chatLayout()).toEqual(MOVED);
        });

        it('reset goes back to docked and removes the stored field', () => {
            freshService().setChatLayout(MOVED);
            const service = freshService();
            service.resetChatLayout();
            expect(service.chatLayout()).toBeUndefined();
            expect(stored()).not.toHaveProperty('chatLayout');
            expect(freshService().chatLayout()).toBeUndefined();
        });

        it('keeps the default when storage is corrupt', () => {
            localStorage.setItem(STORAGE_KEY, 'not json {');
            expect(freshService().chatLayout()).toBeUndefined();
            for (const chatLayout of ['top-left', 1, null, [], {}, { x: 0.5, y: 0.5 }, { ...MOVED, heightEm: -3 }]) {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, chatLayout }));
                expect(freshService().chatLayout(), JSON.stringify(chatLayout)).toBeUndefined();
            }
        });

        it('drops a corrupt stored layout on the next write', () => {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, chatLayout: { x: 'left' } }));
            freshService().setScale(1.25);
            expect(stored()).not.toHaveProperty('chatLayout');
        });

        it('keeps the session layout when storage cannot persist it', () => {
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new Error('blocked');
            });
            const service = freshService();
            service.setChatLayout(MOVED);
            expect(service.chatLayout()).toEqual(MOVED);
        });
    });
});
