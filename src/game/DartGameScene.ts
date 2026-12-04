import * as THREE from 'three';
import * as xb from 'xrblocks';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

import {DartAudio} from '../audio/DartAudio.ts';
import {BOARD_RADII, DartboardModel} from '../models/DartboardModel.ts';
import {DART_PALETTES, DartModel} from '../models/DartModel.ts';
import {
  AimSettings,
  GamePhase,
  SurfacePlacementPose,
} from '../types.ts';
import {
  checkBoardPlaneCrossing,
  computeLaunchVelocity,
  predictTrajectory,
  stepBallistics,
  TrajectoryPrediction,
} from './DartPhysics.ts';
import {ScoreManager} from './ScoreManager.ts';
import {
  computeFallbackPlacement,
  computePlacementFromIntersection,
} from './SurfacePlacer.ts';
import {DartHUD} from '../ui/DartHUD.ts';

interface ActiveDart {
  model: DartModel;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  velocity: THREE.Vector3;
  rollAngle: number;
  flightTime: number;
  controller?: xb.Controller;
}

const ARC_SAMPLE_COUNT = 28;
const MAX_ACTIVE_FLIGHT_SECONDS = 3.5;

const _forwardZ = new THREE.Vector3(0, 0, 1);
const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _invBoardMat = new THREE.Matrix4();
const _localHit = new THREE.Vector2();
const _dummy = new THREE.Object3D();
const _tempDir = new THREE.Vector3();
const _tempVel = new THREE.Vector3();

/**
 * Main XR Blocks application script managing surface placement,
 * ballistic aiming, 3D dart flight & impact physics, audio, haptics, and spatial UI.
 */
export class DartGameScene extends xb.Script {
  static dependencies = {
    depth: xb.Depth,
    user: xb.User,
    camera: THREE.Camera,
  };

  private depth!: xb.Depth;
  private user!: xb.User;
  private camera!: THREE.Camera;

  private readonly audio = new DartAudio();
  private readonly scoreManager = new ScoreManager();
  private dartboard!: DartboardModel;
  private hud!: DartHUD;

  private phase: GamePhase = 'placing';
  private aimSettings: AimSettings = {
    pitchDeg: 5,
    yawDeg: 0,
    power: 0.78,
    showArc: true,
  };

  // Placement state
  private readonly previewPose: SurfacePlacementPose = {
    position: new THREE.Vector3(0, 1.45, -1.95),
    quaternion: new THREE.Quaternion(),
    isHorizontalSurface: false,
    fromDepth: false,
  };
  private hasPlacementPose = false;

  // Aiming & charging state
  private readonly aimRay = new THREE.Ray();
  private readonly lastAimOrigin = new THREE.Vector3(0, 1.45, 0);
  private readonly lastAimDir = new THREE.Vector3(0, 0, -1);
  private hasLockedBoardAim = false;
  private isCharging = false;
  private chargeStartMs = 0;
  private lastChargePulseMs = 0;
  private chargeController?: xb.Controller;
  private chargedPower = this.aimSettings.power;

  // Ballistic guide visuals
  private arcInstanced!: THREE.InstancedMesh;
  private arcDotGeo!: THREE.SphereGeometry;
  private arcDotMat!: THREE.MeshBasicMaterial;
  private aimImpactRing!: THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >;
  private readonly trajectoryPoints: THREE.Vector3[] = Array.from(
    {length: ARC_SAMPLE_COUNT},
    () => new THREE.Vector3()
  );
  private readonly trajectoryPrediction: TrajectoryPrediction = {
    pointCount: 0,
    hitBoard: false,
    hitLocalX: 0,
    hitLocalY: 0,
    hitWorldPoint: new THREE.Vector3(),
  };

