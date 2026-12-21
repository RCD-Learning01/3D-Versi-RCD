import net from 'node:net';

export const SERVER_PORT = Number(process.env.PORT || 3001);
export const VNC_MAX_PER_CLIENT = Number(process.env.VNC_MAX_PER_CLIENT || 4);
export const VNC_IDLE_TIMEOUT_MS = Number(process.env.VNC_IDLE_TIMEOUT_MS || 5 * 60 * 1000);

const RAW_ALLOWED_HOSTS =
  process.env.VNC_ALLOWED_HOSTS || '127.0.0.1,localhost,192.168.0.0/16,10.0.0.0/8';
const RAW_ALLOWED_PORTS = process.env.VNC_ALLOWED_PORTS || '5900-5920';

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

/**
 * Normalizes IPv4-mapped IPv6 addresses (e.g. `::ffff:127.0.0.1` -> `127.0.0.1`)
 * and IPv6 loopback (`::1` -> `127.0.0.1`).
 */
export function normalizeIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return '';
  const trimmed = rawIp.trim().toLowerCase();
  if (trimmed === '::1') return '127.0.0.1';
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function parseHostRules(raw) {
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => {
      if (entry === 'localhost') {
        return { kind: 'exact', ip: '127.0.0.1' };
      }
      if (entry.includes('/')) {
        const [baseIp, prefixStr] = entry.split('/');
        const prefix = Number(prefixStr);
        const baseInt = ipv4ToInt(baseIp);
        if (baseInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
          const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
          return { kind: 'cidr', network: (baseInt & mask) >>> 0, mask };
        }
        return null;
      }
      const norm = normalizeIp(entry);
      if (net.isIP(norm)) {
        return { kind: 'exact', ip: norm };
      }
      return null;
    })
    .filter(Boolean);
}

function parsePortRules(raw) {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      if (entry.includes('-')) {
        const [minS, maxS] = entry.split('-');
        const min = Number(minS);
        const max = Number(maxS);
        if (Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= 65535 && min <= max) {
          return { min, max };
        }
        return null;
      }
      const port = Number(entry);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        return { min: port, max: port };
      }
      return null;
    })
    .filter(Boolean);
}

const HOST_RULES = parseHostRules(RAW_ALLOWED_HOSTS);
const PORT_RULES = parsePortRules(RAW_ALLOWED_PORTS);

export function isIpAllowed(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;

  const ipInt = ipv4ToInt(ip);
  for (const rule of HOST_RULES) {
    if (rule.kind === 'exact' && rule.ip === ip) {
      return true;
    }
    if (rule.kind === 'cidr' && ipInt !== null) {
      if (((ipInt & rule.mask) >>> 0) === rule.network) {
        return true;
      }
    }
  }
  return false;
}

export function isPortAllowed(port) {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return false;
  return PORT_RULES.some((r) => num >= r.min && num <= r.max);
}

export const VNC_POLICY_SUMMARY = {
  allowedHosts: RAW_ALLOWED_HOSTS,
  allowedPorts: RAW_ALLOWED_PORTS,
  maxPerClient: VNC_MAX_PER_CLIENT,
  idleTimeoutMs: VNC_IDLE_TIMEOUT_MS,
};
