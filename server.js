// Hırsız Polis - oyun sunucusu (ek paket gerektirmez): node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;

// ---------- AYARLAR (buradan değiştirebilirsin) ----------
const MATCH_TIME = 1200;      // saniye
const TARGET = 150000;        // hırsızların kasaya götürmesi gereken para
const RESTOCK = 120;         // silahçı yenilenme süresi
const ROB_TIME = 6;
const ROB_COOLDOWN = 90;
const ARREST_TIME = 1.05;
const JAIL_TIME = 20;
const RESPAWN = 4;
const SPEED = 220;
const R = 14;                // oyuncu yarıçapı

// dmg: hasar, range: menzil (piksel), rate: saniyedeki atış, auto: basılı tutunca ateş
const WEAPONS = [
  { name: 'Glock 17',     type: 'tabanca', ammo: 'tabanca',  dmg: 18, range: 380,  rate: 4,   auto: false, mag: 17, reload: 1.3, spread: .05,  pellets: 1, price: 500,  stock: 4 },
  { name: 'Desert Eagle', type: 'tabanca', ammo: 'tabanca',  dmg: 40, range: 430,  rate: 1.8, auto: false, mag: 7,  reload: 1.7, spread: .04,  pellets: 1, price: 1200, stock: 3 },
  { name: 'MP5',          type: 'makineli', ammo: 'makineli', dmg: 15, range: 400, rate: 13,  auto: true,  mag: 30, reload: 1.8, spread: .10,  pellets: 1, price: 2000, stock: 3 },
  { name: 'AK-47',        type: 'makineli', ammo: 'makineli', dmg: 27, range: 560, rate: 9,   auto: true,  mag: 30, reload: 2.3, spread: .08,  pellets: 1, price: 3200, stock: 2 },
  { name: 'M4A1',         type: 'makineli', ammo: 'makineli', dmg: 22, range: 600, rate: 11,  auto: true,  mag: 30, reload: 2.1, spread: .05,  pellets: 1, price: 3500, stock: 2 },
  { name: 'M249',         type: 'makineli', ammo: 'makineli', dmg: 20, range: 540, rate: 12,  auto: true,  mag: 80, reload: 4.5, spread: .12,  pellets: 1, price: 5000, stock: 1 },
  { name: 'AWP',          type: 'keskin nişancı', ammo: 'keskin', dmg: 105, range: 1200, rate: .7, auto: false, mag: 5, reload: 2.8, spread: .004, pellets: 1, price: 5000, stock: 1 },
  { name: 'Remington 870', type: 'pompalı', ammo: 'pompali', dmg: 14, range: 250,  rate: 1.1, auto: false, mag: 6,  reload: 2.6, spread: .30,  pellets: 8, price: 1800, stock: 2 },
];
const AMMO = {
  tabanca:  { name: 'Tabanca mermisi',        pack: 24, price: 100, stock: 12 },
  makineli: { name: 'Makineli mermisi',       pack: 60, price: 300, stock: 10 },
  keskin:   { name: 'Keskin nişancı mermisi', pack: 10, price: 400, stock: 5 },
  pompali:  { name: 'Pompalı mermisi',        pack: 12, price: 200, stock: 7 },
};

// ---------- HARİTA: 6x4 ızgara ----------
const CW = 420, CH = 400, ROAD = 130, COLS = 6, ROWS = 4;
const MAP = { w: COLS * CW + ROAD, h: ROWS * CH + ROAD, buildings: [], shops: [] };
const cell = (c, r, wide = 1) => ({ x: c * CW + ROAD, y: r * CH + ROAD, w: wide * CW - ROAD, h: CH - ROAD });
const NAMES = ['Merkez Bankası', 'Kuyumcu', 'Market', 'Benzinlik', 'Elektronikçi', 'Eczane', 'Döviz Bürosu', 'Müze', 'Kafe', 'Fırın',
  'Otel', 'Galeri', 'Casino', 'AVM', 'Postane', 'Sinema', 'Restoran', 'Antikacı'];
