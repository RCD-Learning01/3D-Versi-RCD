import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';

/**
 * Sittable office chair whose seat/stand/look poses are computed in local coordinates
 * via `group.localToWorld()` so rotating or moving the chair keeps seating accurate.
 */
export class ChairEntity extends BaseEntity {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.chair_office;
    super(
      {
        id: data.id,
        type: 'chair_office',
        category: spec.category,
        parentId: data.parentId || null,
        props: {},
        footprint: spec.footprint,
      },
      physics
    );

    this._buildChair();
    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
  }

  _buildChair() {
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.7,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
    });

    const addPart = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.registerInteractable(m, 'seat');
      this.group.add(m);
      return m;
    };

    addPart(new THREE.CylinderGeometry(0.035, 0.035, 0.38, 10), metalMat, 0, 0.23, 0);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const spoke = addPart(
        new THREE.BoxGeometry(0.04, 0.035, 0.3),
        metalMat,
        Math.sin(ang) * 0.14,
        0.055,
        Math.cos(ang) * 0.14
      );
      spoke.rotation.y = ang;
    }

    addPart(new THREE.BoxGeometry(0.52, 0.08, 0.5), seatMat, 0, 0.46, 0);
    addPart(new THREE.BoxGeometry(0.48, 0.54, 0.08), seatMat, 0, 0.78, -0.22);

    addPart(new THREE.BoxGeometry(0.05, 0.2, 0.05), metalMat, -0.27, 0.56, -0.02);
    addPart(new THREE.BoxGeometry(0.05, 0.2, 0.05), metalMat, 0.27, 0.56, -0.02);
    addPart(new THREE.BoxGeometry(0.07, 0.035, 0.3), metalMat, -0.27, 0.66, 0.02);
    addPart(new THREE.BoxGeometry(0.07, 0.035, 0.3), metalMat, 0.27, 0.66, 0.02);
  }

  getSeatPose() {
    this.group.updateMatrixWorld(true);
    return {
      seatPos: this.group.localToWorld(new THREE.Vector3(0, 1.18, 0.04)),
      standPos: this.group.localToWorld(new THREE.Vector3(0, 0, 0.68)),
      lookTarget: this.group.localToWorld(new THREE.Vector3(0, 1.12, 2.5)),
    };
  }

  getPrompt() {
    return '[E] / Klik: Duduk di Kursi • [F] Pindah • [Del] Hapus';
  }
}
