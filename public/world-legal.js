(() => {
  'use strict';
  const base = '/api/legal';
  const maxSize = 20 * 1024 * 1024;
  const previews = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp']);
  const editable = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods']);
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
      const extension = entry.name.split('.').at(-1).toLowerCase();
      if (entry.folder) {
        const control = button('', '', () => navigate(state, [...state.parts, entry.name]));
        control.append(label, node('strong', 'Abrir ›'));
        item.append(control);
      } else if (entry.native || entry.size > maxSize || editable.has(extension) && entry.driveUrl) {
        const link = driveLink(entry.driveUrl || state.driveLink.href, '');
        link.className = '';
        link.append(label, node('strong', entry.native || editable.has(extension) ? 'Editar en Drive ↗' : 'Abrir en Drive ↗'));
        item.append(link);
      } else if (previews.has(extension)) {
        const query = new URLSearchParams({ path: [...state.parts, entry.name].join('/'), preview: '1' });
        const link = driveLink(base + '/file?' + query, '');
        link.className = '';
        link.append(label, node('strong', 'Ver ↗'));
        item.append(link);
        if (entry.driveUrl) item.append(entryDriveAction(entry));
      } else {
        const control = button('', '', () => download(state, entry, control));
        control.append(label, node('strong', 'Descargar ↓'));
        item.append(control);
        if (entry.driveUrl) item.append(entryDriveAction(entry));
      }
      if (item.childElementCount > 1) item.classList.add('world-row-with-action');
      list.append(item);
    }
    const focused = state.list.contains(document.activeElement) && document.activeElement.textContent;
    state.list.replaceChildren(sorted.length ? list : node('p', 'Esta carpeta está vacía.'));
    if (focused) [...list.querySelectorAll('button, a')].find(item => item.textContent === focused)?.focus({ preventScroll: true });
  }

  function entryDriveAction(entry) {
    const link = driveLink(entry.driveUrl, 'Drive ↗');
    link.setAttribute('aria-label', 'Gestionar ' + entry.name + ' en Google Drive');
    return link;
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
      state.addFolder.disabled = true;
    }
    try {
      const response = await request('/files', { folder: here });
      const { entries, driveUrl } = await response.json();
      if (state !== view || revision !== state.revision) return;
      state.driveLink.href = driveUrl || state.driveUrl;
      const fingerprint = JSON.stringify(entries);
      if (fingerprint !== state.fingerprint || reset) {
        showFiles(state, entries);
        state.fingerprint = fingerprint;
      }
      state.notice.textContent = '';
      state.upload.disabled = state.addFolder.disabled = state.saving;
    } catch (error) {
      if (state !== view || revision !== state.revision) return;
      state.upload.disabled = true;
      state.addFolder.disabled = true;
      state.notice.textContent = error.message;
      state.fingerprint = '';
      state.list.replaceChildren();
    }
  }

  function navigate(state, parts) {
    if (state.saving) return;
    state.folderForm.hidden = true;
    state.parts = parts;
    state.status.textContent = '';
    load(state, { reset: true });
    state.heading.focus({ preventScroll: true });
  }

  async function uploadFiles(state) {
    const files = [...state.input.files];
    state.input.value = '';
    if (!files.length || state.saving) return;
    const folder = state.parts.join('/');
    busy(state, true);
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
    busy(state, false);
    state.status.textContent = failed.length ? failed.join('\n') : files.length === 1
      ? 'Archivo guardado en la carpeta de Drive.' : 'Archivos guardados en la carpeta de Drive.';
    await load(state);
  }

  function busy(state, active) {
    state.saving = active;
    state.back.disabled = active;
    state.upload.disabled = state.addFolder.disabled = true;
  }

  async function createFolder(state, form, field, submit) {
    const name = field.value.trim();
    if (!name || state.saving) return;
    busy(state, true);
    submit.disabled = true;
    state.status.textContent = 'Creando carpeta…';
    try {
      await request('/folders', { folder: state.parts.join('/'), name }, { method: 'POST' });
      form.reset();
      form.hidden = true;
      state.status.textContent = 'Carpeta creada.';
    } catch (error) {
      state.status.textContent = error.message;
    } finally {
      busy(state, false);
      submit.disabled = false;
      await load(state);
      if (state === view && form.hidden) state.addFolder.focus({ preventScroll: true });
    }
  }

  async function open(container) {
    const host = node('section', '', 'world-legal');
    const notice = node('p', 'Cargando Legales…', 'world-legal-notice');
    notice.setAttribute('role', 'status');
    host.append(notice);
    container.replaceChildren(host);
    const state = view = { parts: [], revision: 0, notice, fingerprint: '', saving: false };
    try {
      const response = await request('/status');
      const { driveUrl, canEdit } = await response.json();
      if (view !== state) return;
      if (!driveUrl) throw new Error('La carpeta de Google Drive todavía no está configurada.');
      state.driveUrl = driveUrl;
      if (!canEdit) {
        notice.textContent = 'Abrí los documentos en Drive. Para cargarlos desde Mundo PÜR necesitás un navegador con permiso de Legales.';
        host.append(driveLink(driveUrl));
        return;
      }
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
    state.driveLink = driveLink(state.driveUrl, 'Abrir esta carpeta en Drive ↗');
    const folderForm = state.folderForm = node('form', '', 'world-legal-folder-form');
    folderForm.hidden = true;
    const field = node('input');
    field.id = 'worldLegalFolderName';
    field.type = 'text';
    field.required = true;
    field.maxLength = 120;
    const label = node('label', 'Nombre de la carpeta');
    label.htmlFor = field.id;
    const submit = node('button', 'Crear carpeta', 'world-action world-primary');
    submit.type = 'submit';
    state.addFolder = button('Nueva carpeta', 'world-action', () => {
      folderForm.hidden = false;
      field.focus();
    });
    const cancel = button('Cancelar', 'world-action', () => {
      if (state.saving) return;
      folderForm.hidden = true;
      folderForm.reset();
      state.addFolder.focus();
    });
    const formActions = node('div', '', 'world-panel-actions');
    formActions.append(submit, cancel);
    folderForm.append(label, field, formActions);
    folderForm.addEventListener('submit', event => {
      event.preventDefault();
      createFolder(state, folderForm, field, submit);
    });
    state.back = button('‹ Volver', 'world-action', () => navigate(state, state.parts.slice(0, -1)));
    state.back.hidden = true;
    state.heading = node('h3');
    state.heading.tabIndex = -1;
    state.list = node('div');
    state.status = node('p', '', 'world-legal-notice');
    state.status.setAttribute('role', 'status');
    actions.append(state.upload, state.addFolder, state.driveLink, input);
    host.prepend(actions, folderForm, state.back, state.heading);
    host.append(state.status, state.list);
    await load(state, { reset: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && view?.list && !view.saving) load(view);
  });
  window.PurLegalDrive = {
    open,
    refresh: () => view?.list && !view.saving ? load(view) : undefined,
    leave: () => { view = null; }
  };
})();
