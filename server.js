/**
 * server.js — ShareMeWeb Signaling Server v2
 * ─────────────────────────────────────────────────────────────
 * New in v2:
 *  - Multi-receiver: one sender → N receivers simultaneously
 *  - Receiver-first mode: receiver creates session, sender joins
 *  - Per-peer offer/answer/ICE routing using peerId
 *  - Better session cleanup
 * ─────────────────────────────────────────────────────────────
 */

'use strict';

const express        = require('express');
const http           = require('http');
const { Server }     = require('socket.io');
const cors           = require('cors');

const PORT         = process.env.PORT         || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || '*';
const SESSION_TTL  = 30 * 60 * 1000; // 30 minutes

const app    = express();
const server = http.createServer(app);

app.use(cors({ origin: FRONTEND_URL, methods: ['GET', 'POST'] }));

app.get('/health', (_, res) => res.json({
  status:   'ok',
  sessions: sessions.size,
  uptime:   Math.floor(process.uptime()) + 's',
}));
app.get('/', (_, res) => res.send('ShareMeWeb Signaling Server v2 ✓'));

const io = new Server(server, {
  cors: { origin: FRONTEND_URL, methods: ['GET', 'POST'] },
  transports:   ['websocket', 'polling'],
  pingInterval: 10000,   // ping every 10s (default 25s)
  pingTimeout:  30000,   // wait 30s for pong before disconnect (default 20s)
  connectTimeout: 45000, // 45s to connect
  upgradeTimeout: 30000, // 30s to upgrade
  maxHttpBufferSize: 1e6, // 1MB max message size
});

/* ═══════════════════════════════════════════════════════════════
   Session Store
   ───────────────────────────────────────────────────────────────
   Each session:
   {
     mode:      'sender-first' | 'receiver-first'
     sender:    Socket | null
     receivers: Map<peerId, Socket>   (multi-receiver)
     offer:     SDP | null            (the initial offer)
     answers:   Map<peerId, SDP>      (one answer per receiver)
     iceSender: RTCIceCandidate[]     (buffered until receiver joins)
     iceRecv:   Map<peerId, ICE[]>    (buffered per receiver)
     timer:     Timeout
     createdAt: number
   }
   ═══════════════════════════════════════════════════════════════ */
const sessions = new Map();

function createSession(sessionId, mode = 'sender-first') {
  if (sessions.has(sessionId)) clearTimeout(sessions.get(sessionId).timer);

  const timer = setTimeout(() => cleanupSession(sessionId, 'TTL expired'), SESSION_TTL);

  sessions.set(sessionId, {
    mode,
    sender:    null,
    receivers: new Map(),   // peerId → Socket
    offer:     null,
    answers:   new Map(),
    iceSender: [],
    iceRecv:   new Map(),
    timer,
    createdAt: Date.now(),
  });

  return sessions.get(sessionId);
}

function cleanupSession(sessionId, reason = 'cleanup') {
  const s = sessions.get(sessionId);
  if (!s) return;
  clearTimeout(s.timer);

  const notify = (sock) => {
    if (sock && sock.connected) {
      sock.emit('session-ended', { reason });
      sock.leave(sessionId);
    }
  };

  notify(s.sender);
  s.receivers.forEach((sock) => notify(sock));
  sessions.delete(sessionId);
  log(sessionId, `cleaned up (${reason})`);
}

function log(sessionId, msg) {
  console.log(`[${new Date().toISOString()}] [${sessionId?.slice(0,8)}] ${msg}`);
}

/* ═══════════════════════════════════════════════════════════════
   Socket.io handlers
   ═══════════════════════════════════════════════════════════════ */
