import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { SERVER_PORT, VNC_POLICY_SUMMARY } from './config.js';
import { attachVncProxy, getPublicVncTargets } from './vncProxy.js';
import { WorldStore, sanitizeWorldState } from './storage/WorldStore.js';

const PLAYER_COLORS = [
  '#38bdf8',
  '#4ade80',
  '#f472b6',
  '#fb923c',
  '#a78bfa',
  '#facc15',
  '#2dd4bf',
  '#f87171',
];

const MAX_CHAT_HISTORY = 50;

const ALLOWED_ENTITY_TYPES = new Set([
  'house_modern',
  'patio_pool',
  'desk_modern',
  'chair_office',
  'sofa_modern',
  'laptop_victus',
  'desktop_pc',
  'car_honda_civic',
]);

// AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
function sanitizeEntityProps(props = {}) {
  return JSON.parse(JSON.stringify(props || {}));
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export async function createAppServer({ port = SERVER_PORT, storeOptions = {} } = {}) {
  const worldStore = new WorldStore(storeOptions);
  let worldState = await worldStore.load();
  worldStore.startPeriodicBackup(() => worldState);

  const clients = new Map(); // playerId -> { ws, player }
  const pcLocks = new Map(); // entityId -> playerId
  const chatHistory = [];
  let rubikOwnerId = null;
  /* AI GEN - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  let rubikHoldState = 'WORLD';
  let rubikEpoch = 0;
  let playerSeq = 1;

  function broadcast(payload, excludeId = null) {
    const raw = JSON.stringify(payload);
    for (const [id, entry] of clients.entries()) {
      if (id === excludeId) continue;
      if (entry.ws.readyState === entry.ws.OPEN) {
        entry.ws.send(raw);
      }
    }
  }

  function serializePlayers() {
    return Array.from(clients.values()).map((c) => ({ ...c.player }));
  }

  function serializeLocks() {
    const obj = {};
    for (const [entityId, ownerId] of pcLocks.entries()) {
      const owner = clients.get(ownerId)?.player;
      obj[entityId] = {
        playerId: ownerId,
        playerName: owner?.name || ownerId,
      };
    }
    return obj;
  }

  function findDescendants(rootId) {
    const result = [];
    const stack = worldState.entities.filter((e) => e.parentId === rootId);
    const seen = new Set([rootId]);
    while (stack.length > 0) {
      const curr = stack.pop();
      if (seen.has(curr.id)) continue;
      seen.add(curr.id);
      result.push(curr);
      for (const child of worldState.entities) {
        if (child.parentId === curr.id) stack.push(child);
      }
    }
    return result;
  }

  function releaseLocksForEntities(entityIds, reason = 'modified') {
    const idSet = new Set(entityIds);
    let locksChanged = false;

    for (const [entId, holderId] of pcLocks.entries()) {
      if (idSet.has(entId)) {
        pcLocks.delete(entId);
        locksChanged = true;
        const holder = clients.get(holderId);
        if (holder) {
          sendJson(holder.ws, {
            type: 'entity:forceRelease',
            entityIds,
            reason,
          });
        }
      }
    }

    // Force-stand any player seated on one of the affected entities
    for (const entry of clients.values()) {
      if (entry.player.sittingEntityId && idSet.has(entry.player.sittingEntityId)) {
        entry.player.sittingEntityId = null;
        sendJson(entry.ws, {
          type: 'entity:forceRelease',
          entityIds,
          reason,
        });
      }
    }

    if (locksChanged) {
      broadcast({ type: 'pc:locks', locks: serializeLocks() });
    }
  }

  function ensureUniqueEntityId(rawId, type) {
    const existingIds = new Set(worldState.entities.map((e) => e.id));
    if (rawId && typeof rawId === 'string' && !existingIds.has(rawId)) {
      return rawId;
    }
    const prefix = String(type || 'ent').split('_')[0];
    let candidate;
    do {
      candidate = `${prefix}-${crypto.randomBytes(2).toString('hex')}`;
    } while (existingIds.has(candidate));
    return candidate;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/vnc-targets') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          targets: getPublicVncTargets(),
          policy: VNC_POLICY_SUMMARY,
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          vncProxy: true,
          multiplayer: true,
          playersOnline: clients.size,
          entityCount: worldState.entities.length,
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/world') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(worldState));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/world/save') {
      try {
        await worldStore.flush(worldState);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, updatedAt: worldState.updatedAt }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  // Mount /vnc proxy
  attachVncProxy(server);

  // Mount /ws authoritative multiplayer & signaling server
  const roomWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname === '/vnc') return; // Handled by attachVncProxy
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    roomWss.handleUpgrade(req, socket, head, (ws) => {
      roomWss.emit('connection', ws, req);
    });
  });

  roomWss.on('connection', (ws) => {
    const num = playerSeq++;
    const playerId = `p-${crypto.randomBytes(3).toString('hex')}`;
    const player = {
      id: playerId,
      name: `Player ${num}`,
      color: PLAYER_COLORS[(num - 1) % PLAYER_COLORS.length],
      position: [0, 1.66, -0.4],
      yaw: 0,
      pitch: 0,
      sittingEntityId: null,
    };

    clients.set(playerId, { ws, player });

    // Send authoritative initial state to newly joined player
    /* AI MOD - When player A is currently holding a rubik
    When another player (take player B) is snatching the rubik
    The snatching player will be unable to move and the rubik's behavior is weird
    Ensure smoothness between individuals rubik wielding alterization

    PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
    sendJson(ws, {
      type: 'welcome',
      playerId,
      player,
      worldState,
      players: serializePlayers(),
      locks: serializeLocks(),
      rubikOwnerId,
      rubikHoldState,
      rubikEpoch,
      chatHistory,
    });

    broadcast({ type: 'player:join', player }, playerId);

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'player:move': {
          if (Array.isArray(msg.position) && msg.position.length === 3) {
            player.position = msg.position.map((v) => Number(v) || 0);
          }
          if (typeof msg.yaw === 'number') player.yaw = msg.yaw;
          if (typeof msg.pitch === 'number') player.pitch = msg.pitch;
          player.sittingEntityId = msg.sittingEntityId || null;

          broadcast(
            {
              type: 'player:moved',
              playerId,
              position: player.position,
              yaw: player.yaw,
              pitch: player.pitch,
              sittingEntityId: player.sittingEntityId,
            },
            playerId
          );
          break;
        }

        case 'player:rename': {
          const cleanName = String(msg.name || '').trim().slice(0, 24);
          if (!cleanName) break;
          player.name = cleanName;
          broadcast({ type: 'player:renamed', playerId, name: cleanName });
          broadcast({ type: 'pc:locks', locks: serializeLocks() });
          break;
        }

        case 'entity:add': {
          const incoming = msg.entity;
          if (!incoming || !ALLOWED_ENTITY_TYPES.has(incoming.type)) break;

          const id = ensureUniqueEntityId(incoming.id, incoming.type);
          const parentExists =
            incoming.parentId &&
            worldState.entities.some((e) => e.id === incoming.parentId);

          const entityData = {
            id,
            type: incoming.type,
            parentId: parentExists ? incoming.parentId : null,
            position: Array.isArray(incoming.position) ? incoming.position.slice(0, 3) : [0, 0, 0],
            rotationY: Number(incoming.rotationY) || 0,
            props: sanitizeEntityProps(incoming.props),
          };

          worldState.entities.push(entityData);
          worldStore.scheduleSave(worldState);
          broadcast({
            type: 'entity:added',
            entity: entityData,
            clientTempId: incoming.id,
            by: playerId,
          });
          break;
        }

        case 'entity:update': {
          const ent = worldState.entities.find((e) => e.id === msg.id);
          if (!ent) break;

          if (msg.parentId !== undefined) {
            const descendantIds = new Set(findDescendants(ent.id).map((d) => d.id));
            const validParent =
              msg.parentId &&
              msg.parentId !== ent.id &&
              !descendantIds.has(msg.parentId) &&
              worldState.entities.some((e) => e.id === msg.parentId);
            ent.parentId = validParent ? msg.parentId : null;
          }
          if (Array.isArray(msg.position) && msg.position.length === 3) {
            ent.position = msg.position.map((v) => Number(v) || 0);
          }
          if (typeof msg.rotationY === 'number') {
            ent.rotationY = msg.rotationY;
          }
          if (msg.props && typeof msg.props === 'object') {
            ent.props = { ...ent.props, ...sanitizeEntityProps(msg.props) };
          }

          const affectedIds = [ent.id, ...findDescendants(ent.id).map((d) => d.id)];
          releaseLocksForEntities(affectedIds, 'moved');

          worldStore.scheduleSave(worldState);
          broadcast({
            type: 'entity:updated',
            entity: ent,
            by: playerId,
          });
          break;
        }

        case 'entity:props': {
          const ent = worldState.entities.find((e) => e.id === msg.id);
          if (!ent || !msg.props || typeof msg.props !== 'object') break;
          ent.props = { ...ent.props, ...sanitizeEntityProps(msg.props) };
          worldStore.scheduleSave(worldState);
          broadcast({
            type: 'entity:propsUpdated',
            id: ent.id,
            props: ent.props,
            by: playerId,
          });
          break;
        }

        case 'entity:remove': {
          const target = worldState.entities.find((e) => e.id === msg.id);
          if (!target) break;

          const descendants = findDescendants(target.id);
          const allRemoved = [target, ...descendants];
          const removedIds = allRemoved.map((e) => e.id);

          // Automatic backup before deleting any house
          if (allRemoved.some((e) => e.type === 'house_modern')) {
            await worldStore.backup(worldState, 'before-house-delete').catch(() => {});
          }

          releaseLocksForEntities(removedIds, 'deleted');

          const removedSet = new Set(removedIds);
          worldState.entities = worldState.entities.filter((e) => !removedSet.has(e.id));
          worldStore.scheduleSave(worldState);

          broadcast({
            type: 'entity:removed',
            ids: removedIds,
            rootId: target.id,
            by: playerId,
          });
          break;
        }

        case 'world:import': {
          const incoming = msg.worldState;
          if (!incoming || !Array.isArray(incoming.entities)) break;

          await worldStore.backup(worldState, 'before-import').catch(() => {});
          releaseLocksForEntities(
            worldState.entities.map((e) => e.id),
            'world-replaced'
          );

          worldState = sanitizeWorldState(incoming);
          /* AI FIX - When player A is currently holding a rubik
          When another player (take player B) is snatching the rubik
          The snatching player will be unable to move and the rubik's behavior is weird
          Ensure smoothness between individuals rubik wielding alterization

          PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
          rubikOwnerId = null;
          rubikHoldState = 'WORLD';
          rubikEpoch += 1;
          await worldStore.flush(worldState).catch(() => {});
          broadcast({
            type: 'world:snapshot',
            worldState,
            rubikOwnerId,
            rubikHoldState,
            rubikEpoch,
            by: playerId,
          });
          break;
        }

        case 'world:reset': {
          releaseLocksForEntities(
            worldState.entities.map((e) => e.id),
            'world-reset'
          );
          worldState = await worldStore.resetToDefault(worldState);
          /* AI FIX - When player A is currently holding a rubik
          When another player (take player B) is snatching the rubik
          The snatching player will be unable to move and the rubik's behavior is weird
          Ensure smoothness between individuals rubik wielding alterization

          PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
          rubikOwnerId = null;
          rubikHoldState = 'WORLD';
          rubikEpoch += 1;
          broadcast({
            type: 'world:snapshot',
            worldState,
            rubikOwnerId,
            rubikHoldState,
            rubikEpoch,
            by: playerId,
          });
          break;
        }

        case 'world:save': {
          await worldStore.flush(worldState).catch(() => {});
          sendJson(ws, { type: 'world:saved', updatedAt: worldState.updatedAt });
          break;
        }

        case 'pc:lock': {
          const entId = msg.entityId;
          if (!entId) break;
          const currentHolder = pcLocks.get(entId);
          if (!currentHolder || currentHolder === playerId) {
            // Release any other lock held by this player first
            for (const [k, v] of pcLocks.entries()) {
              if (v === playerId && k !== entId) pcLocks.delete(k);
            }
            pcLocks.set(entId, playerId);
            broadcast({ type: 'pc:locks', locks: serializeLocks() });
          } else {
            sendJson(ws, { type: 'pc:locks', locks: serializeLocks() });
          }
          break;
        }

        case 'pc:unlock': {
          const entId = msg.entityId;
          if (entId && pcLocks.get(entId) === playerId) {
            pcLocks.delete(entId);
            broadcast({ type: 'pc:locks', locks: serializeLocks() });
          }
          break;
        }

        /* AI MOD - When player A is currently holding a rubik
        When another player (take player B) is snatching the rubik
        The snatching player will be unable to move and the rubik's behavior is weird
        Ensure smoothness between individuals rubik wielding alterization

        PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
        case 'rubik:claim': {
          rubikOwnerId = playerId;
          rubikHoldState = msg.holdState === 'WORLD' ? 'WORLD' : 'HELD';
          rubikEpoch += 1;
          broadcast({
            type: 'rubik:owner',
            ownerId: rubikOwnerId,
            ownerName: player.name,
            holdState: rubikHoldState,
            epoch: rubikEpoch,
            claimedBy: playerId,
            claimSeq: Number.isInteger(msg.claimSeq) ? msg.claimSeq : null,
          });
          break;
        }

        case 'rubik:pose': {
          if (!rubikOwnerId) {
            rubikOwnerId = playerId;
            rubikHoldState = msg.holdState === 'HELD' ? 'HELD' : 'WORLD';
            rubikEpoch += 1;
            broadcast({
              type: 'rubik:owner',
              ownerId: rubikOwnerId,
              ownerName: player.name,
              holdState: rubikHoldState,
              epoch: rubikEpoch,
              claimedBy: playerId,
              claimSeq: null,
            });
          }
          if (rubikOwnerId !== playerId) break;
          if (typeof msg.epoch === 'number' && msg.epoch !== rubikEpoch) break;
          rubikHoldState = msg.holdState === 'HELD' ? 'HELD' : 'WORLD';
          if (Array.isArray(msg.position) && msg.position.length === 3) {
            worldState.rubik = {
              position: msg.position.map((v) => Number(v) || 0),
              quaternion:
                Array.isArray(msg.quaternion) && msg.quaternion.length === 4
                  ? msg.quaternion.map((v) => Number(v) || 0)
                  : [0, 0, 0, 1],
            };
            if (rubikHoldState === 'WORLD') {
              worldStore.scheduleSave(worldState);
            }
          }
          broadcast(
            {
              type: 'rubik:pose',
              ownerId: playerId,
              epoch: rubikEpoch,
              position: msg.position,
              quaternion: msg.quaternion,
              holdState: rubikHoldState,
            },
            playerId
          );
          break;
        }

        /* AI FIX - When player A is currently holding a rubik
        When another player (take player B) is snatching the rubik
        The snatching player will be unable to move and the rubik's behavior is weird
        Ensure smoothness between individuals rubik wielding alterization

        PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
        case 'rubik:action': {
          if (rubikHoldState === 'HELD' && rubikOwnerId && rubikOwnerId !== playerId) {
            break;
          }
          if (
            typeof msg.epoch === 'number' &&
            rubikOwnerId === playerId &&
            msg.epoch !== rubikEpoch
          ) {
            break;
          }
          broadcast(
            {
              type: 'rubik:action',
              ownerId: playerId,
              epoch: rubikEpoch,
              action: msg.action,
              notation: msg.notation,
              axis: msg.axis,
              slice: msg.slice,
              dir: msg.dir,
              seq: msg.seq,
            },
            playerId
          );
          break;
        }

        case 'chat:send': {
          const text = String(msg.text || '').trim().slice(0, 300);
          if (!text) break;
          const entry = {
            id: crypto.randomBytes(4).toString('hex'),
            playerId,
            name: player.name,
            color: player.color,
            text,
            timestamp: Date.now(),
          };
          chatHistory.push(entry);
          if (chatHistory.length > MAX_CHAT_HISTORY) chatHistory.shift();
          broadcast({ type: 'chat:message', message: entry });
          break;
        }

        case 'rtc:signal': {
          const targetClient = clients.get(msg.to);
          if (targetClient) {
            sendJson(targetClient.ws, {
              type: 'rtc:signal',
              from: playerId,
              signal: msg.signal,
            });
          }
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(playerId);

      let locksChanged = false;
      for (const [entId, holderId] of pcLocks.entries()) {
        if (holderId === playerId) {
          pcLocks.delete(entId);
          locksChanged = true;
        }
      }
      if (locksChanged) {
        broadcast({ type: 'pc:locks', locks: serializeLocks() });
      }

      /* AI FIX - When player A is currently holding a rubik
      When another player (take player B) is snatching the rubik
      The snatching player will be unable to move and the rubik's behavior is weird
      Ensure smoothness between individuals rubik wielding alterization

      PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
      if (rubikOwnerId === playerId) {
        rubikOwnerId = null;
        rubikHoldState = 'WORLD';
        rubikEpoch += 1;
        broadcast({
          type: 'rubik:owner',
          ownerId: null,
          ownerName: null,
          holdState: 'WORLD',
          epoch: rubikEpoch,
          claimedBy: null,
          claimSeq: null,
        });
      }

      broadcast({ type: 'player:leave', playerId });
    });
  });

  async function close() {
    worldStore.stop();
    await worldStore.flush(worldState).catch(() => {});
    for (const entry of clients.values()) {
      entry.ws.close();
    }
    await new Promise((resolve) => server.close(resolve));
  }

  return { server, worldStore, close, getWorldState: () => worldState };
}

// Start server when run directly via `node server/index.js`
const isMain =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isMain) {
  const app = await createAppServer({ port: SERVER_PORT });
  app.server.listen(SERVER_PORT, () => {
    console.log(
      `[3D-Versi-RCD Server] Listening on http://127.0.0.1:${SERVER_PORT} (/ws multiplayer + /vnc proxy | allowlist: ${VNC_POLICY_SUMMARY.allowedHosts} | ports: ${VNC_POLICY_SUMMARY.allowedPorts})`
    );
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
