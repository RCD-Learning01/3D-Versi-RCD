import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';

/**
 * Modular outdoor patio with timber deck, animated swimming pool,
 * overhead pergola beams, and two patio loungers.
 */
export class PatioPoolEntity extends BaseEntity {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.patio_pool;
    super(
      {
        id: data.id,
        type: 'patio_pool',
        category: spec.category,
        parentId: data.parentId || null,
        props: { label: data.props?.label ?? 'Pool Patio' },
        footprint: spec.footprint,
      },
      physics
    );

    this.poolWater = null;
    this._buildPatio();

    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
  }

  _buildPatio() {
    const yard = new THREE.Mesh(
      new THREE.BoxGeometry(12.6, 0.03, 6.2),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 })
    );
    yard.position.set(0, 0.0, 0);
    yard.receiveShadow = true;
    this.group.add(yard);

    const walkway = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.04, 6.2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.75 })
    );
    walkway.position.set(0, 0.008, 0);
    walkway.receiveShadow = true;
    this.group.add(walkway);

    const deckLeft = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.055, 5.8),
      new THREE.MeshStandardMaterial({ color: 0x8b5a3c, roughness: 0.78 })
    );
    deckLeft.position.set(-3.8, 0.012, 0);
    deckLeft.receiveShadow = true;
    this.group.add(deckLeft);

    const poolRimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 });
    const basin = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.08, 4.8),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.4 })
    );
    basin.position.set(3.8, 0.015, 0);
    basin.receiveShadow = true;
    this.group.add(basin);

    const rims = [
      { x: 3.8, z: -2.45, w: 4.6, d: 0.25 },
      { x: 3.8, z: 2.45, w: 4.6, d: 0.25 },
      { x: 1.62, z: 0, w: 0.25, d: 4.8 },
      { x: 5.98, z: 0, w: 0.25, d: 4.8 },
    ];
    for (const r of rims) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.12, r.d), poolRimMat);
      rim.position.set(r.x, 0.055, r.z);
      rim.castShadow = true;
      rim.receiveShadow = true;
      this.group.add(rim);
    }

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(4.1, 4.7),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.12,
        metalness: 0.15,
        transparent: true,
        opacity: 0.78,
        envMapIntensity: 1.3,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(3.8, 0.075, 0);
    this.group.add(water);
    this.poolWater = water;

    const beamMat = new THREE.MeshStandardMaterial({
      color: 0x292524,
      roughness: 0.6,
      metalness: 0.2,
    });
    for (const px of [-5.2, 5.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 0.16), beamMat);
      post.position.set(px, 1.7, -0.4);
      post.castShadow = true;
      this.group.add(post);
      this.defineLocalCollider({
        x: px,
        y: 1.7,
        z: -0.4,
        w: 0.22,
        h: 3.4,
        d: 0.22,
        blocksPlayer: true,
        tag: 'pergola-post',
      });
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.18, 0.18), beamMat);
    header.position.set(0, 3.4, -0.4);
    header.castShadow = true;
    this.group.add(header);

    for (let x = -4.6; x <= 4.6; x += 0.92) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.6), beamMat);
      slat.position.set(x, 3.42, -1.7);
      slat.castShadow = true;
      this.group.add(slat);
    }

    for (const lz of [-1.2, 1.1]) {
      this._addLounger(-3.8, lz);
    }
  }

  _addLounger(x, z) {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.15, 0.78), frameMat);
    base.position.set(0, 0.22, 0);
    base.castShadow = true;
    g.add(base);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.1, 0.72), cushionMat);
    cushion.position.set(0.24, 0.34, 0);
    cushion.castShadow = true;
    g.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.72), cushionMat);
    backrest.position.set(-0.68, 0.5, 0);
    backrest.rotation.z = 0.55;
    backrest.castShadow = true;
    g.add(backrest);

    g.position.set(x, 0.035, z);
    this.group.add(g);

    this.defineLocalCollider({
      x,
      y: 0.32,
      z,
      w: 1.9,
      h: 0.6,
      d: 0.8,
      blocksPlayer: true,
      tag: 'lounger',
    });
  }

  getPrompt() {
    return '[F] Pindah Patio & Kolam • [Del] Hapus';
  }

  update(_dt, elapsedTime) {
    if (this.poolWater) {
      this.poolWater.position.y = 0.072 + Math.sin(elapsedTime * 2.0) * 0.008;
    }
  }
}
