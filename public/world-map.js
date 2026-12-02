(() => {
  'use strict';
  const canvas = document.getElementById('worldCanvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const rooms = [
    { id: 'oficina', x: 12, y: 15, w: 254, h: 106, door: 140, wall: '#477065', floor: '#d9caab', tile: '#cabe9f', name: 'OFICINA' },
    { id: 'deposito', x: 280, y: 15, w: 148, h: 106, door: 350, wall: '#426b67', floor: '#b7ccba', tile: '#a6c0ab', name: 'DEPÓSITO' },
    { id: 'tiendas', x: 12, y: 149, w: 197, h: 103, door: 107, wall: '#a55f4b', floor: '#e3b495', tile: '#d5a788', name: 'TIENDAS' },
    { id: 'caja', x: 224, y: 149, w: 204, h: 103, door: 315, wall: '#5d725a', floor: '#d5d8a5', tile: '#c6c992', name: 'CAJA' }
  ];
  const staff = [
    { id: 'adri', x: 66, y: 99, hair: '#583b38', skin: '#f0be94', shirt: '#ce6b8a', style: 'bun' },
    { id: 'matias', x: 141, y: 99, hair: '#46382e', skin: '#da9e75', shirt: '#538ec7', style: 'beard' },
    { id: 'giuliano', x: 214, y: 99, hair: '#46302f', skin: '#eebe93', shirt: '#d9a448', style: 'fringe' }
  ];
  const destinations = { oficina: [218, 134], adri: [66, 111], matias: [141, 111], giuliano: [214, 111],
    deposito: [350, 109], tiendas: [107, 228], caja: [315, 228] };
  const player = { x: 218, y: 134 };
  let selected = 'oficina';
  let path = [];
  let started = 0;
  let last = 0;
  let drawnAt = 0;
  let frameId = 0;
  let workloads = {};
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const label = (text, x, y, color, size = 7) => {
    ctx.font = 'bold ' + size + 'px monospace';
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.fillText(text, x, y);
  };
  const inside = (x, y, r) => x > r.x + 6 && x < r.x + r.w - 6 && y > r.y + 9 && y < r.y + r.h - 6;
  const roomAt = (x, y) => rooms.find(r => inside(x, y, r));
  const walkwayAt = (x, y) => x > 18 && x < 421 && y >= 115 && y <= 154;

  function box(x, y, w = 15, h = 12) {
    rect(x, y + h - 1, w + 2, 3, '#2f3b3266');
    rect(x, y, w, h, '#714d3c');
    rect(x + 1, y + 1, w - 2, h - 2, '#bd8250');
    rect(x + 1, y + 1, w - 2, 4, '#dda96c');
    rect(x + Math.floor(w / 2) - 1, y, 3, 7, '#f2ca82');
    rect(x + 2, y + h - 4, 3, 1, '#764d3d');
  }

  function plant(x, y) {
    rect(x - 5, y + 6, 13, 3, '#263a3070');
    rect(x - 4, y + 1, 10, 7, '#895f49');
    rect(x - 5, y, 12, 3, '#bd885c');
    rect(x - 1, y - 10, 3, 12, '#39634c');
    rect(x - 6, y - 9, 8, 4, '#4d8458');
    rect(x + 1, y - 12, 6, 5, '#6b9b65');
    rect(x - 4, y - 4, 9, 4, '#45754e');
  }

  function building(room) {
    const { x, y, w, h, door, wall, floor, tile, name } = room;
    rect(x - 2, y + 4, w + 6, h + 4, '#31483b65');
    rect(x, y, w, h, '#30433b');
    rect(x + 4, y + 8, w - 8, h - 12, floor);
    for (let line = y + 23; line < y + h - 4; line += 12) rect(x + 4, line, w - 8, 1, tile);
    for (let col = x + 20; col < x + w - 4; col += 16) rect(col, y + 9, 1, h - 13, tile);
    rect(x + 4, y + 2, w - 8, 10, wall);
    rect(x + 4, y + 2, w - 8, 2, '#f1f3d480');
    rect(x + 4, y + 12, w - 8, 3, '#43534d40');
    rect(x + 2, y + 3, 3, h - 6, wall);
    rect(x + w - 5, y + 3, 3, h - 6, wall);
    const doorY = y < 100 ? y + h - 5 : y;
    rect(door - 12, doorY, 24, 6, '#e5d8b6');
    rect(door - 12, doorY, 2, 6, wall);
    rect(door + 10, doorY, 2, 6, wall);
    rect(x + 10, y + 5, name.length * 5 + 5, 11, '#203e35');
    label(name, x + 13, y + 7, '#e9eacb');
  }

  function desk(x, y, color) {
    rect(x - 3, y + 6, 48, 25, '#785b4250');
    rect(x, y, 44, 23, '#744b3c');
    rect(x + 2, y + 2, 40, 16, '#b9855e');
    rect(x + 2, y + 2, 40, 3, '#ddb086');
    rect(x + 3, y + 25, 4, 6, '#775440');
    rect(x + 36, y + 25, 4, 6, '#775440');
    rect(x + 12, y - 5, 17, 14, '#263b37');
    rect(x + 14, y - 3, 13, 9, color);
    rect(x + 15, y - 1, 8, 1, '#f5f2d1');
    rect(x + 15, y + 2, 5, 1, '#f5f2d1');
    rect(x + 19, y + 9, 4, 3, '#3b4e47');
    rect(x + 13, y + 13, 14, 3, '#5b5142');
    rect(x + 32, y + 10, 6, 6, '#f4e6cb');
  }

  function shelf(x, y, w, product) {
    rect(x, y + 5, w + 2, 26, '#34484655');
    rect(x, y, w, 25, '#734e3c');
    rect(x + 2, y + 2, w - 4, 20, '#a17351');
    for (let col = x + 5, index = 0; col < x + w - 8; col += 11, index++) {
      if (!product) box(col, y + 5, 9, 13);
      else {
        const colors = ['#e8f5ca', '#dc8d86', '#c0a5e2', '#7aafa4'];
        rect(col, y + 7, 6, 13, '#4a6654');
        rect(col + 1, y + 8, 4, 10, colors[index % colors.length]);
        rect(col + 1, y + 11, 4, 2, '#fff8e9');
        rect(col + 2, y + 5, 3, 3, '#faf0df');
      }
    }
    rect(x, y + 21, w, 4, '#624d3d');
    rect(x + 1, y + 21, w - 2, 1, '#d8ac7d');
  }

  function actor({ x, y, hair, skin, shirt, style }, frame, mascot = false) {
    const bob = frame ? 1 : 0;
    x = Math.round(x);
    y = Math.round(y);
    rect(x - 7, y + 1, 14, 3, '#30463957');
    rect(x - 5, y - 4, 4, frame ? 6 : 5, '#354942');
    rect(x + 1, y - 4, 4, frame ? 5 : 6, '#354942');
    rect(x - 6, y - 11 + bob, 12, 8, shirt);
    rect(x - 8, y - 9 + bob, 2, 5, skin);
    rect(x + 6, y - 9 + bob, 2, 5, skin);
    rect(x - 5, y - 20 + bob, 10, 10, skin);
    rect(x - 5, y - 22 + bob, 10, 4, hair);
    rect(x - 6, y - 20 + bob, 2, 5, hair);
    rect(x - 3, y - 16 + bob, 1, 2, '#38433a');
    rect(x + 2, y - 16 + bob, 1, 2, '#38433a');
    if (style === 'bun') {
      rect(x - 1, y - 25 + bob, 5, 3, hair);
      rect(x + 4, y - 18 + bob, 2, 6, hair);
    } else if (style === 'beard') {
      rect(x - 4, y - 12 + bob, 8, 2, hair);
    } else if (style === 'fringe') {
      rect(x, y - 23 + bob, 5, 4, hair);
    }
    if (mascot) {
      rect(x - 2, y - 8 + bob, 4, 3, '#e7f9cd');
      rect(x - 2, y - 27, 4, 2, '#365d43');
      rect(x - 1, y - 25, 2, 1, '#365d43');
    }
  }

  function decorate() {
    rect(0, 0, 440, 268, '#abc79a');
    for (let y = 3; y < 268; y += 7) {
      for (let x = y % 4; x < 440; x += 9) {
        const pattern = (x * 17 + y * 21) % 13;
        if (pattern < 5) rect(x, y, pattern % 2 + 1, 2, pattern < 2 ? '#91b184' : '#bfd3a7');
      }
    }
    rect(16, 123, 408, 23, '#94a68a');
    rect(16, 125, 408, 19, '#ded6b4');
    for (let x = 19; x < 424; x += 10) {
      rect(x, 125 + x % 3, 1, 8, '#c5bda0');
      rect(x + 5, 135, 1, 9, '#c5bda0');
    }
    for (const room of rooms) building(room);

    desk(45, 56, '#8caf92');
    desk(119, 56, '#91b9c4');
    desk(193, 56, '#cfb57d');
    for (const x of [32, 103, 178, 249]) plant(x, 107);
    for (const x of [37, 98, 168, 235]) rect(x, 34, 13, 5, '#e2e8cb');

    shelf(296, 48, 52, false);
    shelf(363, 48, 51, true);
    box(296, 89, 20, 16);
    box(309, 82, 15, 12);
    box(390, 92, 19, 13);
    rect(337, 86, 29, 17, '#857650');
    rect(339, 88, 25, 12, '#d2b67e');
    box(343, 82, 10, 11);
    box(355, 83, 8, 10);

    rect(22, 175, 175, 8, '#955540');
    for (let x = 23; x < 194; x += 12) rect(x, 174, 6, 6, '#f2c89a');
    shelf(27, 197, 70, true);
    shelf(120, 197, 72, true);
    plant(26, 235);
    plant(192, 235);

    desk(285, 193, '#93b689');
    plant(243, 226);
    plant(411, 226);
    rect(358, 171, 34, 35, '#455f55');
    rect(360, 173, 29, 30, '#829a86');
    rect(363, 175, 23, 26, '#aec3a7');
    rect(366, 180, 16, 16, '#5d7f72');
    rect(369, 183, 10, 10, '#a8b399');
    rect(373, 181, 2, 14, '#ead6a1');
    rect(367, 187, 14, 2, '#ead6a1');
    rect(242, 164, 21, 9, '#a8b58d');
    rect(275, 164, 11, 9, '#a8b58d');
  }

  const scenery = document.createElement('canvas');
  scenery.width = 440;
  scenery.height = 268;
  const background = scenery.getContext('2d');
  ctx.scale(2, 2);
  decorate();
  background.drawImage(canvas, 0, 0, 440, 268);

  function draw(now = 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scenery, 0, 0);
    const time = now - started;
    for (const [i, member] of staff.entries()) {
      const working = !motion.matches && Math.floor(time / 540 + i) % 4 === 0;
      if (selected === member.id) {
        rect(member.x - 10, member.y + 4, 20, 2, '#356449');
        rect(member.x - 8, member.y + 6, 16, 1, '#f7e19f');
      }
      actor(member, working);
      if (workloads[member.id]) {
        rect(member.x + 7, member.y - 25, 5, 5, '#6f593e');
        rect(member.x + 8, member.y - 24, 3, 3, '#f1cd78');
      }
    }
    const [targetX, targetY] = path.at(-1) || [];
    if (targetX !== undefined) {
      rect(targetX - 3, targetY, 7, 1, '#417356');
      rect(targetX, targetY - 3, 1, 7, '#417356');
    }
    actor({ ...player, skin: '#efd4ac', hair: '#3f6550', shirt: '#31805a' },
      path.length && Math.floor(time / 105) % 2 === 0, true);
  }

  function tick(now) {
    started ||= now;
    const elapsed = Math.min(38, now - (last || now));
    last = now;
    const moving = path.length > 0;
    if (moving) {
      const [x, y] = path[0];
      const dx = x - player.x, dy = y - player.y;
      const distance = Math.hypot(dx, dy);
      const stride = elapsed / 7;
      if (distance <= stride) {
        player.x = x;
        player.y = y;
        path.shift();
      } else {
        player.x += dx * stride / distance;
        player.y += dy * stride / distance;
      }
    }
    if (moving || now - drawnAt >= 140) {
      draw(now);
      drawnAt = now;
    }
    frameId = requestAnimationFrame(tick);
  }

  function moveTo(x, y) {
    if (motion.matches) {
      path = [];
      player.x = x;
      player.y = y;
      draw();
      return;
    }
    const start = roomAt(player.x, player.y);
    const end = roomAt(x, y);
    const corridor = 134;
    path = start === end ? [[x, y]] : [
      ...(start ? [[start.door, player.y], [start.door, corridor]] : [[player.x, corridor]]),
      ...(end ? [[end.door, corridor], [end.door, y]] : []),
      [x, y]
    ];
  }

  function choose(zone) {
    selected = zone;
    moveTo(...destinations[zone]);
    draw();
  }

  canvas.addEventListener('pointerup', event => {
    const bounds = canvas.getBoundingClientRect();
    const x = Math.round((event.clientX - bounds.left) * 440 / bounds.width);
    const y = Math.round((event.clientY - bounds.top) * 268 / bounds.height);
    const person = staff.find(row => Math.abs(row.x - x) < 14 && y >= row.y - 24 && y <= row.y + 3);
    const room = roomAt(x, y);
    if (person || (room && room.id !== 'oficina')) {
      canvas.dispatchEvent(new CustomEvent('world:open', { detail: person?.id || room.id }));
    } else if (room || walkwayAt(x, y)) moveTo(x, y);
  });

  const directions = { ArrowUp: [0, -5], ArrowDown: [0, 5], ArrowLeft: [-5, 0], ArrowRight: [5, 0] };
  canvas.addEventListener('keydown', event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    const [dx, dy] = directions[event.key];
    const x = player.x + dx, y = player.y + dy;
    if (roomAt(x, y) || walkwayAt(x, y)) {
      path = [];
      player.x = x;
      player.y = y;
      draw();
    }
  });

  function start() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    if (!motion.matches && !document.hidden) frameId = requestAnimationFrame(tick);
    else draw();
  }

  motion.addEventListener('change', start);
  document.addEventListener('visibilitychange', start);
  window.PurWorldMap = { choose, setWorkloads(data) { workloads = data; draw(); } };
  start();
})();
