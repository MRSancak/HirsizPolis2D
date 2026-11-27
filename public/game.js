const $ = id => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d');
let ws, info, S, myId, shopOpen = false, alerts = {}, mouse = { x: 0, y: 0 }, fire = false, keys = {};
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const send = m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const mmss = t => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
const me = () => S.players.find(p => p.id === myId);

document.querySelectorAll('.teams button').forEach(btn => btn.onclick = () => {
  if (ws && ws.readyState < 2) return;
  $('msg').textContent = 'Bağlanıyor...';
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => send({ t: 'join', name: $('name').value.trim() || 'Oyuncu', room: $('room').value, team: btn.dataset.team });
  ws.onclose = () => {
    $('game').hidden = true; $('menu').hidden = false; S = null;
    if ($('msg').textContent !== 'Oda dolu!') $('msg').textContent = 'Bağlantı yok. Sunucu çalışıyor mu? (node server.js)';
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'init') { info = m; myId = m.id; alerts = {}; shopOpen = false; $('log').innerHTML = ''; $('menu').hidden = true; $('game').hidden = false; resize(); }
    else if (m.t === 'state') { S = m; hud(); }
    else if (m.t === 'full') { $('msg').textContent = 'Oda dolu!'; ws.close(); }
    else if (m.t === 'chat') chatMsg(m);
    else if (m.t === 'log') log(m.text);
    else if (m.t === 'alert') { alerts[m.id] = Date.now() + 20000; log(m.text); flash(m.text); }
    else if (m.t === 'over') { $('banner').textContent = m.winner; $('banner').hidden = false; alerts = {}; setTimeout(() => $('banner').hidden = true, 10000); }
  };
});

function log(text) {
  const d = document.createElement('div'); d.textContent = text; $('log').append(d);
  if ($('log').children.length > 6) $('log').firstChild.remove();
  setTimeout(() => d.remove(), 8000);
}
let flashTimer;
function flash(text) { $('alert').textContent = text; $('alert').hidden = false; clearTimeout(flashTimer); flashTimer = setTimeout(() => $('alert').hidden = true, 4000); }

// ---------- SOHBET ----------
let chatOpen = false, shiftDown = false;
function chatMode() { $('chatmode').textContent = shiftDown ? '🌐 HERKES' : '🛡 TAKIM'; $('chatbox').className = shiftDown ? 'all' : ''; }
function openChat() { chatOpen = true; keys = {}; fire = false; $('chatbox').hidden = false; chatMode(); $('chatinput').value = ''; setTimeout(() => $('chatinput').focus(), 0); $('chatlog').classList.add('open'); }
function closeChat() { chatOpen = false; $('chatbox').hidden = true; $('chatinput').blur(); $('chatlog').classList.remove('open'); }
function chatMsg(m) {
  const d = document.createElement('div');
  d.className = 'msg ' + (m.all ? 'pub' : 'tm');
  d.innerHTML = `<i>${m.all ? '[HERKES]' : '[TAKIM]'}</i> <b class="${m.team === 'police' ? 'blue' : 'red'}">${esc(m.name)}</b>: ${esc(m.text)}`;
  $('chatlog').append(d);
  while ($('chatlog').children.length > 8) $('chatlog').firstChild.remove();
  setTimeout(() => { d.classList.add('old'); setTimeout(() => d.remove(), 600); }, 12000);
}
$('chatinput').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Shift') { shiftDown = true; chatMode(); }
  if (e.key === 'Escape') return closeChat();
  if (e.key === 'Enter') {
    const text = $('chatinput').value.trim();
    if (text) send({ t: 'chat', text, all: e.shiftKey || shiftDown });
    closeChat();
  }
});
$('chatinput').addEventListener('keyup', e => { e.stopPropagation(); if (e.key === 'Shift') { shiftDown = false; chatMode(); } });
$('chatinput').addEventListener('blur', () => { if (chatOpen) closeChat(); });

