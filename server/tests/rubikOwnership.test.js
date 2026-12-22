/* AI GEN - When player A is currently holding a rubik
When another player (take player B) is snatching the rubik
The snatching player will be unable to move and the rubik's behavior is weird
Ensure smoothness between individuals rubik wielding alterization

PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createAppServer } from '../index.js';

function createClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue = [];
    const waiters = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      const waiterIdx = waiters.findIndex((w) => w.predicate(msg));
      if (waiterIdx !== -1) {
        const [waiter] = waiters.splice(waiterIdx, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    const client = {
      ws,
      playerId: null,
      welcome: null,
      send(payload) {
        ws.send(JSON.stringify(payload));
      },
      nextMessage(predicate = () => true, timeoutMs = 1500) {
        const queuedIdx = queue.findIndex(predicate);
        if (queuedIdx !== -1) {
          return Promise.resolve(queue.splice(queuedIdx, 1)[0]);
        }
        return new Promise((res, rej) => {
          const entry = {
            predicate,
            resolve: res,
            timer: setTimeout(() => {
              const idx = waiters.indexOf(entry);
              if (idx !== -1) waiters.splice(idx, 1);
              rej(new Error(`Timed out waiting for matching message after ${timeoutMs}ms`));
            }, timeoutMs),
          };
          waiters.push(entry);
        });
      },
      async expectNoMessage(predicate, waitMs = 150) {
        const queued = queue.find(predicate);
        if (queued) {
          assert.fail(`Unexpected queued message received: ${JSON.stringify(queued)}`);
        }
        await new Promise((res, rej) => {
          const entry = {
            predicate,
            resolve: (msg) => {
              clearTimeout(entry.timer);
              rej(new Error(`Unexpected message received: ${JSON.stringify(msg)}`));
            },
            timer: setTimeout(() => {
              const idx = waiters.indexOf(entry);
              if (idx !== -1) waiters.splice(idx, 1);
              res();
            }, waitMs),
          };
          waiters.push(entry);
        });
      },
      close() {
        return new Promise((res) => {
          if (ws.readyState === WebSocket.CLOSED) return res();
          ws.once('close', () => res());
          ws.close();
        });
      },
    };

    ws.once('error', reject);
    ws.once('open', async () => {
      try {
        const welcome = await client.nextMessage((m) => m.type === 'welcome');
        client.welcome = welcome;
        client.playerId = welcome.playerId;
        resolve(client);
      } catch (err) {
        reject(err);
      }
    });
  });
}

describe('Rubik multiplayer ownership & snatching protocol', () => {
  let tmpDir;
  let app;
  let port;
  let openClients;

  beforeEach(async () => {
    openClients = [];
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rubik-test-'));
    app = await createAppServer({
      port: 0,
      storeOptions: {
        dataDir: tmpDir,
        activeWorldPath: path.join(tmpDir, 'world.json'),
        backupsDir: path.join(tmpDir, 'backups'),
      },
    });
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    port = app.server.address().port;
  });

  afterEach(async () => {
    for (const c of openClients) {
      await c.close().catch(() => {});
    }
    await app.close();
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  async function connectPlayer() {
    const c = await createClient(port);
    openClients.push(c);
    return c;
  }

  it('transfers ownership cleanly on snatch and drops stale poses/actions from previous holder', async () => {
    const playerA = await connectPlayer();
    const playerB = await connectPlayer();

    assert.equal(playerA.welcome.rubikOwnerId, null);
    assert.equal(playerA.welcome.rubikHoldState, 'WORLD');
    assert.equal(playerA.welcome.rubikEpoch, 0);

    // Player A picks up Rubik
    playerA.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 1 });
    const ownerA1 = await playerA.nextMessage((m) => m.type === 'rubik:owner');
    const ownerB1 = await playerB.nextMessage((m) => m.type === 'rubik:owner');
    assert.equal(ownerA1.ownerId, playerA.playerId);
    assert.equal(ownerA1.epoch, 1);
    assert.equal(ownerA1.holdState, 'HELD');
    assert.equal(ownerA1.claimSeq, 1);
    assert.equal(ownerB1.ownerId, playerA.playerId);
    assert.equal(ownerB1.epoch, 1);

    // Player A streams a valid pose at epoch 1
    playerA.send({
      type: 'rubik:pose',
      position: [1, 1.5, 2],
      quaternion: [0, 0, 0, 1],
      holdState: 'HELD',
      epoch: 1,
    });
    const poseB1 = await playerB.nextMessage((m) => m.type === 'rubik:pose');
    assert.equal(poseB1.ownerId, playerA.playerId);
    assert.equal(poseB1.epoch, 1);
    assert.equal(poseB1.holdState, 'HELD');

    // Player B snatches the Rubik
    playerB.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 7 });
    const ownerB2 = await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 2);
    const ownerA2 = await playerA.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 2);
    assert.equal(ownerB2.ownerId, playerB.playerId);
    assert.equal(ownerB2.claimedBy, playerB.playerId);
    assert.equal(ownerB2.claimSeq, 7);
    assert.equal(ownerB2.holdState, 'HELD');
    assert.equal(ownerA2.ownerId, playerB.playerId);

    // Stale pose and stale action from Player A (epoch 1) MUST be dropped by server
    playerA.send({
      type: 'rubik:pose',
      position: [9, 9, 9],
      quaternion: [0, 0, 0, 1],
      holdState: 'HELD',
      epoch: 1,
    });
    playerA.send({
      type: 'rubik:action',
      action: 'notation',
      notation: 'R',
      epoch: 1,
    });

    await playerB.expectNoMessage(
      (m) => m.type === 'rubik:pose' || m.type === 'rubik:action' || m.type === 'rubik:owner'
    );

    // Player B sends a valid pose at epoch 2 -> received by Player A
    playerB.send({
      type: 'rubik:pose',
      position: [3, 1.6, 4],
      quaternion: [0, 0, 0, 1],
      holdState: 'HELD',
      epoch: 2,
    });
    const poseA2 = await playerA.nextMessage((m) => m.type === 'rubik:pose');
    assert.equal(poseA2.ownerId, playerB.playerId);
    assert.equal(poseA2.epoch, 2);
    assert.deepEqual(poseA2.position, [3, 1.6, 4]);
  });

  it('resolves simultaneous snatches with strictly monotonic epochs and claimSeq echoes', async () => {
    const playerA = await connectPlayer();
    const playerB = await connectPlayer();
    const playerC = await connectPlayer();

    playerA.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 1 });
    await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 1);
    await playerC.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 1);

    // B and C claim concurrently
    playerB.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 10 });
    playerC.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 20 });

    const cFirst = await playerC.nextMessage((m) => m.type === 'rubik:owner');
    const cSecond = await playerC.nextMessage((m) => m.type === 'rubik:owner');
    assert.equal(cFirst.epoch, 2);
    assert.equal(cSecond.epoch, 3);
    assert.ok(
      (cFirst.claimSeq === 10 && cSecond.claimSeq === 20) ||
        (cFirst.claimSeq === 20 && cSecond.claimSeq === 10)
    );
    assert.equal(cSecond.ownerId, cSecond.claimedBy);
  });

  it('protects held Rubik from remote scramble/reset actions but allows them once placed in WORLD', async () => {
    const playerA = await connectPlayer();
    const playerB = await connectPlayer();

    playerA.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 1 });
    await playerA.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 1);
    await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 1);

    // B tries to scramble while A is holding -> server drops it
    playerB.send({ type: 'rubik:action', action: 'scramble', seq: "R U R' U'", epoch: 1 });
    await playerA.expectNoMessage((m) => m.type === 'rubik:action' || m.type === 'rubik:owner');

    // A places Rubik back in WORLD
    playerA.send({
      type: 'rubik:pose',
      position: [0.5, 0.88, -3.5],
      quaternion: [0, 0, 0, 1],
      holdState: 'WORLD',
      epoch: 1,
    });
    const placedPose = await playerB.nextMessage((m) => m.type === 'rubik:pose');
    assert.equal(placedPose.holdState, 'WORLD');

    // Now B can scramble the cube resting on the desk without stealing rubikOwnerId
    playerB.send({ type: 'rubik:action', action: 'scramble', seq: "R U R' U'", epoch: 1 });
    const actionA = await playerA.nextMessage((m) => m.type === 'rubik:action');
    assert.equal(actionA.action, 'scramble');
    assert.equal(actionA.seq, "R U R' U'");

    // Verify new joiner sees updated rubikHoldState === 'WORLD' and rubikEpoch === 1
    const playerC = await connectPlayer();
    assert.equal(playerC.welcome.rubikOwnerId, playerA.playerId);
    assert.equal(playerC.welcome.rubikHoldState, 'WORLD');
    assert.equal(playerC.welcome.rubikEpoch, 1);
  });

  it('resets ownership and increments epoch on holder disconnect and world:reset', async () => {
    const playerA = await connectPlayer();
    const playerB = await connectPlayer();

    playerA.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 1 });
    await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 1);

    // Disconnect Player A -> server releases ownership to null, WORLD, epoch 2
    await playerA.close();
    const releaseMsg = await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 2);
    assert.equal(releaseMsg.ownerId, null);
    assert.equal(releaseMsg.holdState, 'WORLD');

    // Player B claims (epoch 3), then triggers world:reset -> snapshot resets to null, WORLD, epoch 4
    playerB.send({ type: 'rubik:claim', holdState: 'HELD', claimSeq: 2 });
    await playerB.nextMessage((m) => m.type === 'rubik:owner' && m.epoch === 3);

    playerB.send({ type: 'world:reset' });
    const snapMsg = await playerB.nextMessage((m) => m.type === 'world:snapshot');
    assert.equal(snapMsg.rubikOwnerId, null);
    assert.equal(snapMsg.rubikHoldState, 'WORLD');
    assert.equal(snapMsg.rubikEpoch, 4);
  });
});