const LOOT = [8000, 5500, 1800, 2000, 2500, 1400, 3500, 4000, 1000, 1000, 2200, 3000, 5000, 3800, 2000, 1500, 1300, 6000];
const special = { '2,1': 'station', '0,2': 'shop', '5,1': 'shop', '0,3': 'hideout', '3,1': 'skip' };
let n = 0;
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const s = special[c + ',' + r];
  if (s === 'skip') continue;
  if (s === 'station') MAP.station = { ...cell(c, r, 2), name: 'POLİS KARAKOLU' };
  else if (s === 'shop') MAP.shops.push({ ...cell(c, r), name: 'SİLAHÇI ' + (MAP.shops.length + 1) });
  else if (s === 'hideout') MAP.hideout = { ...cell(c, r), name: 'HIRSIZ SIĞINAĞI' };
  else { MAP.buildings.push({ ...cell(c, r), name: NAMES[n], loot: LOOT[n] }); n++; }
}
const door = b => ({ x: b.x + b.w / 2, y: b.y + b.h + 24 });
[...MAP.buildings, ...MAP.shops, MAP.station, MAP.hideout].forEach(b => b.door = door(b));
const SOLIDS = [...MAP.buildings, ...MAP.shops, MAP.station, MAP.hideout];

// ---------- ODALAR ----------
const rooms = new Map();
let nextId = 1;
const freshStock = () => MAP.shops.map(() => ({ w: WEAPONS.map(w => w.stock), a: Object.fromEntries(Object.entries(AMMO).map(([k, v]) => [k, v.stock])) }));
const newRoom = () => ({ players: new Map(), bullets: [], time: MATCH_TIME, banked: 0, restock: RESTOCK, stock: freshStock(), cd: MAP.buildings.map(() => 0), over: 0 });

const send = (p, msg) => p.ws.send(JSON.stringify(msg));
const broadcast = (room, msg, team) => room.players.forEach(p => { if (!team || p.team === team) send(p, msg); });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function spawn(p) {
  const base = p.team === 'police' ? MAP.station : MAP.hideout;
  Object.assign(p, { x: base.door.x + (Math.random() * 80 - 40), y: base.door.y + 15, hp: 100, dead: 0, jail: 0, loot: 0, action: null, reload: 0 });
}
function resetPlayer(p) {
  p.money = p.team === 'police' ? 2000 : 1500;
  p.owned = { 0: 17 };                       // silah no -> şarjördeki mermi
  p.ammo = { tabanca: 34, makineli: 0, keskin: 0, pompali: 0 };
  p.weapon = 0; p.cool = 0;
  spawn(p);
}
function resetMatch(room) {
  Object.assign(room, { bullets: [], time: MATCH_TIME, banked: 0, restock: RESTOCK, stock: freshStock(), cd: MAP.buildings.map(() => 0), over: 0 });
  room.players.forEach(resetPlayer);
}

function blocked(x, y, rad) {
  if (x < rad || y < rad || x > MAP.w - rad || y > MAP.h - rad) return true;
  return SOLIDS.some(b => Math.hypot(x - Math.max(b.x, Math.min(x, b.x + b.w)), y - Math.max(b.y, Math.min(y, b.y + b.h))) < rad);
}
const nearShop = p => MAP.shops.findIndex(s => dist(p, s.door) < 70);

function shoot(room, p) {
  const w = WEAPONS[p.weapon];
  if (p.cool > 0 || p.reload > 0) return;
  if (p.owned[p.weapon] <= 0) return startReload(p);
  p.owned[p.weapon]--;
  p.cool = 1 / w.rate;
  p.action = null;
  for (let i = 0; i < w.pellets; i++) {
    const a = p.aim + (Math.random() - .5) * w.spread;
    room.bullets.push({ x: p.x, y: p.y, dx: Math.cos(a), dy: Math.sin(a), left: w.range, speed: w.ammo === 'keskin' ? 2400 : 1300, dmg: w.dmg, team: p.team, owner: p.id });
  }
}
function startReload(p) {
  const w = WEAPONS[p.weapon];
  if (p.reload > 0 || p.owned[p.weapon] >= w.mag || p.ammo[w.ammo] <= 0) return;
  p.reload = w.reload;
}