// ---------- KONTROLLER (e.code: klavye dilinden bağımsız) ----------
const KEYMAP = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', ArrowUp: 'w', ArrowLeft: 'a', ArrowDown: 's', ArrowRight: 'd', KeyE: 'e' };
addEventListener('keydown', e => { if (e.key === 'Shift') { shiftDown = true; if (chatOpen) chatMode(); } });
addEventListener('keyup', e => { if (e.key === 'Shift') { shiftDown = false; if (chatOpen) chatMode(); } });
addEventListener('keydown', e => {
  if (!S || $('game').hidden || chatOpen) return;
  if (e.code === 'KeyT' && !e.repeat) { e.preventDefault(); shiftDown = e.shiftKey; return openChat(); }
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (e.code === 'KeyR') send({ t: 'reload' });
  if (e.code === 'KeyB') { shopOpen = !shopOpen && S.me.shop >= 0; shopHTML = ''; hud(); }
  if (e.code === 'Escape') { shopOpen = false; hud(); }
  const n = e.code.match(/^Digit([1-8])$/);
  if (n) send({ t: 'weapon', id: n[1] - 1 });
});
addEventListener('keyup', e => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener('blur', () => { keys = {}; fire = false; });
addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; });
view.addEventListener('mousedown', e => { if (e.button === 0 && !chatOpen) { fire = true; input(); } });
addEventListener('mouseup', () => { fire = false; });
view.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => {
  if (!S || shopOpen) return;
  const owned = Object.keys(S.me.owned).map(Number);
  send({ t: 'weapon', id: owned[(owned.indexOf(S.me.weapon) + (e.deltaY > 0 ? 1 : -1) + owned.length) % owned.length] });
});
function input() { if (S) send({ t: 'input', keys, fire, aim: Math.atan2(mouse.y - innerHeight / 2, mouse.x - innerWidth / 2) }); }
setInterval(input, 50);

$('shop').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.close) { shopOpen = false; return hud(); }
  send({ t: 'buy', kind: b.dataset.kind, id: b.dataset.kind === 'weapon' ? Number(b.dataset.id) : b.dataset.id });
});

// ---------- ARAYÜZ ----------
let shopHTML = '', gunsHTML = '';
function hud() {
  const m = S.me, w = info.weapons[m.weapon], police = me().team === 'police';
  $('top').innerHTML = `⏱ ${mmss(S.time)} &nbsp; 💰 $${S.banked} / $${info.target} &nbsp; 📦 Silahçı: ${mmss(S.restock)} &nbsp; Oda: ${esc(info.room)}
    &nbsp; <span class="blue">${S.players.filter(p => p.team === 'police').length}</span> - <span class="red">${S.players.filter(p => p.team === 'thief').length}</span>`;
  $('stats').innerHTML = `<b class="${police ? 'blue' : 'red'}">${police ? '👮 POLİS' : '🦹 HIRSIZ'}</b>
    <div class="bar"><i style="width:${Math.max(0, m.hp)}%"></i></div>
    Can: ${Math.max(0, Math.ceil(m.hp))} &nbsp; Para: $${m.money}${police ? '' : `<br>Çantadaki ganimet: <b>$${m.loot}</b>`}
    <br><b>${w.name}</b>: ${m.owned[m.weapon]} / ${m.ammo[w.ammo]} ${m.reload > 0 ? '⏳ dolduruluyor' : ''}`;
  const g = Object.keys(m.owned).map(i => `<div class="${+i === m.weapon ? 'on' : ''}">${+i + 1}. ${info.weapons[i].name}</div>`).join('') +
    '<hr>' + Object.entries(info.ammo).map(([k, a]) => `<div>${a.name}: ${m.ammo[k]}</div>`).join('');
  if (g !== gunsHTML) $('guns').innerHTML = gunsHTML = g;

  let hint = '';
  if (m.dead > 0) hint = `💀 Vuruldun. ${Math.ceil(m.dead)} sn sonra doğacaksın`;
  else if (m.jail > 0) hint = `🔒 Nezarettesin: ${Math.ceil(m.jail)} sn`;
  else if (m.action) hint = `${m.action.type === 'rob' ? 'Soygun yapılıyor' : 'Tutuklanıyor'}... %${Math.min(100, Math.floor(m.action.t / m.action.need * 100))}`;
  else if (m.shop >= 0) hint = 'B: Silahçı menüsü';
  else if (!police) {
    const p = me(), i = info.map.buildings.findIndex(b => Math.hypot(p.x - b.door.x, p.y - b.door.y) < 55);
    if (i >= 0) hint = S.cd[i] ? `Burası yeni soyuldu (${S.cd[i]} sn)` : `E basılı tut: ${info.map.buildings[i].name} soy ($${info.map.buildings[i].loot})`;
    else if (m.loot) hint = 'Parayı HIRSIZ SIĞINAĞINA götür!';
  }
  if (!m.dead && !m.jail && m.owned[m.weapon] === 0 && m.ammo[w.ammo] === 0 && !hint) hint = 'Mermin bitti! Silahçıdan al.';
  $('hint').textContent = hint; $('hint').hidden = !hint;

  if (m.shop < 0 || m.dead > 0 || m.jail > 0) shopOpen = false;
  $('shop').hidden = !shopOpen;
  if (!shopOpen) return;
  const st = S.stock[m.shop];
  const html = `<h2>${info.map.shops[m.shop].name}</h2><div>Paran: <b>$${m.money}</b> · Yenilenme: ${mmss(S.restock)} · <button data-close="1">Kapat (B)</button></div>
  <table><tr><th>Silah</th><th>Hasar</th><th>Menzil</th><th>Atış/sn</th><th>Şarjör</th><th>Stok</th><th></th></tr>
  ${info.weapons.map((w, i) => `<tr><td><b>${w.name}</b><br>${w.type}</td><td>${w.dmg}${w.pellets > 1 ? ' × ' + w.pellets : ''}</td><td>${w.range}</td><td>${w.rate}</td><td>${w.mag}</td><td>${st.w[i]}</td>
    <td><button data-kind="weapon" data-id="${i}" ${i in m.owned || !st.w[i] || m.money < w.price ? 'disabled' : ''}>${i in m.owned ? 'Sende var' : '$' + w.price}</button></td></tr>`).join('')}</table>
  <table><tr><th>Mermi</th><th>Paket</th><th>Stok</th><th>Sende</th><th></th></tr>
  ${Object.entries(info.ammo).map(([k, a]) => `<tr><td>${a.name}</td><td>${a.pack} adet</td><td>${st.a[k]}</td><td>${m.ammo[k]}</td>
    <td><button data-kind="ammo" data-id="${k}" ${!st.a[k] || m.money < a.price ? 'disabled' : ''}>$${a.price}</button></td></tr>`).join('')}</table>`;
  // sayaç her saniye değiştiği için yalnızca fark varsa yeniden çiz
  if (html !== shopHTML) $('shop').innerHTML = shopHTML = html;
}

