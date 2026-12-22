import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';

/**
 * Modern work desk providing a `desk_top` placeable surface for laptops,
 * desktop PC sets, and the Rubik's cube.
 */
export class DeskEntity extends BaseEntity {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.desk_modern;
    const width = data.props?.width ?? spec.footprint.w;
    const depth = data.props?.depth ?? spec.footprint.d;
    const height = 0.78;

    super(
      {
        id: data.id,
        type: 'desk_modern',
        category: spec.category,
        parentId: data.parentId || null,
        props: { width, depth },
        footprint: { w: width, h: height, d: depth },
      },
      physics
    );

    this.topY = height;
    this._buildDesk(width, depth, height);

    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
  }

  _buildDesk(deskW, deskD, topY) {
    const topThick = 0.06;
    const legH = topY - topThick;

    const topMat = new THREE.MeshStandardMaterial({
      color: 0x8b5e3c,
      roughness: 0.55,
      metalness: 0.05,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.6,
    });

    const top = new THREE.Mesh(new THREE.BoxGeometry(deskW, topThick, deskD), topMat);
    top.position.set(0, topY - topThick / 2, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    this.group.add(top);

    this.registerPlaceableSurface(top, 'desk_top');

    const legOffsets = [
      [-deskW / 2 + 0.08, -deskD / 2 + 0.08],
      [deskW / 2 - 0.08, -deskD / 2 + 0.08],
      [-deskW / 2 + 0.08, deskD / 2 - 0.08],
      [deskW / 2 - 0.08, deskD / 2 - 0.08],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, legH, 0.07), legMat);
      leg.position.set(lx, legH / 2, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.group.add(leg);
    }

    const matMesh = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(1.2, deskW * 0.45), 0.008, Math.min(0.55, deskD * 0.52)),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
    );
    matMesh.position.set(0.18, topY + 0.004, 0.12);
    matMesh.receiveShadow = true;
    this.group.add(matMesh);

    this.defineLocalCollider({
      x: 0,
      y: topY / 2,
      z: 0,
      w: deskW,
      h: topY,
      d: deskD,
      blocksPlayer: true,
      tag: 'desk',
    });
  }

  getPrompt() {
    return '[F] Pindah Meja • [Del] Hapus';
  }
}