function kill(room, victim, killer) {
  victim.dead = RESPAWN; victim.hp = 0; victim.action = null;
  const lost = victim.loot; victim.loot = 0;
  if (killer) killer.money += victim.team === 'thief' ? 600 + Math.floor(lost / 4) : 400;
  broadcast(room, { t: 'log', text: `${killer ? killer.name : '?'} ➜ ${victim.name} vuruldu` });
}

function moveBullets(room, dt) {
  room.bullets = room.bullets.filter(b => {
    let travel = Math.min(b.speed * dt, b.left);
    while (travel > 0) {                       // küçük adımlar: duvardan/oyuncudan atlamasın
      const s = Math.min(8, travel);
      b.x += b.dx * s; b.y += b.dy * s; b.left -= s; travel -= s;
      if (blocked(b.x, b.y, 2)) return false;
      for (const p of room.players.values()) {
        if (p.team === b.team || p.dead > 0 || p.jail > 0 || dist(p, b) > R + 2) continue;
        p.hp -= b.dmg;
        if (p.hp <= 0) kill(room, p, room.players.get(b.owner));
        return false;
      }
    }
    return b.left > 0;
  });
}

// E tuşu basılı tutulurken yapılan işler: soygun ve tutuklama
function interact(room, p, dt) {
  if (!p.keys.e) { p.action = null; return; }
  if (p.team === 'thief') {
    const i = MAP.buildings.findIndex((b, i) => room.cd[i] <= 0 && dist(p, b.door) < 55);
    const busy = [...room.players.values()].some(o => o !== p && o.action && o.action.type === 'rob' && o.action.id === i);
    if (i < 0 || busy) { p.action = null; return; }
    if (!p.action || p.action.id !== i) {
      p.action = { type: 'rob', id: i, t: 0, need: ROB_TIME };
      broadcast(room, { t: 'alert', id: i, text: `🚨 SOYGUN: ${MAP.buildings[i].name}` }, 'police');
    }
    p.action.t += dt;
    if (p.action.t >= ROB_TIME) {
      const b = MAP.buildings[i];
      p.loot += b.loot; room.cd[i] = ROB_COOLDOWN; p.action = null;
      send(p, { t: 'log', text: `$${b.loot} çaldın! Parayı sığınağa götür.` });
    }
  } else {
    const target = [...room.players.values()].find(o => o.team === 'thief' && o.dead <= 0 && o.jail <= 0 && dist(p, o) < 50);
    if (!target) { p.action = null; return; }
    if (!p.action || p.action.id !== target.id) p.action = { type: 'arrest', id: target.id, t: 0, need: ARREST_TIME };
    p.action.t += dt;
    if (p.action.t >= ARREST_TIME) {
      p.money += 1000 + Math.floor(target.loot / 2);
      Object.assign(target, { jail: JAIL_TIME, loot: 0, action: null, hp: 100, x: MAP.station.door.x, y: MAP.station.door.y });
      p.action = null;
      broadcast(room, { t: 'log', text: `🔒 ${p.name}, ${target.name} adlı hırsızı tutukladı` });
    }
  }
}

