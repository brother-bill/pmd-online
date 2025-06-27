import { Scene } from 'phaser';
import { PreloaderScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { AssetService } from '../../services/asset.service';

// constructor -> init -> preload -> create -> update -> shutdown -> destroy
export class BootScene extends Scene {
    constructor(
        private preloader: PreloaderScene,
        private assetService: AssetService,
    ) {
        super(Scenes.Boot);
    }

    init() {
        this.scene.add(Scenes.Preloader, this.preloader);
    }

    preload() {
        //  The Boot Scene is typically used to load in any assets you require for your Preloader, such as a game logo or background.
        //  The smaller the file size of the assets, the better, as the Boot Scene itself has no preloader.
        // this.load.image(
        //     'background',
        //     this.assetService.getPmdOnlineAssetUrl('ui/menu-border/MenuBorder-0.png'),
        // );
    }

    create() {
        this.scene.start(Scenes.Preloader);
    }
}
