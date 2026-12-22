/* AIGEN - saya ingin membuat sebuah aplikasi dari 3d threejs dengan open world seperti dibawah ini. apakah anda bisa buatkan plannya dulu buat kita plan sebelum implementasi codenya?

Ide = Open World + rubik
Deskripsi:
Ceritanya dalam suatu ruangan yang ada mejanya, trus ada rubik yang bisa dipegang, dimainin, diletakkan, dilempar. Environment bisa diinteraksi seperti sakelar lampu, laptop untuk time, pintu bisa dibuka, Bisa keluar dari ruangan dan ada mapnya kecil untuk diexplore.

Konsep
Konsep Utama
Open World (mini) → https://sketchfab.com/3d-models/2025-09-29modernmodularpoolhousetypenewvi-6f9e6a6cd95a4186a382a22d65a5fe0b

Dalam ruangannya ada:
Meja, diatasnya ada rubik & laptop HP Victus untuk menampilkan stopwatch
Rubik dapat diinteraksi, bisa diputar, diambil, diletakkan, dilempar
Sofa (bisa didudukin)
Lampu ceiling & saklar lampunya (bisa interaksi)
Pintu untuk keluar rumah
Di luar rumah ada model kota statis
Stack
HTML & JS
Graphics Library: [THREE.js](http://three.js)
Models
SketchLab 3D model (meja, laptop, rubik 3x3)
https://cstimer.net/ (Opsional)
Jadi kita berada di suatu ruangan, ada meja dan diatasnya ada sebuah rubik, ketika kita klik rubik, nanti kita bisa memainkan sepuasnya dan tidak ada pop up atau warning atau apapun itu, karena ini simulator jadi gak perlu kompleks.
Optional: Kalau mau ada laptop buat sebagai timernya seperti web cstimer dan ketika rubik dimainkan, akan ada timernya.

untuk model hp victus gamingnya sudah saya masukkan di folder yaa. */
import * as THREE from 'three';
import laptopFbxUrl from '../../hp-victus-gaming-laptop/source/Laptops.fbx?url';
import diffUrl from '../../hp-victus-gaming-laptop/textures/texture_diff.png?url';
import metalUrl from '../../hp-victus-gaming-laptop/textures/texture_metal.png?url';
import normalUrl from '../../hp-victus-gaming-laptop/textures/texture_normal.png?url';
import occlusionUrl from '../../hp-victus-gaming-laptop/textures/texture_occlusion.png?url';
import roughUrl from '../../hp-victus-gaming-laptop/textures/texture_rough.png?url';

import { WorkstationBase } from './WorkstationBase.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';
import { AssetLoader } from '../core/AssetLoader.js';

let _sharedPbrMatPromise = null;

function getSharedLaptopMaterial(assetLoader) {
  if (!_sharedPbrMatPromise) {
    _sharedPbrMatPromise = Promise.all([
      assetLoader.loadTexture(diffUrl, true),
      assetLoader.loadTexture(metalUrl, false),
      assetLoader.loadTexture(normalUrl, false),
      assetLoader.loadTexture(occlusionUrl, false),
      assetLoader.loadTexture(roughUrl, false),
    ]).then(([diffTex, metalTex, normalTex, aoTex, roughTex]) => {
      const mat = new THREE.MeshStandardMaterial({
        map: diffTex,
        metalnessMap: metalTex,
        normalMap: normalTex,
        aoMap: aoTex,
        aoMapIntensity: 0.7,
        roughnessMap: roughTex,
        roughness: 0.85,
        metalness: 0.8,
      });
      return AssetLoader.markShared(mat);
    });
  }
  return _sharedPbrMatPromise;
}

/**
 * Loads the HP Victus Gaming Laptop FBX model using cached GPU assets so multiple
 * laptops can be spawned cheaply, and mounts the live WorkstationBase screen display.
 */