function update(room, dt) {
  if (room.over > 0) { room.over -= dt; if (room.over <= 0) resetMatch(room); return; }
  const teams = new Set([...room.players.values()].map(p => p.team));
  if (teams.size === 2) room.time -= dt;       // süre iki takım da varken akar
  room.restock -= dt;
  if (room.restock <= 0) { room.restock = RESTOCK; room.stock = freshStock(); broadcast(room, { t: 'log', text: '📦 Silahçılar yenilendi!' }); }
  room.cd = room.cd.map(c => Math.max(0, c - dt));

  for (const p of room.players.values()) {
    p.cool = Math.max(0, p.cool - dt);
    if (p.dead > 0) { p.dead -= dt; if (p.dead <= 0) spawn(p); continue; }
    if (p.jail > 0) { p.jail -= dt; if (p.jail <= 0) spawn(p); continue; }
    if (p.reload > 0) {
      p.reload -= dt;
      if (p.reload <= 0) {
        const w = WEAPONS[p.weapon];
        const take = Math.min(w.mag - p.owned[p.weapon], p.ammo[w.ammo]);
        p.owned[p.weapon] += take; p.ammo[w.ammo] -= take;
      }
    }
    let dx = (p.keys.d ? 1 : 0) - (p.keys.a ? 1 : 0), dy = (p.keys.s ? 1 : 0) - (p.keys.w ? 1 : 0);
    if (dx || dy) {
      const len = Math.hypot(dx, dy), step = SPEED * dt / len;
      if (!blocked(p.x + dx * step, p.y, R)) p.x += dx * step;
      if (!blocked(p.x, p.y + dy * step, R)) p.y += dy * step;
      p.action = null;
    }
    if (p.fire && (WEAPONS[p.weapon].auto || p.clicked)) shoot(room, p);
    p.clicked = false;
    interact(room, p, dt);
    if (p.team === 'thief' && p.loot > 0 && dist(p, MAP.hideout.door) < 70) {
      room.banked += p.loot; p.money += p.loot;
      broadcast(room, { t: 'log', text: `💰 ${p.name} sığınağa $${p.loot} getirdi` });
      p.loot = 0;
    }
    if (p.team === 'police') { p.pay = (p.pay || 0) + dt; if (p.pay >= 10) { p.pay = 0; p.money += 1000; } } // maaş
  }
  moveBullets(room, dt);
  if (room.banked >= TARGET || room.time <= 0) {
    room.over = 10;
    broadcast(room, { t: 'over', winner: room.banked >= TARGET ? 'HIRSIZLAR KAZANDI!' : 'POLİSLER KAZANDI!' });
  }
}

function buy(room, p, kind, id) {
  const s = nearShop(p);
  if (s < 0 || p.dead > 0 || p.jail > 0 || room.over > 0) return;
  const st = room.stock[s];
  if (kind === 'weapon') {
    const w = WEAPONS[id];
    if (!w || p.owned[id] !== undefined || st.w[id] <= 0 || p.money < w.price) return;
    p.money -= w.price; st.w[id]--; p.owned[id] = 0; p.weapon = id; p.reload = 0; startReload(p);
  } else if (kind === 'ammo' && Object.hasOwn(AMMO, id)) {
    const a = AMMO[id];
    if (st.a[id] <= 0 || p.money < a.price) return;
    p.money -= a.price; st.a[id]--; p.ammo[id] += a.pack;
    if (p.owned[p.weapon] === 0) startReload(p);
  }
}

