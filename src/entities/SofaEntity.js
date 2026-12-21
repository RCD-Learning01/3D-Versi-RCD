import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';

/**
 * Modular modern sofa facing +X in local space, with world-transformed seating poses.
 */
export class SofaEntity extends BaseEntity {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.sofa_modern;
    super(
      {
        id: data.id,
        type: 'sofa_modern',
        category: spec.category,
        parentId: data.parentId || null,
        props: {},
        footprint: spec.footprint,
      },
      physics
    );

    this._buildSofa();
    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
  }

  _buildSofa() {
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const woodLegMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.6 });

    const addPart = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.registerInteractable(m, 'seat');
      this.group.add(m);
      return m;
    };

    addPart(new THREE.BoxGeometry(1.05, 0.22, 2.3), fabricMat, 0, 0.22, 0);
    for (const [lx, lz] of [
      [-0.42, -1.02],
      [0.42, -1.02],
      [-0.42, 1.02],
      [0.42, 1.02],
    ]) {
      addPart(new THREE.CylinderGeometry(0.035, 0.025, 0.12, 8), woodLegMat, lx, 0.06, lz);
    }

    addPart(new THREE.BoxGeometry(0.24, 0.72, 2.3), fabricMat, -0.4, 0.62, 0);

    addPart(new THREE.BoxGeometry(1.05, 0.45, 0.22), fabricMat, 0, 0.48, -1.04);
    addPart(new THREE.BoxGeometry(1.05, 0.45, 0.22), fabricMat, 0, 0.48, 1.04);

    addPart(new THREE.BoxGeometry(0.82, 0.14, 0.9), cushionMat, 0.1, 0.39, -0.46);
    addPart(new THREE.BoxGeometry(0.82, 0.14, 0.9), cushionMat, 0.1, 0.39, 0.46);

    this.defineLocalCollider({
      x: 0,
      y: 0.45,
      z: 0,
      w: 1.15,
      h: 0.9,
      d: 2.35,
      blocksPlayer: true,
      tag: 'sofa',
    });
  }

  getSeatPose() {
    this.group.updateMatrixWorld(true);
    return {
      seatPos: this.group.localToWorld(new THREE.Vector3(0.25, 1.15, 0)),
      standPos: this.group.localToWorld(new THREE.Vector3(1.25, 0, 0)),
      lookTarget: this.group.localToWorld(new THREE.Vector3(3.4, 1.05, -1.2)),
    };
  }

  getPrompt() {
    return '[E] / Klik: Duduk di Sofa • [F] Pindah • [Del] Hapus';
  }
}
