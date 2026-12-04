import * as THREE from 'three';
import {AimSettings} from '../types.ts';
import {BOARD_RADII} from '../models/DartboardModel.ts';

export const GRAVITY = 9.81;
export const AIR_DRAG = 0.08;

const _worldUp = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _localPrev = new THREE.Vector3();
const _localNext = new THREE.Vector3();
const _quatPitch = new THREE.Quaternion();
const _quatYaw = new THREE.Quaternion();

export interface TrajectoryPrediction {
  pointCount: number;
  hitBoard: boolean;
  hitLocalX: number;
  hitLocalY: number;
  hitWorldPoint: THREE.Vector3;
}

/**
 * Computes initial launch velocity vector given aim direction and angle/power settings.
 */
export function computeLaunchVelocity(
  aimDirection: THREE.Vector3,
  settings: AimSettings,
  outVelocity: THREE.Vector3
): THREE.Vector3 {
  _dir.copy(aimDirection).normalize();

  // Compute local horizontal right axis perpendicular to aimDirection & worldUp
  _right.crossVectors(_dir, _worldUp);
  if (_right.lengthSq() < 1e-5) {
    _right.set(1, 0, 0);
  } else {
    _right.normalize();
  }

  // Apply pitch (positive pitch tilts trajectory upward) & yaw windage
  const pitchRad = THREE.MathUtils.degToRad(settings.pitchDeg);
  const yawRad = THREE.MathUtils.degToRad(-settings.yawDeg);

  _quatPitch.setFromAxisAngle(_right, pitchRad);
  _quatYaw.setFromAxisAngle(_worldUp, yawRad);

  _dir.applyQuaternion(_quatPitch).applyQuaternion(_quatYaw).normalize();

  const speed = THREE.MathUtils.lerp(5.8, 13.8, THREE.MathUtils.clamp(settings.power, 0.25, 1.0));
  return outVelocity.copy(_dir).multiplyScalar(speed);
}

/**
 * Steps a dart's position and velocity over `dt` seconds.
 */
export function stepBallistics(
  position: THREE.Vector3,
  velocity: THREE.Vector3,
  dt: number
): void {
  const dragFactor = Math.max(0, 1 - AIR_DRAG * dt);
  velocity.multiplyScalar(dragFactor);
  velocity.y -= GRAVITY * dt;
  position.addScaledVector(velocity, dt);
}

/**
 * Tests whether a segment from `worldPrev` to `worldNext` crosses the dartboard's
 * front sisal face plane (`z = BOARD_RADII.faceZ` in `boardAssembly` local space).
 */
export function checkBoardPlaneCrossing(
  worldPrev: THREE.Vector3,
  worldNext: THREE.Vector3,
  boardWorldMatrixInverse: THREE.Matrix4,
  outLocalHit: THREE.Vector2
): boolean {
  _localPrev.copy(worldPrev).applyMatrix4(boardWorldMatrixInverse);
  _localNext.copy(worldNext).applyMatrix4(boardWorldMatrixInverse);

  const faceZ = BOARD_RADII.faceZ;
  // Must cross from front (+Z > faceZ) through faceZ toward back (-Z <= faceZ)
  if (_localPrev.z >= faceZ && _localNext.z <= faceZ) {
    const dz = _localPrev.z - _localNext.z;
    const t = dz > 1e-6 ? (_localPrev.z - faceZ) / dz : 0.5;
    const hitX = THREE.MathUtils.lerp(_localPrev.x, _localNext.x, t);
    const hitY = THREE.MathUtils.lerp(_localPrev.y, _localNext.y, t);
    outLocalHit.set(hitX, hitY);
    return true;
  }
  return false;
}

const _hit2D = new THREE.Vector2();
const _invBoardMatrix = new THREE.Matrix4();

/**
 * Predicts ballistic trajectory points into `outPoints` without allocating per-frame.
 */
export function predictTrajectory(
  origin: THREE.Vector3,
  aimDirection: THREE.Vector3,
  settings: AimSettings,
  boardAssembly: THREE.Object3D,
  boardPlaced: boolean,
  outPoints: THREE.Vector3[],
  outResult: TrajectoryPrediction
): void {
  _pos.copy(origin);
  computeLaunchVelocity(aimDirection, settings, _vel);

  boardAssembly.updateWorldMatrix(true, false);
  _invBoardMatrix.copy(boardAssembly.matrixWorld).invert();

  const simStep = 0.016;
  const maxSteps = outPoints.length;
  outResult.pointCount = 0;
  outResult.hitBoard = false;

  for (let i = 0; i < maxSteps; i++) {
    outPoints[i].copy(_pos);
    outResult.pointCount = i + 1;

    _prevPos.copy(_pos);
    stepBallistics(_pos, _vel, simStep);

    if (
      boardPlaced &&
      checkBoardPlaneCrossing(_prevPos, _pos, _invBoardMatrix, _hit2D)
    ) {
      const dist = _hit2D.length();
      if (dist <= BOARD_RADII.surroundOuter + 0.08) {
        outResult.hitBoard = true;
        outResult.hitLocalX = _hit2D.x;
        outResult.hitLocalY = _hit2D.y;
        outResult.hitWorldPoint
          .set(_hit2D.x, _hit2D.y, BOARD_RADII.faceZ + 0.004)
          .applyMatrix4(boardAssembly.matrixWorld);
        if (i + 1 < maxSteps) {
          outPoints[i + 1].copy(outResult.hitWorldPoint);
          outResult.pointCount = i + 2;
        }
        break;
      }
    }

    if (_pos.y < -0.5) break;
  }
}