function onMessage(client, m) {
  if (!client.player) {
    if (m.t !== 'join' || !['police', 'thief'].includes(m.team)) return;
    const code = String(m.room || 'genel').trim().toLowerCase().slice(0, 12) || 'genel';
    if (!rooms.has(code)) rooms.set(code, newRoom());
    const room = rooms.get(code);
    if (room.players.size >= 16) return client.ws.send(JSON.stringify({ t: 'full' }));
    const p = { id: nextId++, ws: client.ws, name: String(m.name || 'Oyuncu').slice(0, 14), team: m.team, keys: {}, aim: 0 };
    resetPlayer(p);
    room.players.set(p.id, p);
    client.player = p; client.room = room; client.code = code;
    return send(p, { t: 'init', id: p.id, map: MAP, weapons: WEAPONS, ammo: AMMO, target: TARGET, room: code });
  }
  const p = client.player, room = client.room;
  if (m.t === 'input') {
    const k = m.keys || {};
    p.keys = { w: !!k.w, a: !!k.a, s: !!k.s, d: !!k.d, e: !!k.e };
    if (Number.isFinite(m.aim)) p.aim = m.aim;
    if (m.fire && !p.fire) p.clicked = true;
    p.fire = !!m.fire;
  } else if (m.t === 'weapon' && Number.isInteger(m.id) && p.owned[m.id] !== undefined && m.id !== p.weapon) {
    p.weapon = m.id; p.reload = 0; p.cool = Math.max(p.cool, .3);
  } else if (m.t === 'reload') startReload(p);
  else if (m.t === 'buy') buy(room, p, m.kind, m.id);
  else if (m.t === 'chat') {
    const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const now = Date.now();
    if (!text || now - (p.lastChat || 0) < 700) return;   // spam koruması
    p.lastChat = now;
    const all = !!m.all;
    broadcast(room, { t: 'chat', name: p.name, team: p.team, all, text }, all ? null : p.team);
  }
}

function snapshot(room) {
  const list = [...room.players.values()];
  const bullets = room.bullets.map(b => [Math.round(b.x), Math.round(b.y), b.dx, b.dy]);
  for (const me of list) {
    // Hırsızlar polisleri, polisler hırsızları mini haritada görmez (ekran çizimi için konum gönderilir)
    send(me, {
      t: 'state', time: room.time, banked: room.banked, restock: room.restock, cd: room.cd.map(Math.ceil), bullets,
      players: list.map(p => ({ id: p.id, name: p.name, team: p.team, x: Math.round(p.x), y: Math.round(p.y), aim: p.aim, hp: p.hp, dead: p.dead > 0, jail: p.jail > 0, bag: p.loot > 0 })),
      me: { hp: me.hp, money: me.money, loot: me.loot, weapon: me.weapon, owned: me.owned, ammo: me.ammo, reload: me.reload, dead: me.dead, jail: me.jail, action: me.action, shop: nearShop(me) },
      stock: room.stock,
    });
  }
}

// ---------- HTTP + WEBSOCKET ----------
const FILES = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/game.js': ['game.js', 'text/javascript'] };
const server = http.createServer((req, res) => {
  const f = FILES[req.url.split('?')[0]];
  if (!f) { res.writeHead(404); return res.end('Bulunamadi'); }
  fs.readFile(path.join(__dirname, 'public', f[0]), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Hata'); }
    res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8' }); res.end(data);
  });
});

function frame(data, opcode = 1) {
  const len = data.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, data]);
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const client = { ws: { send: s => { if (socket.writable && socket.writableLength < 1e6) socket.write(frame(Buffer.from(s))); } } };
  let buf = Buffer.alloc(0);
  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const op = buf[0] & 15; let len = buf[1] & 127, off = 2;
      if (!(buf[1] & 128) || len === 127) return socket.destroy();
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      if (len > 4096) return socket.destroy();
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) return socket.end(frame(Buffer.alloc(0), 8));
      if (op === 9) socket.write(frame(data, 10));
      if (op === 1) { try { const m = JSON.parse(data); if (m) onMessage(client, m); } catch (e) { console.error(e.message); } }
    }
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', () => {
    if (!client.player) return;
    client.room.players.delete(client.player.id);
    if (!client.room.players.size) rooms.delete(client.code);
  });
});

let last = Date.now(), ticks = 0;
setInterval(() => {
  const now = Date.now(), dt = Math.min((now - last) / 1000, .1); last = now; ticks++;
  rooms.forEach(room => { update(room, dt); if (ticks % 2 === 0) snapshot(room); });
}, 1000 / 40);

server.listen(PORT, () => console.log(`Oyun hazır: http://localhost:${PORT}`));
