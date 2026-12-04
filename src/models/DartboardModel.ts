import * as THREE from 'three';
import {DartScoreResult, HitZone} from '../types.ts';

/** Official clockwise dartboard sector order starting from 12 o'clock (20). */
export const SECTOR_ORDER = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

/** Regulation-proportioned radii in meters (slightly scaled for crisp AR readability). */
export const BOARD_RADII = {
  innerBull: 0.012,
  outerBull: 0.028,
  tripleInner: 0.102,
  tripleOuter: 0.118,
  doubleInner: 0.168,
  doubleOuter: 0.184,
  sisalOuter: 0.228,
  surroundOuter: 0.272,
  faceZ: 0.018,
} as const;

interface ImpactPulse {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
  duration: number;
}

/**
 * Detailed multi-part 3D tournament dartboard with procedural sisal texture,
 * 3D steel spider wires, number ring, walnut/brass surround, and adaptive
 * floor/tabletop easel stand.
 */
export class DartboardModel extends THREE.Group {
  public readonly boardAssembly = new THREE.Group();
  public readonly easelAssembly = new THREE.Group();
  public readonly dartsContainer = new THREE.Group();
  public readonly hitProxy: THREE.Mesh;

  private readonly disposables: Array<{dispose: () => void}> = [];
  private readonly previewRing: THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >;
  private readonly impactPulses: ImpactPulse[] = [];
  private readonly pulseGeometry: THREE.RingGeometry;
  private isPreview = false;

  private readonly sisalMaterial: THREE.MeshStandardMaterial;
  private readonly surroundMaterial: THREE.MeshStandardMaterial;
  private readonly cabinetMaterial: THREE.MeshStandardMaterial;
  private readonly wireMaterial: THREE.MeshStandardMaterial;
  private readonly brassMaterial: THREE.MeshStandardMaterial;
  private readonly numberMaterial: THREE.MeshStandardMaterial;

