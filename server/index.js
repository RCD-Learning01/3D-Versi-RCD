import http from 'node:http';
import { SERVER_PORT, VNC_POLICY_SUMMARY } from './config.js';
import { attachVncProxy, getPublicVncTargets } from './vncProxy.js';

const server = http.createServer((req, res) => {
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
    res.end(JSON.stringify({ ok: true, vncProxy: true }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

attachVncProxy(server);

server.listen(SERVER_PORT, () => {
  console.log(
    `[3D-Versi-RCD Server] Listening on http://127.0.0.1:${SERVER_PORT} (VNC allowlist: ${VNC_POLICY_SUMMARY.allowedHosts} | ports: ${VNC_POLICY_SUMMARY.allowedPorts})`
  );
});