export class HPVictusLaptop extends WorkstationBase {
  constructor(data, physics, assetLoader) {
    const spec = ENTITY_TYPES.laptop_victus;
    super(
      {
        id: data.id,
        type: 'laptop_victus',
        category: spec.category,
        parentId: data.parentId || null,
        props: {
          mode: data.props?.mode ?? 'cstimer',
          label: data.props?.label ?? 'HP Victus',
          vnc: data.props?.vnc ?? { targetId: null, host: '127.0.0.1', port: 5900, shared: true },
        },
        footprint: spec.footprint,
      },
      physics
    );

    this.assetLoader = assetLoader;
    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;

    this._loadModel();
  }

  async _loadModel() {
    try {
      const urlModifier = (url) => {
        const lower = url.toLowerCase();
        if (lower.includes('diff')) return diffUrl;
        if (lower.includes('metal')) return metalUrl;
        if (lower.includes('normal')) return normalUrl;
        if (lower.includes('occlusion') || lower.includes('ao')) return occlusionUrl;
        if (lower.includes('rough')) return roughUrl;
        return url;
      };

      const [pbrMat, fbx] = await Promise.all([
        getSharedLaptopMaterial(this.assetLoader),
        this.assetLoader.loadFBX(laptopFbxUrl, urlModifier),
      ]);

      if (this._disposed) return;

      fbx.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.geometry && child.geometry.attributes.uv && !child.geometry.attributes.uv1) {
            child.geometry.setAttribute('uv1', child.geometry.attributes.uv);
          }
          child.material = pbrMat;
          this.registerInteractable(child, 'workstation');
        }
      });

      const rawBox = new THREE.Box3().setFromObject(fbx);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
      const scale = 0.38 / maxDim;
      fbx.scale.setScalar(scale);

      fbx.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(fbx);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);

      fbx.position.x -= center.x;
      fbx.position.z -= center.z;
      fbx.position.y -= scaledBox.min.y;

      this.group.add(fbx);
      this._attachScreenPlane(scale, center);
      if (this._isGhost) {
        this.setGhostMode(true, this._ghostValid);
      }
    } catch (err) {
      if (this._disposed) return;
      console.warn('Gagal memuat Laptops.fbx, menggunakan fallback mesh:', err);
      this._buildFallbackLaptop();
      if (this._isGhost) {
        this.setGhostMode(true, this._ghostValid);
      }
    }
  }

  _attachScreenPlane(scale, scaledCenter) {
    const screenW = 31.4 * scale;
    const screenH = 18.6 * scale;
    const screenGeo = new THREE.PlaneGeometry(screenW, screenH);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.screenTexture });
    this.screenMesh = new THREE.Mesh(screenGeo, screenMat);

    const rawMidY = 14.15 * scale;
    const rawMidZ = -13.7 * scale - scaledCenter.z + 0.65 * scale;
    this.screenMesh.position.set(0, rawMidY, rawMidZ);
    this.screenMesh.rotation.x = -Math.atan2(5.8, 21.7);
    this.registerInteractable(this.screenMesh, 'workstation');
    this.group.add(this.screenMesh);
  }

  _buildFallbackLaptop() {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.7,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.26), bodyMat);
    base.position.set(0, 0.01, 0);
    base.castShadow = true;
    this.registerInteractable(base, 'workstation');
    this.group.add(base);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.02, -0.125);
    lidPivot.rotation.x = -0.22;

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.012), bodyMat);
    lid.position.set(0, 0.12, 0);
    lid.castShadow = true;
    this.registerInteractable(lid, 'workstation');
    lidPivot.add(lid);

    this.screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.21),
      new THREE.MeshBasicMaterial({ map: this.screenTexture })
    );
    this.screenMesh.position.set(0, 0.12, 0.007);
    this.registerInteractable(this.screenMesh, 'workstation');
    lidPivot.add(this.screenMesh);

    this.group.add(lidPivot);
  }
}
