import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  VNC_IDLE_TIMEOUT_MS,
  VNC_MAX_PER_CLIENT,
  isIpAllowed,
  isPortAllowed,
  normalizeIp,
} from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGETS_PATH = path.join(__dirname, 'vncTargets.json');

export function loadVncTargets() {
  try {
    const raw = fs.readFileSync(TARGETS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.targets) ? parsed.targets : [];
  } catch {
    return [];
  }
}

export function getPublicVncTargets() {
  return loadVncTargets().map((t) => ({
    id: t.id,
    label: t.label,
    port: t.port,
  }));
}

/**
 * Resolves a requested target (preset `targetId` or explicit `host` + `port`),
 * performs DNS resolution, verifies EVERY resolved IP against the CIDR allowlist
 * and port range, and returns the exact validated IP to dial directly.
 */
export async function resolveAndValidateVncTarget({ targetId, host, port }) {
  let targetHost = host;
  let targetPort = Number(port);

  if (targetId) {
    const preset = loadVncTargets().find((t) => t.id === targetId);
    if (!preset) {
      throw new Error(`Preset VNC target "${targetId}" tidak ditemukan`);
    }
    targetHost = preset.host;
    targetPort = Number(preset.port);
  }

  if (!targetHost || typeof targetHost !== 'string') {
    throw new Error('Host VNC wajib diisi');
  }

  const trimmedHost = targetHost.trim();
  if (!trimmedHost || trimmedHost.length > 253) {
    throw new Error('Host VNC tidak valid');
  }

  if (!isPortAllowed(targetPort)) {
    throw new Error(`Port ${targetPort} tidak diizinkan oleh allowlist proxy`);
  }

  // If already a literal IP, validate directly without DNS lookup
  if (net.isIP(trimmedHost)) {
    const norm = normalizeIp(trimmedHost);
    if (!isIpAllowed(norm)) {
      throw new Error(`IP ${norm} ditolak oleh allowlist proxy`);
    }
    return { ip: norm, port: targetPort, displayHost: trimmedHost };
  }

  // Resolve hostname via DNS and validate EVERY returned IP (anti-DNS-rebinding)
  let records;
  try {
    records = await dns.lookup(trimmedHost, { all: true });
  } catch {
    throw new Error(`Gagal resolve hostname "${trimmedHost}"`);
  }

  if (!records || records.length === 0) {
    throw new Error(`Hostname "${trimmedHost}" tidak memiliki record IP`);
  }

  const normalizedIps = records.map((r) => normalizeIp(r.address));
  for (const ip of normalizedIps) {
    if (!isIpAllowed(ip)) {
      throw new Error(`IP hasil resolve (${ip}) ditolak oleh allowlist proxy`);
    }
  }

  return { ip: normalizedIps[0], port: targetPort, displayHost: trimmedHost };
}

/**
 * Attaches the `/vnc` WebSocket-to-TCP RFB proxy to an existing Node HTTP server.
 */
export function attachVncProxy(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const activeCountByClient = new Map();

  function getClientKey(req) {
    const directIp = normalizeIp(req.socket?.remoteAddress || 'unknown');
    if (directIp === '127.0.0.1') {
      const xff = req.headers?.['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim()) {
        return normalizeIp(xff.split(',')[0]);
      }
    }
    return directIp;
  }

  function rejectUpgrade(socket, statusCode, message) {
    socket.write(
      `HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${message}`
    );
    socket.destroy();
  }

  httpServer.on('upgrade', async (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return;
    }

    if (url.pathname !== '/vnc') return;

    const clientKey = getClientKey(req);
    const currentCount = activeCountByClient.get(clientKey) || 0;
    if (currentCount >= VNC_MAX_PER_CLIENT) {
      rejectUpgrade(socket, 429, 'Too Many Active VNC Connections');
      return;
    }

    const targetId = url.searchParams.get('targetId') || '';
    const host = url.searchParams.get('host') || '';
    const port = url.searchParams.get('port') || '';

    let validated;
    try {
      validated = await resolveAndValidateVncTarget({ targetId, host, port });
    } catch (err) {
      rejectUpgrade(socket, 403, err.message);
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      activeCountByClient.set(clientKey, (activeCountByClient.get(clientKey) || 0) + 1);

      const tcp = net.createConnection({
        host: validated.ip,
        port: validated.port,
      });

      let cleanedUp = false;
      let idleTimer = null;

      const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          cleanup('Idle timeout');
        }, VNC_IDLE_TIMEOUT_MS);
      };

      const cleanup = (reason = '') => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (idleTimer) clearTimeout(idleTimer);

        const count = (activeCountByClient.get(clientKey) || 1) - 1;
        if (count <= 0) activeCountByClient.delete(clientKey);
        else activeCountByClient.set(clientKey, count);

        if (!tcp.destroyed) tcp.destroy();
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
          ws.close(1000, reason || 'Closed');
        }
      };

      resetIdleTimer();

      tcp.on('connect', () => {
        resetIdleTimer();
      });

      tcp.on('data', (chunk) => {
        resetIdleTimer();
        if (ws.readyState === ws.OPEN) {
          ws.send(chunk, { binary: true });
        }
      });

      tcp.on('error', (err) => {
        cleanup(`VNC TCP error: ${err.code || err.message}`);
      });

      tcp.on('close', () => {
        cleanup('VNC server closed');
      });

      ws.on('message', (data) => {
        resetIdleTimer();
        if (!tcp.destroyed) {
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
          tcp.write(buf);
        }
      });

      ws.on('close', () => cleanup('Client closed'));
      ws.on('error', () => cleanup('Client WS error'));
    });
  });

  return wss;
}
