import { Scene } from 'phaser';

export class Boot extends Scene {
    constructor() {
        console.log('Boot Constructor');
        super('Boot');
    }

    preload() {
        console.log('Boot Preload');
        //  The Boot Scene is typically used to load in any assets you require for your Preloader, such as a game logo or background.
        //  The smaller the file size of the assets, the better, as the Boot Scene itself has no preloader.
        // this.load.image(
        //     'background',
        //     '/assets/ui/menu-border/MenuBorder-0.png',
        // );
    }

    create() {
        console.log('Boot Create');
        this.scene.start('Preloader');
    }
}
