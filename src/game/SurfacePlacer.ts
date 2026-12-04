import * as THREE from 'three';
import {SurfacePlacementPose} from '../types.ts';

const _worldUp = new THREE.Vector3(0, 1, 0);
const _worldNormal = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _boardForward = new THREE.Vector3();
const _boardUp = new THREE.Vector3();
const _boardRight = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/**
 * Computes an upright, player-facing dartboard pose from any surface raycast
 * intersection. Vertical surfaces mount flush as wall boards; horizontal
 * surfaces stand upright on the A-frame easel stand.
 */
export function computePlacementFromIntersection(
  intersection: THREE.Intersection,
  camera: THREE.Camera,
  outPose: SurfacePlacementPose,
  fromDepth = true
): SurfacePlacementPose {
  camera.getWorldPosition(_camPos);
  outPose.position.copy(intersection.point);
  outPose.fromDepth = fromDepth;

  const rawNormal = intersection.normal ?? intersection.face?.normal;
  if (!rawNormal) {
    return computeFallbackPlacement(camera, outPose);
  }

  intersection.object.updateWorldMatrix(true, false);
  _worldNormal.copy(rawNormal).transformDirection(intersection.object.matrixWorld).normalize();

  _toCamera.subVectors(_camPos, intersection.point);
  if (_worldNormal.dot(_toCamera) < 0) {
    _worldNormal.negate();
  }

  const isHorizontal = Math.abs(_worldNormal.y) >= 0.55;
  outPose.isHorizontalSurface = isHorizontal;

  if (isHorizontal) {
    // Tabletop / floor: stand upright on easel facing player horizontally
    _boardForward.set(_toCamera.x, 0, _toCamera.z);
    if (_boardForward.lengthSq() < 1e-4) {
      _boardForward.set(0, 0, 1);
    } else {
      _boardForward.normalize();
    }
    _boardUp.copy(_worldUp);
    _boardRight.crossVectors(_boardUp, _boardForward).normalize();
    _boardForward.crossVectors(_boardRight, _boardUp).normalize();
  } else {
    // Wall / vertical surface: mount flush with 20 straight up
    _boardForward.copy(_worldNormal).normalize();
    _boardUp.copy(_worldUp).addScaledVector(_boardForward, -_worldUp.dot(_boardForward));
    if (_boardUp.lengthSq() < 1e-4) {
      _boardUp.set(0, 1, 0);
    } else {
      _boardUp.normalize();
    }
    _boardRight.crossVectors(_boardUp, _boardForward).normalize();
    // Nudge slightly out from wall to avoid depth mesh clipping
    outPose.position.addScaledVector(_boardForward, 0.015);
  }

  _basis.makeBasis(_boardRight, _boardUp, _boardForward);
  outPose.quaternion.setFromRotationMatrix(_basis);
  return outPose;
}

/**
 * Places the dartboard cleanly 1.95 meters ahead of the viewer at eye/chest height.
 */
export function computeFallbackPlacement(
  camera: THREE.Camera,
  outPose: SurfacePlacementPose
): SurfacePlacementPose {
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir);

  const flatForward = _boardForward.set(_camDir.x, 0, _camDir.z);
  if (flatForward.lengthSq() < 1e-4) {
    flatForward.set(0, 0, -1);
  } else {
    flatForward.normalize();
  }

  outPose.position
    .copy(_camPos)
    .addScaledVector(flatForward, 1.95);
  outPose.position.y = Math.max(1.05, _camPos.y - 0.06);
  outPose.isHorizontalSurface = false;
  outPose.fromDepth = false;

  // Board +Z faces back toward camera (-flatForward)
  const faceTowardCam = flatForward.clone().negate();
  _boardUp.copy(_worldUp);
  _boardRight.crossVectors(_boardUp, faceTowardCam).normalize();
  _basis.makeBasis(_boardRight, _boardUp, faceTowardCam);
  outPose.quaternion.setFromRotationMatrix(_basis);
  return outPose;
}
