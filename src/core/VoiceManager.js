import * as THREE from 'three';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
];

const SPEAK_THRESHOLD = 0.025;

/**
 * Native WebRTC 3D Proximity Voice Chat manager using `THREE.AudioListener`
 * and `THREE.PositionalAudio` attached to each `RemotePlayer.audioAnchor`.
 *
 * Includes:
 * - Lazy mic acquisition (default muted, toggle with `M`)
 * - Secure-context check with graceful LAN HTTP fallback notice
 * - Deterministic initiator + polite-peer negotiation (recvonly listeners hear speakers immediately)
 * - Chromium muted `<audio autoplay>` sink workaround so WebRTC MediaStreams decode into WebAudio
 * - Lightweight AnalyserNode speaking detection driving avatar speaking rings & HUD badge
 */
export class VoiceManager {
  constructor({ camera, network, getRemotePlayer, onStateChange }) {
    this.camera = camera;
    this.network = network;
    this.getRemotePlayer = getRemotePlayer;
    this.onStateChange = onStateChange || null;

    this.listener = new THREE.AudioListener();
    this.camera.add(this.listener);

    this.supported = Boolean(
      window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    );

    this.muted = true;
    this.localStream = null;
    this.localSpeaking = false;
    this._localAnalyser = null;
    this._localData = null;

    // peerId -> { pc, polite, makingOffer, ignoreOffer, remoteStream, positionalAudio, sinkAudioEl, analyser, data }
    this.peers = new Map();
    this._vadTimer = 0;

    this._sinkContainer = document.createElement('div');
    this._sinkContainer.style.display = 'none';
    document.body.appendChild(this._sinkContainer);

    this._bindAudioUnlock();
    this._emitState();
  }

  _bindAudioUnlock() {
    const unlock = () => {
      if (this.listener.context && this.listener.context.state === 'suspended') {
        this.listener.context.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  _emitState(customError = null) {
    if (!this.onStateChange) return;
    let status = 'muted';
    if (!this.supported) {
      status = 'insecure';
    } else if (customError) {
      status = 'error';
    } else if (!this.network.connected) {
      status = 'offline';
    } else if (!this.muted) {
      status = this.localSpeaking ? 'speaking' : 'live';
    }

    this.onStateChange({
      status,
      muted: this.muted,
      supported: this.supported,
      speaking: this.localSpeaking,
      peerCount: this.peers.size,
      error: customError,
    });
  }

  async toggleMute() {
    if (this.listener.context?.state === 'suspended') {
      await this.listener.context.resume().catch(() => {});
    }

    if (!this.supported) {
      this._emitState('Voice butuh HTTPS / localhost');
      return { ok: false, reason: 'Voice chat membutuhkan HTTPS atau localhost' };
    }

    if (this.muted) {
      if (!this.localStream) {
        try {
          this.localStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          this._setupLocalAnalyser(this.localStream);
          await this._attachLocalTrackToAllPeers();
        } catch (err) {
          this._emitState(err?.message || 'Izin mikrofon ditolak');
          return { ok: false, reason: 'Izin mikrofon ditolak atau tidak tersedia' };
        }
      }
      this.muted = false;
      this._setLocalTrackEnabled(true);
    } else {
      this.muted = true;
      this.localSpeaking = false;
      this._setLocalTrackEnabled(false);
    }

    this._emitState();
    return { ok: true, muted: this.muted };
  }

  _setLocalTrackEnabled(enabled) {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = enabled;
    }
  }

  _setupLocalAnalyser(stream) {
    try {
      const ctx = this.listener.context;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this._localAnalyser = analyser;
      this._localData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      this._localAnalyser = null;
    }
  }

  async _attachLocalTrackToAllPeers() {
    if (!this.localStream) return;
    const audioTrack = this.localStream.getAudioTracks()[0];
    if (!audioTrack) return;

    for (const [peerId, entry] of this.peers.entries()) {
      const sender = entry.pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
      if (sender) {
        await sender.replaceTrack(audioTrack).catch(() => {});
        const trans = entry.pc.getTransceivers().find((t) => t.sender === sender);
        if (trans && trans.direction === 'recvonly') {
          trans.direction = 'sendrecv';
        }
      } else {
        entry.pc.addTrack(audioTrack, this.localStream);
      }
      await this._negotiate(peerId, entry);
    }
  }

  onPeerJoin(peerId) {
    if (!peerId || peerId === this.network.playerId || this.peers.has(peerId)) return;
    const entry = this._createPeerEntry(peerId);
    // Deterministic initiator avoids offer glare when both players connect
    const shouldInitiate = String(this.network.playerId) < String(peerId);
    if (shouldInitiate) {
      this._negotiate(peerId, entry);
    }
    this._emitState();
  }

  onPeerLeave(peerId) {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this._cleanupPeerEntry(peerId, entry);
    this.peers.delete(peerId);
    this._emitState();
  }

  onConnect() {
    this._emitState();
  }

  onDisconnect() {
    for (const [peerId, entry] of this.peers.entries()) {
      this._cleanupPeerEntry(peerId, entry);
    }
    this.peers.clear();
    this._emitState();
  }

  _createPeerEntry(peerId) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const polite = String(this.network.playerId) > String(peerId);

    const entry = {
      pc,
      polite,
      makingOffer: false,
      ignoreOffer: false,
      remoteStream: null,
      positionalAudio: null,
      sinkAudioEl: null,
      analyser: null,
      data: null,
    };
    this.peers.set(peerId, entry);

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      // Allow receiving spatial audio even while local player has not unmuted yet
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.network.sendRtcSignal(peerId, { candidate: event.candidate });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      this._attachRemoteStream(peerId, entry, stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        const rp = this.getRemotePlayer?.(peerId);
        rp?.setSpeaking(false);
      }
    };

    return entry;
  }

