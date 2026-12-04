import * as THREE from 'three';

export interface DartPalette {
  flightHex: number;
  accentHex: number;
}

export const DART_PALETTES: DartPalette[] = [
  {flightHex: 0xef4444, accentHex: 0xfbbf24}, // Crimson & Gold
  {flightHex: 0x06b6d4, accentHex: 0xe2e8f0}, // Electric Cyan & Silver
  {flightHex: 0x10b981, accentHex: 0xfde047}, // Emerald & Champagne
];

/**
 * Multi-part procedural steel-tip dart oriented with its needle tip pointing
 * toward local +Z so `quaternion.setFromUnitVectors(FORWARD, velocityDir)`
 * naturally points the dart nose-first along its trajectory.
 */
export class DartModel extends THREE.Group {
  private readonly disposables: Array<{dispose: () => void}> = [];
  private readonly pivotGroup = new THREE.Group();

  public wobbleTime = 0;
  public wobbleDuration = 0.45;
  public wobbleAxis = new THREE.Vector3(1, 0, 0);
  public isWobbling = false;

  constructor(palette: DartPalette = DART_PALETTES[0]) {
    super();
    this.name = 'TournamentDart';
    this.xb = {pointerEvents: 'none'};

    // Shift geometry so local origin (0,0,0) is right near the needle tip
    // embedding point (tip at z = +0.012, tail at z = -0.155).
    this.add(this.pivotGroup);

    // 1. Polished steel needle point (tip at z = +0.012, base at z = -0.022)
    const tipGeo = new THREE.ConeGeometry(0.0014, 0.034, 14);
    tipGeo.rotateX(Math.PI / 2);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.14,
      metalness: 0.96,
    });
    const tip = new THREE.Mesh(tipGeo, steelMat);
    tip.position.z = -0.005;
    tip.castShadow = true;
    this.pivotGroup.add(tip);

    // 2. Machined tungsten barrel via LatheGeometry
    const barrelPoints = [
      new THREE.Vector2(0.0015, 0.0),
      new THREE.Vector2(0.0034, 0.008),
      new THREE.Vector2(0.0044, 0.018),
      new THREE.Vector2(0.0045, 0.044),
      new THREE.Vector2(0.0036, 0.056),
      new THREE.Vector2(0.0024, 0.06),
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelPoints, 20);
    // Lathe rotates around +Y; rotate -PI/2 around X so +Y becomes -Z (going backward from tip)
    barrelGeo.rotateX(-Math.PI / 2);
    const tungstenMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.25,
      metalness: 0.9,
    });
    const barrel = new THREE.Mesh(barrelGeo, tungstenMat);
    barrel.position.z = -0.022;
    barrel.castShadow = true;
    this.pivotGroup.add(barrel);

    // 3. Machined dark knurled grip rings along barrel
    const ringGeo = new THREE.TorusGeometry(0.0044, 0.00055, 8, 20);
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.4,
    });
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(ringGeo, gripMat);
      ring.position.z = -0.042 - i * 0.0052;
      this.pivotGroup.add(ring);
    }

    // 4. Anodized accent collar + aluminum shaft
    const collarGeo = new THREE.CylinderGeometry(0.0028, 0.0026, 0.008, 16);
    collarGeo.rotateX(Math.PI / 2);
    const accentMat = new THREE.MeshStandardMaterial({
      color: palette.accentHex,
      roughness: 0.22,
      metalness: 0.88,
    });
    const collar = new THREE.Mesh(collarGeo, accentMat);
    collar.position.z = -0.084;
    this.pivotGroup.add(collar);

    const shaftGeo = new THREE.CylinderGeometry(0.0023, 0.0017, 0.046, 14);
    shaftGeo.rotateX(Math.PI / 2);
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.36,
      metalness: 0.75,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.z = -0.111;
    shaft.castShadow = true;
    this.pivotGroup.add(shaft);

    // 5. Four aerodynamic dart flights (shaped ExtrudeGeometry fins)
    const finShape = new THREE.Shape();
    finShape.moveTo(0.0015, 0);
    finShape.lineTo(0.022, -0.01);
    finShape.lineTo(0.021, -0.036);
    finShape.lineTo(0.006, -0.042);
    finShape.lineTo(0.0015, -0.038);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.0009,
      bevelEnabled: false,
    });
    finGeo.translate(0, 0, -0.00045);
    // Rotate so fin shape extends radially along +X and backward along -Z
    finGeo.rotateX(Math.PI / 2);

    const flightMat = new THREE.MeshStandardMaterial({
      color: palette.flightHex,
      roughness: 0.48,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(finGeo, flightMat);
      fin.position.z = -0.118;
      fin.rotation.z = (i * Math.PI) / 2;
      fin.castShadow = true;
      this.pivotGroup.add(fin);
    }

    // Tail flight protector cap
    const capGeo = new THREE.ConeGeometry(0.0022, 0.008, 12);
    capGeo.rotateX(-Math.PI / 2);
    const cap = new THREE.Mesh(capGeo, accentMat);
    cap.position.z = -0.161;
    this.pivotGroup.add(cap);

    this.disposables.push(
      tipGeo,
      steelMat,
      barrelGeo,
      tungstenMat,
      ringGeo,
      gripMat,
      collarGeo,
      accentMat,
      shaftGeo,
      shaftMat,
      finGeo,
      flightMat,
      capGeo
    );
  }

  public startImpactWobble(): void {
    this.wobbleTime = 0;
    this.isWobbling = true;
    const angle = Math.random() * Math.PI * 2;
    this.wobbleAxis.set(Math.cos(angle), Math.sin(angle), 0).normalize();
  }

  public updateWobble(dt: number): void {
    if (!this.isWobbling) return;
    this.wobbleTime += dt;
    if (this.wobbleTime >= this.wobbleDuration) {
      this.isWobbling = false;
      this.pivotGroup.rotation.set(0, 0, 0);
      return;
    }
    const decay = Math.exp(-9.5 * this.wobbleTime);
    const angle = 0.11 * decay * Math.sin(46 * this.wobbleTime);
    this.pivotGroup.quaternion.setFromAxisAngle(this.wobbleAxis, angle);
  }

  public dispose(): void {
    this.pivotGroup.rotation.set(0, 0, 0);
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
