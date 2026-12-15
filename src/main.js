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
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

import { PhysicsWorld } from './core/PhysicsWorld.js';
import { AssetLoader } from './core/AssetLoader.js';
import { HouseEnvironment } from './world/HouseEnvironment.js';
import { OutdoorCity } from './world/OutdoorCity.js';
import { MiniMap } from './world/MiniMap.js';
import { HPVictusLaptop } from './entities/HPVictusLaptop.js';
import { RubiksCube } from './entities/RubiksCube.js';
import { HudOverlay } from './ui/HudOverlay.js';
/* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
import { OpeningIntro } from './ui/OpeningIntro.js';

// --- Scene, Camera, Renderer ---
const canvas = document.getElementById('webgl-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
/* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
renderer.toneMappingExposure = 0.88;

const scene = new THREE.Scene();
//scene.background = new THREE.Color(0x9bd0f5);
//scene.fog = new THREE.Fog(0x9bd0f5, 36, 95);

// USER - 2472008
// ADD SKY BOX IN THIS PARTICULAR BLOCK
const cubeLoader = new THREE.CubeTextureLoader();
const skyTexture = cubeLoader.load([
  '../assets/skyTexture/px.png', '../assets/skyTexture/nx.png',
  '../assets/skyTexture/py.png', '../assets/skyTexture/ny.png',
  '../assets/skyTexture/pz.png', '../assets/skyTexture/nz.png',
]);
scene.background = skyTexture;
scene.environment = skyTexture;

// AFTER THAT, ADD THE FOG, after the bekgrond, if before, the fog is ketutupan
scene.fog = new THREE.Fog(0x9bd0f5, 30, 90); //params: color, density start, density end

// AI GEN
const camera = new THREE.PerspectiveCamera(
  68,
  window.innerWidth / window.innerHeight,
  0.05,
  200
);
const eyeHeight = 1.66;
camera.position.set(0, eyeHeight, 1.6);

// --- Global Lighting ---
/* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.55);
scene.add(hemiLight);

/* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.15);
sunLight.position.set(18, 28, 20);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 90;
sunLight.shadow.camera.left = -36;
sunLight.shadow.camera.right = 36;
sunLight.shadow.camera.top = 36;
sunLight.shadow.camera.bottom = -36;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// --- Core Systems ---
const physics = new PhysicsWorld();
const assetLoader = new AssetLoader();
const hud = new HudOverlay();

const house = new HouseEnvironment(scene, physics);
const outdoor = new OutdoorCity(scene, physics);
const miniMap = new MiniMap(outdoor.buildingsMeta);

// Place HP Victus Laptop on desk (desk top is at y=0.78, z=-2.2)
const laptop = new HPVictusLaptop(
  scene,
  assetLoader,
  new THREE.Vector3(0.45, house.deskTopY, -2.25),
  -0.28
);

// Place Rubik's Cube on desk mat (left of laptop)
const rubikStartPos = new THREE.Vector3(-0.34, house.deskTopY + 0.095, -2.02);
const rubik = new RubiksCube(
  scene,
  physics,
  rubikStartPos,
  () => laptop.startTimer(),
  () => laptop.stopTimer(true)
);

// --- Controls & Player State ---
const controls = new PointerLockControls(camera, document.body);
camera.lookAt(0, 1.05, -2.1);

/* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
const openingIntro = new OpeningIntro(() => {
  if (!rubikPlayMode) controls.lock();
});

const keys = new Set();
let isSitting = false;
let rubikPlayMode = false; // true = cursor unlocked for direct mouse drag on Rubik
let verticalVel = 0;
let onGround = true;

// Raycasters
const raycaster = new THREE.Raycaster();
const mouseNDC = new THREE.Vector2(0, 0);

// Drag state for Rubik Play Mode
let dragState = {
  active: false,
  button: -1,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  hitObject: null,
  hitNormal: null,
  triggeredLayerMove: false,
};

// Surface meshes for placing Rubik
const getPlaceSurfaces = () => [house.group, outdoor.group];

function getHoveredTarget() {
  if (rubikPlayMode) {
    raycaster.setFromCamera(mouseNDC, camera);
  } else {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  }

  const targets = [
    ...house.interactables,
    ...laptop.interactables,
    ...(rubik.holdState === 'WORLD' ? rubik.pickables : []),
  ];
  const hits = raycaster.intersectObjects(targets, false);
  if (hits.length === 0 || hits[0].distance > 3.6) return null;
  return hits[0];
}

function triggerEnvironmentInteract(type) {
  if (type === 'door') {
    house.toggleDoor();
  } else if (type === 'lightSwitch') {
    house.toggleLamp();
  } else if (type === 'laptop') {
    const seq = rubik.scramble(18);
    laptop.setScramble(seq);
  } else if (type === 'sofa') {
    if (!isSitting) {
      isSitting = true;
      camera.position.copy(house.sofaSeatPos);
      camera.lookAt(house.sofaLookTarget);
    }
  }
}

function standUpFromSofa() {
  if (!isSitting) return;
  isSitting = false;
  camera.position.set(
    house.sofaStandPos.x,
    eyeHeight,
    house.sofaStandPos.z
  );
  verticalVel = 0;
  onGround = true;
}

function placeHeldRubik() {
  if (rubik.holdState !== 'HELD') return;
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = raycaster.intersectObjects(getPlaceSurfaces(), true);

  let placed = false;
  for (const hit of hits) {
    if (hit.distance > 3.8 || hit.distance < 0.25) continue;
    if (!hit.face) continue;
    const worldNormal = hit.face.normal
      .clone()
      .transformDirection(hit.object.matrixWorld);
    if (worldNormal.y > 0.55) {
      rubik.placeAt(hit.point, worldNormal);
      placed = true;
      break;
    }
  }

  if (!placed) {
    // Fallback: place gently in front of player on ground/surface
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();
    const dropPoint = camera.position.clone().addScaledVector(forward, 0.85);
    dropPoint.y = 0;
    rubik.placeAt(dropPoint, new THREE.Vector3(0, 1, 0));
  }

  rubikPlayMode = false;
}

function throwHeldRubik() {
  if (rubik.holdState !== 'HELD') return;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const origin = camera.position.clone().addScaledVector(forward, 0.55);
  rubik.throwFrom(origin, forward, 10.5);
  rubikPlayMode = false;
}

// --- Input Listeners ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Prevent context menu on right-drag cube inspection
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  /* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
  if (openingIntro.isActive) return;

  if (e.code === 'Tab') {
    e.preventDefault();
    if (rubik.holdState === 'HELD') {
      rubikPlayMode = !rubikPlayMode;
      if (rubikPlayMode) {
        if (controls.isLocked) controls.unlock();
      } else {
        controls.lock();
      }
    }
    return;
  }

  keys.add(e.code);

  /* AIFIX - perbaiki agar pintu buka dan tutupnya jangan di hold */
  if (e.repeat) return;

  if (e.code === 'Space' && isSitting) {
    standUpFromSofa();
    return;
  }

  if (e.code === 'KeyE') {
    const hit = getHoveredTarget();
    const hitType = hit?.object?.userData?.interactType;

    if (isSitting && (!hitType || hitType === 'sofa')) {
      standUpFromSofa();
      return;
    }

    if (hitType && hitType !== 'rubik') {
      triggerEnvironmentInteract(hitType);
      return;
    }

    if (rubik.holdState === 'HELD') {
      placeHeldRubik();
      return;
    }

    if (hitType === 'rubik') {
      rubik.pickUp();
      rubikPlayMode = true;
      if (controls.isLocked) controls.unlock();
    }
  }

  if ((e.code === 'KeyG' || e.code === 'KeyQ') && rubik.holdState === 'HELD') {
    throwHeldRubik();
  }

  if (e.code === 'KeyX') {
    const seq = rubik.scramble(18);
    laptop.setScramble(seq);
  }
});

