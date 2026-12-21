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
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Wrapper around Three.js FBXLoader, GLTFLoader, and TextureLoader
 * with built-in promise caching so spawning multiple instances reuses
 * shared GPU textures/geometries safely.
 */
export class AssetLoader {
  constructor() {
    this.loadingManager = new THREE.LoadingManager();
    this.textureLoader = new THREE.TextureLoader(this.loadingManager);
    this.fbxLoader = new FBXLoader(this.loadingManager);
    this.gltfLoader = new GLTFLoader(this.loadingManager);

    this._textureCache = new Map();
    this._fbxCache = new Map();
    this._gltfCache = new Map();
  }

  /**
   * Marks an object's geometries/materials as shared so entity.dispose()
   * never destroys cached GPU resources still in use by other entities.
   */
  static markShared(resource) {
    if (!resource) return resource;
    resource.userData = resource.userData || {};
    resource.userData.sharedAsset = true;
    return resource;
  }

  /**
   * Loads a texture (cached by url + sRGB flag).
   */
  loadTexture(url, isSRGB = false) {
    const key = `${url}::${isSRGB ? 'srgb' : 'lin'}`;
    if (this._textureCache.has(key)) {
      return this._textureCache.get(key);
    }

    const promise = new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = isSRGB
            ? THREE.SRGBColorSpace
            : THREE.NoColorSpace;
          tex.needsUpdate = true;
          AssetLoader.markShared(tex);
          resolve(tex);
        },
        undefined,
        (err) => {
          this._textureCache.delete(key);
          reject(err);
        }
      );
    });

    this._textureCache.set(key, promise);
    return promise;
  }

  /**
   * Loads an FBX template once (cached by url) and resolves with the template Group.
   * Callers should clone the returned Group when instantiating multiple copies.
   */
  loadFBXTemplate(url, urlModifier = null) {
    if (this._fbxCache.has(url)) {
      return this._fbxCache.get(url);
    }

    const manager = new THREE.LoadingManager();
    if (urlModifier) {
      manager.setURLModifier(urlModifier);
    }
    const loader = new FBXLoader(manager);
    const promise = new Promise((resolve, reject) => {
      loader.load(
        url,
        (group) => {
          group.traverse((child) => {
            if (child.isMesh && child.geometry) {
              AssetLoader.markShared(child.geometry);
            }
          });
          resolve(group);
        },
        undefined,
        (err) => {
          this._fbxCache.delete(url);
          reject(err);
        }
      );
    });

    this._fbxCache.set(url, promise);
    return promise;
  }

  /**
   * Loads an FBX model and returns a clone of the cached template.
   */
  loadFBX(url, urlModifier = null) {
    return this.loadFBXTemplate(url, urlModifier).then((tpl) => tpl.clone(true));
  }

  /**
   * Loads a GLB/GLTF template (cached by url) and returns a clone.
   */
  loadGLTF(url) {
    if (!this._gltfCache.has(url)) {
      const promise = new Promise((resolve, reject) => {
        this.gltfLoader.load(
          url,
          (gltf) => resolve(gltf),
          undefined,
          (err) => {
            this._gltfCache.delete(url);
            reject(err);
          }
        );
      });
      this._gltfCache.set(url, promise);
    }
    return this._gltfCache.get(url).then((gltf) => ({
      ...gltf,
      scene: gltf.scene.clone(true),
    }));
  }
}
