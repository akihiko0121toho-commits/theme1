// 攻撃形状・入力は指示仕様。数値と未確定の処理はすべて試遊用の仮設定。
export const COMBAT = {
  ram: {
    // 秒。大きいほど羽ばたき開始後の攻撃が長続きする。長押しでは延長しない。
    duration: 0.5,
    // 体格に対する倍率。指示値1.2。大きいほど接触しやすい。翼を含めない。
    size: 1.2,
    // 固定威力。大きいほど門のHPが減る。速度補正と加算する。
    damage: 10,
    // 入力時でなく命中時の速度×係数を加算。0は速度補正なし（暫定）。
    speedFactor: 0,
    // 命中後の速度保持率。1は追加減速なし、0で停止。暫定。
    velocityRetention: 1,
    // trueで攻撃中の門との通常衝突を省略。部屋との衝突には影響しない。暫定。
    bypassGateCollision: true,
  },
  lance: {
    // 最低速度。大きいほど助走が必要。入力時の速度を参照。
    minSpeed: 30,
    // 共有スタミナの消費。ユーザー指定で初期値0。増やすと発動回数が減る。
    staminaCost: 0,
    // 秒。大きいほど連射間隔が長い。羽ばたきの待ち時間とは独立。
    cooldown: 3,
    // 溜め開始時の機首から片側に調整できる角度と、毎秒の照準旋回角度。
    aimLimitDegrees: 15,
    aimSpeedDegrees: 90,
    // 溜めの上限（通常時間の秒数）。到達すると自動射出する。
    chargeMaxTime: 3,
    // 溜め中の移動・照準・カメラ補間の倍率。独立した試遊用仮値。
    chargeMotionScale: 0.25,
    chargeAimScale: 0.7,
    chargeCameraScale: 0.65,
    // 専用カメラの表示高と補間の応答速度（毎秒）。
    cameraViewHeight: 14,
    cameraResponse: 10,
    // 判定持続秒数。大きいほど後から範囲に入る対象を拾う。同一対象は一度だけ。
    activeTime: 0.08,
    // 入力時速度から基本威力を求める差し替え可能な仮の比例式。
    speedToDamage: (speed: number) => speed,
    // 通常倍率の底辺／頂点。大きいほど高威力。位置曲線と組み合わせる。
    baseMultiplier: 0.5, tipMultiplier: 1,
    // 位置倍率の指数。1で線形、大きいほど頂点側に高威力が集中。
    positionExponent: 1,
    // Hに対する射程と底辺。指示初期値2H・1H。大きいほど範囲拡大。
    rangeH: 2, baseH: 1,
    // 底辺中心の機首方向オフセット（H倍）。0.5で頭側。大きいほど前へ移る。
    baseOffsetH: 0.5,
    // 頂点円の半径（H倍）。大きいほどクリティカルが出やすい。三角形外も有効。
    criticalRadiusH: 0.2,
    // クリティカル倍率。通常最大倍率以上を推奨。大きいほど高威力。
    criticalMultiplier: 2,
    // 射出後から反動までの秒数。大きいほど停止が長い。射出瞬間は必ず速度0。
    recoilDelay: 0.05,
    // 固定反動の水平・垂直速度。大きいほど後退・上昇。入力速度とは独立。
    recoilX: 20, recoilY: 20,
    // 反動中の操作拘束秒数。大きいほど通常操作への復帰が遅い。
    recoilTime: 0.12,
    // 射出範囲の表示秒数と不透明度。判定時間とは独立。大きいほど長く・濃く見える。
    displayTime: 0.2, opacity: 0.35,
  },
  gate: {
    // 中心座標。xは初期プレイヤー位置からの距離。増やすと右／上へ移動。
    offsetX: 12, y: 4,
    // XY判定の幅・高さ、見た目のみのZ厚み。大きいほど大きな門。
    width: 1, height: 6, depth: 1,
    // 初期・最大HP。大きいほど破壊に必要な累積威力が増える。
    maxHp: 100,
    // 仮の方式切替。hpは累積、thresholdは一撃閾値で開放。進行制限の正式仕様ではない。
    mode: 'hp' as 'hp' | 'threshold',
    // threshold方式の必要一撃威力。大きいほど高速・精密な攻撃が必要。
    threshold: 50,
    // 数値・CRITICALの表示秒数。大きいほど長く残る。HPは常時表示。
    damageDisplayTime: 2,
    // trueで各表示を有効化。判定とダメージには影響しない。
    showHpGauge: true, showCritical: true,
    // trueで破壊後メッシュ非表示。falseでは薄く残す。判定は両方無効。
    hideDestroyed: true,
    // 自動復元秒数。0は自動復元なし。画面の門復元ボタンは常に使用可能。
    autoRestoreTime: 0,
  },
};
export type CombatConfig = typeof COMBAT;
