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

import skyPx from '../assets/skyTexture/px.png?url';
import skyNx from '../assets/skyTexture/nx.png?url';
import skyPy from '../assets/skyTexture/py.png?url';
import skyNy from '../assets/skyTexture/ny.png?url';
import skyPz from '../assets/skyTexture/pz.png?url';
import skyNz from '../assets/skyTexture/nz.png?url';

import { PhysicsWorld } from './core/PhysicsWorld.js';
import { AssetLoader } from './core/AssetLoader.js';
import { InteriorLightPool } from './core/InteriorLightPool.js';
import { WorldEntityManager } from './core/WorldEntityManager.js';
import { PlacementController } from './core/PlacementController.js';
import { InputController, INPUT_MODES } from './core/InputController.js';
import { VncDisplayController } from './core/VncDisplayController.js';
import { NetworkManager } from './core/NetworkManager.js';
import { VoiceManager } from './core/VoiceManager.js';
import { WORLD_CONFIG } from './world/WorldConfig.js';
import { OutdoorCity } from './world/OutdoorCity.js';
import { MiniMap } from './world/MiniMap.js';
import { RubiksCube } from './entities/RubiksCube.js';
import { RemotePlayer } from './entities/RemotePlayer.js';
import { HudOverlay } from './ui/HudOverlay.js';
import { BuildPanel } from './ui/BuildPanel.js';
import { VncConfigBar } from './ui/VncConfigBar.js';
import { ChatOverlay } from './ui/ChatOverlay.js';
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

// USER - 2472008
// ADD SKY BOX IN THIS PARTICULAR BLOCK
const cubeLoader = new THREE.CubeTextureLoader();
const skyTexture = cubeLoader.load([skyPx, skyNx, skyPy, skyNy, skyPz, skyNz]);
scene.background = skyTexture;
scene.environment = skyTexture;

// AFTER THAT, ADD THE FOG, after the bekgrond, if before, the fog is ketutupan
scene.fog = new THREE.Fog(
  WORLD_CONFIG.fogColor,
  WORLD_CONFIG.fogNear,
  WORLD_CONFIG.fogFar
);

// AI GEN
const camera = new THREE.PerspectiveCamera(
  68,
  window.innerWidth / window.innerHeight,
  0.05,
  WORLD_CONFIG.cameraFar
);
const eyeHeight = 1.66;
camera.position.set(0, eyeHeight, -0.4);

// --- Global Lighting ---
/* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.58);
scene.add(hemiLight);

/* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
const sunDirOffset = new THREE.Vector3(24, 34, 22);
const SHADOW_EXTENT = 42;
const SHADOW_MAP_SIZE = 2048;
const SHADOW_TEXEL_SIZE = (SHADOW_EXTENT * 2) / SHADOW_MAP_SIZE;

const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.15);
sunLight.position.copy(sunDirOffset);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 140;
sunLight.shadow.camera.left = -SHADOW_EXTENT;
sunLight.shadow.camera.right = SHADOW_EXTENT;
sunLight.shadow.camera.top = SHADOW_EXTENT;
sunLight.shadow.camera.bottom = -SHADOW_EXTENT;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);
scene.add(sunLight.target);

// --- Core Systems ---
const physics = new PhysicsWorld();
const assetLoader = new AssetLoader();
const hud = new HudOverlay();
const toastEl = document.getElementById('toast');
let toastTimer = null;

function showToast(msg, isWarning = false, durationMs = 2600) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.toggle('warning', isWarning);
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), durationMs);
}

const lightPool = new InteriorLightPool(scene, 3);
const outdoor = new OutdoorCity(scene, physics);
const miniMap = new MiniMap();
const entityManager = new WorldEntityManager(scene, physics, assetLoader, outdoor);
const placement = new PlacementController(scene, camera, entityManager);
const input = new InputController();
let vncConfigBar = null;
const vncController = new VncDisplayController({
  onStatusChange: (entityId, status) => {
    vncConfigBar?.updateStatus(entityId, status);
    if (focusedWorkstation?.id === entityId && status === 'connected') {
      vncController.setFocusedWorkstation(focusedWorkstation, {
        readOnly: isWorkstationLockedByOther(entityId),
      });
    }
  },
});

const remotePlayers = new Map(); // playerId -> RemotePlayer
let pcLocks = {}; // entityId -> { playerId, playerName }
let rubikOwnerId = null;
/* AI GEN - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
let rubikHoldState = 'WORLD';
let rubikEpoch = 0;
let rubikClaimSeq = 0;
let pendingRubikClaim = null;
let wasRubikMoving = false;
const voicePillEl = document.getElementById('voice-pill');
let voiceManager = null;

/* AI GEN - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
function isRubikHeldByOther() {
  return Boolean(
    network?.connected &&
      rubikOwnerId &&
      rubikOwnerId !== network.playerId &&
      rubikHoldState === 'HELD'
  );
}

function isWorkstationLockedByOther(entityId) {
  const lock = pcLocks[entityId];
  return Boolean(lock && lock.playerId && network?.playerId && lock.playerId !== network.playerId);
}

const chatOverlay = new ChatOverlay({
  onSend: (text) => {
    if (network.connected) {
      network.sendChat(text);
    } else {
      chatOverlay.appendMessage({ name: 'Anda (Offline)', color: '#38bdf8', text });
    }
  },
  onRename: (name) => {
    network.sendRename(name);
    showToast(`Nama diubah menjadi "${name}"`);
  },
  onClose: () => {
    if (input.mode === INPUT_MODES.CHAT) {
      input.setMode(INPUT_MODES.EXPLORE);
    }
  },
});

const network = new NetworkManager({
  onConnectionChange: (online) => {
    chatOverlay.setConnectionState(online, remotePlayers.size + 1, network.playerName);
    if (online) {
      voiceManager?.onConnect();
      showToast('Terhubung ke server multiplayer');
    } else {
      for (const rp of remotePlayers.values()) rp.dispose();
      remotePlayers.clear();
      pcLocks = {};
      /* AI FIX - When player A is currently holding a rubik
      When another player (take player B) is snatching the rubik
      The snatching player will be unable to move and the rubik's behavior is weird
      Ensure smoothness between individuals rubik wielding alterization

      PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
      rubikOwnerId = null;
      rubikHoldState = 'WORLD';
      rubikEpoch = 0;
      pendingRubikClaim = null;
      wasRubikMoving = false;
      rubik.setRemoteControlled(false);
      voiceManager?.onDisconnect();
      chatOverlay.appendSystem('Terputus dari server — beralih ke mode offline');
    }
  },
  onMessage: (msg) => handleNetworkMessage(msg),
});

voiceManager = new VoiceManager({
  camera,
  network,
  getRemotePlayer: (id) => remotePlayers.get(id) || null,
  onStateChange: ({ status }) => {
    if (!voicePillEl) return;
    voicePillEl.className = `voice-pill ${status}`;
    if (status === 'insecure') {
      voicePillEl.textContent = 'Voice: HTTPS';
      voicePillEl.title = 'Voice chat membutuhkan HTTPS atau localhost';
    } else if (status === 'speaking') {
      voicePillEl.textContent = 'Speaking [M]';
      voicePillEl.title = 'Mic aktif — tekan M untuk mute';
    } else if (status === 'live') {
      voicePillEl.textContent = 'Mic On [M]';
      voicePillEl.title = 'Mic aktif — tekan M untuk mute';
    } else if (status === 'error') {
      voicePillEl.textContent = 'Mic Error';
      voicePillEl.title = 'Klik atau tekan M untuk coba lagi';
    } else {
      voicePillEl.textContent = 'Mic Off [M]';
      voicePillEl.title = 'Tekan M atau klik untuk aktifkan 3D Voice';
    }
  },
});

async function handleToggleMute() {
  const res = await voiceManager.toggleMute();
  if (!res.ok) {
    showToast(res.reason || 'Voice chat tidak tersedia', true, 3200);
  } else {
    showToast(res.muted ? 'Mikrofon dimatikan (Muted)' : '3D Proximity Voice aktif');
  }
}

voicePillEl?.addEventListener('click', (e) => {
  e.stopPropagation();
  handleToggleMute();
});

const rubik = new RubiksCube(
  scene,
  physics,
  new THREE.Vector3(0.22, 0.875, -4.02),
  () => entityManager.getPrimaryTimerDevice()?.startTimer(),
  () => entityManager.getPrimaryTimerDevice()?.stopTimer(true)
);

// Load world from localStorage or default seed (server snapshot overrides once connected)
const loadSource = entityManager.loadFromLocalStorageOrDefault(rubik);
if (loadSource === 'localStorage') {
  showToast('World dimuat dari penyimpanan lokal');
}

/* AI FIX - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
rubik.onLayerMove = ({ axis, slice, dir }) => {
  if (network.connected && rubik.holdState === 'HELD' && !rubik.remoteControlled) {
    network.sendRubikAction('layer', { axis, slice, dir, epoch: rubikEpoch });
  }
};

network.connect();

// --- Controls & Player State ---
// Lock directly on `canvas` (not `document.body`) so PointerLock mouse events
// stay aligned with the WebGL viewport and never bypass canvas handlers.
const controls = new PointerLockControls(camera, canvas);
camera.lookAt(0, 1.05, -4.2);

function lockPointer() {
  try {
    const promise = canvas.requestPointerLock?.();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {});
    }
  } catch {
    // Ignore transient browser PointerLock cooldown errors
  }
}

let sittingEntityId = null;
let seatStandPos = new THREE.Vector3(0, 0, 0);
/* AIGEN - Buatkan kamera orbit ketika user berada dalam mobil. Kamera digerakkan dengan mouse sambil tahan mouse kanan. Dan juga untuk scroll di mouse dipakai untuk zoom in dan zoom out pada kendaraan */
let drivingEntityId = null;
const driveLookTarget = new THREE.Vector3();
const driveCamOrbit = {
  dragging: false,
  lastX: 0,
  lastY: 0,
  yawOffset: 0,
  pitch: 0.26,
  distance: 6.2,
  targetDistance: 6.2,
  lastDragAt: 0,
};
let focusedWorkstation = null;
let savedFocusCamPos = new THREE.Vector3();
let savedFocusCamQuat = new THREE.Quaternion();
let focusTargetCamPos = new THREE.Vector3();
let focusTargetLookAt = new THREE.Vector3();
let verticalVel = 0;
let onGround = true;

/* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
const openingIntro = new OpeningIntro(() => {
  if (input.mode === INPUT_MODES.EXPLORE && !buildPanel.isOpen) {
    lockPointer();
  }
});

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

/* AI GEN - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
function releaseLocalRubikHold({ exitPlayMode = true } = {}) {
  dragState.active = false;
  dragState.hitObject = null;
  dragState.hitNormal = null;
  wasRubikMoving = false;
  if (exitPlayMode && input.mode === INPUT_MODES.RUBIK_PLAY) {
    input.setMode(INPUT_MODES.EXPLORE);
  }
}

function standUpFromSeat() {
  if (!sittingEntityId) return;
  sittingEntityId = null;
  camera.position.set(seatStandPos.x, eyeHeight, seatStandPos.z);
  verticalVel = 0;
  onGround = true;
}

/* AIGEN - Buatkan implementasi kendaraan yang bisa digunakan pemain */
function enterVehicle(vehicle) {
  if (!vehicle?.getChaseCameraPose) return;
  if (rubik.holdState === 'HELD') {
    showToast('Letakkan Rubik terlebih dahulu sebelum mengemudi!', true);
    return;
  }
  if (sittingEntityId) standUpFromSeat();
  buildPanel.close();
  miniMap.setFullMapOpen(false);

  drivingEntityId = vehicle.id;
  vehicle.setDriven?.(true);

  driveCamOrbit.dragging = false;
  driveCamOrbit.yawOffset = 0;
  driveCamOrbit.pitch = 0.26;
  driveCamOrbit.distance = 6.2;
  driveCamOrbit.targetDistance = 6.2;
  driveCamOrbit.lastDragAt = 0;

  const pose = vehicle.getChaseCameraPose(driveCamOrbit);
  camera.position.copy(pose.camPos);
  driveLookTarget.copy(pose.lookTarget);
  camera.lookAt(driveLookTarget);

  input.setMode(INPUT_MODES.DRIVING);
  if (controls.isLocked) controls.unlock();
}

function exitVehicle({ save = true } = {}) {
  if (!drivingEntityId) return;
  const vehicle = entityManager.getEntity(drivingEntityId);
  drivingEntityId = null;
  driveCamOrbit.dragging = false;

  if (vehicle) {
    vehicle.setDriven?.(false);
    if (vehicle.getExitPose) {
      const pose = vehicle.getExitPose();
      camera.position.set(pose.standPos.x, eyeHeight, pose.standPos.z);
      physics.resolvePlayerHorizontal(camera.position, 0.36, 0, 1.7);
      camera.lookAt(pose.lookTarget.x, eyeHeight * 0.9, pose.lookTarget.z);
    }
    vehicle.syncColliders?.();
  }

  verticalVel = 0;
  onGround = true;
  if (input.mode === INPUT_MODES.DRIVING) {
    input.setMode(INPUT_MODES.EXPLORE);
  }
  if (save) {
    if (network.connected && vehicle) {
      network.sendEntityUpdate(vehicle.serialize());
    }
    entityManager.saveToLocalStorage(rubik);
  }
}

function getHoveredTarget(maxDist = 4.5) {
  if (input.mode === INPUT_MODES.RUBIK_PLAY) {
    raycaster.setFromCamera(mouseNDC, camera);
  } else {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  }

  const targets = [
    ...entityManager.getInteractables(),
    ...(rubik.holdState === 'WORLD' ? rubik.pickables : []),
  ];
  const hits = raycaster.intersectObjects(targets, false);
  if (hits.length === 0 || hits[0].distance > maxDist) return null;
  return hits[0];
}

function getHoveredEntity(maxDist = 8.0) {
  if (input.mode === INPUT_MODES.RUBIK_PLAY) {
    raycaster.setFromCamera(mouseNDC, camera);
  } else {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  }

  const selectable = entityManager.getSelectableMeshes();
  const hits = raycaster.intersectObjects(selectable, false);
  if (hits.length === 0 || hits[0].distance > maxDist) return null;

  let obj = hits[0].object;
  while (obj) {
    const entityId = obj.userData?.entityId;
    if (entityId) {
      return entityManager.getEntity(entityId);
    }
    obj = obj.parent;
  }
  return null;
}

