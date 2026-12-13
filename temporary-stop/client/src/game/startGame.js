// Phaser 게임을 React가 준 DOM 위에 띄우고, 끝낼 때 깨끗이 치운다
import * as Phaser from 'phaser';
import { WorldScene } from './WorldScene.js';

export function startGame(parent, overlay, session) {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#0b0f22',
    pixelArt: true,
    roundPixels: true,
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth || 800, height: parent.clientHeight || 600 },
    input: { keyboard: false }, // 키보드는 keys.js가 물리 키 위치로 직접 읽는다
    disableContextMenu: true,
  });
  game.scene.add('world', WorldScene, true, { session, overlay });
  window.__game = game; // 브라우저 테스트용 손잡이
  return () => { if (window.__game === game) delete window.__game; game.destroy(true); };
}
