import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';

/**
 * Shared base class for interactive computer workstations (`laptop_victus`, `desktop_pc`).
 * Provides a live offscreen 2D CanvasTexture rendering the csTimer UI.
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

    this._redrawScreen();
  }

  setScramble(scrambleStr) {
    this.scrambleText = scrambleStr;
    this.timerState = 'READY';
    this.elapsedMs = 0;
    this._redrawScreen();
  }

  startTimer() {
    if (this.timerState === 'RUNNING') return;
    this.elapsedMs = 0;
    this.timerState = 'RUNNING';
    this._redrawScreen();
  }

  stopTimer(solved = true) {
    if (this.timerState !== 'RUNNING') return;
    this.timerState = solved ? 'SOLVED' : 'IDLE';
    if (solved && this.elapsedMs > 50) {
      this.history.unshift((this.elapsedMs / 1000).toFixed(2));
      if (this.history.length > 5) this.history.pop();
    }
    this._redrawScreen();
  }

  resetToIdle() {
    this.timerState = 'IDLE';
    this.elapsedMs = 0;
    this._redrawScreen();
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
        : 'Tekan [E] / Klik untuk Scramble baru';
    ctx.fillText(histText, 34, 354, w - 68);

    this.screenTexture.needsUpdate = true;
  }

  getPrompt() {
    return `[E] / Klik: Scramble (${this.props.label}) • [F] Pindah • [Del] Hapus`;
  }

  dispose() {
    if (this.screenTexture) {
      this.screenTexture.dispose();
    }
    super.dispose();
  }
}
