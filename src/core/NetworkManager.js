/**
 * WebSocket multiplayer client connecting to `/ws` on the same origin (via Vite proxy in dev).
 * Falls back gracefully to offline localStorage mode when the backend server is not running,
 * and reconnects automatically with bounded exponential backoff.
 */
export class NetworkManager {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.playerName = 'Player';
    this.playerColor = '#38bdf8';

    this._reconnectDelayMs = 1500;
    this._reconnectTimer = null;
    this._lastPoseSentAt = 0;
    this._lastRubikPoseSentAt = 0;
    this._destroyed = false;
  }

  _buildWsUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  connect() {
    if (this._destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let ws;
    try {
      ws = new WebSocket(this._buildWsUrl());
    } catch {
      this._scheduleReconnect();
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this._reconnectDelayMs = 1500;
      this.handlers.onConnectionChange?.(true);
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
        this.playerName = msg.player?.name || 'Player';
        this.playerColor = msg.player?.color || '#38bdf8';
      }

      this.handlers.onMessage?.(msg);
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      const wasConnected = this.connected;
      this.connected = false;
      this.ws = null;
      if (wasConnected) {
        this.handlers.onConnectionChange?.(false);
      }
      this._scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect cleanly
    });
  }

  _scheduleReconnect() {
    if (this._destroyed || this._reconnectTimer) return;
    const delay = this._reconnectDelayMs;
    this._reconnectDelayMs = Math.min(12000, Math.round(this._reconnectDelayMs * 1.6));
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect();
    }, delay);
  }

  send(payload) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  sendPlayerPose(pos, yaw, pitch, sittingEntityId = null) {
    const now = performance.now();
    if (now - this._lastPoseSentAt < 50) return; // 20 Hz
    this._lastPoseSentAt = now;
    this.send({
      type: 'player:move',
      position: [
        Number(pos.x.toFixed(3)),
        Number(pos.y.toFixed(3)),
        Number(pos.z.toFixed(3)),
      ],
      yaw: Number(yaw.toFixed(4)),
      pitch: Number(pitch.toFixed(4)),
      sittingEntityId: sittingEntityId || null,
    });
  }

  sendRename(name) {
    const clean = String(name || '').trim().slice(0, 24);
    if (!clean) return;
    this.playerName = clean;
    this.send({ type: 'player:rename', name: clean });
  }

  sendEntityAdd(serializedEntity) {
    return this.send({ type: 'entity:add', entity: serializedEntity });
  }

  sendEntityUpdate(serializedEntity) {
    return this.send({
      type: 'entity:update',
      id: serializedEntity.id,
      parentId: serializedEntity.parentId,
      position: serializedEntity.position,
      rotationY: serializedEntity.rotationY,
      props: serializedEntity.props,
    });
  }

  sendEntityProps(id, props) {
    return this.send({ type: 'entity:props', id, props });
  }

  sendEntityRemove(id) {
    return this.send({ type: 'entity:remove', id });
  }

  sendWorldImport(worldState) {
    return this.send({ type: 'world:import', worldState });
  }

  sendWorldReset() {
    return this.send({ type: 'world:reset' });
  }

  sendWorldSave() {
    return this.send({ type: 'world:save' });
  }

  requestPcLock(entityId) {
    return this.send({ type: 'pc:lock', entityId });
  }

  releasePcLock(entityId) {
    return this.send({ type: 'pc:unlock', entityId });
  }

  /* AI MOD - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  claimRubik(holdState = 'HELD', claimSeq = null) {
    return this.send({ type: 'rubik:claim', holdState, claimSeq });
  }

  sendRubikPose(pos, quat, holdState = 'WORLD', force = false, epoch = null) {
    const now = performance.now();
    if (!force && now - this._lastRubikPoseSentAt < 50) return; // 20 Hz
    this._lastRubikPoseSentAt = now;
    this.send({
      type: 'rubik:pose',
      position: [
        Number(pos.x.toFixed(3)),
        Number(pos.y.toFixed(3)),
        Number(pos.z.toFixed(3)),
      ],
      quaternion: [
        Number(quat.x.toFixed(4)),
        Number(quat.y.toFixed(4)),
        Number(quat.z.toFixed(4)),
        Number(quat.w.toFixed(4)),
      ],
      holdState,
      epoch,
    });
  }

  sendRubikAction(action, extra = {}) {
    return this.send({ type: 'rubik:action', action, ...extra });
  }

  sendChat(text) {
    return this.send({ type: 'chat:send', text });
  }

  sendRtcSignal(to, signal) {
    return this.send({ type: 'rtc:signal', to, signal });
  }

  destroy() {
    this._destroyed = true;
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    if (this.ws) this.ws.close();
  }
}
