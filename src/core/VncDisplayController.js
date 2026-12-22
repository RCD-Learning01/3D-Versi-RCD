import * as THREE from 'three';
import RFB from '@novnc/novnc';

const MAX_ACTIVE_SESSIONS = 3;
const CONNECT_DISTANCE = 12;
const DISCONNECT_DISTANCE = 15;
const PEEK_BLIT_INTERVAL_MS = 55; // ~18 FPS when peeking in 3D
const FOCUS_BLIT_INTERVAL_MS = 28; // ~35 FPS when actively focused

/**
 * Manages multi-workstation `@novnc/novnc` RFB connections, offscreen DOM mounting,
 * distance/frustum connection budgeting (max 3 simultaneous streams), throttled
 * 3D CanvasTexture blitting, and hybrid 2D interactive focus staging.
 */
export class VncDisplayController {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange || null;

    this.offscreenDock = document.getElementById('vnc-offscreen-dock');
    this.focusStage = document.getElementById('vnc-focus-stage');
    this.focusMount = document.getElementById('vnc-focus-mount');
    this.focusHintEl = document.getElementById('vnc-focus-hint');

    this.sessions = new Map(); // entityId -> { entity, rfb, container, status, endpoint, lastBlitAt, manuallyDisconnected }
    this.passwords = new Map(); // entityId -> session-only password (never saved to disk)
    this._failedUntil = new Map(); // entityId -> timestamp until auto-connect backoff expires
    this._lastStatus = new Map(); // entityId -> last known status (persists after dead session cleanup)
    this.focusedId = null;

