// import { Scene } from 'phaser';
//
// export class InputManager {
//     private scene: Scene;
//     private pad?: Phaser.Input.Gamepad.Gamepad;
//     private inputConfig = {
//         deadZone: 0.1, // Analog stick dead zone
//     };
//
//     constructor(scene: Scene) {
//         this.scene = scene;
//         this.setupGamepad();
//     }
//
//     private setupGamepad() {
//         this.scene.input.gamepad.on(
//             'connected',
//             (pad: Phaser.Input.Gamepad.Gamepad) => {
//                 console.log('Gamepad connected:', pad);
//                 this.pad = pad;
//             },
//         );
//
//         this.scene.input.gamepad.on('disconnected', () => {
//             console.log('Gamepad disconnected');
//             this.pad = undefined;
//         });
//     }
//
//     public getMovementInput() {
//         let x = 0;
//         let y = 0;
//
//         // Check keyboard input
//         const keyboard = this.scene.input.keyboard;
//         if (keyboard) {
//             if (keyboard.addKey('LEFT').isDown || keyboard.addKey('A').isDown)
//                 x -= 1;
//             if (keyboard.addKey('RIGHT').isDown || keyboard.addKey('D').isDown)
//                 x += 1;
//             if (keyboard.addKey('UP').isDown || keyboard.addKey('W').isDown)
//                 y -= 1;
//             if (keyboard.addKey('DOWN').isDown || keyboard.addKey('S').isDown)
//                 y += 1;
//         }
//
//         // Check gamepad input
//         if (this.pad) {
//             // Add analog stick input if it's outside the dead zone
//             if (Math.abs(this.pad.leftStick.x) > this.inputConfig.deadZone) {
//                 x += this.pad.leftStick.x;
//             }
//             if (Math.abs(this.pad.leftStick.y) > this.inputConfig.deadZone) {
//                 y += this.pad.leftStick.y;
//             }
//
//             // Add D-pad input
//             if (this.pad.left) x -= 1;
//             if (this.pad.right) x += 1;
//             if (this.pad.up) y -= 1;
//             if (this.pad.down) y += 1;
//         }
//
//         // Normalize the vector if necessary
//         if (x !== 0 || y !== 0) {
//             const length = Math.sqrt(x * x + y * y);
//             x /= length;
//             y /= length;
//         }
//
//         return { x, y };
//     }
//
//     public isActionPressed() {
//         return (
//             (this.scene.input.keyboard &&
//                 this.scene.input.keyboard.addKey('SPACE').isDown) ||
//             (this.pad && this.pad.A)
//         );
//     }
//
//     public isMenuPressed() {
//         return (
//             (this.scene.input.keyboard &&
//                 this.scene.input.keyboard.addKey('ESC').isDown) ||
//             // @ts-ignore
//             (this.pad && this.pad['START'])
//         );
//     }
// }
