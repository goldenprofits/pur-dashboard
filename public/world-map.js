(() => {
  'use strict';
  const canvas = document.getElementById('worldCanvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const width = canvas.width / 2, height = canvas.height / 2;
  const road = 202, promenade = 337;
  const rooms = [
    { id: 'legales', bounds: [50, 51, 153, 63], door: 104, approach: [[104, 120], [128, 120]], pin: [128, 111], stop: [128, 104] },
    { id: 'oficina', bounds: [39, 114, 169, 61], door: 126 },
    { id: 'deposito', bounds: [219, 33, 175, 148], door: 302, pin: [302, 157], stop: [302, 178] },
    { id: 'reuniones', bounds: [395, 51, 165, 124], door: 469, pin: [469, 167], stop: [470, 158] },
    { id: 'fabrica', bounds: [11, 215, 147, 107], pin: [88, 330] },
    { id: 'tiendas', bounds: [160, 216, 102, 106], pin: [208, 330] },
    { id: 'marketing', bounds: [265, 219, 96, 103], pin: [315, 330] },
    { id: 'tesoreria', bounds: [363, 219, 90, 105], pin: [408, 330] },
    { id: 'importaciones', bounds: [454, 218, 131, 108], pin: [522, 330] }
  ];
  const people = [
    { id: 'adri', x: 78, y: 158, color: '#397a57', light: '#84af86', skin: '#e9b895', hair: '#727b72', white: true },
    { id: 'matias', x: 126, y: 158, color: '#345e86', light: '#71a4c5', skin: '#d3a284', hair: '#45332a' },
    { id: 'giuliano', x: 174, y: 158, color: '#ac712c', light: '#eabe65', skin: '#e7b48e', hair: '#463129' }
  ];
  const points = { oficina: [239, road] };
  for (const room of rooms.filter(row => row.pin)) points[room.id] = room.stop || [room.pin[0], promenade];
  for (const person of people) points[person.id] = [person.x, person.y + 9];
  const areaPins = Object.fromEntries(rooms.filter(room => room.pin).map(room => [room.id, room.pin]));
  for (const person of people) areaPins[person.id] = [person.x, 176];
  areaPins.giuliano = [180, 176];
  for (const button of document.querySelectorAll('.world-pin[data-open]')) {
    const [x, y] = areaPins[button.dataset.open];
    button.style.setProperty('--x', x / width * 100 + '%');
    button.style.setProperty('--y', y / height * 100 + '%');
  }

  let player = { ...people[0], x: 239, y: road + 4, color: '#244e3e', light: '#b4d1a0', white: false };
  let selected = 'oficina', path = [], workloads = {}, meeting = false, meetingProgress = 0;
  let staff = [], trucks = [], raf = 0, last = 0, drawnAt = 0, started = performance.now();
  ctx.scale(2, 2);
  const fill = (x, y, w, h, r, color) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = color;
    ctx.fill();
  };
  const ellipse = (x, y, rx, ry, color) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  function figure(p, step, active, isPlayer = false) {
    const { x, y, color, light, skin, hair } = p;
    if (active) ellipse(x, y - 1, 10, 4, '#fff3c9a8');
    ellipse(x + 1, y, 8.5, 3.3, '#57391a50');
    fill(x - 5, y - 7 + step, 4, 7, 1.8, '#3b4640');
    fill(x + 1, y - 7 - step, 4, 7, 1.8, '#404d44');
    ellipse(x - 4, y + step - 1, 2.9, 1.65, '#26362e');
    ellipse(x + 4, y - step - 1, 2.9, 1.65, '#26362e');
    fill(x - 7, y - 16, 14, 11, 4, color);
    fill(x - 5, y - 16.4, 10, 3.8, 2, light);
    ellipse(x - 7, y - 9, 2.7, 2.6, skin);
    ellipse(x + 7, y - 9, 2.7, 2.6, skin);
    ellipse(x, y - 21, 6.5, 6, skin);
    ellipse(x - 1, y - 25, 6.4, 3.5, hair);
    ellipse(x - 5, y - 23, 2.2, 3.5, hair);
    if (p.white) {
      ellipse(x - 3.3, y - 25.5, 3.1, 1.7, '#fff9ed');
      ellipse(x - 5.6, y - 23.5, 1.7, 2.6, '#fff9ed');
    }
    ellipse(x - 2.2, y - 21, .67, .78, '#4e392d');
    ellipse(x + 2.2, y - 21, .67, .78, '#4e392d');
    if (isPlayer || workloads[p.id]) ellipse(x + 8.5, y - 28, 2.7, 2.7, isPlayer ? '#9bd6ad' : '#f2b95a');
  }

  function truck({ x, y, angle, green }) {
    ctx.save();
    ctx.translate(x, y);
    if (angle === Math.PI) ctx.scale(-1, 1);
    else ctx.rotate(angle);
    ellipse(0, 4, 23, 5.5, '#45372450');
    fill(-21, -7, 42, 15, 3.5, '#284538');
    fill(6, -10, 16, 15, 4, green ? '#699568' : '#b1844b');
    fill(12, -8, 7, 7, 2, '#c5ded6');
    fill(-21, -11, 30, 14, 3, '#e1dbc4');
    fill(-21, -12, 30, 4.5, 3, '#fbf0d3');
    fill(-19, -1, 27, 3.5, 1, '#7da27d');
    ellipse(-13, 5, 3.3, 3.3, '#333b36');
    ellipse(14, 5, 3.3, 3.3, '#333b36');
    ellipse(-13, 5, 1.3, 1.3, '#aab7ac');
    ellipse(14, 5, 1.3, 1.3, '#aab7ac');
    if (angle === Math.PI) ctx.scale(-1, 1);
    ctx.font = 'bold 7.5px system-ui';
    ctx.fillStyle = '#244e3e';
    ctx.fillText('PÜR', angle === Math.PI ? -1 : -16, -3);
    ctx.restore();
  }

  function traffic(time) {
    const t = motion.matches ? .58 : time % 18000 / 18000;
    const first = t < .45 ? { x: -24 + 326 * t / .45, y: 195, angle: 0 }
      : t < .57 ? { x: 302, y: 195 - 18 * (t - .45) / .12, angle: -Math.PI / 2 }
        : t < .65 ? { x: 302, y: 177, angle: -Math.PI / 2 }
          : t < .77 ? { x: 302, y: 177 + 18 * (t - .65) / .12, angle: -Math.PI / 2 }
            : { x: 302 + 324 * (t - .77) / .23, y: 195, angle: 0 };
    const other = motion.matches ? .45 : (time + 7600) % 22000 / 22000;
    return [{ ...first, green: true }, { x: width + 22 - (width + 44) * other, y: 212, angle: Math.PI }];
  }

  function along(points, progress) {
    const steps = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
    let distance = progress * steps.reduce((sum, length) => sum + length, 0);
    for (const [i, length] of steps.entries()) {
      if (distance <= length && length) {
        const [x, y] = points[i], [u, v] = points[i + 1];
        return { x: x + (u - x) * distance / length, y: y + (v - y) * distance / length };
      }
      distance -= length;
    }
    const [x, y] = points.at(-1);
    return { x, y };
  }

  const desks = [433, 469, 507];
  const trails = people.map((person, i) => [[person.x, person.y], [126, 174], [126, 187 + i * 2],
    [469, 187 + i * 2], [469, 168], [desks[i], 146]]);
  function draw(now = performance.now()) {
    const time = Math.max(0, now - started);
    ctx.clearRect(0, 0, width, height);
    trucks = traffic(time);
    trucks.forEach(truck);
    staff = people.map((p, i) => ({ ...p, ...along(trails[i], meetingProgress) }));
    const walking = !motion.matches && meetingProgress > 0 && meetingProgress < 1;
    staff.forEach((person, i) => figure(person, walking ? Math.sin(time / 75 + i) * 1.5 : 0, selected === person.id));
    figure(player, !motion.matches && path.length ? Math.sin(time / 75) * 1.5 : 0, false, true);
  }

  function frame(now) {
    const elapsed = Math.min(40, now - (last || now));
    last = now;
    meetingProgress = Math.max(0, Math.min(1, meetingProgress + (meeting ? 1 : -1) * elapsed / 4200));
    if (path.length) {
      const [x, y] = path[0], dx = x - player.x, dy = y - player.y;
      const distance = Math.hypot(dx, dy), stride = elapsed / 6;
      if (distance <= stride) {
        player.x = x; player.y = y; path.shift();
      } else {
        player.x += dx * stride / distance; player.y += dy * stride / distance;
      }
    }
    if (now - drawnAt >= 31) { draw(now); drawnAt = now; }
    raf = requestAnimationFrame(frame);
  }

  const areaAt = (x, y) => rooms.find(({ bounds: [left, top, w, h] }) =>
    x > left && x < left + w && y > top && y < top + h);
  const valid = (x, y) => x >= 15 && x <= width - 16 && (y >= 178 && y <= 345 || areaAt(x, y));
  function moveTo(x, y) {
    if (motion.matches) {
      path = []; player.x = x; player.y = y; draw();
      return;
    }
    const start = areaAt(player.x, player.y);
    const end = areaAt(x, y);
    const upperA = start?.door;
    const upperB = end?.door;
    const startFront = player.y >= 222 && !upperA;
    const endFront = y >= 222 && !upperB;
    if (start === end || startFront && endFront) { path = [[x,y]]; return; }
    const side = x > width / 2 ? width - 18 : 18;
    path = [
      ...(upperA ? [...(start.approach?.slice().reverse() || [[upperA, player.y]]), [upperA, road]]
        : startFront ? [[player.x, promenade], [side, promenade], [side, road]] : []),
      ...(upperB ? [[upperB, road], ...(end.approach || [[upperB, y]])]
        : endFront ? [[side, road], [side, promenade], [x, promenade]] : []),
      [x, y]
    ];
  }

  function choose(zone) {
    selected = zone;
    moveTo(...points[zone]);
    draw();
  }
  canvas.addEventListener('pointerup', event => {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * width / bounds.width;
    const y = (event.clientY - bounds.top) * height / bounds.height;
    const person = staff.find(p => Math.abs(p.x - x) < 11 && y >= p.y - 31 && y <= p.y + 5);
    const delivery = trucks.some(t => Math.abs(t.x - x) < 18 && Math.abs(t.y - y) < 12);
    const room = areaAt(x, y);
    const zone = person?.id || (delivery && 'importaciones') || (room?.id !== 'oficina' && room?.id);
    if (zone) canvas.dispatchEvent(new CustomEvent('world:open', { detail: zone }));
    else if (valid(x,y)) moveTo(x,y);
  });

  const directions = { ArrowUp: [0, -5], ArrowDown: [0, 5], ArrowLeft: [-5, 0], ArrowRight: [5, 0] };
  canvas.addEventListener('keydown', event => {
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    const [dx,dy] = delta, x = player.x + dx, y = player.y + dy;
    if (valid(x,y)) { path = []; player.x = x; player.y = y; draw(); }
  });

  function start() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    if (motion.matches) meetingProgress = meeting ? 1 : 0;
    if (!motion.matches && !document.hidden) raf = requestAnimationFrame(frame);
    else draw();
  }
  window.PurWorldMap = {
    choose,
    setWorkloads(values) { workloads = values; draw(); },
    setMeeting(active) {
      if (meeting === active) return;
      meeting = active;
      if (motion.matches) { meetingProgress = active ? 1 : 0; draw(); }
    }
  };
  motion.addEventListener('change', start);
  document.addEventListener('visibilitychange', start);
  start();
})();
