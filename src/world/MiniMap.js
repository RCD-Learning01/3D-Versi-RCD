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
import { WORLD_CONFIG } from './WorldConfig.js';

const ENTITY_COLORS = {
  house_modern: '#e2e8f0',
  patio_pool: '#0ea5e9',
  desk_modern: '#b45309',
  chair_office: '#64748b',
  sofa_modern: '#475569',
  laptop_victus: '#38bdf8',
  desktop_pc: '#a855f7',
  car_honda_civic: '#1e3a8a',
};

/**
 * Renders both the compact corner radar (following the player, radius 50m)
 * and the toggleable full world map overlay (key `N`, showing [-110, 110]).
 */
export class MiniMap {
  constructor() {
    this.canvas = document.getElementById('minimap-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    this.fullOverlay = document.getElementById('fullmap-overlay');
    this.fullCanvas = document.getElementById('fullmap-canvas');
    this.fullCtx = this.fullCanvas ? this.fullCanvas.getContext('2d') : null;

    this.fullMapOpen = false;
    this.localRadius = 50;
    this._tempPos = new THREE.Vector3();
  }

  toggleFullMap() {
    this.fullMapOpen = !this.fullMapOpen;
    if (this.fullOverlay) {
      this.fullOverlay.classList.toggle('hidden', !this.fullMapOpen);
    }
    return this.fullMapOpen;
  }

  setFullMapOpen(open) {
    this.fullMapOpen = open;
    if (this.fullOverlay) {
      this.fullOverlay.classList.toggle('hidden', !open);
    }
  }

  _drawMap(ctx, size, centerX, centerZ, halfExtent, playerPos, playerYaw, entities, rubikPos, remotePlayers = []) {
    if (!ctx) return;

    const toMap = (wx, wz) => {
      const nx = (wx - (centerX - halfExtent)) / (halfExtent * 2);
      const nz = (wz - (centerZ - halfExtent)) / (halfExtent * 2);
      return [nx * size, nz * size];
    };
    const scale = (val) => (val / (halfExtent * 2)) * size;

    ctx.fillStyle = '#1e3a2f';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#264d3d';
    for (const p of WORLD_CONFIG.grid.plots) {
      const [px, pz] = toMap(p.x - p.size / 2, p.z - p.size / 2);
      ctx.fillRect(px, pz, scale(p.size), scale(p.size));
    }

    ctx.fillStyle = '#334155';
    for (const r of WORLD_CONFIG.grid.roads) {
      const [rx, rz] = toMap(r.x - r.w / 2, r.z - r.d / 2);
      ctx.fillRect(rx, rz, scale(r.w), scale(r.d));
    }

    const b = WORLD_CONFIG.worldBound;
    const [bx, bz] = toMap(-b, -b);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, bz, scale(b * 2), scale(b * 2));

    const order = { building: 0, furniture: 1, workstation: 2, vehicle: 3 };
    const sorted = [...(entities || [])].sort(
      (a, c) => (order[a.category] ?? 1) - (order[c.category] ?? 1)
    );

    for (const ent of sorted) {
      if (!ent.group) continue;
      ent.group.getWorldPosition(this._tempPos);
      const [ex, ez] = toMap(this._tempPos.x, this._tempPos.z);
      const w = Math.max(2.5, scale(ent.footprint?.w ?? 1));
      const d = Math.max(2.5, scale(ent.footprint?.d ?? 1));
      const rotY = ent.getWorldRotationY ? ent.getWorldRotationY() : ent.group.rotation.y;

      ctx.save();
      ctx.translate(ex, ez);
      ctx.rotate(-rotY);
      ctx.fillStyle = ENTITY_COLORS[ent.type] || '#cbd5e1';
      ctx.fillRect(-w / 2, -d / 2, w, d);
      if (ent.type === 'house_modern') {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.strokeRect(-w / 2, -d / 2, w, d);
      }
      ctx.restore();
    }

    if (rubikPos) {
      const [cx, cz] = toMap(rubikPos.x, rubikPos.z);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(cx, cz, this.fullMapOpen && size > 200 ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const rp of remotePlayers) {
      if (!rp.position) continue;
      const [rpx, rpz] = toMap(rp.position.x, rp.position.z);
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(rpx, rpz, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const [plx, plz] = toMap(playerPos.x, playerPos.z);
    ctx.save();
    ctx.translate(plx, plz);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    const arrowScale = size > 220 ? 1.35 : 1.0;
    ctx.beginPath();
    ctx.moveTo(0, -6 * arrowScale);
    ctx.lineTo(4.5 * arrowScale, 4.5 * arrowScale);
    ctx.lineTo(0, 2 * arrowScale);
    ctx.lineTo(-4.5 * arrowScale, 4.5 * arrowScale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  update(playerPos, playerYaw, rubikPos, entities = [], remotePlayers = []) {
    if (this.ctx) {
      this._drawMap(
        this.ctx,
        this.canvas.width,
        playerPos.x,
        playerPos.z,
        this.localRadius,
        playerPos,
        playerYaw,
        entities,
        rubikPos,
        remotePlayers
      );
    }

    if (this.fullMapOpen && this.fullCtx) {
      this._drawMap(
        this.fullCtx,
        this.fullCanvas.width,
        0,
        0,
        WORLD_CONFIG.worldBound + 6,
        playerPos,
        playerYaw,
        entities,
        rubikPos,
        remotePlayers
      );
    }
  }
}