io.on('connection', (socket) => {
  console.log(`[connect] ${socket.id}`);

  /* ── CREATE SESSION ──────────────────────────────────────── */
  socket.on('create-session', ({ sessionId, mode }) => {
    if (!isValidId(sessionId)) { socket.emit('error', 'Invalid session ID'); return; }

    const sess  = createSession(sessionId, mode || 'sender-first');
    sess.sender = socket;
    socket.join(sessionId);
    socket.data.sessionId = sessionId;
    socket.data.role      = 'sender';

    log(sessionId, `created (mode: ${mode})`);
    socket.emit('session-created', { sessionId });
  });

  /* ── SEND OFFER ──────────────────────────────────────────── */
  /*
   * In sender-first:  sender sends offer once session is created.
   *                   We buffer it; forward to each receiver as they join.
   * In receiver-first: receiver sends offer once session is created.
   *                    We buffer it; forward to sender when they join.
   */
  socket.on('offer', ({ sessionId, sdp, peerId }) => {
    const sess = sessions.get(sessionId);
    if (!sess) { socket.emit('error', 'Session not found'); return; }

    sess.offer = sdp;

    if (sess.mode === 'sender-first') {
      // Forward to a specific receiver if already connected
      if (peerId) {
        const recvSock = sess.receivers.get(peerId);
        if (recvSock) {
          recvSock.emit('offer', { sdp, peerId });
          log(sessionId, `offer → receiver ${peerId?.slice(0,6)}`);
        }
      }
    } else {
      // receiver-first: offer came from receiver; forward to sender when they join
      // If sender already waiting, forward now
      if (sess.sender && sess.sender.id !== socket.id) {
        sess.sender.emit('offer', { sdp });
        log(sessionId, `offer (receiver-first) → sender`);
      }
    }
  });

  /* ── JOIN SESSION (Receiver joins sender's session) ──────── */
  socket.on('join-session', ({ sessionId, peerId, role }) => {
    const sess = sessions.get(sessionId);
    if (!sess) { socket.emit('session-not-found', { sessionId }); return; }

    socket.join(sessionId);
    socket.data.sessionId = sessionId;

    if (role === 'sender' || sess.mode === 'receiver-first') {
      /* Sender joining a receiver-first session */
      socket.data.role = 'sender';
      sess.sender      = socket;

      // Notify receiver that sender joined
      sess.receivers.forEach((recvSock) => recvSock.emit('peer-joined', {}));

      // Forward the receiver's buffered offer to the sender
      if (sess.offer) {
        socket.emit('offer', { sdp: sess.offer });
        log(sessionId, `buffered offer → late sender`);
      }

      // Flush buffered receiver ICE to sender
      sess.iceRecv.forEach((candidates, pid) => {
        candidates.forEach((c) => socket.emit('ice-candidate', { candidate: c, role: 'receiver', peerId: pid }));
      });
      sess.iceRecv.clear();

    } else {
      /* Normal receiver joining sender-first session */
      const pid = peerId || generateId();
      socket.data.role   = 'receiver';
      socket.data.peerId = pid;

      sess.receivers.set(pid, socket);
      if (!sess.iceRecv.has(pid)) sess.iceRecv.set(pid, []);

      // Notify sender that this receiver joined
      if (sess.sender) {
        sess.sender.emit('peer-joined', { peerId: pid });
      }

      // If sender already sent the offer, forward it now
      if (sess.offer) {
        socket.emit('offer', { sdp: sess.offer, peerId: pid });
        log(sessionId, `buffered offer → late receiver ${pid?.slice(0,6)}`);
      }

      // Flush buffered sender ICE to this receiver
      sess.iceSender.forEach((c) => socket.emit('ice-candidate', { candidate: c, role: 'sender' }));

      log(sessionId, `receiver joined (peerId: ${pid?.slice(0,6)})`);
    }
  });

  /* ── ANSWER ──────────────────────────────────────────────── */
  socket.on('answer', ({ sessionId, sdp, peerId }) => {
    const sess = sessions.get(sessionId);
    if (!sess) return;

    if (sess.mode === 'receiver-first') {
      // Answer came from SENDER; forward to receiver
      sess.receivers.forEach((recvSock) => recvSock.emit('answer', { sdp }));
      log(sessionId, `answer (receiver-first) → receiver`);
    } else {
      // Answer came from a RECEIVER; forward to sender with peerId
      if (sess.sender) {
        sess.sender.emit('answer', { sdp, peerId });
        log(sessionId, `answer → sender (from peer ${peerId?.slice(0,6)})`);
      }
    }
  });

  /* ── ICE CANDIDATES ──────────────────────────────────────── */
  socket.on('ice-candidate', ({ sessionId, candidate, role, peerId }) => {
    const sess = sessions.get(sessionId);
    if (!sess || !candidate) return;

    if (role === 'sender') {
      // Sender's ICE → all receivers (or buffer)
      if (sess.receivers.size > 0) {
        // If peerId specified, send to that receiver only
        if (peerId && sess.receivers.has(peerId)) {
          sess.receivers.get(peerId).emit('ice-candidate', { candidate, role: 'sender' });
        } else {
          // Broadcast to all receivers
          sess.receivers.forEach((recvSock) => recvSock.emit('ice-candidate', { candidate, role: 'sender' }));
        }
      } else {
        sess.iceSender.push(candidate); // Buffer for late receivers
      }

    } else if (role === 'receiver') {
      const pid = peerId || socket.data.peerId;
      if (sess.sender) {
        sess.sender.emit('ice-candidate', { candidate, role: 'receiver', peerId: pid });
      } else {
        // Buffer receiver ICE until sender connects (receiver-first mode)
        if (!sess.iceRecv.has(pid)) sess.iceRecv.set(pid, []);
        sess.iceRecv.get(pid).push(candidate);
      }
    }
  });

  /* ── DISCONNECT ──────────────────────────────────────────── */
  socket.on('disconnect', () => {
    const sessionId = socket.data.sessionId;
    const role      = socket.data.role;
    const peerId    = socket.data.peerId;
    if (!sessionId) return;

    const sess = sessions.get(sessionId);
    if (!sess) return;

    console.log(`[disconnect] ${role} ${socket.id?.slice(0,8)}`);

    if (role === 'sender') {
      sess.sender = null;
      sess.receivers.forEach((recvSock) => recvSock.emit('peer-left', { role: 'sender' }));
    } else if (role === 'receiver' && peerId) {
      sess.receivers.delete(peerId);
      if (sess.sender) sess.sender.emit('peer-left', { peerId });
    }

    // Clean up if everyone left
    if (!sess.sender && sess.receivers.size === 0) {
      cleanupSession(sessionId, 'all peers disconnected');
    }
  });
});

/* ── Periodic zombie cleanup ───────────────────────────────── */
setInterval(() => {
  const now = Date.now();
  sessions.forEach((sess, id) => {
    if (now - sess.createdAt > SESSION_TTL * 2) cleanupSession(id, 'zombie');
  });
}, 5 * 60 * 1000);

/* ── Helpers ──────────────────────────────────────────────── */
function isValidId(id) { return typeof id === 'string' && id.length > 4 && id.length <= 64; }
function generateId()  { return Math.random().toString(36).slice(2, 10); }

/* ── Start ────────────────────────────────────────────────── */
server.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════╗
  ║   ShareMeWeb Signaling Server v2           ║
  ║   http://localhost:${PORT}                   ║
  ║   Multi-receiver + Receiver-first ready   ║
  ╚═══════════════════════════════════════════╝
  `);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT',  () => { sessions.forEach((_, id) => cleanupSession(id, 'shutdown')); server.close(() => process.exit(0)); });
