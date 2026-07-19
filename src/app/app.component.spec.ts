// EventBus wraps a Phaser EventEmitter; stub the package for jsdom
// (real Phaser's boot-time canvas probe crashes without a 2d context).
vi.mock('phaser', () => ({
    Events: {
        EventEmitter: class {
            emit(): boolean {
                return true;
            }
            on(): this {
                return this;
            }
            off(): this {
                return this;
            }
            removeAllListeners(): this {
                return this;
            }
        },
    },
}));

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