// Clean separate keyboard handler for Rubik notation vs Reset so nothing conflicts
window.addEventListener('keydown', (e) => {
  if (openingIntro.isActive || e.repeat) return;

  /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
  if (e.code === 'Backspace' || e.code === 'KeyC') {
    rubik.resetSolved();
    laptop.resetToIdle();
    return;
  }

  if (rubik.holdState === 'HELD') {
    const prime = e.shiftKey ? "'" : '';
    /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
    const map = {
      KeyR: 'R',
      KeyL: 'L',
      KeyF: 'F',
      KeyB: 'B',
      KeyU: 'U',
      KeyD: 'D',
    };
    if (map[e.code]) {
      rubik.enqueueNotation(map[e.code] + prime);
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

canvas.addEventListener('mousedown', (e) => {
  /* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
  if (openingIntro.isActive) return;

  mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

  if (rubikPlayMode && rubik.holdState === 'HELD') {
    if (e.button === 0) {
      raycaster.setFromCamera(mouseNDC, camera);
      const hits = raycaster.intersectObjects(rubik.pickables, false);
      if (hits.length > 0 && hits[0].face) {
        dragState = {
          active: true,
          button: 0,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          hitObject: hits[0].object,
          hitNormal: hits[0].face.normal.clone(),
          triggeredLayerMove: false,
        };
      }
    } else if (e.button === 2) {
      dragState = {
        active: true,
        button: 2,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        hitObject: null,
        hitNormal: null,
        triggeredLayerMove: false,
      };
    }
    return;
  }

  // Not in rubikPlayMode:
  if (!controls.isLocked) {
    // Check if clicking directly on Rubik on table before locking
    raycaster.setFromCamera(mouseNDC, camera);
    const rubikHits = raycaster.intersectObjects(rubik.pickables, false);
    if (rubikHits.length > 0 && rubikHits[0].distance < 3.6 && rubik.holdState === 'WORLD') {
      rubik.pickUp();
      rubikPlayMode = true;
      return;
    }
    controls.lock();
    return;
  }

  // Pointer is locked: left-click interacts with Rubik or world object
  if (e.button === 0) {
    const hit = getHoveredTarget();
    if (!hit) return;
    const type = hit.object.userData.interactType;
    if (type === 'rubik' && rubik.holdState === 'WORLD') {
      rubik.pickUp();
      rubikPlayMode = true;
      controls.unlock();
    } else if (type && type !== 'rubik') {
      triggerEnvironmentInteract(type);
    }
  } else if (e.button === 2 && rubik.holdState === 'HELD') {
    throwHeldRubik();
  }
});

window.addEventListener('mousemove', (e) => {
  mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

  if (!dragState.active || !rubikPlayMode || rubik.holdState !== 'HELD') return;

  if (dragState.button === 2) {
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    rubik.rotateInspection(dx, dy, camera);
  } else if (dragState.button === 0 && !dragState.triggeredLayerMove) {
    const totalDx = e.clientX - dragState.startX;
    const totalDy = e.clientY - dragState.startY;
    if (Math.hypot(totalDx, totalDy) > 14) {
      dragState.triggeredLayerMove = true;
      rubik.triggerDragMove(
        dragState.hitObject,
        dragState.hitNormal,
        totalDx,
        totalDy,
        camera
      );
    }
  }
});

window.addEventListener('mouseup', () => {
  dragState.active = false;
});

// --- Movement Update ---
const moveForwardVec = new THREE.Vector3();
const moveRightVec = new THREE.Vector3();

function updatePlayerMovement(dt) {
  /* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
  if (isSitting || openingIntro.isActive) return;

  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.2 : 3.8;

  camera.getWorldDirection(moveForwardVec);
  moveForwardVec.y = 0;
  if (moveForwardVec.lengthSq() > 0.0001) moveForwardVec.normalize();

  moveRightVec.crossVectors(moveForwardVec, new THREE.Vector3(0, 1, 0)).normalize();

  const move = new THREE.Vector3();
  /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
  const allowWASD = !(rubikPlayMode && rubik.holdState === 'HELD');
  if ((allowWASD && keys.has('KeyW')) || keys.has('ArrowUp')) move.add(moveForwardVec);
  if ((allowWASD && keys.has('KeyS')) || keys.has('ArrowDown')) move.sub(moveForwardVec);
  if ((allowWASD && keys.has('KeyD')) || keys.has('ArrowRight')) move.add(moveRightVec);
  if ((allowWASD && keys.has('KeyA')) || keys.has('ArrowLeft')) move.sub(moveRightVec);

  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar(speed * dt);
    camera.position.x += move.x;
    camera.position.z += move.z;
  }

  // Jump & Gravity
  if (keys.has('Space') && onGround && (controls.isLocked || rubikPlayMode)) {
    verticalVel = 5.4;
    onGround = false;
  }

  verticalVel -= 15.0 * dt;
  camera.position.y += verticalVel * dt;

  if (camera.position.y <= eyeHeight) {
    camera.position.y = eyeHeight;
    verticalVel = 0;
    onGround = true;
  }

  // Horizontal collision
  const footY = camera.position.y - eyeHeight;
  physics.resolvePlayerHorizontal(camera.position, 0.36, footY, 1.7);
}

function updateHUD() {
  if (rubikPlayMode && rubik.holdState === 'HELD') {
    hud.setCrosshairVisible(false);
    hud.setPrompt('', false);
    hud.setModeBadge('Mode Main Rubik (Kursor Bebas) • Tekan Tab untuk Jalan');
    /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
    hud.setControls([
      ['Drag Kiri', 'Putar Sisi'],
      ['Drag Kanan', 'Putar Kubus'],
      ['R L F B U D', 'Notasi (+Shift)'],
      ['X', 'Scramble'],
      ['Backspace / C', 'Reset'],
      ['E', 'Letakkan'],
      ['G', 'Lempar'],
      ['Tab', 'Mode Jalan'],
    ]);
    return;
  }

  hud.setCrosshairVisible(true);

  if (isSitting) {
    hud.setModeBadge('Duduk di Sofa • Tekan E atau Space untuk berdiri');
  } else if (controls.isLocked) {
    hud.setModeBadge(
      rubik.holdState === 'HELD'
        ? 'Membawa Rubik • Tekan Tab untuk putar dengan mouse'
        : 'Mode Eksplorasi'
    );
  } else {
    hud.setModeBadge('Klik layar untuk melihat sekitar • Klik Rubik untuk main');
  }

  const hit = getHoveredTarget();
  if (hit) {
    const type = hit.object.userData.interactType;
    if (type === 'rubik' && rubik.holdState === 'WORLD') {
      /* AIMOD - lalu perbaiki teks buat klik object kan harus pakai keyboard huruf E kecuali mau diubah konsepnya pakai click */
      hud.setPrompt('[Klik / E] Pegang & Mainkan Rubik', true);
    } else if (type && type !== 'rubik') {
      hud.setPrompt(house.getPromptForType(type), true);
    } else {
      hud.setPrompt('', false);
    }
  } else {
    hud.setPrompt('', false);
  }

  if (rubik.holdState === 'HELD') {
    hud.setControls([
      ['WASD', 'Jalan'],
      ['Tab', 'Main Rubik (Drag & RLFBUD)'],
      ['E', 'Letakkan / Interaksi'],
      ['Klik Kanan / G', 'Lempar Rubik'],
      ['X', 'Scramble'],
    ]);
  } else {
    /* AIMOD - lalu perbaiki teks buat klik object kan harus pakai keyboard huruf E kecuali mau diubah konsepnya pakai click */
    hud.setControls([
      ['WASD', 'Jalan'],
      ['Shift', 'Lari'],
      ['Space', 'Lompat'],
      ['Klik / E (Rubik)', 'Ambil & Main'],
      ['E / Klik (Objek)', 'Interaksi (Pintu/Saklar/Sofa/Laptop)'],
    ]);
  }
}

// --- Main Animation Loop ---
const clock = new THREE.Clock();
const camDir = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  updatePlayerMovement(dt);
  physics.step(dt);
  house.update(dt);
  outdoor.update(elapsed);
  laptop.update(dt);
  rubik.update(dt, camera, rubikPlayMode);

  camera.getWorldDirection(camDir);
  const yaw = Math.atan2(-camDir.x, -camDir.z);
  miniMap.update(camera.position, yaw, rubik.root.position, house.doorOpen);

  updateHUD();
  renderer.render(scene, camera);
}

animate();
