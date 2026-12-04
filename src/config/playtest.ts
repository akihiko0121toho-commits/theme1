import { PARAMETERS } from './parameters.ts';
import { COMBAT } from './combat.ts';
import type { Rect } from '../simulation/attackGeometry.ts';

// 試遊版の部屋寸法と表示設定。飛行・戦闘・追従カメラの調整値は実験室と共有。
export const PLAYTEST_PARAMETERS = {
  ...PARAMETERS,
  roomWidth: 360,
  roomHeight: 72,
  debug: false,
  showInputDisplay: false,
};

// 配置とギミックの数値は試遊用の仮値。座標は工場内のXY座標。
export const FACTORY_LAYOUT = {
  spawnX: 150,
  gateX: 45,
  rail: { x: 86, width: 19, height: 2, speed: 46 },
  catapult: { x: 181, width: 6, launchSpeed: 34 },
  rings: [
    { x: 112, y: 7, radius: 3.6 },
    { x: 163, y: 19, radius: 2.9 },
    { x: 280, y: 26, radius: 2.1 },
  ],
};

export const PLAYTEST_COMBAT = {
  ...COMBAT,
  gate: { ...COMBAT.gate, offsetX: FACTORY_LAYOUT.gateX - PLAYTEST_PARAMETERS.roomWidth * 0.25 },
};

// XYの衝突箱。描画・ミニマップと共有。タンク、配管、鉄骨などの装飾は含めない。
export const FACTORY_SOLIDS: readonly Rect[] = [
  { x: 221, y: 4, width: 22, height: 8 },
  { x: 221, y: 21, width: 26, height: 8 },
  { x: 252, y: 6, width: 18, height: 12 },
  { x: 252, y: 28, width: 18, height: 8 },
  { x: 278, y: 8, width: 16, height: 16 },
  { x: 278, y: 38, width: 21, height: 8 },
  { x: 319, y: 5, width: 28, height: 10 },
  { x: 322, y: 25, width: 24, height: 6 },
  { x: 337, y: 59, width: 26, height: 26 },
];

export const FACTORY_LOOK = {
  cameraDistance: 29, // XY平面の表示範囲は既存カメラと等しく、Zの遠近感を調整する。
  pixelRatioLimit: 1.5,
  backWallZ: -39,
  equipmentZ: -9,
  baySpacing: 16,
  tankWidth: 8,
  tankHeight: 24,
  pipeRadius: 0.37,
  fogColor: 0x293d4c,
  fogDensity: 0.014,
  daylight: 0xc0dfff,
  daylightIntensity: 2.25,
  fillIntensity: 1.7,
  warmLight: 0xffb372,
  roroScale: 1.18,
  wingScale: 1,
  cloakScale: 1,
  cloakFlutter: 0.34,
};
