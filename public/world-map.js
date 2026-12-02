(() => {
  'use strict';
  const canvas = document.getElementById('worldCanvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width / 2, height = canvas.height / 2, corridor = 154;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const rooms = [
    { id: 'oficina', x: 12, y: 15, w: 254, h: 106, door: 140, wall: '#477065', floor: '#d9caab', tile: '#cabe9f', name: 'OFICINA' },
    { id: 'deposito', x: 280, y: 15, w: 148, h: 106, door: 350, wall: '#426b67', floor: '#b7ccba', tile: '#a6c0ab', name: 'DEPÓSITO' },
    { id: 'fabrica', x: 12, y: 171, w: 102, h: 116, door: 64, wall: '#4c6c5c', floor: '#bbccae', tile: '#a6b998', name: 'FÁBRICA' },
    { id: 'tiendas', x: 124, y: 171, w: 92, h: 116, door: 168, wall: '#a55f4b', floor: '#e3b495', tile: '#d5a788', name: 'TIENDAS' },
    { id: 'marketing', x: 226, y: 171, w: 102, h: 116, door: 276, wall: '#766086', floor: '#d0bdd7', tile: '#bfafc6', name: 'MARKETING' },
    { id: 'caja', x: 338, y: 171, w: 90, h: 116, door: 382, wall: '#5d725a', floor: '#d5d8a5', tile: '#c6c992', name: 'CAJA' },
    { id: 'reuniones', x: 438, y: 171, w: 74, h: 116, door: 475, wall: '#796957', floor: '#e0cda2', tile: '#c6b890', name: 'REUNIONES' }
  ];
  const staff = [
    { id: 'adri', x: 66, y: 99, hair: '#aebbb5', skin: '#f0be94', shirt: '#52936b', style: 'bun' },
    { id: 'matias', x: 141, y: 99, hair: '#46382e', skin: '#da9e75', shirt: '#538ec7', style: 'beard' },
    { id: 'giuliano', x: 214, y: 99, hair: '#46302f', skin: '#eebe93', shirt: '#d9a448', style: 'fringe' }
  ];
  const destinations = { oficina: [218, corridor], adri: [66, 111], matias: [141, 111], giuliano: [214, 111],
    deposito: [350, 108], fabrica: [64, 247], tiendas: [168, 247], marketing: [276, 248], caja: [382, 248],
    reuniones: [475, 270] };
  const player = { x: 218, y: corridor };
  let selected = 'oficina';
  let path = [];
  let started = 0;
  let last = 0;
  let drawnAt = 0;
  let frameId = 0;
  let workloads = {};
  let inMeeting = false, meetingProgress = 0;
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const label = (text, x, y, color, size = 7) => {
    ctx.font = 'bold ' + size + 'px monospace';
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.fillText(text, x, y);
  };
  const inside = (x, y, r) => x > r.x + 6 && x < r.x + r.w - 6 && y > r.y + 9 && y < r.y + r.h - 6;
  const roomAt = (x, y) => rooms.find(r => inside(x, y, r));
  const walkwayAt = (x, y) => x > 18 && x < width - 10 && y >= 115 && y <= 179;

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

  function rack(x, y, w, product) {
    shelf(x, y, w, product);
    shelf(x, y + 22, w, product);
    rect(x - 2, y - 2, 3, 50, '#334f48');
    rect(x + w - 1, y - 2, 3, 50, '#334f48');
    rect(x - 2, y - 2, w + 4, 3, '#577367');
  }

  function tube(x, y) {
    rect(x, y, 12, 5, '#769282');
    rect(x + 1, y + 1, 9, 3, '#f3f4e0');
    rect(x + 4, y + 1, 3, 3, '#78b9a6');
    rect(x + 10, y + 1, 3, 3, '#d7e6c5');
  }

  function truck(x, y, angle, color) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    const westbound = angle === Math.PI;
    if (westbound) ctx.scale(-1, 1);
    else ctx.rotate(angle);
    rect(-23, -6, 47, 16, '#34423d66');
    rect(-22, -11, 30, 17, '#203f3d');
    rect(-21, -10, 28, 14, '#e6ead8');
    rect(-21, -10, 28, 4, '#fbf4dc');
    rect(-20, 0, 27, 3, '#6ba289');
    rect(7, -6, 14, 12, '#233d39');
    rect(8, -5, 12, 9, color);
    rect(13, -4, 4, 7, '#a6d1ce');
    rect(19, -2, 2, 3, '#eee4a6');
    rect(-17, 5, 6, 3, '#29413a');
    rect(12, 5, 6, 3, '#29413a');
    if (westbound) ctx.scale(-1, 1);
    label('PÜR', westbound ? 1 : -16, -7, '#315d4f', 7);
    ctx.restore();
  }

  function deliveries(time) {
    const phase = motion.matches ? .60 : (time % 17600) / 17600;
    if (phase < .47) truck(-26 + 376 * phase / .47, 138, 0, '#74a88c');
    else if (phase < .57) truck(350, 138 - 19 * (phase - .47) / .10, -Math.PI / 2, '#74a88c');
    else if (phase < .67) truck(350, 118, -Math.PI / 2, '#74a88c');
    else if (phase < .76) truck(350, 118 + 20 * (phase - .67) / .09, -Math.PI / 2, '#74a88c');
    else truck(350 + (width - 324) * (phase - .76) / .24, 138, 0, '#74a88c');
    const dispatch = motion.matches ? .53 : ((time + 6400) % 20400) / 20400;
    truck(width + 20 - (width + 47) * dispatch, 162, Math.PI, '#cc9e57');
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
      rect(x - 1, y - 25 + bob, 5, 3, '#fcfff5');
      rect(x + 4, y - 18 + bob, 2, 6, hair);
      rect(x - 6, y - 21 + bob, 9, 2, '#fcfff5');
      rect(x - 5, y - 19 + bob, 3, 4, '#f7faf4');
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
    rect(0, 0, width, height, '#abc79a');
    for (let y = 3; y < height; y += 7) {
      for (let x = y % 4; x < width; x += 9) {
        const pattern = (x * 17 + y * 21) % 13;
        if (pattern < 5) rect(x, y, pattern % 2 + 1, 2, pattern < 2 ? '#91b184' : '#bfd3a7');
      }
    }
    rect(0, 122, width, 51, '#4b5f58');
    rect(0, 124, width, 2, '#d1cba4');
    rect(0, 168, width, 3, '#c6caa5');
    for (let x = 4; x < width; x += 18) {
      rect(x, 151, 10, 2, '#bfc6a7');
    }
    for (const x of [64, 168, 276, 382, 475]) {
      rect(x - 10, 163, 20, 8, '#c5c4a5');
      for (let p = x - 9; p < x + 10; p += 4) rect(p, 164, 2, 4, '#e8e1bd');
    }
    for (const room of rooms) building(room);

    desk(45, 56, '#8caf92');
    desk(119, 56, '#91b9c4');
    desk(193, 56, '#cfb57d');
    for (const x of [32, 103, 178, 249]) plant(x, 107);
    for (const x of [37, 98, 168, 235]) rect(x, 34, 13, 5, '#e2e8cb');

    rack(292, 44, 45, false);
    rack(369, 44, 47, true);
    box(295, 94, 16, 11);
    box(401, 93, 14, 11);
    rect(340, 88, 23, 30, '#c9be95');
    rect(340, 89, 2, 28, '#e4d283');
    rect(361, 89, 2, 28, '#e4d283');
    box(344, 92, 13, 10);

    rect(22, 206, 80, 17, '#405953');
    rect(23, 210, 78, 9, '#739483');
    for (let x = 24; x < 99; x += 6) rect(x, 210, 1, 9, '#557469');
    rect(42, 195, 23, 15, '#3e6c60');
    rect(45, 197, 17, 7, '#a9d3ae');
    rect(49, 205, 8, 6, '#e0d6ac');
    box(86, 231, 16, 14);
    plant(26, 250);

    rect(134, 200, 72, 8, '#955540');
    for (let x = 134; x < 204; x += 10) rect(x, 200, 5, 6, '#f2c89a');
    shelf(137, 217, 65, true);
    plant(197, 250);

    desk(241, 214, '#b798c4');
    rect(295, 205, 20, 19, '#745c86');
    rect(297, 207, 16, 12, '#e9d4eb');
    rect(298, 212, 14, 4, '#bb90c7');
    rect(303, 223, 3, 9, '#65566f');
    plant(313, 245);

    desk(348, 227, '#93b689');
    rect(390, 194, 26, 28, '#455f55');
    rect(392, 196, 22, 24, '#829a86');
    rect(395, 199, 16, 18, '#aec3a7');
    rect(397, 202, 12, 12, '#5d7f72');
    rect(402, 201, 2, 14, '#ead6a1');
    rect(397, 207, 12, 2, '#ead6a1');
    plant(409, 250);

    rect(454, 216, 41, 22, '#775640');
    rect(456, 217, 37, 16, '#bb915e');
    for (const x of [457, 471, 485]) {
      rect(x, 240, 8, 6, '#667d70');
      rect(x, 209, 8, 5, '#667d70');
    }
    rect(451, 194, 39, 10, '#627e76');
    rect(453, 196, 35, 6, '#e8efda');
    rect(466, 223, 12, 5, '#f6ead2');
    plant(501, 261);
    for (const x of [453, 482, 503]) plant(x, 75 + x % 23);
  }

  const scenery = document.createElement('canvas');
  scenery.width = width;
  scenery.height = height;
  const background = scenery.getContext('2d');
  ctx.scale(2, 2);
  decorate();
  background.drawImage(canvas, 0, 0, width, height);

  function staffSpot(member, index) {
    const endX = 458 + index * 16;
    const trail = [[member.x, member.y], [140, 111], [140, 151-index*2],
      [475+index*2, 151-index*2], [475+index*2, 202], [endX, 204]];
    const distances = trail.slice(1).map(([x,y], i) => Math.hypot(x-trail[i][0], y-trail[i][1]));
    let remaining = meetingProgress * distances.reduce((sum,value) => sum+value,0);
    for (const [i, distance] of distances.entries()) {
      if (remaining <= distance) {
        const [x,y] = trail[i], [nextX,nextY] = trail[i+1];
        const t = remaining / distance;
        return { ...member, x: x+(nextX-x)*t, y: y+(nextY-y)*t };
      }
      remaining -= distance;
    }
    return { ...member, x: endX, y: 204 };
  }

  function draw(now = performance.now()) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scenery, 0, 0);
    const time = Math.max(0, now - (started || now));
    const conveyor = motion.matches ? 5 : Math.floor(time / 118) % 18;
    for (let x = 24 + conveyor; x < 88; x += 18) tube(x, 212);
    deliveries(time);
    for (const [i, person] of staff.entries()) {
      const member = staffSpot(person, i);
      const walking = meetingProgress > 0 && meetingProgress < 1;
      const working = !motion.matches && (walking ? Math.floor(time / 105 + i) % 2 === 0 : Math.floor(time / 540 + i) % 4 === 0);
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
    meetingProgress = Math.max(0, Math.min(1, meetingProgress + (inMeeting ? 1 : -1) * elapsed / 4400));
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
    if (moving || now - drawnAt >= 40) {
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
    const x = Math.round((event.clientX - bounds.left) * width / bounds.width);
    const y = Math.round((event.clientY - bounds.top) * height / bounds.height);
    const person = staff.map(staffSpot).find(row => Math.abs(row.x - x) < 14 && y >= row.y - 24 && y <= row.y + 3);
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
    else {
      if (motion.matches) meetingProgress = inMeeting ? 1 : 0;
      draw();
    }
  }

  motion.addEventListener('change', start);
  document.addEventListener('visibilitychange', start);
  window.PurWorldMap = {
    choose,
    setWorkloads(data) { workloads = data; draw(); },
    setMeeting(active) {
      if (inMeeting === active) return;
      inMeeting = active;
      if (motion.matches) { meetingProgress = active ? 1 : 0; draw(); }
    }
  };
  start();
})();
