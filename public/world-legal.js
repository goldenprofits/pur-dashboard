(() => {
  'use strict';
  const base = '/api/legal';
  const maxSize = 20 * 1024 * 1024;
  const collator = new Intl.Collator('es-AR', { numeric: true, sensitivity: 'base' });
  let view;

  function node(tag, label, className) {
    const item = document.createElement(tag);
    if (label) item.textContent = label;
    if (className) item.className = className;
    return item;
  }

  function button(label, className, action) {
    const item = node('button', label, className);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  }

  async function request(route, query, options) {
    const suffix = query ? '?' + new URLSearchParams(query) : '';
    const response = await fetch(base + route + suffix, { signal: AbortSignal.timeout(55000), ...options });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'No se pudo completar la operación.');
    }
    return response;
  }

  function driveLink(url, label = 'Abrir en Google Drive ↗') {
    const link = node('a', label, 'world-action');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  async function download(state, entry, control) {
    control.disabled = true;
    state.status.textContent = 'Preparando ' + entry.name + '…';
    try {
      const response = await request('/file', { path: [...state.parts, entry.name].join('/') });
      const url = URL.createObjectURL(await response.blob());
      const link = node('a');
      link.href = url;
      link.download = entry.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      state.status.textContent = '';
    } catch (error) {
      state.status.textContent = error.message;
    } finally {
      control.disabled = false;
    }
  }

  function showFiles(state, entries) {
    const sorted = [...entries].sort((a, b) => Number(b.folder) - Number(a.folder) || collator.compare(a.name, b.name));
    const list = node('ul', '', 'world-list world-legal-list');
    for (const entry of sorted) {
      const item = node('li');
      const label = node('span', entry.name, 'world-legal-name');
      const action = node('strong', entry.folder ? 'Abrir ›' : 'Descargar ↓');
      if (!entry.folder && (entry.native || entry.size > maxSize)) {
        const link = driveLink(state.driveUrl, entry.name);
        link.className = '';
        link.append(node('strong', 'Ver en Drive ↗'));
        item.append(link);
      } else {
        const control = button('', '', () => {
          if (entry.folder) return navigate(state, [...state.parts, entry.name]);
          download(state, entry, control);
        });
        control.append(label, action);
        item.append(control);
      }
      list.append(item);
    }
    const focused = state.list.contains(document.activeElement) && document.activeElement.textContent;
    state.list.replaceChildren(sorted.length ? list : node('p', 'Esta carpeta está vacía.'));
    if (focused) [...list.querySelectorAll('button, a')].find(item => item.textContent === focused)?.focus({ preventScroll: true });
  }

  async function load(state, { reset = false } = {}) {
    if (state !== view) return;
    const revision = ++state.revision;
    const here = state.parts.join('/');
    state.back.hidden = !here;
    state.heading.textContent = here ? state.parts.at(-1) : 'Carpetas y archivos';
    if (reset) {
      state.notice.textContent = 'Cargando archivos…';
      state.list.replaceChildren();
      state.upload.disabled = true;
    }
    try {
      const response = await request('/files', { folder: here });
      const { entries } = await response.json();
      if (state !== view || revision !== state.revision) return;
      const fingerprint = JSON.stringify(entries);
      if (fingerprint !== state.fingerprint || reset) {
        showFiles(state, entries);
        state.fingerprint = fingerprint;
      }
      state.notice.textContent = '';
      state.upload.disabled = state.uploading;
    } catch (error) {
      if (state !== view || revision !== state.revision) return;
      state.upload.disabled = true;
      state.notice.textContent = error.message;
      state.fingerprint = '';
      state.list.replaceChildren();
    }
  }

  function navigate(state, parts) {
    if (state.uploading) return;
    state.parts = parts;
    state.status.textContent = '';
    load(state, { reset: true });
    state.heading.focus({ preventScroll: true });
  }

  async function uploadFiles(state) {
    const files = [...state.input.files];
    state.input.value = '';
    if (!files.length || state.uploading) return;
    const folder = state.parts.join('/');
    state.uploading = true;
    state.upload.disabled = true;
    state.back.disabled = true;
    const failed = [];
    for (const file of files) {
      state.status.textContent = 'Subiendo ' + file.name + '…';
      try {
        if (file.size > maxSize) throw new Error('supera los 20 MB. Podés subirlo desde Drive.');
        await request('/files', { folder, name: file.name }, {
          method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' }
        });
      } catch (error) {
        failed.push(file.name + ' · ' + error.message);
      }
    }
    state.uploading = false;
    state.back.disabled = false;
    state.status.textContent = failed.length ? failed.join('\n') : files.length === 1
      ? 'Archivo guardado en la carpeta de Drive.' : 'Archivos guardados en la carpeta de Drive.';
    await load(state);
  }

  async function open(container) {
    const host = node('section', '', 'world-legal');
    const notice = node('p', 'Cargando Legales…', 'world-legal-notice');
    notice.setAttribute('role', 'status');
    host.append(notice);
    container.replaceChildren(host);
    const state = view = { parts: [], revision: 0, notice, fingerprint: '' };
    try {
      const response = await request('/status');
      const { driveUrl } = await response.json();
      if (view !== state) return;
      if (!driveUrl) throw new Error('La carpeta de Google Drive todavía no está configurada.');
      state.driveUrl = driveUrl;
    } catch (error) {
      if (view === state) notice.textContent = error.message;
      return;
    }
    const actions = node('div', '', 'world-panel-actions');
    const input = state.input = node('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    input.addEventListener('change', () => uploadFiles(state));
    state.upload = button('Subir archivos', 'world-action world-primary', () => input.click());
    state.back = button('‹ Volver', 'world-action', () => navigate(state, state.parts.slice(0, -1)));
    state.back.hidden = true;
    state.heading = node('h3');
    state.heading.tabIndex = -1;
    state.list = node('div');
    state.status = node('p', '', 'world-legal-notice');
    state.status.setAttribute('role', 'status');
    actions.append(state.upload, driveLink(state.driveUrl), input);
    host.prepend(actions, state.back, state.heading);
    host.append(state.status, state.list);
    await load(state, { reset: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && view?.list && !view.uploading) load(view);
  });
  window.PurLegalDrive = {
    open,
    refresh: () => view?.list && !view.uploading ? load(view) : undefined,
    leave: () => { view = null; }
  };
})();