// ---------- ÇİZİM ----------
function resize() { view.width = innerWidth; view.height = innerHeight; }
addEventListener('resize', resize);
const allBuildings = () => [
  ...info.map.buildings.map((b, i) => ({ ...b, color: '#8a7560', i })),
  ...info.map.shops.map(b => ({ ...b, color: '#3f7d46' })),
  { ...info.map.station, color: '#27559c' }, { ...info.map.hideout, color: '#7a2e2e' },
];

// parçacıklar, kamera yumuşatma, yürüme animasyonu
let parts = [], prevB = [], cam = null, lastT = performance.now(), hitFlash = {}, prevHp = {}, seen = {};
const spark = (x, y, n, col, sp = 160, life = .35) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.3, v = sp * (.3 + Math.random()); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, col, r: 1.5 + Math.random() * 2 }); } };
function trackBullets() {
  const cur = S.bullets, used = new Set();
  for (const pb of prevB) {            // eşleşmeyen eski mermi = isabet / bitti
    let ok = false;
    for (let i = 0; i < cur.length; i++) if (!used.has(i) && cur[i][2] === pb[2] && cur[i][3] === pb[3] && Math.hypot(cur[i][0] - pb[0], cur[i][1] - pb[1]) < 260) { used.add(i); ok = true; break; }
    if (!ok) spark(pb[0], pb[1], 7, '#ffd9a0');
  }
  cur.forEach((b, i) => { if (!used.has(i) && !prevB.some(pb => pb[2] === b[2] && pb[3] === b[3] && Math.hypot(b[0] - pb[0], b[1] - pb[1]) < 260)) spark(b[0], b[1], 5, '#fff3b0', 120, .15); });
  prevB = cur.map(b => b.slice());
  for (const o of S.players) {         // hasar alanda kırmızı flaş
    if (prevHp[o.id] !== undefined && o.hp < prevHp[o.id]) { hitFlash[o.id] = 1; spark(o.x, o.y, 8, '#ff4a4a', 140, .4); }
    prevHp[o.id] = o.hp;
  }
}
let lastS = null;
function draw() {
  requestAnimationFrame(draw);
  if (!S || $('game').hidden) return;
  const now = performance.now(), dt = Math.min(.05, (now - lastT) / 1000); lastT = now;
  if (S !== lastS) { lastS = S; trackBullets(); }
  const p = me(), map = info.map, police = p.team === 'police', T = now / 1000;
  if (!cam) cam = { x: p.x, y: p.y };
  cam.x += (p.x - cam.x) * Math.min(1, dt * 10); cam.y += (p.y - cam.y) * Math.min(1, dt * 10);
  const zoom = Math.max(.55, Math.min(1, innerWidth / 1300));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0d1016'; ctx.fillRect(0, 0, view.width, view.height);
  ctx.setTransform(zoom, 0, 0, zoom, view.width / 2 - cam.x * zoom, view.height / 2 - cam.y * zoom);
  // zemin
  const g = ctx.createLinearGradient(0, 0, map.w, map.h); g.addColorStop(0, '#4a4f58'); g.addColorStop(1, '#3b4048');
  ctx.fillStyle = g; ctx.fillRect(0, 0, map.w, map.h);
  ctx.fillStyle = '#ffffff06'; for (let x = 0; x < map.w; x += 80) for (let y = 0; y < map.h; y += 80) if (((x + y) / 80) % 2 === 0) ctx.fillRect(x, y, 80, 80);
  ctx.strokeStyle = '#e8d479'; ctx.globalAlpha = .75; ctx.lineWidth = 3; ctx.setLineDash([24, 22]); ctx.beginPath();
  for (let x = 65; x < map.w; x += 420) { ctx.moveTo(x, 0); ctx.lineTo(x, map.h); }
  for (let y = 65; y < map.h; y += 400) { ctx.moveTo(0, y); ctx.lineTo(map.w, y); }
  ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.strokeStyle = '#000'; ctx.lineWidth = 12; ctx.strokeRect(0, 0, map.w, map.h);
  ctx.textAlign = 'center';
  for (const b of allBuildings()) {
    ctx.fillStyle = '#0005'; ctx.fillRect(b.x + 10, b.y + 14, b.w + 24, b.h + 24);            // gölge
    ctx.fillStyle = '#9a9ea6'; ctx.fillRect(b.x - 12, b.y - 12, b.w + 24, b.h + 24);           // kaldırım
    const bg = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h); bg.addColorStop(0, b.color); bg.addColorStop(1, '#0006');
    ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = bg; ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = '#ffffff14'; ctx.fillRect(b.x, b.y, b.w, 10);
    ctx.strokeStyle = '#0007'; ctx.lineWidth = 6; ctx.strokeRect(b.x + 14, b.y + 14, b.w - 28, b.h - 28);
    ctx.fillStyle = '#ffe9a033';                                                                // pencereler
    for (let x = b.x + 30; x < b.x + b.w - 40; x += 46) { ctx.fillRect(x, b.y + 24, 22, 12); }
    ctx.shadowColor = '#000'; ctx.shadowBlur = 6; ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui'; ctx.fillText(b.name, b.x + b.w / 2, b.y + b.h / 2);
    if (b.loot) { ctx.font = '18px system-ui'; ctx.fillText(S.cd[b.i] ? `soyuldu (${S.cd[b.i]})` : `$${b.loot}`, b.x + b.w / 2, b.y + b.h / 2 + 30); }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#2b1d12'; ctx.fillRect(b.door.x - 26, b.y + b.h - 8, 52, 16);
    const live = b.loot && !S.cd[b.i], pulse = .5 + .5 * Math.sin(T * 4);                      // kapı nabzı
    ctx.fillStyle = live ? `rgba(255,213,74,${.25 + .35 * pulse})` : '#fff2';
    ctx.beginPath(); ctx.arc(b.door.x, b.door.y, live ? 20 + pulse * 6 : 22, 0, 7); ctx.fill();
  }
  // mermiler (parlama)
  ctx.lineCap = 'round';
  for (const [x, y, dx, dy] of S.bullets) {
    ctx.strokeStyle = '#ffb34733'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 34, y - dy * 34); ctx.stroke();
    ctx.strokeStyle = '#fff6c8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 20, y - dy * 20); ctx.stroke();
  }
  // oyuncular
  for (const o of S.players) {
    if (o.dead) continue;
    const s0 = seen[o.id] || (seen[o.id] = { x: o.x, y: o.y, ph: 0 });
    const mv = Math.hypot(o.x - s0.x, o.y - s0.y); s0.x = o.x; s0.y = o.y; s0.ph += mv * .05;
    const bob = Math.sin(s0.ph * 2) * Math.min(1, mv / 4) * 1.6, hf = hitFlash[o.id] || 0; hitFlash[o.id] = Math.max(0, hf - dt * 4);
    ctx.save(); ctx.translate(o.x, o.y);
    ctx.fillStyle = '#0006'; ctx.beginPath(); ctx.ellipse(3, 8, 16, 11, 0, 0, 7); ctx.fill();
    if (o.team === 'police') { ctx.fillStyle = `hsla(${Date.now() % 600 < 300 ? 220 : 0},90%,55%,.18)`; ctx.beginPath(); ctx.arc(0, 0, 24, 0, 7); ctx.fill(); }
    ctx.translate(0, bob);
    ctx.save(); ctx.rotate(o.aim); ctx.fillStyle = '#222'; ctx.fillRect(6, -4, 24, 8); ctx.fillStyle = '#555'; ctx.fillRect(6, -4, 24, 3); ctx.restore();
    const bodyG = ctx.createRadialGradient(-4, -4, 2, 0, 0, 15);
    bodyG.addColorStop(0, o.team === 'police' ? '#7db7ff' : '#ff8a8a'); bodyG.addColorStop(1, o.team === 'police' ? '#1f63c4' : '#b83232');
    ctx.fillStyle = hf > .3 ? '#fff' : bodyG; ctx.beginPath(); ctx.arc(0, 0, 14, 0, 7); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = o.id === myId ? '#fff' : '#000'; ctx.stroke();
    if (o.team === 'police') { ctx.fillStyle = '#12306a'; ctx.fillRect(-9, -3, 18, 6); } else { ctx.fillStyle = '#111'; ctx.fillRect(-9, -4, 18, 5); }   // şapka / maske
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4; ctx.font = 'bold 13px system-ui'; ctx.fillStyle = '#fff';
    ctx.fillText(`${o.jail ? '🔒 ' : ''}${o.bag ? '💰 ' : ''}${o.name}`, 0, -29); ctx.shadowBlur = 0;
    ctx.fillStyle = '#000a'; ctx.fillRect(-19, -24, 38, 6);
    ctx.fillStyle = o.hp > 50 ? '#4cd964' : o.hp > 25 ? '#ffcc33' : '#ff4a4a'; ctx.fillRect(-18, -23, 36 * Math.max(0, o.hp) / 100, 4);
    ctx.restore();
  }
  // parçacıklar
  parts = parts.filter(q => (q.life -= dt) > 0);
  for (const q of parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= .9; q.vy *= .9; ctx.globalAlpha = q.life / q.max; ctx.fillStyle = q.col; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
  // menzil göstergesi
  const range = info.weapons[S.me.weapon].range, a = Math.atan2(mouse.y - innerHeight / 2, mouse.x - innerWidth / 2);
  ctx.strokeStyle = '#fff3'; ctx.lineWidth = 2; ctx.setLineDash([4, 10]); ctx.beginPath();
  ctx.moveTo(p.x + Math.cos(a) * 34, p.y + Math.sin(a) * 34); ctx.lineTo(p.x + Math.cos(a) * range, p.y + Math.sin(a) * range); ctx.stroke(); ctx.setLineDash([]);
  // vignette + hasar kırmızısı
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const vg = ctx.createRadialGradient(view.width / 2, view.height / 2, view.height * .45, view.width / 2, view.height / 2, view.height * .95);
  vg.addColorStop(0, '#0000'); vg.addColorStop(1, '#000a'); ctx.fillStyle = vg; ctx.fillRect(0, 0, view.width, view.height);
  const hf = hitFlash[myId] || 0; if (hf > 0) { ctx.fillStyle = `rgba(255,0,0,${hf * .25})`; ctx.fillRect(0, 0, view.width, view.height); }
  drawMini(police);
}

