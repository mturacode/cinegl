import * as THREE from 'three';
import type { ClipSpec } from '../../scene/schema.js';
import type { TransitionPose } from '../../scene/timeline.js';

export interface ClipContext {
  /** texture pixel density in px per world unit, already multiplied by render scale */
  pxPerUnit: number;
  seed: number;
  fps: number;
  /** output height / 1080: point sprites are sized in pixels and must scale with the render */
  pxScale: number;
}

export interface ClipRuntime {
  readonly group: THREE.Group;
  update(t: number): void;
  dispose(): void;
}

const DEG = Math.PI / 180;

/** Place the clip's group from its spec plus the current transition pose. */
export function applyPose(group: THREE.Group, spec: ClipSpec, pose: TransitionPose): void {
  const [x, y, z] = spec.position;
  group.position.set(x + pose.dx, y + pose.dy, z);
  group.rotation.set(spec.rotation[0] * DEG, spec.rotation[1] * DEG, spec.rotation[2] * DEG);
  group.scale.setScalar(spec.scale * pose.scale);
  group.visible = pose.alpha > 0.001;
}

/** Opacity setter that works for MeshBasicMaterial and the shader materials that expose uOpacity. */
export function setOpacity(material: THREE.Material, value: number): void {
  if (material instanceof THREE.ShaderMaterial) {
    const u = material.uniforms['uOpacity'];
    if (u) u.value = value;
  } else {
    material.opacity = value;
  }
}

export function disposeGroup(group: THREE.Group): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose();
        m.dispose();
      }
    }
  });
}
