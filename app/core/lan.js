'use strict';
// Finding the main device on the shop's own network. Every copy of the app shouts a small
// UDP beacon on the LAN and listens for the others, so a second device can offer the main
// one by name and address without anyone typing an IP. No internet, no cloud, no config.
const dgram = require('node:dgram');
const http = require('node:http');
const os = require('node:os');

const BEACON_PORT = Number(process.env.SRCF_BEACON_PORT || 47777);
// multicast, not plain broadcast: every copy of the app on the network joins the group, so
// two copies on the same machine hear each other too (a unicast broadcast reaches only one)
const GROUP = '239.255.42.99';
const BEACON_EVERY_MS = 3000;
const STALE_MS = 15000;

const peers = new Map(); // fingerprint -> { name, port, branch, host, at }
let socket = null;
let timer = null;
let self = null;

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

function remember(msg, host) {
  if (!msg || msg.app !== 'smartrescafe' || !msg.fingerprint) return;
  if (self && msg.fingerprint === self.fingerprint) return;
  peers.set(msg.fingerprint, {
    fingerprint: msg.fingerprint, name: msg.name || 'جهاز', port: Number(msg.port) || 0,
    branch: msg.branch || '', host, at: Date.now(),
  });
}

// The beacon goes to the broadcast address and to loopback: broadcast is what a real shop
// network uses, loopback is what two copies on one machine can hear, and neither needs
// any setup from the user.
function startBeacon(info) {
  self = { fingerprint: info.fingerprint, name: info.name, port: info.port, branch: info.branch || '' };
  if (socket) return { port: BEACON_PORT, addresses: lanAddresses() };
  socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('error', () => { /* a network without broadcast still works with a typed address */ });
  socket.on('message', (buf, rinfo) => {
    try { remember(JSON.parse(buf.toString('utf8')), rinfo.address); } catch { /* ignore noise */ }
  });
  try {
    socket.bind(BEACON_PORT, () => {
      try { socket.addMembership(GROUP); } catch { /* a network without multicast still works with a typed address */ }
      try { socket.setMulticastTTL(1); } catch { /* not fatal */ }
      try { socket.setMulticastLoopback(true); } catch { /* not fatal */ }
      send();
    });
  } catch { /* already bound by another copy on this machine */ }
  const send = () => {
    const msg = Buffer.from(JSON.stringify({
      app: 'smartrescafe', fingerprint: self.fingerprint, name: self.name, port: self.port, branch: self.branch, at: Date.now(),
    }));
    for (const host of [GROUP, '255.255.255.255']) {
      try { socket.send(msg, 0, msg.length, BEACON_PORT, host); } catch { /* best effort */ }
    }
  };
  timer = setInterval(send, BEACON_EVERY_MS);
  if (timer.unref) timer.unref();
  return { port: BEACON_PORT, addresses: lanAddresses() };
}

function stopBeacon() {
  if (timer) clearInterval(timer);
  timer = null;
  if (socket) { try { socket.close(); } catch { /* already closed */ } }
  socket = null;
}

function list() {
  const now = Date.now();
  const out = [];
  for (const [key, p] of peers) {
    if (now - p.at > STALE_MS) { peers.delete(key); continue; }
    out.push({ ...p, url: `http://${p.host}:${p.port}`, seen_seconds: Math.round((now - p.at) / 1000) });
  }
  return out.sort((a, b) => a.seen_seconds - b.seen_seconds);
}

// A plain ping on the other device: answers who it is and whether it is alive, without
// needing a login. This is what the client device checks before it opens the main one.
function probe(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    let target;
    try { target = new URL('/api/ping', url); } catch { return finish({ ok: false, error: 'العنوان مش صحيح' }); }
    const req = http.get(target, { timeout: timeoutMs }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try {
          const body = JSON.parse(raw);
          finish({ ok: res.statusCode === 200 && body.app === 'smartrescafe', ...body });
        } catch { finish({ ok: false, error: 'رد غير مفهوم' }); }
      });
    });
    req.on('timeout', () => { req.destroy(); finish({ ok: false, error: 'الجهاز الرئيسي مش بيرد' }); });
    req.on('error', (e) => finish({ ok: false, error: e.code === 'ECONNREFUSED' ? 'الجهاز الرئيسي مقفول' : e.message }));
  });
}

module.exports = { startBeacon, stopBeacon, list, probe, lanAddresses, BEACON_PORT };