  // Darts
  private readonly flyingDarts: ActiveDart[] = [];
  private readonly stuckDarts: DartModel[] = [];
  private readyDart!: DartModel;
  private nextDartPaletteIndex = 0;
  private envTexture: THREE.Texture | null = null;

  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);

  init({
    depth,
    user,
    camera,
  }: {
    depth: xb.Depth;
    user: xb.User;
    camera: THREE.Camera;
  }): void {
    this.depth = depth;
    this.user = user;
    this.camera = camera;

    this.setupLightingAndEnvironment();

    const renderer = xb.core.renderer;
    const maxAnisotropy =
      renderer && 'capabilities' in renderer
        ? renderer.capabilities.getMaxAnisotropy()
        : 8;

    this.dartboard = new DartboardModel(maxAnisotropy);
    this.dartboard.setPreviewMode(true);
    this.add(this.dartboard);

    this.hud = new DartHUD(this.aimSettings, {
      onQuickPlace: () => {
        this.audio.unlock();
        this.lockBoardPlacement();
      },
      onRepositionBoard: () => {
        this.audio.playUiTick();
        this.enterPlacementMode();
      },
      onThrowDart: () => {
        this.audio.unlock();
        this.launchDart(undefined, this.aimSettings.power);
      },
      onClearRound: () => {
        this.audio.playUiTick();
        if (this.scoreManager.matchComplete) {
          this.scoreManager.resetMatch();
        } else {
          this.scoreManager.startNextRound();
        }
        this.clearStuckDarts();
        this.hud.syncScoreboard(this.scoreManager);
      },
      onCycleMode: () => {
        this.audio.playUiTick();
        this.scoreManager.cycleMode();
        this.clearStuckDarts();
        this.hud.syncScoreboard(this.scoreManager);
      },
      onToggleMute: () => {
        this.audio.muted = !this.audio.muted;
        if (!this.audio.muted) this.audio.playUiTick();
        return this.audio.muted;
      },
      onAimChange: (next) => {
        this.aimSettings = next;
        this.chargedPower = next.power;
      },
    });

    // Attach Scoreboard Marquee directly above the dartboard face
    this.hud.scoreboardCard.position.set(
      0,
      BOARD_RADII.surroundOuter + 0.16,
      BOARD_RADII.faceZ + 0.01
    );
    this.dartboard.boardAssembly.add(this.hud.scoreboardCard);
    this.add(this.hud.controlCard);

    this.buildAimGuideVisuals();
    this.buildReadyDart();

    computeFallbackPlacement(this.camera, this.previewPose);
    this.dartboard.position.copy(this.previewPose.position);
    this.dartboard.quaternion.copy(this.previewPose.quaternion);
    this.dartboard.setMountStyle(this.previewPose.isHorizontalSurface);
    this.hasPlacementPose = true;

    this.hud.setPhase('placing');
    this.hud.syncScoreboard(this.scoreManager);

    window.addEventListener('keydown', this.onKeyDownBound);
  }

  private setupLightingAndEnvironment(): void {
    // Procedural studio environment map so metals and wires reflect realistically
    const renderer = xb.core.renderer;
    if (renderer && 'compile' in renderer && !xb.isWebGPURenderer(renderer)) {
      try {
        const pmrem = new THREE.PMREMGenerator(renderer as THREE.WebGLRenderer);
        const roomEnv = new RoomEnvironment();
        this.envTexture = pmrem.fromScene(roomEnv, 0.04).texture;
        xb.core.scene.environment = this.envTexture;
        roomEnv.dispose();
        pmrem.dispose();
      } catch {
        // Fallback smoothly if renderer does not support PMREM
      }
    }

    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x334155, 2.2);
    this.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
    keyLight.position.set(1.2, 2.6, 1.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rimLight.position.set(-1.5, 1.2, -1.0);
    this.add(rimLight);
  }

  private buildAimGuideVisuals(): void {
    this.arcDotGeo = new THREE.SphereGeometry(0.0055, 10, 10);
    this.arcDotMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.arcInstanced = new THREE.InstancedMesh(
      this.arcDotGeo,
      this.arcDotMat,
      ARC_SAMPLE_COUNT
    );
    this.arcInstanced.frustumCulled = false;
    this.arcInstanced.xb = {pointerEvents: 'none'};
    this.arcInstanced.visible = false;
    this.add(this.arcInstanced);

    const ringGeo = new THREE.RingGeometry(0.009, 0.017, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimImpactRing = new THREE.Mesh(ringGeo, ringMat);
    this.aimImpactRing.xb = {pointerEvents: 'none'};
    this.aimImpactRing.visible = false;
    this.add(this.aimImpactRing);
  }

  private buildReadyDart(): void {
    this.readyDart = new DartModel(DART_PALETTES[0]);
    this.readyDart.scale.setScalar(1.0);
    this.readyDart.visible = false;
    this.add(this.readyDart);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Space' && this.phase === 'playing') {
      e.preventDefault();
      this.audio.unlock();
      this.launchDart(undefined, this.aimSettings.power);
    } else if (e.code === 'KeyR' && this.phase === 'playing') {
      this.enterPlacementMode();
    } else if (e.code === 'KeyC' && this.phase === 'playing') {
      this.clearStuckDarts();
      this.scoreManager.startNextRound();
      this.hud.syncScoreboard(this.scoreManager);
    }
  }

  private enterPlacementMode(): void {
    this.phase = 'placing';
    this.isCharging = false;
    this.hasLockedBoardAim = false;
    this.clearStuckDarts();
    this.clearFlyingDarts();
    this.dartboard.setPreviewMode(true);
    this.arcInstanced.visible = false;
    this.aimImpactRing.visible = false;
    this.readyDart.visible = false;
    this.hud.setPhase('placing');
    this.hud.setChargeProgress(0);
  }

  private lockBoardPlacement(controller?: xb.Controller): void {
    if (this.phase !== 'placing') return;

    if (!this.hasPlacementPose) {
      computeFallbackPlacement(this.camera, this.previewPose);
    }

    this.dartboard.position.copy(this.previewPose.position);
    this.dartboard.quaternion.copy(this.previewPose.quaternion);
    this.dartboard.setMountStyle(this.previewPose.isHorizontalSurface);
    this.dartboard.setPreviewMode(false);

    this.phase = 'playing';
    this.hasLockedBoardAim = false;
    this.scoreManager.resetMatch();
    this.hud.setPhase('playing');
    this.hud.syncScoreboard(this.scoreManager);
    this.audio.playPlacementLock(controller);
  }

  onSelectStart(event: xb.SelectEvent): void {
    this.audio.unlock();
    const target = event.target ?? event.surface;
    if (this.hud.isUITarget(target)) return;
    if (this.user.isManipulating(this.hud.controlCard)) return;

    if (this.phase === 'placing') {
      if (event.surface === this.depth.depthMesh && event.intersection) {
        computePlacementFromIntersection(
          event.intersection,
          this.camera,
          this.previewPose,
          true
        );
        this.hasPlacementPose = true;
      }
      return;
    }

    // Playing phase: start charging throw
    this.isCharging = true;
    this.chargeStartMs = performance.now();
    this.lastChargePulseMs = this.chargeStartMs;
    this.chargeController = event.source.controller;
    this.chargedPower = this.aimSettings.power;
  }

  onSelectEnd(event: xb.SelectEndEvent): void {
    if (this.hud.isUITarget(event.target ?? event.surface)) return;

    if (this.phase === 'placing') {
      if (!event.completed) return;
      if (event.surface === this.depth.depthMesh && event.intersection) {
        computePlacementFromIntersection(
          event.intersection,
          this.camera,
          this.previewPose,
          true
        );
        this.hasPlacementPose = true;
      }
      this.lockBoardPlacement(event.source.controller);
      return;
    }

    if (this.isCharging) {
      const heldMs = performance.now() - this.chargeStartMs;
      const powerToUse =
        heldMs < 180 ? this.aimSettings.power : this.chargedPower;
      this.isCharging = false;
      this.hud.setChargeProgress(0);

      if (event.completed || event.reason === 'released-outside') {
        this.launchDart(event.source.controller, powerToUse);
      }
      this.chargeController = undefined;
    }
  }

  update(): void {
    const dt = Math.min(0.05, xb.getDeltaTime());
    const elapsed = xb.getElapsedTime();

    this.dartboard.updateEffects(dt, elapsed);

    for (const dart of this.stuckDarts) {
      dart.updateWobble(dt);
    }

    if (this.phase === 'placing') {
      this.updatePlacementPreview(dt);
      return;
    }

    this.updateAimAndCharge(dt);
    this.updateFlyingDarts(dt);
  }

  private updatePlacementPreview(dt: number): void {
    const hit = this.depth?.depthMesh
      ? this.user.getIntersectionAt(this.depth.depthMesh)
      : null;

    if (hit) {
      computePlacementFromIntersection(hit, this.camera, this.previewPose, true);
      this.hasPlacementPose = true;
      this.hud.setPlacementHint(true);
    } else {
      computeFallbackPlacement(this.camera, this.previewPose);
      this.hasPlacementPose = true;
      this.hud.setPlacementHint(false);
    }

    const alpha = 1 - Math.exp(-14 * dt);
    this.dartboard.position.lerp(this.previewPose.position, alpha);
    this.dartboard.quaternion.slerp(this.previewPose.quaternion, alpha);
    this.dartboard.setMountStyle(this.previewPose.isHorizontalSurface);
  }

  private updateAimAndCharge(_dt: number): void {
    // Update charge progress when player holds trigger/pinch/mouse
    if (this.isCharging) {
      const now = performance.now();
      const heldSec = (now - this.chargeStartMs) / 1000;
      if (heldSec >= 0.16) {
        // Oscillate smoothly between 0.45 and 1.0 after 160ms hold
        const cycle = (heldSec - 0.16) * 1.15;
        const wave = 0.5 - 0.5 * Math.cos(cycle * Math.PI);
        this.chargedPower = THREE.MathUtils.lerp(0.42, 1.0, wave);
        const norm = (this.chargedPower - 0.35) / 0.65;
        this.hud.setChargeProgress(norm);

        if (now - this.lastChargePulseMs > 125) {
          this.lastChargePulseMs = now;
          this.audio.playChargePulse(norm, this.chargeController);
        }
      }
    }

    // Read current aiming ray when not hovering over UI controls
    const pointingUI = this.user.isPointingAt(this.hud.controlCard);
    if (!pointingUI || !this.hasLockedBoardAim) {
      const primaryControllerIdx = this.getActiveControllerIndex();
      this.user.getRay(primaryControllerIdx, this.aimRay);

      if (this.aimRay.direction.lengthSq() > 0.1) {
        this.lastAimOrigin.copy(this.aimRay.origin);
        this.lastAimDir.copy(this.aimRay.direction).normalize();
        this.hasLockedBoardAim = true;
      }
    }

    // Offset launch origin slightly below eye/ray line so the throw arc is visible
    this.camera.getWorldPosition(_camPos);
    this.camera.getWorldDirection(_camDir);
    _camRight.crossVectors(_camDir, _worldUp).normalize();

    const throwOrigin = this.lastAimOrigin.clone();
    if (throwOrigin.distanceToSquared(_camPos) < 0.04) {
      // Desktop / mobile screen-center ray: drop origin slightly to right-hand throw height
      throwOrigin.addScaledVector(_worldUp, -0.09);
      throwOrigin.addScaledVector(_camRight, 0.08);
    } else {
      throwOrigin.addScaledVector(_worldUp, -0.02);
    }

    const effectiveSettings: AimSettings = {
      ...this.aimSettings,
      power: this.isCharging ? this.chargedPower : this.aimSettings.power,
    };

    // Position the ready-to-throw dart right at the throw origin oriented along launch vector
    this.readyDart.visible = true;
    this.readyDart.position.copy(throwOrigin);
    computeLaunchVelocity(this.lastAimDir, effectiveSettings, _tempVel);
    if (_tempVel.lengthSq() > 1e-4) {
      _tempDir.copy(_tempVel).normalize();
      this.readyDart.quaternion.setFromUnitVectors(_forwardZ, _tempDir);
    }

    if (!this.aimSettings.showArc) {
      this.arcInstanced.visible = false;
      this.aimImpactRing.visible = false;
      return;
    }

    predictTrajectory(
      throwOrigin,
      this.lastAimDir,
      effectiveSettings,
      this.dartboard.boardAssembly,
      true,
      this.trajectoryPoints,
      this.trajectoryPrediction
    );

    const count = this.trajectoryPrediction.pointCount;
    this.arcInstanced.visible = count > 1;
    this.arcInstanced.count = count;

    for (let i = 0; i < count; i++) {
      _dummy.position.copy(this.trajectoryPoints[i]);
      const t = i / Math.max(1, count - 1);
      _dummy.scale.setScalar(THREE.MathUtils.lerp(0.65, 1.15, t));
      _dummy.updateMatrix();
      this.arcInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.arcInstanced.instanceMatrix.needsUpdate = true;

    if (this.trajectoryPrediction.hitBoard) {
      this.aimImpactRing.visible = true;
      this.aimImpactRing.position.copy(
        this.trajectoryPrediction.hitWorldPoint
      );
      this.aimImpactRing.quaternion.copy(this.dartboard.quaternion);
    } else {
      this.aimImpactRing.visible = false;
    }
  }

  private getActiveControllerIndex(): number {
    const controllers = this.user.controllers;
    for (let i = 0; i < controllers.length; i++) {
      if (controllers[i]?.userData?.selected) return i;
    }
    return 0;
  }

  private launchDart(
    controller?: xb.Controller,
    powerOverride?: number
  ): void {
    if (this.phase !== 'playing') return;

    // Auto-clear previous round's darts if round or match just completed
    if (
      this.scoreManager.matchComplete ||
      this.scoreManager.roundHits.length >= 3
    ) {
      this.scoreManager.startNextRound();
      this.clearStuckDarts();
      this.hud.syncScoreboard(this.scoreManager);
    }

    const palette =
      DART_PALETTES[this.nextDartPaletteIndex % DART_PALETTES.length];
    this.nextDartPaletteIndex += 1;

    const dart = new DartModel(palette);
    this.add(dart);

    const origin = this.readyDart.position.clone();
    const launchSettings: AimSettings = {
      ...this.aimSettings,
      power: powerOverride ?? this.aimSettings.power,
    };

    const velocity = new THREE.Vector3();
    computeLaunchVelocity(this.lastAimDir, launchSettings, velocity);

    dart.position.copy(origin);
    _tempDir.copy(velocity).normalize();
    dart.quaternion.setFromUnitVectors(_forwardZ, _tempDir);

    this.flyingDarts.push({
      model: dart,
      position: origin.clone(),
      prevPosition: origin.clone(),
      velocity,
      rollAngle: 0,
      flightTime: 0,
      controller,
    });

    this.audio.playThrowWhoosh(launchSettings.power, controller);
  }

  private updateFlyingDarts(dt: number): void {
    if (this.flyingDarts.length === 0) return;

    this.dartboard.boardAssembly.updateWorldMatrix(true, false);
    _invBoardMat.copy(this.dartboard.boardAssembly.matrixWorld).invert();

    for (let i = this.flyingDarts.length - 1; i >= 0; i--) {
      const active = this.flyingDarts[i];
      active.flightTime += dt;
      active.prevPosition.copy(active.position);

      stepBallistics(active.position, active.velocity, dt);
      active.rollAngle += 14 * dt;

      active.model.position.copy(active.position);
      if (active.velocity.lengthSq() > 1e-4) {
        _tempDir.copy(active.velocity).normalize();
        active.model.quaternion.setFromUnitVectors(_forwardZ, _tempDir);
        active.model.rotateZ(active.rollAngle);
      }

      // Check dartboard face intersection
      if (
        checkBoardPlaneCrossing(
          active.prevPosition,
          active.position,
          _invBoardMat,
          _localHit
        )
      ) {
        const r = _localHit.length();
        if (r <= BOARD_RADII.surroundOuter) {
          this.handleDartBoardImpact(active, _localHit.x, _localHit.y);
          this.flyingDarts.splice(i, 1);
          continue;
        }
      }

      // Remove if missed & dropped below floor or timed out
      if (
        active.position.y < -0.5 ||
        active.flightTime > MAX_ACTIVE_FLIGHT_SECONDS
      ) {
        this.handleDartMiss(active);
        this.flyingDarts.splice(i, 1);
      }
    }
  }

  private handleDartBoardImpact(
    active: ActiveDart,
    localX: number,
    localY: number
  ): void {
    // Subtle anti-stacking nudge if landing almost identically on an existing dart
    let hitX = localX;
    let hitY = localY;
    for (const existing of this.stuckDarts) {
      const dx = hitX - existing.position.x;
      const dy = hitY - existing.position.y;
      if (Math.hypot(dx, dy) < 0.008) {
        hitX += 0.007;
        hitY += 0.005;
        this.audio.playDartClack();
        break;
      }
    }

    const score = this.dartboard.scoreLocalHit(hitX, hitY);
    const outcome = this.scoreManager.recordHit(score);

    // Reparent dart cleanly into boardAssembly local space at embedded depth
    active.model.removeFromParent();
    this.dartboard.dartsContainer.add(active.model);
    active.model.position.set(hitX, hitY, BOARD_RADII.faceZ - 0.003);

    // Preserve realistic slight entry angle relative to board face
    _tempDir
      .copy(active.velocity)
      .normalize()
      .transformDirection(_invBoardMat)
      .normalize();
    // Point needle into board (-Z in boardAssembly space) with slight incoming angle
    const entryDir = new THREE.Vector3(
      _tempDir.x * 0.35,
      _tempDir.y * 0.35,
      -1
    ).normalize();
    active.model.quaternion.setFromUnitVectors(_forwardZ, entryDir);
    active.model.startImpactWobble();
    this.stuckDarts.push(active.model);

    // Visual impact pulse color
    const pulseColor =
      score.zone === 'inner-bull'
        ? 0xfef08a
        : score.zone === 'triple'
          ? 0x4ade80
          : score.zone === 'double' || score.zone === 'outer-bull'
            ? 0x38bdf8
            : 0xf8fafc;
    this.dartboard.triggerImpactPulse(hitX, hitY, pulseColor);

    this.audio.playBoardImpact(score.zone, score.nearWire, active.controller);

    if (outcome.busted) {
      this.audio.playBust();
    } else if (outcome.wonGame || (outcome.roundFinished && outcome.roundTotal >= 100)) {
      this.audio.playRoundCelebration();
    }

    this.hud.syncScoreboard(this.scoreManager);
  }

  private handleDartMiss(active: ActiveDart): void {
    active.model.removeFromParent();
    active.model.dispose();

    const missScore = this.dartboard.scoreLocalHit(1.0, 1.0);
    const outcome = this.scoreManager.recordHit(missScore);
    this.audio.playBoardImpact('miss', false, active.controller);
    if (outcome.busted) this.audio.playBust();
    this.hud.syncScoreboard(this.scoreManager);
  }

  private clearStuckDarts(): void {
    for (const dart of this.stuckDarts) {
      dart.removeFromParent();
      dart.dispose();
    }
    this.stuckDarts.length = 0;
  }

  private clearFlyingDarts(): void {
    for (const active of this.flyingDarts) {
      active.model.removeFromParent();
      active.model.dispose();
    }
    this.flyingDarts.length = 0;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.clearStuckDarts();
    this.clearFlyingDarts();
    this.readyDart?.dispose();
    this.dartboard?.dispose();
    this.hud?.dispose();
    this.arcDotGeo?.dispose();
    this.arcDotMat?.dispose();
    this.aimImpactRing?.geometry.dispose();
    this.aimImpactRing?.material.dispose();
    this.envTexture?.dispose();
    this.audio.dispose();
  }
}