  constructor(maxAnisotropy = 8) {
    super();
    this.name = 'DartboardRig';

    const {colorTexture, bumpTexture} = this.createSisalTextures(maxAnisotropy);
    const numberTexture = this.createNumberRingTexture(maxAnisotropy);

    this.sisalMaterial = new THREE.MeshStandardMaterial({
      map: colorTexture,
      bumpMap: bumpTexture,
      bumpScale: 0.0025,
      roughness: 0.88,
      metalness: 0.02,
    });

    this.surroundMaterial = new THREE.MeshStandardMaterial({
      color: 0x16181f,
      roughness: 0.78,
      metalness: 0.08,
    });

    this.cabinetMaterial = new THREE.MeshStandardMaterial({
      color: 0x4b2c1a,
      roughness: 0.44,
      metalness: 0.06,
    });

    this.wireMaterial = new THREE.MeshStandardMaterial({
      color: 0xe6ebf2,
      roughness: 0.18,
      metalness: 0.94,
    });

    this.brassMaterial = new THREE.MeshStandardMaterial({
      color: 0xd4a64a,
      roughness: 0.24,
      metalness: 0.9,
    });

    this.numberMaterial = new THREE.MeshStandardMaterial({
      map: numberTexture,
      transparent: true,
      alphaTest: 0.15,
      roughness: 0.35,
      metalness: 0.45,
    });

    this.disposables.push(
      colorTexture,
      bumpTexture,
      numberTexture,
      this.sisalMaterial,
      this.surroundMaterial,
      this.cabinetMaterial,
      this.wireMaterial,
      this.brassMaterial,
      this.numberMaterial
    );

    this.buildBoardAssembly();
    this.buildEaselAssembly();

    // Invisible interaction / raycast proxy covering the entire board face
    const proxyGeo = new THREE.CircleGeometry(BOARD_RADII.surroundOuter, 48);
    const proxyMat = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });
    this.hitProxy = new THREE.Mesh(proxyGeo, proxyMat);
    this.hitProxy.position.z = BOARD_RADII.faceZ + 0.002;
    this.hitProxy.name = 'DartboardHitProxy';
    this.boardAssembly.add(this.hitProxy);
    this.disposables.push(proxyGeo, proxyMat);

    // Subtle placement guide halo
    const previewGeo = new THREE.RingGeometry(
      BOARD_RADII.surroundOuter + 0.01,
      BOARD_RADII.surroundOuter + 0.025,
      64
    );
    const previewMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewRing = new THREE.Mesh(previewGeo, previewMat);
    this.previewRing.position.z = BOARD_RADII.faceZ + 0.003;
    this.previewRing.visible = false;
    this.previewRing.xb = {pointerEvents: 'none'};
    this.boardAssembly.add(this.previewRing);
    this.disposables.push(previewGeo, previewMat);

    this.pulseGeometry = new THREE.RingGeometry(0.01, 0.02, 32);
    this.disposables.push(this.pulseGeometry);

    this.boardAssembly.add(this.dartsContainer);
    this.add(this.boardAssembly);
    this.add(this.easelAssembly);
    this.easelAssembly.visible = false;
  }

  private buildBoardAssembly(): void {
    const faceZ = BOARD_RADII.faceZ;

    // 1. Rear walnut cabinet backing disk
    const backingGeo = new THREE.CylinderGeometry(
      BOARD_RADII.surroundOuter + 0.012,
      BOARD_RADII.surroundOuter + 0.016,
      0.024,
      64
    );
    backingGeo.rotateX(Math.PI / 2);
    const backing = new THREE.Mesh(backingGeo, this.cabinetMaterial);
    backing.position.z = -0.008;
    backing.castShadow = true;
    backing.receiveShadow = true;
    this.boardAssembly.add(backing);
    this.disposables.push(backingGeo);

    // 2. Matte elastomer/felt protective surround collar
    const surroundGeo = new THREE.RingGeometry(
      BOARD_RADII.sisalOuter - 0.002,
      BOARD_RADII.surroundOuter,
      64
    );
    const surround = new THREE.Mesh(surroundGeo, this.surroundMaterial);
    surround.position.z = faceZ - 0.003;
    surround.receiveShadow = true;
    this.boardAssembly.add(surround);
    this.disposables.push(surroundGeo);

    // 3. Beveled brass + walnut outer trim torus
    const outerTrimGeo = new THREE.TorusGeometry(
      BOARD_RADII.surroundOuter + 0.005,
      0.011,
      16,
      64
    );
    const outerTrim = new THREE.Mesh(outerTrimGeo, this.cabinetMaterial);
    outerTrim.position.z = faceZ - 0.004;
    outerTrim.castShadow = true;
    this.boardAssembly.add(outerTrim);
    this.disposables.push(outerTrimGeo);

    const brassBandGeo = new THREE.TorusGeometry(
      BOARD_RADII.sisalOuter + 0.001,
      0.0035,
      12,
      64
    );
    const brassBand = new THREE.Mesh(brassBandGeo, this.brassMaterial);
    brassBand.position.z = faceZ + 0.001;
    this.boardAssembly.add(brassBand);
    this.disposables.push(brassBandGeo);

    // 4. Sisal bristle cylinder face
    const sisalGeo = new THREE.CylinderGeometry(
      BOARD_RADII.sisalOuter,
      BOARD_RADII.sisalOuter,
      0.024,
      64
    );
    sisalGeo.rotateX(Math.PI / 2);
    // Remap cylinder top cap UVs cleanly onto the flat circular sisal face
    const sisalDiscGeo = new THREE.CircleGeometry(BOARD_RADII.sisalOuter, 64);
    const sisalSideGeo = new THREE.CylinderGeometry(
      BOARD_RADII.sisalOuter,
      BOARD_RADII.sisalOuter,
      0.02,
      64,
      1,
      true
    );
    sisalSideGeo.rotateX(Math.PI / 2);

    const sisalFace = new THREE.Mesh(sisalDiscGeo, this.sisalMaterial);
    sisalFace.position.z = faceZ;
    sisalFace.receiveShadow = true;
    this.boardAssembly.add(sisalFace);

    const sisalRim = new THREE.Mesh(sisalSideGeo, this.surroundMaterial);
    sisalRim.position.z = faceZ - 0.01;
    this.boardAssembly.add(sisalRim);
    this.disposables.push(sisalGeo, sisalDiscGeo, sisalSideGeo);

    // 5. 3D Steel Spider Wires (concentric rings + 20 radial dividers)
    const wireZ = faceZ + 0.0018;
    const wireRadii = [
      BOARD_RADII.innerBull,
      BOARD_RADII.outerBull,
      BOARD_RADII.tripleInner,
      BOARD_RADII.tripleOuter,
      BOARD_RADII.doubleInner,
      BOARD_RADII.doubleOuter,
    ];
    for (const radius of wireRadii) {
      const rGeo = new THREE.TorusGeometry(radius, 0.0013, 8, 64);
      const rMesh = new THREE.Mesh(rGeo, this.wireMaterial);
      rMesh.position.z = wireZ;
      this.boardAssembly.add(rMesh);
      this.disposables.push(rGeo);
    }

    // Number ring outer wire
    const numWireGeo = new THREE.TorusGeometry(
      BOARD_RADII.sisalOuter - 0.008,
      0.0015,
      8,
      64
    );
    const numWire = new THREE.Mesh(numWireGeo, this.wireMaterial);
    numWire.position.z = wireZ + 0.004;
    this.boardAssembly.add(numWire);
    this.disposables.push(numWireGeo);

    // 20 radial divider wires using InstancedMesh
    const spokeLength = BOARD_RADII.doubleOuter - BOARD_RADII.outerBull;
    const spokeGeo = new THREE.CylinderGeometry(0.0011, 0.0011, spokeLength, 6);
    const spokeInstanced = new THREE.InstancedMesh(
      spokeGeo,
      this.wireMaterial,
      20
    );
    const dummy = new THREE.Object3D();
    const midR = (BOARD_RADII.outerBull + BOARD_RADII.doubleOuter) * 0.5;
    for (let i = 0; i < 20; i++) {
      // Sector 20 is centered at angle 0 (top/+Y); boundaries are at (i + 0.5) * 18 deg
      const angle = ((i + 0.5) * Math.PI * 2) / 20;
      dummy.position.set(Math.sin(angle) * midR, Math.cos(angle) * midR, wireZ);
      dummy.rotation.set(0, 0, -angle);
      dummy.updateMatrix();
      spokeInstanced.setMatrixAt(i, dummy.matrix);
    }
    spokeInstanced.computeBoundingSphere();
    this.boardAssembly.add(spokeInstanced);
    this.disposables.push(spokeGeo);

    // 6. Raised crisp number ring overlay
    const numberDiscGeo = new THREE.PlaneGeometry(
      BOARD_RADII.sisalOuter * 2,
      BOARD_RADII.sisalOuter * 2
    );
    const numberDisc = new THREE.Mesh(numberDiscGeo, this.numberMaterial);
    numberDisc.position.z = wireZ + 0.003;
    numberDisc.xb = {pointerEvents: 'none'};
    this.boardAssembly.add(numberDisc);
    this.disposables.push(numberDiscGeo);

    // 7. Top brass hanging bracket (visible on wall mount)
    const bracketGeo = new THREE.TorusGeometry(0.018, 0.0035, 8, 24);
    const bracket = new THREE.Mesh(bracketGeo, this.brassMaterial);
    bracket.position.set(0, BOARD_RADII.surroundOuter + 0.018, -0.004);
    this.boardAssembly.add(bracket);
    this.disposables.push(bracketGeo);
  }

  private buildEaselAssembly(): void {
    // Tabletop / floor A-frame tripod stand supporting the board upright
    // Origin (0,0,0) of rig rests at the surface contact point when easel is active.
    const legGeo = new THREE.CylinderGeometry(0.012, 0.009, 0.62, 12);
    const footGeo = new THREE.CylinderGeometry(0.015, 0.017, 0.018, 12);
    const crossbarGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.34, 12);
    crossbarGeo.rotateZ(Math.PI / 2);

    const leftLeg = new THREE.Mesh(legGeo, this.cabinetMaterial);
    leftLeg.position.set(-0.14, 0.29, -0.02);
    leftLeg.rotation.z = -0.22;
    leftLeg.rotation.x = 0.08;

    const rightLeg = new THREE.Mesh(legGeo, this.cabinetMaterial);
    rightLeg.position.set(0.14, 0.29, -0.02);
    rightLeg.rotation.z = 0.22;
    rightLeg.rotation.x = 0.08;

    const rearLegGeo = new THREE.CylinderGeometry(0.011, 0.008, 0.64, 12);
    const rearLeg = new THREE.Mesh(rearLegGeo, this.cabinetMaterial);
    rearLeg.position.set(0, 0.29, -0.17);
    rearLeg.rotation.x = -0.34;

    const crossbar = new THREE.Mesh(crossbarGeo, this.brassMaterial);
    crossbar.position.set(0, 0.22, -0.01);

    const footLeft = new THREE.Mesh(footGeo, this.brassMaterial);
    footLeft.position.set(-0.205, 0.009, 0.004);
    const footRight = new THREE.Mesh(footGeo, this.brassMaterial);
    footRight.position.set(0.205, 0.009, 0.004);
    const footRear = new THREE.Mesh(footGeo, this.brassMaterial);
    footRear.position.set(0, 0.009, -0.275);

    // Brass cradle hooks holding the bottom edge of the dartboard
    const cradleGeo = new THREE.BoxGeometry(0.045, 0.024, 0.045);
    const cradle = new THREE.Mesh(cradleGeo, this.brassMaterial);
    cradle.position.set(0, 0.23, 0.01);

    this.easelAssembly.add(
      leftLeg,
      rightLeg,
      rearLeg,
      crossbar,
      footLeft,
      footRight,
      footRear,
      cradle
    );
    this.disposables.push(legGeo, footGeo, crossbarGeo, rearLegGeo, cradleGeo);
  }

  /**
   * Switches between flush wall-mount mode and tabletop/floor easel stand mode.
   */
  public setMountStyle(useEasel: boolean): void {
    this.easelAssembly.visible = useEasel;
    if (useEasel) {
      // Elevate board above easel base so feet sit flush at local y = 0
      this.boardAssembly.position.set(0, 0.51, 0.025);
    } else {
      this.boardAssembly.position.set(0, 0, 0.022);
    }
  }

  public setPreviewMode(enabled: boolean): void {
    this.isPreview = enabled;
    this.previewRing.visible = enabled;
    const opacity = enabled ? 0.55 : 1.0;
    const transparent = enabled;

    for (const mat of [
      this.sisalMaterial,
      this.surroundMaterial,
      this.cabinetMaterial,
      this.wireMaterial,
      this.brassMaterial,
      this.numberMaterial,
    ]) {
      mat.transparent = transparent || mat === this.numberMaterial;
      mat.opacity = opacity;
      mat.needsUpdate = true;
    }
  }

  public updateEffects(dt: number, elapsedTime: number): void {
    if (this.isPreview) {
      const pulse = 0.72 + Math.sin(elapsedTime * 5) * 0.22;
      this.previewRing.material.opacity = pulse;
      const scale = 1 + Math.sin(elapsedTime * 5) * 0.02;
      this.previewRing.scale.setScalar(scale);
    }

    for (let i = this.impactPulses.length - 1; i >= 0; i--) {
      const p = this.impactPulses[i];
      p.age += dt;
      const t = Math.min(1, p.age / p.duration);
      const scale = 1 + t * 3.8;
      p.mesh.scale.setScalar(scale);
      p.mesh.material.opacity = (1 - t) * 0.85;
      if (t >= 1) {
        p.mesh.removeFromParent();
        p.mesh.material.dispose();
        this.impactPulses.splice(i, 1);
      }
    }
  }

  public triggerImpactPulse(
    localX: number,
    localY: number,
    colorHex: number
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.pulseGeometry, mat);
    ring.position.set(localX, localY, BOARD_RADII.faceZ + 0.004);
    ring.xb = {pointerEvents: 'none'};
    this.boardAssembly.add(ring);
    this.impactPulses.push({mesh: ring, age: 0, duration: 0.55});
  }

  /**
   * Computes official dartboard score from coordinates in `boardAssembly` local XY space.
   */
  public scoreLocalHit(localX: number, localY: number): DartScoreResult {
    const r = Math.hypot(localX, localY);

    // Distance to nearest concentric wire
    const ringWires = [
      BOARD_RADII.innerBull,
      BOARD_RADII.outerBull,
      BOARD_RADII.tripleInner,
      BOARD_RADII.tripleOuter,
      BOARD_RADII.doubleInner,
      BOARD_RADII.doubleOuter,
    ];
    let minRingWireDist = Infinity;
    for (const w of ringWires) {
      minRingWireDist = Math.min(minRingWireDist, Math.abs(r - w));
    }

    // Angle clockwise from 12 o'clock (+Y), in [0, 2π)
    let angle = Math.atan2(localX, localY);
    if (angle < 0) angle += Math.PI * 2;
    const sectorSize = (Math.PI * 2) / 20;
    const shiftedAngle = (angle + sectorSize * 0.5) % (Math.PI * 2);
    const sectorIndex = Math.floor(shiftedAngle / sectorSize);
    const baseValue = SECTOR_ORDER[sectorIndex];

    const angleToSpoke = Math.abs(
      (shiftedAngle % sectorSize) - sectorSize * 0.5
    );
    const radialWireDist =
      r > BOARD_RADII.outerBull && r < BOARD_RADII.doubleOuter
        ? Math.sin(angleToSpoke) * r
        : Infinity;
    const nearWire = Math.min(minRingWireDist, radialWireDist) < 0.0032;

    if (r <= BOARD_RADII.innerBull) {
      return {
        points: 50,
        baseValue: 25,
        multiplier: 2,
        zone: 'inner-bull',
        label: 'BULLSEYE!',
        nearWire,
        distanceFromCenter: r,
      };
    }

    if (r <= BOARD_RADII.outerBull) {
      return {
        points: 25,
        baseValue: 25,
        multiplier: 1,
        zone: 'outer-bull',
        label: 'OUTER BULL • 25',
        nearWire,
        distanceFromCenter: r,
      };
    }

    if (r <= BOARD_RADII.doubleOuter) {
      let multiplier: 1 | 2 | 3 = 1;
      let zone: HitZone = 'single';
      let prefix = '';

      if (r >= BOARD_RADII.tripleInner && r <= BOARD_RADII.tripleOuter) {
        multiplier = 3;
        zone = 'triple';
        prefix = 'TRIPLE ';
      } else if (
        r >= BOARD_RADII.doubleInner &&
        r <= BOARD_RADII.doubleOuter
      ) {
        multiplier = 2;
        zone = 'double';
        prefix = 'DOUBLE ';
      }

      const points = baseValue * multiplier;
      return {
        points,
        baseValue,
        multiplier,
        zone,
        label: `${prefix}${baseValue} (+${points})`,
        nearWire,
        distanceFromCenter: r,
      };
    }

    if (r <= BOARD_RADII.surroundOuter) {
      return {
        points: 0,
        baseValue: 0,
        multiplier: 0,
        zone: 'surround',
        label: 'SURROUND (0)',
        nearWire: false,
        distanceFromCenter: r,
      };
    }

    return {
      points: 0,
      baseValue: 0,
      multiplier: 0,
      zone: 'miss',
      label: 'MISS (0)',
      nearWire: false,
      distanceFromCenter: r,
    };
  }

  private createSisalTextures(maxAnisotropy: number): {
    colorTexture: THREE.CanvasTexture;
    bumpTexture: THREE.CanvasTexture;
  } {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bCtx = bumpCanvas.getContext('2d')!;

    const cx = size / 2;
    const cy = size / 2;
    const pxPerMeter = cx / BOARD_RADII.sisalOuter;

    // Background sisal black base
    ctx.fillStyle = '#14161b';
    ctx.fillRect(0, 0, size, size);

    const drawRingSector = (
      rInM: number,
      rOutM: number,
      a0: number,
      a1: number,
      color: string
    ) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rOutM * pxPerMeter, a0, a1, false);
      ctx.arc(cx, cy, rInM * pxPerMeter, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    const sectorAngle = (Math.PI * 2) / 20;
    for (let i = 0; i < 20; i++) {
      // Canvas angle: 0 is +X (3 o'clock), -PI/2 is 12 o'clock (+Y in Three.js)
      const centerAngle = -Math.PI / 2 + i * sectorAngle;
      const a0 = centerAngle - sectorAngle / 2;
      const a1 = centerAngle + sectorAngle / 2;
      const even = i % 2 === 0;

      const singleColor = even ? '#14161c' : '#ece0c6';
      const ringColor = even ? '#d62828' : '#1b7a43';

      drawRingSector(BOARD_RADII.outerBull, BOARD_RADII.tripleInner, a0, a1, singleColor);
      drawRingSector(BOARD_RADII.tripleInner, BOARD_RADII.tripleOuter, a0, a1, ringColor);
      drawRingSector(BOARD_RADII.tripleOuter, BOARD_RADII.doubleInner, a0, a1, singleColor);
      drawRingSector(BOARD_RADII.doubleInner, BOARD_RADII.doubleOuter, a0, a1, ringColor);
    }

    // Outer & Inner Bull
    ctx.beginPath();
    ctx.arc(cx, cy, BOARD_RADII.outerBull * pxPerMeter, 0, Math.PI * 2);
    ctx.fillStyle = '#1b7a43';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, BOARD_RADII.innerBull * pxPerMeter, 0, Math.PI * 2);
    ctx.fillStyle = '#d62828';
    ctx.fill();

    // Organic sisal bristle fiber grain overlay + bump map
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    const imgData = ctx.getImageData(0, 0, size, size);
    const bumpData = bCtx.getImageData(0, 0, size, size);
    const px = imgData.data;
    const bPx = bumpData.data;
    for (let i = 0; i < px.length; i += 4) {
      const grain = (Math.random() - 0.5) * 18;
      px[i] = Math.min(255, Math.max(0, px[i] + grain));
      px[i + 1] = Math.min(255, Math.max(0, px[i + 1] + grain));
      px[i + 2] = Math.min(255, Math.max(0, px[i + 2] + grain));

      const bVal = 128 + grain * 3;
      bPx[i] = bVal;
      bPx[i + 1] = bVal;
      bPx[i + 2] = bVal;
    }
    ctx.putImageData(imgData, 0, 0);
    bCtx.putImageData(bumpData, 0, 0);

    const colorTexture = new THREE.CanvasTexture(canvas);
    colorTexture.colorSpace = THREE.SRGBColorSpace;
    colorTexture.anisotropy = maxAnisotropy;

    const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
    bumpTexture.anisotropy = maxAnisotropy;

    return {colorTexture, bumpTexture};
  }

  private createNumberRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const cx = size / 2;
    const cy = size / 2;
    const pxPerMeter = cx / BOARD_RADII.sisalOuter;
    const numR =
      (BOARD_RADII.doubleOuter + BOARD_RADII.sisalOuter) * 0.51 * pxPerMeter;

    ctx.clearRect(0, 0, size, size);
    ctx.font = '700 48px "Google Sans", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const sectorAngle = (Math.PI * 2) / 20;
    for (let i = 0; i < 20; i++) {
      const angle = -Math.PI / 2 + i * sectorAngle;
      const x = cx + Math.cos(angle) * numR;
      const y = cy + Math.sin(angle) * numR;

      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillText(String(SECTOR_ORDER[i]), 2, 3);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(String(SECTOR_ORDER[i]), 0, 0);
      ctx.restore();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    return texture;
  }

  public dispose(): void {
    for (const p of this.impactPulses) {
      p.mesh.removeFromParent();
      p.mesh.material.dispose();
    }
    this.impactPulses.length = 0;
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