/* AI MOD - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
function triggerScramble() {
  if (isRubikHeldByOther()) {
    const holderName = remotePlayers.get(rubikOwnerId)?.name || 'player lain';
    showToast(`Rubik sedang dipegang oleh ${holderName}`, true);
    return;
  }
  const seq = rubik.scramble(18);
  const timerDev = entityManager.getPrimaryTimerDevice();
  if (timerDev) timerDev.setScramble(seq);
  if (network.connected) {
    network.sendRubikAction('scramble', { seq, epoch: rubikEpoch });
  }
  showToast('Rubik di-scramble & timer siap!');
}

function triggerResetRubik() {
  if (isRubikHeldByOther()) {
    const holderName = remotePlayers.get(rubikOwnerId)?.name || 'player lain';
    showToast(`Rubik sedang dipegang oleh ${holderName}`, true);
    return;
  }
  rubik.resetSolved();
  const timerDev = entityManager.getPrimaryTimerDevice();
  if (timerDev) timerDev.resetToIdle();
  if (network.connected) {
    network.sendRubikAction('reset', { epoch: rubikEpoch });
  }
  showToast('Rubik di-reset');
}

/* AI GEN - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
function pickUpRubik() {
  if (rubik.holdState === 'HELD') return;
  const wasRemoteHeld = isRubikHeldByOther();
  const prevHolderName = wasRemoteHeld
    ? remotePlayers.get(rubikOwnerId)?.name || 'player lain'
    : null;
  rubik.pickUp();
  if (network.connected) {
    rubikClaimSeq += 1;
    pendingRubikClaim = { seq: rubikClaimSeq };
    rubikOwnerId = network.playerId;
    rubikHoldState = 'HELD';
    network.claimRubik('HELD', rubikClaimSeq);
  }
  input.setMode(INPUT_MODES.RUBIK_PLAY);
  if (controls.isLocked) controls.unlock();
  if (wasRemoteHeld) {
    showToast(`Rubik diambil dari ${prevHolderName} • [Tab] Jalan`);
  }
}

/* AI MOD - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
function placeHeldRubik() {
  if (rubik.holdState !== 'HELD') return;
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = raycaster.intersectObjects(
    entityManager.getRaycastMeshesForRubikPlacement(),
    false
  );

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
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();
    const dropPoint = camera.position.clone().addScaledVector(forward, 0.85);
    dropPoint.y = 0;
    rubik.placeAt(dropPoint, new THREE.Vector3(0, 1, 0));
  }

  releaseLocalRubikHold({ exitPlayMode: true });
  rubikHoldState = 'WORLD';
  if (network.connected && rubikOwnerId === network.playerId && !pendingRubikClaim) {
    network.sendRubikPose(rubik.root.position, rubik.root.quaternion, 'WORLD', true, rubikEpoch);
  }
  entityManager.saveToLocalStorage(rubik);
}

function throwHeldRubik() {
  if (rubik.holdState !== 'HELD') return;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const origin = camera.position.clone().addScaledVector(forward, 0.55);
  rubik.throwFrom(origin, forward, 10.5);
  releaseLocalRubikHold({ exitPlayMode: true });
  rubikHoldState = 'WORLD';
  if (network.connected) {
    if (rubikOwnerId === network.playerId && !pendingRubikClaim) {
      network.sendRubikPose(rubik.root.position, rubik.root.quaternion, 'WORLD', true, rubikEpoch);
    } else {
      rubikClaimSeq += 1;
      pendingRubikClaim = { seq: rubikClaimSeq };
      rubikOwnerId = network.playerId;
      network.claimRubik('WORLD', rubikClaimSeq);
    }
    wasRubikMoving = true;
  }
}

function handleInteract() {
  if (drivingEntityId) {
    exitVehicle();
    return;
  }

  const hit = getHoveredTarget(4.0);
  const hitType = hit?.object?.userData?.interactType;
  const entityId = hit?.object?.userData?.entityId;
  const entity = entityId ? entityManager.getEntity(entityId) : null;

  if (sittingEntityId && (!hitType || hitType === 'seat')) {
    standUpFromSeat();
    return;
  }

  if (hitType === 'vehicle' && entity?.getChaseCameraPose) {
    enterVehicle(entity);
    return;
  }

  if (hitType === 'door' && entity?.toggleDoor) {
    entity.toggleDoor();
    if (network.connected) {
      network.sendEntityProps(entity.id, { doorOpen: entity.props.doorOpen });
    }
    entityManager.saveToLocalStorage(rubik);
    return;
  }

  if (hitType === 'lightSwitch' && entity?.toggleLamp) {
    entity.toggleLamp();
    if (network.connected) {
      network.sendEntityProps(entity.id, { lampOn: entity.props.lampOn });
    }
    entityManager.saveToLocalStorage(rubik);
    return;
  }

  if (hitType === 'workstation' && entity) {
    enterPcFocus(entity);
    return;
  }

  if (hitType === 'seat' && entity?.getSeatPose) {
    const pose = entity.getSeatPose();
    sittingEntityId = entity.id;
    seatStandPos.copy(pose.standPos);
    camera.position.copy(pose.seatPos);
    camera.lookAt(pose.lookTarget);
    return;
  }

  if (rubik.holdState === 'HELD') {
    placeHeldRubik();
    return;
  }

  /* AI MOD - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  if (hitType === 'rubik') {
    pickUpRubik();
  }
}

function handleNetworkMessage(msg) {
  switch (msg.type) {
    case 'welcome': {
      for (const rp of remotePlayers.values()) rp.dispose();
      remotePlayers.clear();

      for (const p of msg.players || []) {
        if (p.id === msg.playerId) continue;
        remotePlayers.set(p.id, new RemotePlayer(scene, p));
        voiceManager.onPeerJoin(p.id);
      }

      if (msg.worldState) {
        standUpFromSeat();
        if (drivingEntityId) exitVehicle({ save: false });
        if (focusedWorkstation) exitPcFocus({ restoreCamera: true });
        releaseLocalRubikHold({ exitPlayMode: true });
        entityManager.loadSnapshot(msg.worldState, rubik);
      }

      pcLocks = msg.locks || {};
      /* AI FIX - When player A is currently holding a rubik
      When another player (take player B) is snatching the rubik
      The snatching player will be unable to move and the rubik's behavior is weird
      Ensure smoothness between individuals rubik wielding alterization

      PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
      pendingRubikClaim = null;
      rubikOwnerId = msg.rubikOwnerId || null;
      rubikHoldState = msg.rubikHoldState || 'WORLD';
      rubikEpoch = typeof msg.rubikEpoch === 'number' ? msg.rubikEpoch : 0;
      rubik.setRemoteControlled(Boolean(rubikOwnerId && rubikOwnerId !== network.playerId));

      chatOverlay.setHistory(msg.chatHistory || []);
      chatOverlay.setConnectionState(true, remotePlayers.size + 1, network.playerName);
      break;
    }

    case 'player:join': {
      if (!msg.player || msg.player.id === network.playerId) break;
      if (!remotePlayers.has(msg.player.id)) {
        remotePlayers.set(msg.player.id, new RemotePlayer(scene, msg.player));
        voiceManager.onPeerJoin(msg.player.id);
      }
      chatOverlay.setConnectionState(true, remotePlayers.size + 1);
      chatOverlay.appendSystem(`${msg.player.name} bergabung ke dunia`);
      break;
    }

    case 'player:moved': {
      const rp = remotePlayers.get(msg.playerId);
      if (rp) rp.applyNetworkState(msg);
      break;
    }

    case 'player:renamed': {
      const rp = remotePlayers.get(msg.playerId);
      if (rp) rp.setName(msg.name);
      break;
    }

    case 'player:leave': {
      voiceManager.onPeerLeave(msg.playerId);
      const rp = remotePlayers.get(msg.playerId);
      if (rp) {
        chatOverlay.appendSystem(`${rp.name} keluar`);
        rp.dispose();
        remotePlayers.delete(msg.playerId);
      }
      chatOverlay.setConnectionState(true, remotePlayers.size + 1);
      break;
    }

    case 'entity:added': {
      entityManager.applyRemoteEntityAdded(msg.entity, msg.by === network.playerId ? msg.clientTempId : null);
      break;
    }

    case 'entity:updated': {
      if (msg.by === network.playerId) break;
      if (placement.active && placement.mode === 'move' && placement.entity?.id === msg.entity?.id) {
        placement.forceAbort();
        input.setMode(INPUT_MODES.EXPLORE);
        showToast('Objek yang sedang dipindah diubah oleh player lain');
      }
      entityManager.applyRemoteEntityUpdated(msg.entity);
      break;
    }

    case 'entity:propsUpdated': {
      if (msg.by === network.playerId) break;
      const updated = entityManager.applyRemoteProps(msg.id, msg.props);
      if (updated && (updated.type === 'laptop_victus' || updated.type === 'desktop_pc')) {
        vncController.onWorkstationConfigChanged(updated);
      }
      break;
    }

    case 'entity:removed': {
      const ids = msg.ids || [];
      if (placement.active && placement.mode === 'move' && ids.includes(placement.entity?.id)) {
        placement.forceAbort();
        input.setMode(INPUT_MODES.EXPLORE);
        showToast('Objek yang sedang dipindah dihapus oleh player lain');
      }
      for (const removedId of ids) vncController.onEntityRemoved(removedId);
      if (sittingEntityId && ids.includes(sittingEntityId)) standUpFromSeat();
      if (drivingEntityId && ids.includes(drivingEntityId)) exitVehicle({ save: false });
      if (focusedWorkstation && ids.includes(focusedWorkstation.id)) {
        exitPcFocus({ restoreCamera: true });
      }
      if (msg.by !== network.playerId) {
        entityManager.applyRemoteRemoved(ids);
      }
      break;
    }

    case 'entity:forceRelease': {
      const ids = msg.entityIds || [];
      if (sittingEntityId && ids.includes(sittingEntityId)) {
        standUpFromSeat();
        showToast('Kursi/Sofa dipindah atau dihapus player lain');
      }
      if (drivingEntityId && ids.includes(drivingEntityId)) {
        exitVehicle({ save: false });
        showToast('Kendaraan dipindah atau dihapus player lain');
      }
      if (focusedWorkstation && ids.includes(focusedWorkstation.id)) {
        exitPcFocus({ restoreCamera: true });
        showToast('Workstation dipindah atau dihapus player lain');
      }
      break;
    }

    case 'world:snapshot': {
      if (placement.active) {
        placement.forceAbort();
        input.setMode(INPUT_MODES.EXPLORE);
      }
      standUpFromSeat();
      if (drivingEntityId) exitVehicle({ save: false });
      if (focusedWorkstation) exitPcFocus({ restoreCamera: true });
      /* AI FIX - When player A is currently holding a rubik
      When another player (take player B) is snatching the rubik
      The snatching player will be unable to move and the rubik's behavior is weird
      Ensure smoothness between individuals rubik wielding alterization

      PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
      releaseLocalRubikHold({ exitPlayMode: true });
      pendingRubikClaim = null;
      rubikOwnerId = msg.rubikOwnerId || null;
      rubikHoldState = msg.rubikHoldState || 'WORLD';
      if (typeof msg.rubikEpoch === 'number') {
        rubikEpoch = msg.rubikEpoch;
      }
      for (const ws of entityManager.getWorkstations()) {
        vncController.onEntityRemoved(ws.id);
      }
      entityManager.loadSnapshot(msg.worldState, rubik);
      rubik.setRemoteControlled(Boolean(rubikOwnerId && rubikOwnerId !== network.playerId));
      showToast('World disinkronkan dari server');
      break;
    }

    case 'world:saved': {
      showToast('World berhasil disimpan ke server (world.json)');
      break;
    }

    case 'pc:locks': {
      pcLocks = msg.locks || {};
      if (focusedWorkstation) {
        const lock = pcLocks[focusedWorkstation.id];
        const lockedByOther = isWorkstationLockedByOther(focusedWorkstation.id);
        vncConfigBar.setLockInfo(lock, network.playerId);
        vncController.setFocusedWorkstation(focusedWorkstation, { readOnly: lockedByOther });
      }
      break;
    }

    /* AI MOD - When player A is currently holding a rubik
    When another player (take player B) is snatching the rubik
    The snatching player will be unable to move and the rubik's behavior is weird
    Ensure smoothness between individuals rubik wielding alterization

    PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
    case 'rubik:owner': {
      const incomingEpoch = typeof msg.epoch === 'number' ? msg.epoch : null;
      if (incomingEpoch !== null && incomingEpoch < rubikEpoch) break;

      if (pendingRubikClaim) {
        if (msg.claimedBy === network.playerId && msg.claimSeq === pendingRubikClaim.seq) {
          pendingRubikClaim = null;
          if (incomingEpoch !== null) rubikEpoch = incomingEpoch;
          rubikOwnerId = msg.ownerId || null;
          rubikHoldState = rubik.holdState === 'HELD' ? 'HELD' : (msg.holdState || 'WORLD');
          rubik.setRemoteControlled(false);
          network.sendRubikPose(
            rubik.root.position,
            rubik.root.quaternion,
            rubik.holdState,
            true,
            rubikEpoch
          );
          if (rubik.holdState === 'HELD') {
            wasRubikMoving = true;
          }
        } else if (incomingEpoch !== null) {
          rubikEpoch = Math.max(rubikEpoch, incomingEpoch);
        }
        break;
      }

      if (incomingEpoch !== null) rubikEpoch = incomingEpoch;
      rubikOwnerId = msg.ownerId || null;
      rubikHoldState = msg.holdState || 'WORLD';
      const isRemote = Boolean(rubikOwnerId && rubikOwnerId !== network.playerId);
      if (isRemote) {
        const wasHeldLocally = rubik.holdState === 'HELD';
        releaseLocalRubikHold({ exitPlayMode: true });
        rubik.setRemoteControlled(true);
        if (wasHeldLocally) {
          const takerName =
            msg.ownerName || remotePlayers.get(rubikOwnerId)?.name || 'player lain';
          showToast(`Rubik diambil oleh ${takerName}`);
        }
      } else {
        rubik.setRemoteControlled(false);
      }
      break;
    }

    case 'rubik:pose': {
      if (msg.ownerId === network.playerId) break;
      if (pendingRubikClaim) break;
      const incomingEpoch = typeof msg.epoch === 'number' ? msg.epoch : null;
      if (incomingEpoch !== null && incomingEpoch < rubikEpoch) break;
      if (rubikOwnerId && msg.ownerId !== rubikOwnerId) {
        if (incomingEpoch === null || incomingEpoch <= rubikEpoch) break;
        rubikEpoch = incomingEpoch;
        rubikOwnerId = msg.ownerId;
      } else {
        if (incomingEpoch !== null) rubikEpoch = incomingEpoch;
        if (!rubikOwnerId) rubikOwnerId = msg.ownerId;
      }
      rubikHoldState = msg.holdState === 'HELD' ? 'HELD' : 'WORLD';
      if (rubik.holdState === 'HELD' || input.mode === INPUT_MODES.RUBIK_PLAY) {
        releaseLocalRubikHold({ exitPlayMode: true });
      }
      if (!rubik.remoteControlled) {
        rubik.setRemoteControlled(true);
      }
      rubik.applyRemotePose(msg.position, msg.quaternion);
      break;
    }

    case 'rubik:action': {
      if (msg.ownerId === network.playerId) break;
      const timerDev = entityManager.getPrimaryTimerDevice();
      if (msg.action === 'notation' && msg.notation) {
        rubik.enqueueNotation(msg.notation);
      } else if (msg.action === 'layer' && msg.axis) {
        rubik.enqueueMove(msg.axis, msg.slice, msg.dir, 0.16, false);
      } else if (msg.action === 'scramble' && msg.seq) {
        rubik.applyScrambleSequence(msg.seq);
        if (timerDev) timerDev.setScramble(msg.seq);
      } else if (msg.action === 'reset') {
        rubik.resetSolved();
        if (timerDev) timerDev.resetToIdle();
      }
      break;
    }

    case 'chat:message': {
      if (msg.message) chatOverlay.appendMessage(msg.message);
      break;
    }

    case 'rtc:signal': {
      voiceManager.handleSignal(msg.from, msg.signal);
      break;
    }

    default:
      break;
  }
}

function enterPcFocus(workstation) {
  if (!workstation) return;
  if (sittingEntityId) standUpFromSeat();
  buildPanel.close();
  miniMap.setFullMapOpen(false);

  savedFocusCamPos.copy(camera.position);
  savedFocusCamQuat.copy(camera.quaternion);

  const pose = workstation.getFocusCameraPose();
  focusTargetCamPos.copy(pose.camPos);
  focusTargetLookAt.copy(pose.lookTarget);

  focusedWorkstation = workstation;
  input.setMode(INPUT_MODES.PC_FOCUS);
  if (controls.isLocked) controls.unlock();

  if (network.connected) {
    network.requestPcLock(workstation.id);
  }
  const lockedByOther = isWorkstationLockedByOther(workstation.id);
  vncConfigBar.open(workstation, vncController.getSessionPassword(workstation.id));
  vncConfigBar.setLockInfo(pcLocks[workstation.id], network.playerId);
  vncController.setFocusedWorkstation(workstation, { readOnly: lockedByOther });
}

function exitPcFocus({ restoreCamera = true } = {}) {
  if (!focusedWorkstation) return;
  const prevId = focusedWorkstation.id;
  focusedWorkstation = null;
  if (network.connected) {
    network.releasePcLock(prevId);
  }
  vncConfigBar.close();
  vncController.setFocusedWorkstation(null);

  if (restoreCamera) {
    camera.position.copy(savedFocusCamPos);
    camera.quaternion.copy(savedFocusCamQuat);
  }
  input.setMode(INPUT_MODES.EXPLORE);
}

vncConfigBar = new VncConfigBar({
  getStatus: (id) => vncController.getStatus(id),
  onConfigChanged: (entity) => {
    if (network.connected && entity) {
      network.sendEntityProps(entity.id, entity.props);
    }
    entityManager.saveToLocalStorage(rubik);
  },
  onModeSwitched: (entity, mode) => {
    if (mode === 'cstimer') {
      vncController.disconnect(entity.id, { manual: true, redraw: false });
      vncController.setFocusedWorkstation(null);
    } else {
      vncController.setFocusedWorkstation(entity, {
        readOnly: isWorkstationLockedByOther(entity.id),
      });
    }
  },
  onConnect: (entity, password) => {
    vncController.clearManualDisconnect(entity.id);
    vncController.connect(entity, {
      password,
      interactive: !isWorkstationLockedByOther(entity.id),
    });
    if (network.connected) {
      network.sendEntityProps(entity.id, entity.props);
    }
    entityManager.saveToLocalStorage(rubik);
  },
  onDisconnect: (entity) => {
    vncController.disconnect(entity.id, { manual: true, redraw: true });
  },
  onScramble: triggerScramble,
  onResetRubik: triggerResetRubik,
  onMove: (entity) => {
    if (!entity) return;
    exitPcFocus({ restoreCamera: true });
    if (placement.startMove(entity)) {
      input.setMode(INPUT_MODES.BUILD_PLACE);
      lockPointer();
    }
  },
  onRemove: (entity) => {
    if (!entity) return;
    exitPcFocus({ restoreCamera: true });
    const res = entityManager.requestRemoveEntity(entity.id, { force: true });
    if (res.status === 'deleted') {
      for (const removedId of res.removedIds) vncController.onEntityRemoved(removedId);
      if (network.connected) network.sendEntityRemove(entity.id);
      entityManager.saveToLocalStorage(rubik);
      showToast(`Workstation "${entity.id}" dihapus`);
    }
  },
  onExit: () => exitPcFocus({ restoreCamera: true }),
});

// --- Build Panel ---
const buildPanel = new BuildPanel({
  onVisibilityChange: (open) => {
    if (open && controls.isLocked) {
      controls.unlock();
    }
  },
  onSelectType: (type) => {
    if (rubik.holdState === 'HELD') {
      showToast('Letakkan Rubik terlebih dahulu sebelum membangun!', true);
      return;
    }
    if (sittingEntityId) standUpFromSeat();
    if (placement.startAdd(type)) {
      input.setMode(INPUT_MODES.BUILD_PLACE);
      lockPointer();
    }
  },
  onSave: () => {
    if (network.connected) {
      network.sendWorldSave();
    } else {
      const ok = entityManager.saveToLocalStorage(rubik);
      showToast(ok ? 'World berhasil disimpan!' : 'Gagal menyimpan world', !ok);
    }
  },
  onExport: () => {
    entityManager.exportJSON(rubik);
    showToast('Snapshot JSON diunduh');
  },
  onImport: async (file) => {
    try {
      standUpFromSeat();
      if (drivingEntityId) exitVehicle({ save: false });
      const parsed = await entityManager.importJSONFile(file, rubik);
      if (network.connected) {
        network.sendWorldImport(parsed);
      }
      showToast('World JSON berhasil dimuat!');
    } catch (err) {
      showToast(`Gagal import: ${err.message}`, true);
    }
  },
  onResetWorld: () => {
    standUpFromSeat();
    if (drivingEntityId) exitVehicle({ save: false });
    if (network.connected) {
      network.sendWorldReset();
    } else {
      entityManager.resetToDefault(rubik);
      showToast('World dikembalikan ke default');
    }
  },
});

// --- Input Listeners ---
input.bind({
  isIntroActive: () => openingIntro.isActive,
  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  onTab: (mode) => {
    if (mode === INPUT_MODES.RUBIK_PLAY && rubik.holdState !== 'HELD') {
      releaseLocalRubikHold({ exitPlayMode: true });
      return;
    }
    if (rubik.holdState !== 'HELD') return;
    if (mode === INPUT_MODES.RUBIK_PLAY) {
      input.setMode(INPUT_MODES.EXPLORE);
      lockPointer();
    } else if (mode === INPUT_MODES.EXPLORE) {
      input.setMode(INPUT_MODES.RUBIK_PLAY);
      if (controls.isLocked) controls.unlock();
    }
  },
  onEscape: (mode) => {
    if (miniMap.fullMapOpen) {
      miniMap.setFullMapOpen(false);
      return;
    }
    if (buildPanel.isOpen) {
      buildPanel.close();
      return;
    }
    if (mode === INPUT_MODES.BUILD_PLACE) {
      placement.cancel();
      input.setMode(INPUT_MODES.EXPLORE);
      return;
    }
    if (mode === INPUT_MODES.CHAT) {
      chatOverlay.close();
      return;
    }
    if (mode === INPUT_MODES.PC_FOCUS) {
      exitPcFocus({ restoreCamera: true });
      return;
    }
    if (mode === INPUT_MODES.DRIVING) {
      exitVehicle();
      return;
    }
    if (mode === INPUT_MODES.RUBIK_PLAY) {
      input.setMode(INPUT_MODES.EXPLORE);
    }
  },
  onSpace: () => {
    if (sittingEntityId) standUpFromSeat();
  },
  onInteract: handleInteract,
  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  onRubikNotation: (notation) => {
    if (rubik.holdState !== 'HELD' || rubik.remoteControlled) return;
    rubik.enqueueNotation(notation);
    if (network.connected) {
      network.sendRubikAction('notation', { notation, epoch: rubikEpoch });
    }
  },
  onScramble: triggerScramble,
  onResetRubik: triggerResetRubik,
  onThrowRubik: throwHeldRubik,
  onToggleBuildPanel: () => {
    if (input.mode === INPUT_MODES.BUILD_PLACE) {
      placement.cancel();
      input.setMode(INPUT_MODES.EXPLORE);
    }
    miniMap.setFullMapOpen(false);
    buildPanel.toggle();
  },
  onMoveHovered: () => {
    if (rubik.holdState === 'HELD') {
      showToast('Letakkan Rubik terlebih dahulu untuk memindah objek!', true);
      return;
    }
    const entity = getHoveredEntity(10.0);
    if (!entity) {
      showToast('Arahkan crosshair ke objek untuk dipindahkan');
      return;
    }
    if (sittingEntityId === entity.id) standUpFromSeat();
    if (placement.startMove(entity)) {
      input.setMode(INPUT_MODES.BUILD_PLACE);
      lockPointer();
    }
  },
  onDeleteHovered: () => {
    const entity = getHoveredEntity(10.0);
    if (!entity) return;
    const res = entityManager.requestRemoveEntity(entity.id);
    if (res.status === 'confirm') {
      showToast(
        `Berisi ${res.childCount} objek — tekan Delete lagi untuk hapus semua`,
        true,
        3500
      );
    } else if (res.status === 'deleted') {
      for (const removedId of res.removedIds) {
        vncController.onEntityRemoved(removedId);
      }
      if (sittingEntityId && res.removedIds.includes(sittingEntityId)) {
        standUpFromSeat();
      }
      if (network.connected) {
        network.sendEntityRemove(entity.id);
      }
      entityManager.saveToLocalStorage(rubik);
      showToast(`Objek "${entity.id}" dihapus`);
    }
  },
  onRotateBuild: (dir, shiftHeld) => placement.rotateStep(dir, shiftHeld),
  onZoomDriveCamera: (deltaY) => {
    driveCamOrbit.targetDistance = THREE.MathUtils.clamp(
      driveCamOrbit.targetDistance + deltaY * 0.0045,
      3.0,
      13.0
    );
  },
  /* AIMOD - perbaiki logika handbrake menjadi on secara default, dan berubah menjadi off hanya dari input pengguna */
  onToggleHandbrake: () => {
    if (!drivingEntityId) return;
    const vehicle = entityManager.getEntity(drivingEntityId);
    vehicle?.toggleHandbrake?.();
  },
  onCancelBuild: () => {
    placement.cancel();
    input.setMode(INPUT_MODES.EXPLORE);
  },
  onToggleFullMap: () => {
    buildPanel.close();
    const open = miniMap.toggleFullMap();
    if (open && controls.isLocked) controls.unlock();
  },
  onOpenChat: () => {
    buildPanel.close();
    miniMap.setFullMapOpen(false);
    if (controls.isLocked) controls.unlock();
    input.setMode(INPUT_MODES.CHAT);
    chatOverlay.open();
  },
  onToggleMute: () => {
    handleToggleMute();
  },
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Prevent context menu on right-drag cube inspection
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('mousedown', (e) => {
  /* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
  if (
    openingIntro.isActive ||
    buildPanel.isOpen ||
    miniMap.fullMapOpen ||
    input.mode === INPUT_MODES.PC_FOCUS ||
    input.mode === INPUT_MODES.CHAT
  ) {
    return;
  }
  
  /* AIGEN - Buatkan implementasi kamera orbit untuk kendaraan */
  if (input.mode === INPUT_MODES.DRIVING) {
    if (e.button === 2 && e.target === canvas) {
      driveCamOrbit.dragging = true;
      driveCamOrbit.lastX = e.clientX;
      driveCamOrbit.lastY = e.clientY;
    }
    return;
  }

  // Saat pointer lock aktif (target: document.body), event mousedown tidak selalu
  // mengarah ke <canvas>. Jika belum terkunci, abaikan klik pada elemen UI.
  if (!controls.isLocked && e.target !== canvas) {
    return;
  }

  // When pointer is unlocked, ignore clicks on HUD overlays/buttons and only process canvas clicks
  if (!controls.isLocked && e.target !== canvas) {
    return;
  }

  mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

  if (input.mode === INPUT_MODES.BUILD_PLACE) {
    // Refresh ghost raycast at the exact click position before confirming
    placement.update(controls.isLocked ? null : mouseNDC);
    if (e.button === 0) {
      const result = placement.confirm();
      if (result) {
        input.setMode(INPUT_MODES.EXPLORE);
        if (network.connected) {
          if (result.mode === 'add') {
            network.sendEntityAdd(result.entity.serialize());
          } else {
            network.sendEntityUpdate(result.entity.serialize());
          }
        }
        entityManager.saveToLocalStorage(rubik);
        showToast(
          result.mode === 'add'
            ? `Berhasil menempatkan ${result.entity.id}`
            : `Berhasil memindahkan ${result.entity.id}`
        );
      } else {
        showToast(
          placement.invalidReason || 'Posisi tidak valid (permukaan harus datar & sesuai)',
          true
        );
      }
    } else if (e.button === 2) {
      placement.cancel();
      input.setMode(INPUT_MODES.EXPLORE);
      showToast('Penempatan dibatalkan');
    }
    return;
  }

  if (input.mode === INPUT_MODES.RUBIK_PLAY && rubik.holdState === 'HELD') {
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

  if (!controls.isLocked) {
    raycaster.setFromCamera(mouseNDC, camera);
    const rubikHits = raycaster.intersectObjects(rubik.pickables, false);
    /* AI MOD - When player A is currently holding a rubik
    When another player (take player B) is snatching the rubik
    The snatching player will be unable to move and the rubik's behavior is weird
    Ensure smoothness between individuals rubik wielding alterization

    PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
    if (rubikHits.length > 0 && rubikHits[0].distance < 3.6 && rubik.holdState === 'WORLD') {
      pickUpRubik();
      return;
    }
    lockPointer();
    return;
  }

  if (e.button === 0) {
    handleInteract();
  } else if (e.button === 2 && rubik.holdState === 'HELD') {
    throwHeldRubik();
  }
});

window.addEventListener('mousemove', (e) => {
  mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

  /* AIGEN - Buatkan implementasi kamera orbit untuk kendaraan */
  if (input.mode === INPUT_MODES.DRIVING && driveCamOrbit.dragging) {
    const dx = e.clientX - driveCamOrbit.lastX;
    const dy = e.clientY - driveCamOrbit.lastY;
    driveCamOrbit.lastX = e.clientX;
    driveCamOrbit.lastY = e.clientY;
    driveCamOrbit.yawOffset -= dx * 0.007;
    driveCamOrbit.pitch = THREE.MathUtils.clamp(driveCamOrbit.pitch + dy * 0.006, 0.06, 1.18);
    driveCamOrbit.lastDragAt = performance.now();
    return;
  }

  if (!dragState.active || input.mode !== INPUT_MODES.RUBIK_PLAY || rubik.holdState !== 'HELD') {
    return;
  }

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

window.addEventListener('mouseup', (e) => {
  dragState.active = false;
  if (e.button === 2 || !e.buttons) {
    driveCamOrbit.dragging = false;
  }
});

window.addEventListener('blur', () => {
  driveCamOrbit.dragging = false;
});

// --- Movement Update ---
const moveForwardVec = new THREE.Vector3();
const moveRightVec = new THREE.Vector3();

function updatePlayerMovement(dt) {
  /* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
  if (
    sittingEntityId ||
    drivingEntityId ||
    openingIntro.isActive ||
    buildPanel.isOpen ||
    miniMap.fullMapOpen ||
    input.mode === INPUT_MODES.PC_FOCUS ||
    input.mode === INPUT_MODES.CHAT
  ) {
    return;
  }

  const keys = input.keys;
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.8 : 4.0;

  camera.getWorldDirection(moveForwardVec);
  moveForwardVec.y = 0;
  if (moveForwardVec.lengthSq() > 0.0001) moveForwardVec.normalize();

  moveRightVec.crossVectors(moveForwardVec, new THREE.Vector3(0, 1, 0)).normalize();

  const move = new THREE.Vector3();
  /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
  const allowWASD = input.mode !== INPUT_MODES.RUBIK_PLAY;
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
  if (keys.has('Space') && onGround && (controls.isLocked || input.mode === INPUT_MODES.RUBIK_PLAY)) {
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

function updateSunShadowFollow() {
  const snapX = Math.round(camera.position.x / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
  const snapZ = Math.round(camera.position.z / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
  sunLight.target.position.set(snapX, 0, snapZ);
  sunLight.position.set(
    snapX + sunDirOffset.x,
    sunDirOffset.y,
    snapZ + sunDirOffset.z
  );
  sunLight.target.updateMatrixWorld();
}

function updateHUD() {
  /* AIGEN - Buatkan implementasi kendaraan yang bisa digunakan pemain */
  if (input.mode === INPUT_MODES.DRIVING && drivingEntityId) {
    const vehicle = entityManager.getEntity(drivingEntityId);
    const handbrakeOn = Boolean(vehicle?.handbrakeActive);
    hud.setCrosshairVisible(false);
    hud.setPrompt('', false);
    hud.setModeBadge(
      handbrakeOn
        ? 'Mengemudi Honda Civic • (P) ON! • [E] Keluar'
        : 'Mengemudi Honda Civic • [E] Keluar'
    );
    hud.setControls([
      ['W', 'Maju', input.keys.has('KeyW')],
      ['S', 'Rem / Mundur', input.keys.has('KeyS')],
      ['A / D', 'Belok', input.keys.has('KeyA') || input.keys.has('KeyD')],
      ['P', 'Handbrake', handbrakeOn],
      ['Klik Kanan+Drag', 'Orbit Kamera'],
      ['Scroll', 'Zoom'],
      ['E', 'Keluar'],
      ['N', 'Map'],
    ]);
    return;
  }

  if (input.mode === INPUT_MODES.PC_FOCUS && focusedWorkstation) {
    hud.setCrosshairVisible(false);
    hud.setPrompt('', false);
    hud.setModeBadge(`PC Focus: ${focusedWorkstation.props.label} • [Esc] Keluar`);
    hud.setControls([
      ['Bar Atas', 'Atur csTimer / VNC'],
      ['Esc', 'Keluar PC Focus'],
    ]);
    return;
  }

  if (input.mode === INPUT_MODES.RUBIK_PLAY && rubik.holdState === 'HELD') {
    hud.setCrosshairVisible(false);
    hud.setPrompt('', false);
    hud.setModeBadge('Mode Main Rubik • [Tab] Kembali Jalan');
    /* AIMOD - ganti keybind notasi rubiknya buat gesernya jadi pakai keyboard dengan huruf => RLFBUD */
    hud.setControls([
      ['Drag Kiri', 'Putar Sisi'],
      ['Drag Kanan', 'Putar Kubus'],
      ['R L F B U D', 'Notasi (+Shift)'],
      ['X', 'Scramble'],
      ['C / Bksp', 'Reset'],
      ['E', 'Letakkan'],
      ['G', 'Lempar'],
      ['Tab', 'Jalan'],
    ]);
    return;
  }

  if (input.mode === INPUT_MODES.BUILD_PLACE && placement.spec) {
    hud.setCrosshairVisible(controls.isLocked);
    const status = placement.valid
      ? 'Posisi Valid — Klik Kiri untuk Taruh'
      : placement.invalidReason || 'Permukaan tidak valid';
    hud.setPrompt(`${placement.spec.label}: ${status}`, placement.valid);
    const aimNote = controls.isLocked ? '' : ' (Kursor Bebas)';
    hud.setModeBadge(
      `Build Mode${aimNote}: ${placement.mode === 'add' ? 'Tambah' : 'Pindah'} ${placement.spec.label}`
    );
    hud.setControls([
      ['WASD', 'Jalan'],
      ['R / Scroll', `Putar ${placement.spec.defaultRotSnapDeg}° (+Shift ${placement.spec.altRotSnapDeg}°)`],
      ['Klik Kiri', 'Taruh'],
      ['Klik Kanan / Q', 'Batal'],
    ]);
    return;
  }

  hud.setCrosshairVisible(!buildPanel.isOpen && !miniMap.fullMapOpen);

  if (sittingEntityId) {
    hud.setModeBadge('Sedang Duduk • Tekan [E] atau [Space] untuk berdiri');
  } else if (controls.isLocked) {
    hud.setModeBadge(
      rubik.holdState === 'HELD'
        ? 'Membawa Rubik • [Tab] Main • [E] Letakkan'
        : 'Mode Eksplorasi • [B] Build • [N] Map'
    );
  } else {
    hud.setModeBadge('Klik layar untuk melihat sekitar • [B] Build • [N] Map');
  }

  const hit = !buildPanel.isOpen && !miniMap.fullMapOpen ? getHoveredTarget(4.5) : null;
  if (hit) {
    const type = hit.object.userData.interactType;
    const entity = hit.object.userData.entityId
      ? entityManager.getEntity(hit.object.userData.entityId)
      : null;

    if (type === 'rubik' && rubik.holdState === 'WORLD') {
      /* AIMOD - lalu perbaiki teks buat klik object kan harus pakai keyboard huruf E kecuali mau diubah konsepnya pakai click */
      /* AI MOD - When player A is currently holding a rubik
      When another player (take player B) is snatching the rubik
      The snatching player will be unable to move and the rubik's behavior is weird
      Ensure smoothness between individuals rubik wielding alterization

      PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
      if (isRubikHeldByOther()) {
        const holderName = remotePlayers.get(rubikOwnerId)?.name || 'Player lain';
        hud.setPrompt(`[Klik / E] Rebut Rubik dari ${holderName}`, true);
      } else {
        hud.setPrompt('[Klik / E] Pegang & Mainkan Rubik', true);
      }
    } else if (entity && entity.getPrompt) {
      const p = entity.getPrompt(type);
      hud.setPrompt(p, Boolean(p));
    } else {
      hud.setPrompt('', false);
    }
  } else {
    const hoveredEnt = !buildPanel.isOpen && !miniMap.fullMapOpen ? getHoveredEntity(6.0) : null;
    if (hoveredEnt && (hoveredEnt.type === 'desk_modern' || hoveredEnt.type === 'patio_pool')) {
      const p = hoveredEnt.getPrompt?.() || '';
      hud.setPrompt(p, Boolean(p));
    } else {
      hud.setPrompt('', false);
    }
  }

  /* AIMOD - lalu perbaiki teks buat klik object kan harus pakai keyboard huruf E kecuali mau diubah konsepnya pakai click */
  hud.setControls([
    ['WASD', 'Jalan'],
    ['Shift', 'Lari'],
    ['E / Klik', 'Interaksi'],
    ['B', 'Build'],
    ['F', 'Pindah'],
    ['Del', 'Hapus'],
    ['T', 'Chat'],
    ['M', 'Mic'],
    ['N', 'Map'],
  ]);
}

// --- Main Animation Loop ---
const clock = new THREE.Clock();
const camDir = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  if (input.mode === INPUT_MODES.RUBIK_PLAY && rubik.holdState !== 'HELD') {
    releaseLocalRubikHold({ exitPlayMode: true });
  }

  updatePlayerMovement(dt);
  /* AIGEN - Buatkan implementasi kamera orbit untuk kendaraan */
  if (input.mode === INPUT_MODES.DRIVING && drivingEntityId) {
    const vehicle = entityManager.getEntity(drivingEntityId);
    if (vehicle) {
      vehicle.updateDrive(dt, input.keys, physics);
      if (!miniMap.fullMapOpen) {
        driveCamOrbit.distance = THREE.MathUtils.lerp(
          driveCamOrbit.distance,
          driveCamOrbit.targetDistance,
          Math.min(1, dt * 10)
        );
        // Kembalikan sudut kamera perlahan ke belakang mobil hanya saat mobil melaju & tidak sedang drag
        if (
          !driveCamOrbit.dragging &&
          Math.abs(vehicle.speed) > 1.2 &&
          performance.now() - driveCamOrbit.lastDragAt > 1200
        ) {
          driveCamOrbit.yawOffset = Math.atan2(
            Math.sin(driveCamOrbit.yawOffset),
            Math.cos(driveCamOrbit.yawOffset)
          );
          driveCamOrbit.yawOffset = THREE.MathUtils.lerp(
            driveCamOrbit.yawOffset,
            0,
            Math.min(1, dt * 2.2)
          );
        }
        const pose = vehicle.getChaseCameraPose(driveCamOrbit);
        const followRate = driveCamOrbit.dragging ? 16 : 8;
        camera.position.lerp(pose.camPos, Math.min(1, dt * followRate));
        if (camera.position.y < 0.45) camera.position.y = 0.45;
        driveLookTarget.lerp(pose.lookTarget, Math.min(1, dt * (driveCamOrbit.dragging ? 18 : 10)));
        camera.lookAt(driveLookTarget);
      }
    } else {
      exitVehicle({ save: false });
    }
  }
  if (input.mode === INPUT_MODES.PC_FOCUS && focusedWorkstation) {
    camera.position.lerp(focusTargetCamPos, Math.min(1, dt * 10));
    camera.lookAt(focusTargetLookAt);
  }
  physics.step(dt);
  entityManager.update(dt, elapsed);
  outdoor.update(elapsed);
  lightPool.update(dt, camera.position, entityManager.getHouses());
  vncController.update(dt, camera, entityManager.getWorkstations());
  placement.update(controls.isLocked ? null : mouseNDC);
  rubik.update(dt, camera, input.mode === INPUT_MODES.RUBIK_PLAY);
  updateSunShadowFollow();

  for (const rp of remotePlayers.values()) {
    rp.update(dt);
  }
  voiceManager.update(dt);

  camera.getWorldDirection(camDir);
  const yaw = Math.atan2(-camDir.x, -camDir.z);
  const pitch = Math.asin(THREE.MathUtils.clamp(camDir.y, -1, 1));

  if (network.connected) {
    network.sendPlayerPose(camera.position, yaw, pitch, sittingEntityId);
    /* AI FIX - When player A is currently holding a rubik
    When another player (take player B) is snatching the rubik
    The snatching player will be unable to move and the rubik's behavior is weird
    Ensure smoothness between individuals rubik wielding alterization

    PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
    if (rubikOwnerId === network.playerId && !pendingRubikClaim && !rubik.remoteControlled) {
      const isMoving =
        rubik.holdState === 'HELD' ||
        rubik.body.velocity.lengthSquared() > 0.002 ||
        rubik.body.angularVelocity.lengthSquared() > 0.002;
      if (isMoving) {
        network.sendRubikPose(
          rubik.root.position,
          rubik.root.quaternion,
          rubik.holdState,
          false,
          rubikEpoch
        );
        wasRubikMoving = true;
      } else if (wasRubikMoving) {
        network.sendRubikPose(
          rubik.root.position,
          rubik.root.quaternion,
          rubik.holdState,
          true,
          rubikEpoch
        );
        wasRubikMoving = false;
      }
    }
  }

  miniMap.update(
    camera.position,
    yaw,
    rubik.root.position,
    entityManager.getAllEntities(),
    Array.from(remotePlayers.values())
  );

  updateHUD();
  renderer.render(scene, camera);
}

animate();
