import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Wrapper around Three.js FBXLoader, GLTFLoader, and TextureLoader
 * so local models and future Sketchfab GLB drop-ins load consistently.
 */
export class AssetLoader {
  constructor() {
    this.loadingManager = new THREE.LoadingManager();
    this.textureLoader = new THREE.TextureLoader(this.loadingManager);
    this.fbxLoader = new FBXLoader(this.loadingManager);
    this.gltfLoader = new GLTFLoader(this.loadingManager);
  }

  /**
   * Loads a texture with optional sRGB color space.
   */
  loadTexture(url, isSRGB = false) {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = isSRGB
            ? THREE.SRGBColorSpace
            : THREE.NoColorSpace;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject
      );
    });
  }

  /**
   * Loads an FBX model using a dedicated LoadingManager whose URL modifier
   * redirects embedded relative texture lookups if needed.
   */
  loadFBX(url, urlModifier = null) {
    const manager = new THREE.LoadingManager();
    if (urlModifier) {
      manager.setURLModifier(urlModifier);
    }
    const loader = new FBXLoader(manager);
    return new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });
  }

  /**
   * Loads a GLB/GLTF model (ready for future Sketchfab drop-ins).
   */
  loadGLTF(url) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
  }
}
