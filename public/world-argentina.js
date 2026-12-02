(() => {
  'use strict';
  const width = 360, height = 410;
  const national = { lat: -39, lon: -64, scale: 1 };
  const cities = [
    ['Tucumán', -26.83, -65.21], ['Concordia', -31.39, -58.02],
    ['Buenos Aires', -34.60, -58.44]
  ];
  let savedView = { ...national }, centered = '';

  function mount(parent, shapes, stores, open) {
    const make = (tag, text, style) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (style) node.className = style;
      return node;
    };
    const frame = make('div', null, 'world-geo');
    const stage = make('div', null, 'world-geo-stage');
    const canvas = make('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(2, 2);
    const markers = make('div', null, 'world-geo-markers');
    const controls = make('div', null, 'world-geo-controls');
    const picker = make('select');
    picker.setAttribute('aria-label', 'Centrar mapa');
    const placed = stores.filter(row => row.lat != null && row.lon != null);
    picker.append(new Option('Toda Argentina', ''));
    for (const city of cities) picker.append(new Option(city[0], city[0]));
    for (const store of placed) picker.append(new Option(store.name, store.id));
    let view = { ...savedView };
    picker.value = centered;

    const zoom = amount => {
      view.scale = Math.max(1, Math.min(16, view.scale * amount));
      if (view.scale === 1) {
        view = { ...national };
        centered = picker.value = '';
      }
      draw();
    };
    const plus = make('button', '+', 'world-action');
    const minus = make('button', '−', 'world-action');
    for (const [button, title] of [[plus, 'Acercar mapa'], [minus, 'Alejar mapa']]) {
      button.type = 'button';
      button.setAttribute('aria-label', title);
    }
    plus.addEventListener('click', () => zoom(2));
    minus.addEventListener('click', () => zoom(.5));
    picker.addEventListener('change', () => {
      centered = picker.value;
      const store = placed.find(row => row.id === picker.value);
      const city = cities.find(([name]) => name === picker.value);
      view = store ? { lat: store.lat, lon: store.lon, scale: 8 } :
        city ? { lat: city[1], lon: city[2], scale: 4 } : { ...national };
      draw();
    });

    function project(lat, lon) {
      return [width / 2 + (lon - view.lon) * 8.4 * view.scale,
        height / 2 + (view.lat - lat) * 10.6 * view.scale];
    }

    function draw() {
      savedView = { ...view };
      ctx.fillStyle = '#dceae3';
      ctx.fillRect(0, 0, width, height);
      for (const [id, rings] of shapes) {
        ctx.beginPath();
        for (const ring of rings) ring.forEach(([lon, lat], i) => {
          const [x, y] = project(lat, lon);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.fillStyle = Number(id) % 4 ? '#bcd8ad' : '#aace9f';
        ctx.strokeStyle = '#759c84';
        ctx.lineWidth = 1;
        ctx.fill('evenodd');
        ctx.stroke();
      }
      ctx.font = 'bold 11px system-ui';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#24624d';
      for (const [name, lat, lon] of cities) {
        const [x, y] = project(lat, lon);
        ctx.fillRect(x - 2, y - 2, 4, 4);
        ctx.fillText(name, x + 5, y + 3);
      }
      markers.replaceChildren();
      const groups = new Map();
      for (const store of placed) {
        const [x,y] = project(store.lat,store.lon);
        if (x < 10 || y < 10 || x > width - 10 || y > height - 10) continue;
        const key = Math.round(x / 16) + ':' + Math.round(y / 16);
        if (!groups.has(key)) groups.set(key, { x, y, stores: [] });
        groups.get(key).stores.push(store);
      }
      for (const group of groups.values()) {
        const [first] = group.stores;
        const count = group.stores.length;
        const marker = make('button', count > 1 ? String(count) : '●', 'world-geo-marker');
        marker.type = 'button';
        marker.style.left = (group.x / width * 100) + '%';
        marker.style.top = (group.y / height * 100) + '%';
        marker.title = count > 1 ? count + ' tiendas' : first.name;
        marker.setAttribute('aria-label', marker.title);
        marker.addEventListener('click', () => open(group.stores));
        markers.append(marker);
      }
      minus.disabled = view.scale === 1;
      plus.disabled = view.scale === 16;
    }

    controls.append(picker, minus, plus);
    stage.append(canvas, markers);
    frame.append(controls, stage);
    parent.append(frame);
    draw();
  }
  window.PurArgentinaMap = { mount };
})();