  async _negotiate(peerId, entry) {
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer();
      if (entry.pc.signalingState !== 'stable') return;
      await entry.pc.setLocalDescription(offer);
      this.network.sendRtcSignal(peerId, { description: entry.pc.localDescription });
    } catch {
      // Ignore transient renegotiation errors
    } finally {
      entry.makingOffer = false;
    }
  }

  async handleSignal(fromPeerId, signal) {
    if (!fromPeerId || !signal) return;
    let entry = this.peers.get(fromPeerId);
    if (!entry) {
      entry = this._createPeerEntry(fromPeerId);
    }

    const { pc } = entry;
    try {
      if (signal.description) {
        const desc = new RTCSessionDescription(signal.description);
        const offerCollision =
          desc.type === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable');

        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;

        if (offerCollision) {
          await Promise.all([
            pc.setLocalDescription({ type: 'rollback' }),
            pc.setRemoteDescription(desc),
          ]);
        } else {
          await pc.setRemoteDescription(desc);
        }

        if (desc.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.network.sendRtcSignal(fromPeerId, { description: pc.localDescription });
        }
      } else if (signal.candidate) {
        if (!entry.ignoreOffer) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      }
    } catch {
      // Ignore out-of-order ICE/SDP messages
    }
  }

  _attachRemoteStream(peerId, entry, stream) {
    if (entry.remoteStream === stream && entry.positionalAudio) return;
    const isNewStream = entry.remoteStream !== stream;
    entry.remoteStream = stream;

    if (isNewStream) {
      // Chromium workaround: attach WebRTC MediaStream to a hidden muted <audio autoplay>
      // element so the browser actively decodes audio frames into WebAudio PositionalAudio.
      if (entry.sinkAudioEl?.parentNode) {
        entry.sinkAudioEl.parentNode.removeChild(entry.sinkAudioEl);
      }
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.muted = true;
      audioEl.playsInline = true;
      audioEl.srcObject = stream;
      audioEl.play?.().catch(() => {});
      this._sinkContainer.appendChild(audioEl);
      entry.sinkAudioEl = audioEl;

      try {
        const ctx = this.listener.context;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        entry.analyser = analyser;
        entry.data = new Uint8Array(analyser.frequencyBinCount);
      } catch {
        entry.analyser = null;
      }
    }

    const remotePlayer = this.getRemotePlayer?.(peerId);
    if (remotePlayer?.audioAnchor && (!entry.positionalAudio || isNewStream)) {
      if (entry.positionalAudio) {
        entry.positionalAudio.disconnect();
        entry.positionalAudio.parent?.remove(entry.positionalAudio);
      }

      const posAudio = new THREE.PositionalAudio(this.listener);
      posAudio.setMediaStreamSource(stream);
      posAudio.setRefDistance(2.0);
      posAudio.setMaxDistance(22.0);
      posAudio.setRolloffFactor(1.5);
      posAudio.setDistanceModel('inverse');
      posAudio.setVolume(1.0);
      remotePlayer.audioAnchor.add(posAudio);
      entry.positionalAudio = posAudio;
    }
  }

  _cleanupPeerEntry(peerId, entry) {
    try {
      entry.pc.close();
    } catch {
      // Ignore close error
    }
    if (entry.positionalAudio) {
      try {
        entry.positionalAudio.disconnect();
      } catch {
        // Ignore disconnect error
      }
      entry.positionalAudio.parent?.remove(entry.positionalAudio);
    }
    if (entry.sinkAudioEl) {
      entry.sinkAudioEl.srcObject = null;
      entry.sinkAudioEl.parentNode?.removeChild(entry.sinkAudioEl);
    }
    const rp = this.getRemotePlayer?.(peerId);
    rp?.setSpeaking(false);
  }

  _computeRms(analyser, buf) {
    if (!analyser || !buf) return 0;
    analyser.getByteTimeDomainData(buf);
    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sumSq += v * v;
    }
    return Math.sqrt(sumSq / buf.length);
  }

  update(dt) {
    this._vadTimer += dt;
    if (this._vadTimer < 0.1) return; // 10 Hz speaking detection
    this._vadTimer = 0;

    if (!this.muted && this._localAnalyser && this._localData) {
      const rms = this._computeRms(this._localAnalyser, this._localData);
      const speakingNow = rms > SPEAK_THRESHOLD;
      if (speakingNow !== this.localSpeaking) {
        this.localSpeaking = speakingNow;
        this._emitState();
      }
    }

    for (const [peerId, entry] of this.peers.entries()) {
      const rp = this.getRemotePlayer?.(peerId);
      if (!rp) continue;

      // Re-attach PositionalAudio if remote player was spawned after ontrack fired
      if (entry.remoteStream && !entry.positionalAudio && rp.audioAnchor) {
        this._attachRemoteStream(peerId, entry, entry.remoteStream);
      }

      if (entry.analyser && entry.data) {
        const rms = this._computeRms(entry.analyser, entry.data);
        rp.setSpeaking(rms > SPEAK_THRESHOLD);
      }
    }
  }
}