function drawMini(police) {
  const s = mini.width / info.map.w;
  mctx.clearRect(0, 0, mini.width, mini.height);
  for (const b of allBuildings()) {
    mctx.fillStyle = b.color; mctx.fillRect(b.x * s, b.y * s, b.w * s, b.h * s);
  }
  mctx.textAlign = 'center'; mctx.font = 'bold 11px system-ui'; mctx.fillStyle = '#fff';
  info.map.shops.forEach(b => mctx.fillText('🔫', (b.x + b.w / 2) * s, (b.y + b.h / 2) * s + 4));
  for (const b of [info.map.station, info.map.hideout]) mctx.fillText(b === info.map.station ? '★' : '⌂', (b.x + b.w / 2) * s, (b.y + b.h / 2) * s + 4);
  if (police) for (const [i, until] of Object.entries(alerts)) {   // soygun bildirimi
    if (Date.now() > until) continue;
    const b = info.map.buildings[i];
    mctx.fillStyle = Date.now() % 600 < 300 ? '#ff1f1f' : '#ffd000';
    mctx.fillRect(b.x * s - 2, b.y * s - 2, b.w * s + 4, b.h * s + 4);
    mctx.fillStyle = '#000'; mctx.fillText('!', (b.x + b.w / 2) * s, (b.y + b.h / 2) * s + 4);
  }
  for (const o of S.players) {           // mini haritada sadece kendi takımın görünür
    if (o.team !== me().team || o.dead) continue;
    mctx.fillStyle = o.id === myId ? '#fff' : police ? '#6cf' : '#f88';
    mctx.beginPath(); mctx.arc(o.x * s, o.y * s, 3.5, 0, 7); mctx.fill();
  }
}
draw();
