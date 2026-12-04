import * as THREE from 'three';

export type GameMode = 'high-score' | '301' | 'practice';

export type GamePhase = 'placing' | 'playing';

export type HitZone =
  | 'inner-bull'
  | 'outer-bull'
  | 'single'
  | 'double'
  | 'triple'
  | 'surround'
  | 'miss';

export interface DartScoreResult {
  points: number;
  baseValue: number;
  multiplier: 0 | 1 | 2 | 3;
  zone: HitZone;
  label: string;
  nearWire: boolean;
  distanceFromCenter: number;
}

export interface AimSettings {
  pitchDeg: number; // -8 to +24 degrees elevation compensation
  yawDeg: number; // -8 to +8 degrees windage fine-tune
  power: number; // 0.35 to 1.0 (maps to launch speed)
  showArc: boolean;
}

export interface ThrowOutcome {
  score: DartScoreResult;
  roundTotal: number;
  gameScore: number;
  dartsThrownInRound: number;
  busted: boolean;
  wonGame: boolean;
  roundFinished: boolean;
}

export interface SurfacePlacementPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  isHorizontalSurface: boolean;
  fromDepth: boolean;
}
