// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { RouterModule } from '@angular/router';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from './core/services/asset.service';

describe('AppComponent', () => {
    const mockTranslationService = {
        init: vi.fn(),
    };

    const mockAssetService = {
        getAssetUrl: vi.fn((path: string) => `/assets/${path}`),
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AppComponent, RouterModule.forRoot([])],
            providers: [
                {
                    provide: TranslationService,
                    useValue: mockTranslationService,
                },
                {
                    provide: AssetService,
                    useValue: mockAssetService,
                },
            ],
        }).compileComponents();
    });

    it('should create the app component', () => {
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        const app = fixture.componentInstance;
        expect(app).toBeTruthy();
        expect(mockTranslationService.init).toHaveBeenCalled();
    });

    it(`should have as title 'pmd-online'`, () => {
        const fixture = TestBed.createComponent(AppComponent);
        const app = fixture.componentInstance;
        expect(app.title).toEqual('pmd-online');
    });
});
