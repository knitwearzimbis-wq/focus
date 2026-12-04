// Focus — video meetings. Signaling + meeting state server.
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/m/:id', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// roomId -> { hostId, locked, startedAt, people: Map(socketId -> participant) }
const rooms = new Map();

const ID_RE = /^\d{3}-\d{3}-\d{3}$/;
const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

function newMeetingId() {
  let id;
  do {
    const n = String(Math.floor(100000000 + Math.random() * 900000000));
    id = `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`;
  } while (rooms.has(id));
  return id;
}

app.get('/api/new', (_req, res) => res.json({ id: newMeetingId() }));

function publicList(room) {
  return [...room.people.values()];
}

io.on('connection', (socket) => {
  let roomId = null;

  const room = () => rooms.get(roomId);
  const isHost = () => room() && room().hostId === socket.id;

  socket.on('join', (data, ack) => {
    if (typeof ack !== 'function') return;
    const id = clean(data && data.room, 11);
    if (!ID_RE.test(id)) return ack({ error: 'That meeting ID is not valid. It should look like 123-456-789.' });
    let r = rooms.get(id);
    if (r && r.locked) return ack({ error: 'The host has locked this meeting. Nobody new can join right now.' });
    if (r && r.people.size >= 12) return ack({ error: 'This meeting is full (12 people max).' });
    if (!r) {
      r = { hostId: socket.id, locked: false, startedAt: Date.now(), people: new Map() };
      rooms.set(id, r);
    }
    roomId = id;
    const me = {
      id: socket.id,
      name: clean(data.name, 40) || 'Guest',
      audio: !!data.audio,
      video: !!data.video,
      hand: false,
      screen: false,
    };
    const others = publicList(r);
    r.people.set(socket.id, me);
    socket.join(id);
    socket.to(id).emit('peer-joined', me);
    ack({ self: me, hostId: r.hostId, locked: r.locked, startedAt: r.startedAt, participants: others });
  });

  // Relay WebRTC offers/answers/ICE candidates between two people in the same meeting.
  socket.on('signal', ({ to, data } = {}) => {
    const r = room();
    if (!r || !r.people.has(to)) return;
    io.to(to).emit('signal', { from: socket.id, data });
  });

  socket.on('state', (s = {}) => {
    const r = room();
    const me = r && r.people.get(socket.id);
    if (!me) return;
    for (const k of ['audio', 'video', 'hand', 'screen']) if (k in s) me[k] = !!s[k];
    socket.to(roomId).emit('peer-state', me);
  });

  socket.on('chat', (text) => {
    const r = room();
    const me = r && r.people.get(socket.id);
    const t = clean(text, 1000);
    if (!me || !t) return;
    io.to(roomId).emit('chat', { from: socket.id, name: me.name, text: t, ts: Date.now() });
  });

  socket.on('reaction', (emoji) => {
    const allowed = ['👍', '👏', '❤️', '😂', '😮', '🎉'];
    if (room() && allowed.includes(emoji)) io.to(roomId).emit('reaction', { from: socket.id, emoji });
  });

  // ----- Host controls -----
  socket.on('host-mute', (target) => {
    if (!isHost()) return;
    if (target === 'all') socket.to(roomId).emit('force-mute');
    else if (room().people.has(target)) io.to(target).emit('force-mute');
  });

  socket.on('host-lower-hand', (target) => {
    if (isHost() && room().people.has(target)) io.to(target).emit('force-lower-hand');
  });

  socket.on('host-remove', (target) => {
    if (!isHost() || target === socket.id) return;
    const s = io.sockets.sockets.get(target);
    if (!s || !room().people.has(target)) return;
    s.emit('removed');
    setTimeout(() => s.disconnect(true), 200);
  });

  socket.on('host-transfer', (target) => {
    const r = room();
    if (!isHost() || !r.people.has(target)) return;
    r.hostId = target;
    io.to(roomId).emit('host-changed', target);
  });

  socket.on('host-lock', (locked) => {
    if (!isHost()) return;
    room().locked = !!locked;
    io.to(roomId).emit('lock-changed', room().locked);
  });

  socket.on('host-end', () => {
    if (!isHost()) return;
    socket.to(roomId).emit('meeting-ended');
    rooms.delete(roomId);
  });

  socket.on('disconnect', () => {
    const r = room();
    if (!r) return;
    r.people.delete(socket.id);
    socket.to(roomId).emit('peer-left', socket.id);
    if (r.people.size === 0) {
      rooms.delete(roomId);
    } else if (r.hostId === socket.id) {
      r.hostId = r.people.keys().next().value; // longest-present person becomes host
      io.to(roomId).emit('host-changed', r.hostId);
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n  Focus is running.  Open  http://localhost:${PORT}  in your browser.\n`);
});
