import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';

const _tmpScreenPos = new THREE.Vector3();
const _tmpScreenQuat = new THREE.Quaternion();
const _tmpScreenNormal = new THREE.Vector3();

/**
 * Shared base class for interactive computer workstations (`laptop_victus`, `desktop_pc`).
 * Supports both local csTimer stopwatch rendering and live noVNC framebuffer blitting.
 */
export class WorkstationBase extends BaseEntity {
  constructor(config, physics) {
    super(config, physics);

    this.props.mode = this.props.mode || 'cstimer';
    this.props.label = this.props.label || 'Workstation';
    this.props.vnc = this.props.vnc || {
      targetId: null,
      host: '127.0.0.1',
      port: 5900,
      shared: true,
    };

    this.timerState = 'IDLE';
    this.elapsedMs = 0;
    this.scrambleText = "R U R' U' F2 D L' B2 U2 R'";
    this.history = [];
    this.lastRenderTime = 0;

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 640;
    this.screenCanvas.height = 400;
    this.screenCtx = this.screenCanvas.getContext('2d');
    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;
    this.screenMesh = null;

    if (this.props.mode === 'vnc') {
      this.drawVncStatus('VNC IDLE', `${this.props.vnc.host}:${this.props.vnc.port} • Tekan [E] untuk Connect`);
    } else {
      this._redrawScreen();
    }
  }

  setMode(mode) {
    this.props.mode = mode === 'vnc' ? 'vnc' : 'cstimer';
    if (this.props.mode === 'cstimer') {
      this._redrawScreen();
    } else {
      const targetDesc = this.props.vnc.targetId
        ? `Preset: ${this.props.vnc.targetId}`
        : `${this.props.vnc.host}:${this.props.vnc.port}`;
      this.drawVncStatus('VNC STANDBY', `${targetDesc} • Klik Connect`);
    }
  }

  setLabel(label) {
    this.props.label = (label || 'Workstation').trim();
    if (this.props.mode === 'cstimer') {
      this._redrawScreen();
    }
  }

  setVncConfig(patch) {
    this.props.vnc = {
      ...this.props.vnc,
      ...patch,
    };
    if (this.props.mode === 'cstimer') {
      this._redrawScreen();
    }
  }

  /**
   * Computes a comfortable camera position and look-at target directly facing the screen.
   */
  getFocusCameraPose() {
    this.group.updateMatrixWorld(true);
    const targetObj = this.screenMesh || this.group;
    targetObj.getWorldPosition(_tmpScreenPos);
    targetObj.getWorldQuaternion(_tmpScreenQuat);

    _tmpScreenNormal.set(0, 0, 1).applyQuaternion(_tmpScreenQuat).normalize();
    const dist = this.type === 'laptop_victus' ? 0.52 : 0.72;
    const camPos = _tmpScreenPos
      .clone()
      .addScaledVector(_tmpScreenNormal, dist)
      .add(new THREE.Vector3(0, 0.04, 0));

    return {
      camPos,
      lookTarget: _tmpScreenPos.clone(),
    };
  }

  /**
   * Draws a status screen onto the 3D monitor/laptop texture when in VNC mode.
   */
  drawVncStatus(statusTitle, detailText = '', accentColor = '#38bdf8') {
    const ctx = this.screenCtx;
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, 58);

