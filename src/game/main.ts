import { Game } from 'phaser';

import { Boot } from './scenes/boot';
import { Preloader } from './scenes/preloader';
import { PersonalityQuiz } from './scenes/personality-quiz';
import { DungeonMenu } from './scenes/dungeon-menu';
import { HubWorld } from './scenes/hub-world';

//  Find out more information about the Game Config at:
//  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO, // todo detect WebGL vs Canvas
    scale: {
        width: 1920,
        height: 1080,
        mode: Phaser.Scale.FIT,
        // zoom: 4,
    },
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { y: 0, x: 0 },
            debug: true,
        },
    },
    parent: 'game-container',
    backgroundColor: '#000000',
    scene: [
        Boot,
        Preloader,
        // MainMenu,
        PersonalityQuiz,
        HubWorld,
        DungeonMenu,
    ],
    render: {
        pixelArt: true,
        roundPixels: true,
    },
};

const StartGame = (parent: string) => {
    return new Game({ ...config, parent });
};

export default StartGame;