    this._budgetTimer = 0;
    this._frustum = new THREE.Frustum();
    this._projScreenMatrix = new THREE.Matrix4();
    this._tmpPos = new THREE.Vector3();
  }

  setSessionPassword(entityId, password) {
    if (password) this.passwords.set(entityId, password);
    else this.passwords.delete(entityId);
  }

  getSessionPassword(entityId) {
    return this.passwords.get(entityId) || '';
  }

  getStatus(entityId) {
    return this.sessions.get(entityId)?.status || this._lastStatus.get(entityId) || 'disconnected';
  }

  _buildProxyWsUrl(vncConfig) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams();
    if (vncConfig.targetId) {
      params.set('targetId', vncConfig.targetId);
    } else {
      params.set('host', vncConfig.host || '127.0.0.1');
      params.set('port', String(vncConfig.port || 5900));
    }
    return `${protocol}//${window.location.host}/vnc?${params.toString()}`;
  }

  connect(entity, { password = null, interactive = false } = {}) {
    if (!entity || entity.props?.mode !== 'vnc') return;
    if (password !== null) {
      this.setSessionPassword(entity.id, password);
    }

    this._failedUntil.delete(entity.id);

    // Tear down any previous session for this entity first
    this.disconnect(entity.id, { manual: false, redraw: false });

    // Enforce global active session cap before opening a new one
    if (this.sessions.size >= MAX_ACTIVE_SESSIONS) {
      this._evictOneNonFocused();
    }

    const container = document.createElement('div');
    container.className = 'vnc-rfb-container';
    if (interactive && this.focusedId === entity.id && this.focusMount) {
      this.focusMount.innerHTML = '';
      this.focusMount.appendChild(container);
      this.focusStage?.classList.remove('hidden');
    } else if (this.offscreenDock) {
      this.offscreenDock.appendChild(container);
    }

    const wsUrl = this._buildProxyWsUrl(entity.props.vnc || {});
    // AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
    const storedPass = this.getSessionPassword(entity.id) || entity.props?.vnc?.password || '';

    const session = {
      entity,
      rfb: null,
      container,
      status: 'connecting',
      endpoint: wsUrl,
      lastBlitAt: 0,
      manuallyDisconnected: false,
    };
    this.sessions.set(entity.id, session);
    this._lastStatus.set(entity.id, 'connecting');

    entity.drawVncStatus('CONNECTING...', wsUrl.replace(/^wss?:\/\/[^/]+/, ''), '#facc15');
    this.onStatusChange?.(entity.id, 'connecting');

    try {
      const rfb = new RFB(container, wsUrl, {
        shared: entity.props.vnc?.shared !== false,
        credentials: storedPass ? { password: storedPass } : undefined,
      });

      rfb.scaleViewport = true;
      rfb.resizeSession = false;
      rfb.viewOnly = !(interactive && this.focusedId === entity.id);
      rfb.background = '#0b1120';

      rfb.addEventListener('connect', () => {
        if (this.sessions.get(entity.id) !== session) return;
        session.status = 'connected';
        this._lastStatus.set(entity.id, 'connected');
        this._failedUntil.delete(entity.id);
        if (this.focusedId === entity.id && !rfb.viewOnly) {
          rfb.focus();
        }
        this.onStatusChange?.(entity.id, 'connected');
      });

      rfb.addEventListener('disconnect', (e) => {
        if (this.sessions.get(entity.id) !== session) return;
        const clean = Boolean(e?.detail?.clean);
        const finalStatus = clean ? 'disconnected' : 'error';
        session.status = finalStatus;
        this._lastStatus.set(entity.id, finalStatus);

        if (session.container?.parentNode) {
          session.container.parentNode.removeChild(session.container);
        }
        this.sessions.delete(entity.id);

        if (this.focusedId === entity.id) {
          this.focusStage?.classList.add('hidden');
        }
        if (!clean) {
          // AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
          this._failedUntil.set(entity.id, performance.now() + 60000);
        }

        if (entity.props?.mode === 'vnc') {
          entity.drawVncStatus(
            clean ? 'DISCONNECTED' : 'CONNECTION FAILED',
            clean ? 'Sesi VNC ditutup' : 'Pastikan server VNC & proxy aktif',
            clean ? '#94a3b8' : '#f87171'
          );
        }
        this.onStatusChange?.(entity.id, finalStatus);
      });

      rfb.addEventListener('credentialsrequired', () => {
        if (this.sessions.get(entity.id) !== session) return;
        // AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
        const pass = this.getSessionPassword(entity.id) || entity.props?.vnc?.password || '';
        if (pass) {
          rfb.sendCredentials({ password: pass });
        } else {
          session.status = 'auth_required';
          this._lastStatus.set(entity.id, 'auth_required');
          this._failedUntil.set(entity.id, Infinity);
          entity.drawVncStatus(
            'PASSWORD REQUIRED',
            'Masukkan password VNC di VncConfigBar',
            '#facc15'
          );
          this.onStatusChange?.(entity.id, 'auth_required');
        }
      });

      rfb.addEventListener('securityfailure', (e) => {
        if (this.sessions.get(entity.id) !== session) return;
        session.status = 'auth_failed';
        this._lastStatus.set(entity.id, 'auth_failed');
        this._failedUntil.set(entity.id, Infinity);
        entity.drawVncStatus(
          'AUTH FAILED',
          e?.detail?.reason || 'Password VNC salah',
          '#f87171'
        );
        this.onStatusChange?.(entity.id, 'auth_failed');
      });

      session.rfb = rfb;
    } catch (err) {
      if (session.container?.parentNode) {
        session.container.parentNode.removeChild(session.container);
      }
      this.sessions.delete(entity.id);
      this._lastStatus.set(entity.id, 'error');
      this._failedUntil.set(entity.id, performance.now() + 8000);
      if (this.focusedId === entity.id) {
        this.focusStage?.classList.add('hidden');
      }
      entity.drawVncStatus('VNC ERROR', err.message || 'Gagal membuka RFB', '#f87171');
      this.onStatusChange?.(entity.id, 'error');
    }
  }

  disconnect(entityId, { manual = true, redraw = true } = {}) {
    const session = this.sessions.get(entityId);
    if (!session) return;

    try {
      session.rfb?.disconnect();
    } catch {
      // Ignore disconnect errors on already-closed RFB
    }

    if (session.container?.parentNode) {
      session.container.parentNode.removeChild(session.container);
    }

    this.sessions.delete(entityId);
    this._lastStatus.set(entityId, 'disconnected');

    if (this.focusedId === entityId) {
      this.focusStage?.classList.add('hidden');
    }

    if (redraw && session.entity?.props?.mode === 'vnc') {
      session.entity.drawVncStatus(
        'VNC DISCONNECTED',
        manual ? 'Klik Connect untuk menyambung ulang' : 'Auto-disconnected (jarak jauh)',
        '#94a3b8'
      );
    }

    if (manual) {
      this._manualBlocks = this._manualBlocks || new Set();
      this._manualBlocks.add(entityId);
    }

    this.onStatusChange?.(entityId, 'disconnected');
  }

  clearManualDisconnect(entityId) {
    this._manualBlocks?.delete(entityId);
  }

  /**
   * Enters or exits hybrid `PC_FOCUS` for a workstation.
   * When focused in VNC mode, mounts the RFB container into the crisp 2D interactive stage
   * while continuing to mirror frames to the 3D CanvasTexture.
   */
  setFocusedWorkstation(entity, { readOnly = false } = {}) {
    // Move previously focused session back to offscreen dock in viewOnly mode
    if (this.focusedId && this.focusedId !== entity?.id) {
      const prev = this.sessions.get(this.focusedId);
      if (prev) {
        if (prev.rfb) prev.rfb.viewOnly = true;
        if (this.offscreenDock && prev.container) {
          this.offscreenDock.appendChild(prev.container);
        }
      }
    }

    this.focusedId = entity ? entity.id : null;

    if (!entity || entity.props?.mode !== 'vnc') {
      this.focusStage?.classList.add('hidden');
      return;
    }

    const existing = this.sessions.get(entity.id);
    if (existing && (existing.status === 'connected' || existing.status === 'connecting')) {
      if (this.focusMount && existing.container) {
        this.focusMount.innerHTML = '';
        this.focusMount.appendChild(existing.container);
      }
      if (existing.rfb) {
        existing.rfb.viewOnly = Boolean(readOnly);
        if (!readOnly) existing.rfb.focus();
      }
      this.focusStage?.classList.remove('hidden');
      if (this.focusHintEl) {
        this.focusHintEl.textContent = readOnly
          ? `${entity.props.label} • View-Only • [Esc] Keluar`
          : `${entity.props.label} • Interaktif • [Esc] Keluar`;
      }
    } else {
      this.focusStage?.classList.add('hidden');
    }
  }

  onEntityRemoved(entityId) {
    this.disconnect(entityId, { manual: false, redraw: false });
    this.passwords.delete(entityId);
    this._manualBlocks?.delete(entityId);
    this._failedUntil.delete(entityId);
    this._lastStatus.delete(entityId);
    if (this.focusedId === entityId) {
      this.focusedId = null;
      this.focusStage?.classList.add('hidden');
    }
  }

  onWorkstationConfigChanged(entity) {
    if (!entity) return;
    const session = this.sessions.get(entity.id);
    if (entity.props?.mode !== 'vnc') {
      if (session) this.disconnect(entity.id, { manual: false, redraw: false });
      return;
    }
    const nextEndpoint = this._buildProxyWsUrl(entity.props.vnc || {});
    // AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
    if (typeof entity.props?.vnc?.password === 'string' && entity.props.vnc.password) {
      this.setSessionPassword(entity.id, entity.props.vnc.password);
    }
    if (session && session.endpoint !== nextEndpoint) {
      const wasFocused = this.focusedId === entity.id;
      const wasInteractive = Boolean(session.rfb && !session.rfb.viewOnly);
      this.disconnect(entity.id, { manual: false, redraw: false });
      this.connect(entity, { interactive: wasFocused && wasInteractive });
    } else {
      this._failedUntil.delete(entity.id);
    }
  }

  _evictOneNonFocused() {
    for (const [id] of this.sessions.entries()) {
      if (id !== this.focusedId) {
        this.disconnect(id, { manual: false, redraw: true });
        return;
      }
    }
  }

  update(dt, camera, workstations) {
    const now = performance.now();

    // 1. Throttled blitting of active RFB canvases onto 3D Workstation CanvasTextures
    for (const [id, session] of this.sessions.entries()) {
      if (session.status !== 'connected') continue;
      const interval = id === this.focusedId ? FOCUS_BLIT_INTERVAL_MS : PEEK_BLIT_INTERVAL_MS;
      if (now - session.lastBlitAt < interval) continue;

      const rfbCanvas = session.container?.querySelector('canvas');
      if (rfbCanvas && rfbCanvas.width > 0 && rfbCanvas.height > 0) {
        session.entity.blitExternalCanvas(rfbCanvas);
        session.lastBlitAt = now;
      }
    }

    // 2. Distance & Frustum connection budgeting (~2 Hz)
    this._budgetTimer += dt;
    if (this._budgetTimer < 0.5) return;
    this._budgetTimer = 0;

    camera.updateMatrixWorld();
    this._projScreenMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix);

    const vncWorkstations = [];
    for (const ws of workstations) {
      if (ws.props?.mode !== 'vnc') {
        if (this.sessions.has(ws.id)) {
          this.disconnect(ws.id, { manual: false, redraw: false });
        }
        continue;
      }

      ws.group.getWorldPosition(this._tmpPos);
      const dist = camera.position.distanceTo(this._tmpPos);
      const inFrustum = this._frustum.containsPoint(this._tmpPos);
      vncWorkstations.push({ ws, dist, inFrustum });
    }

    // Disconnect sessions that moved beyond DISCONNECT_DISTANCE (unless focused)
    for (const { ws, dist } of vncWorkstations) {
      if (ws.id === this.focusedId) continue;
      if (dist > DISCONNECT_DISTANCE && this.sessions.has(ws.id)) {
        this.disconnect(ws.id, { manual: false, redraw: true });
      }
    }

    // Auto-connect closest frustum-visible VNC screens within CONNECT_DISTANCE (read-only peek)
    const candidates = vncWorkstations
      .filter(
        ({ ws, dist, inFrustum }) =>
          ws.id !== this.focusedId &&
          dist <= CONNECT_DISTANCE &&
          inFrustum &&
          !this.sessions.has(ws.id) &&
          !this._manualBlocks?.has(ws.id) &&
          (this._failedUntil.get(ws.id) || 0) <= now
      )
      .sort((a, b) => a.dist - b.dist);

    for (const { ws } of candidates) {
      if (this.sessions.size >= MAX_ACTIVE_SESSIONS) break;
      this.connect(ws, { interactive: false });
    }
  }
}
