import * as THREE from 'three';

/**
 * Installs a spec-compatible `XRRigidTransform` polyfill when running in browsers
 * or restricted iframe contexts where WebXR globals are not exposed, preventing
 * `SimulatorDepth.updateDepth()` from throwing ReferenceError.
 */
export function ensureXRRigidTransformPolyfill(): void {
  const g = globalThis as unknown as {XRRigidTransform?: unknown};
  if (typeof g.XRRigidTransform !== 'undefined') {
    return;
  }

  class PolyfillXRRigidTransform {
    public readonly position: DOMPointReadOnly;
    public readonly orientation: DOMPointReadOnly;
    public readonly matrix: Float32Array;
    private _inverse: PolyfillXRRigidTransform | null = null;

    constructor(
      position?: DOMPointInit,
      orientation?: DOMPointInit,
      precomputedInverse?: PolyfillXRRigidTransform
    ) {
      const px = position?.x ?? 0;
      const py = position?.y ?? 0;
      const pz = position?.z ?? 0;
      const pw = position?.w ?? 1;

      const q = new THREE.Quaternion(
        orientation?.x ?? 0,
        orientation?.y ?? 0,
        orientation?.z ?? 0,
        orientation?.w ?? 1
      );
      if (q.lengthSq() < 1e-12) {
        q.set(0, 0, 0, 1);
      } else {
        q.normalize();
      }

      const toReadOnly = (x: number, y: number, z: number, w: number): DOMPointReadOnly =>
        typeof DOMPointReadOnly !== 'undefined'
          ? new DOMPointReadOnly(x, y, z, w)
          : ({x, y, z, w} as DOMPointReadOnly);

      this.position = toReadOnly(px, py, pz, pw);
      this.orientation = toReadOnly(q.x, q.y, q.z, q.w);

      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(px, py, pz),
        q,
        new THREE.Vector3(1, 1, 1)
      );
      this.matrix = new Float32Array(m.elements);

      if (precomputedInverse) {
        this._inverse = precomputedInverse;
      }
    }

    get inverse(): PolyfillXRRigidTransform {
      if (!this._inverse) {
        const invMat = new THREE.Matrix4().fromArray(this.matrix).invert();
        const invPos = new THREE.Vector3();
        const invQuat = new THREE.Quaternion();
        const invScale = new THREE.Vector3();
        invMat.decompose(invPos, invQuat, invScale);
        this._inverse = new PolyfillXRRigidTransform(
          {x: invPos.x, y: invPos.y, z: invPos.z, w: 1},
          {x: invQuat.x, y: invQuat.y, z: invQuat.z, w: invQuat.w},
          this
        );
      }
      return this._inverse;
    }
  }

  (globalThis as unknown as {XRRigidTransform: unknown}).XRRigidTransform =
    PolyfillXRRigidTransform;
}

ensureXRRigidTransformPolyfill();