    ctx.fillStyle = accentColor;
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`VNC • ${this.props.label.toUpperCase()}`, 18, 35);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px monospace';
    ctx.textAlign = 'right';
    const endpoint = this.props.vnc.targetId
      ? `preset:${this.props.vnc.targetId}`
      : `${this.props.vnc.host}:${this.props.vnc.port}`;
    ctx.fillText(endpoint, w - 18, 35);

    ctx.fillStyle = accentColor;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(statusTitle, w / 2, h / 2 - 8);

    if (detailText) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '16px monospace';
      ctx.fillText(detailText, w / 2, h / 2 + 34, w - 48);
    }

    this.screenTexture.needsUpdate = true;
  }

  /**
   * Copies the current frame from an active noVNC `<canvas>` onto the 3D screen texture.
   */
  blitExternalCanvas(srcCanvas) {
    if (!srcCanvas || srcCanvas.width === 0 || srcCanvas.height === 0) return;
    const ctx = this.screenCtx;
    const dstW = this.screenCanvas.width;
    const dstH = this.screenCanvas.height;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, dstW, dstH);

    const scale = Math.min(dstW / srcCanvas.width, dstH / srcCanvas.height);
    const drawW = srcCanvas.width * scale;
    const drawH = srcCanvas.height * scale;
    const dx = (dstW - drawW) / 2;
    const dy = (dstH - drawH) / 2;

    try {
      ctx.drawImage(srcCanvas, dx, dy, drawW, drawH);
      this.screenTexture.needsUpdate = true;
    } catch {
      // Ignore transient drawImage errors while remote framebuffer resizes
    }
  }

  setScramble(scrambleStr) {
    this.scrambleText = scrambleStr;
    this.timerState = 'READY';
    this.elapsedMs = 0;
    if (this.props.mode === 'cstimer') this._redrawScreen();
  }

  startTimer() {
    if (this.timerState === 'RUNNING') return;
    this.elapsedMs = 0;
    this.timerState = 'RUNNING';
    if (this.props.mode === 'cstimer') this._redrawScreen();
  }

  stopTimer(solved = true) {
    if (this.timerState !== 'RUNNING') return;
    this.timerState = solved ? 'SOLVED' : 'IDLE';
    if (solved && this.elapsedMs > 50) {
      this.history.unshift((this.elapsedMs / 1000).toFixed(2));
      if (this.history.length > 5) this.history.pop();
    }
    if (this.props.mode === 'cstimer') this._redrawScreen();
  }

  resetToIdle() {
    this.timerState = 'IDLE';
    this.elapsedMs = 0;
    if (this.props.mode === 'cstimer') this._redrawScreen();
  }

  update(dt) {
    if (this.props.mode === 'cstimer' && this.timerState === 'RUNNING') {
      this.elapsedMs += dt * 1000;
      const now = performance.now();
      if (now - this.lastRenderTime > 32) {
        this.lastRenderTime = now;
        this._redrawScreen();
      }
    }
  }

  _formatTime(ms) {
    const totalSec = ms / 1000;
    if (totalSec >= 60) {
      const mins = Math.floor(totalSec / 60);
      const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
      return `${mins}:${secs}`;
    }
    return totalSec.toFixed(3);
  }

  _redrawScreen() {
    const ctx = this.screenCtx;
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, 78);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`csTimer • ${this.props.label.toUpperCase()}`, 18, 24);

    ctx.fillStyle = '#64748b';
    ctx.font = '12px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(
      `VNC ${this.props.vnc.host}:${this.props.vnc.port}`,
      w - 18,
      24
    );

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.scrambleText, w / 2, 58, w - 32);

    let statusColor = '#94a3b8';
    let statusLabel = 'FREE PLAY';
    if (this.timerState === 'READY') {
      statusColor = '#facc15';
      statusLabel = 'READY (PUTAR RUBIK UNTUK MULAI)';
    } else if (this.timerState === 'RUNNING') {
      statusColor = '#4ade80';
      statusLabel = 'SOLVING...';
    } else if (this.timerState === 'SOLVED') {
      statusColor = '#38bdf8';
      statusLabel = 'SOLVED!';
    }

    ctx.fillStyle = statusColor;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(statusLabel, w / 2, 122);

    ctx.fillStyle =
      this.timerState === 'RUNNING'
        ? '#4ade80'
        : this.timerState === 'READY'
        ? '#fde047'
        : '#f8fafc';
    ctx.font = 'bold 94px monospace';
    ctx.fillText(this._formatTime(this.elapsedMs), w / 2, 232);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(20, 292, w - 40, 88);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('LAST SOLVES:', 34, 318);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '18px monospace';
    const histText =
      this.history.length > 0
        ? this.history.map((t, i) => `#${i + 1} ${t}s`).join('   ')
        : 'Tekan [E] / Klik untuk Fokus PC • [X] Scramble';
    ctx.fillText(histText, 34, 354, w - 68);

    this.screenTexture.needsUpdate = true;
  }

  getPrompt() {
    const modeTag = this.props.mode === 'vnc' ? 'VNC' : 'csTimer';
    return `[E] / Klik: Fokus ${this.props.label} (${modeTag}) • [F] Pindah • [Del] Hapus`;
  }

  dispose() {
    if (this.screenTexture) {
      this.screenTexture.dispose();
    }
    super.dispose();
  }
}
