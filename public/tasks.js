(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const dialog = el('taskDialog');
  const form = el('taskForm');
  const noteForm = el('taskNoteForm');
  const keys = ['title', 'description', 'assignee', 'due', 'status', 'priority'];
  const statusEvents = { pending: 'Volvió a pendiente', in_progress: 'Tarea en curso', done: 'Tarea completada' };
  const priorities = { high: 0, normal: 1, low: 2 };
  const dateTime = new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Cordoba'
  });
  let tasks = [];
  let active, draftId, noteId, saving = false;
  let showHistory = false;
  const incoming = new URLSearchParams(location.search);

  function textNode(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function status(id, value, error = false) {
    const node = el(id);
    node.textContent = value;
    node.dataset.error = String(error);
  }

  async function request(path = '', method = 'GET', body) {
    const response = await fetch('/api/tasks' + path, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || 'No pudimos completar la operación. Reintentá.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const formatDay = iso => iso.split('-').reverse().join('/');
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');

  function timestamp(at, label) {
    const time = textNode('time', `${label} ${dateTime.format(new Date(at))}`);
    time.dateTime = at;
    return time;
  }

  function taskCard(task) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'task-item';
    card.append(textNode('strong', task.title));
    if (task.description) card.append(textNode('span', task.description, 'task-preview'));
    const details = document.createElement('span');
    details.className = 'task-meta';
    details.append(textNode('span', task.assignee || 'Sin asignar'));
    if (task.due) {
      const overdue = task.status !== 'done' && task.due < today();
      const date = textNode('time', (overdue ? 'Venció el ' : 'Hasta el ') + formatDay(task.due));
      date.dateTime = task.due;
      if (overdue) date.dataset.overdue = '';
      details.append(date);
    }
    if (task.priority === 'high') details.append(textNode('span', 'Prioridad alta', 'task-high'));
    if (task.notes.length) details.append(textNode('span', task.notes.length === 1 ? '1 nota' : `${task.notes.length} notas`));
    card.append(details);
    const dates = textNode('span', '', 'task-meta task-dates');
    dates.append(timestamp(task.created_at, 'Creada el'));
    if (task.completed_at) dates.append(timestamp(task.completed_at, 'Completada el'));
    card.append(dates);
    card.addEventListener('click', () => editTask(task));
    return card;
  }

  function renderBoard() {
    const query = normalize(el('taskSearch').value.trim());
    const matching = tasks.filter(task => normalize(`${task.title} ${task.assignee} ${task.description}`).includes(query));
    const doneCount = tasks.filter(task => task.status === 'done').length;
    el('openCount').textContent = tasks.length - doneCount;
    el('doneCount').textContent = doneCount;
    el('openTasks').setAttribute('aria-pressed', String(!showHistory));
    el('doneTasks').setAttribute('aria-pressed', String(showHistory));
    el('taskBoard').hidden = showHistory;
    el('taskHistory').hidden = !showHistory;
    document.querySelectorAll('.task-column').forEach(column => {
      const done = column.dataset.state === 'done';
      const items = matching.filter(task => task.status === column.dataset.state);
      if (done) items.sort((a, b) => b.completed_at.localeCompare(a.completed_at));
      else items.sort((a, b) => priorities[a.priority] - priorities[b.priority] ||
        (a.due || '9999').localeCompare(b.due || '9999') || b.updated_at.localeCompare(a.updated_at));
      const empty = done ? 'Todavía no hay tareas realizadas.' : 'Sin tareas.';
      column.querySelector('[data-count]').textContent = items.length;
      column.querySelector('.task-list').replaceChildren(...(items.length
        ? items.map(taskCard)
        : [textNode('p', query ? 'Sin resultados en este estado.' : empty)]));
    });
  }

  async function loadBoard() {
    try {
      ({ tasks } = await request());
      renderBoard();
      el('taskViews').hidden = false;
      el('newTask').disabled = false;
      el('taskSearch').disabled = false;
      status('boardStatus', '');
      const taskId = incoming.get('tarea');
      const assignee = incoming.get('nueva');
      if (taskId || assignee) {
        incoming.delete('tarea');
        incoming.delete('nueva');
        const task = taskId && tasks.find(row => row.id === taskId);
        if (task) editTask(task);
        else if (assignee) {
          editTask();
          form.elements.assignee.value = assignee.slice(0, 80);
        } else status('boardStatus', 'No encontramos esa tarea.', true);
      }
    } catch (error) {
      status('boardStatus', error.message, true);
    }
  }

  function renderTimeline() {
    el('taskFollowUp').hidden = !active;
    if (!active) return;
    const events = [
      ...active.notes.map(note => ({ ...note, label: note.author })),
      ...active.activity.map(change => ({ at: change.at, content: statusEvents[change.status] })),
      { at: active.created_at, content: 'Tarea creada' }
    ].reverse().sort((a, b) => b.at.localeCompare(a.at));
    el('taskTimeline').replaceChildren(...events.map(event => {
      const item = document.createElement('li');
      const timestamp = dateTime.format(new Date(event.at));
      item.append(textNode('small', event.label ? `${event.label} · ${timestamp}` : timestamp));
      item.append(textNode('p', event.content));
      return item;
    }));
  }

  function editTask(task = null) {
    active = task;
    draftId = task?.id || crypto.randomUUID();
    noteId = null;
    form.reset();
    noteForm.reset();
    if (task) keys.forEach(key => { form.elements[key].value = task[key]; });
    el('taskDialogTitle').textContent = task ? 'Detalle de tarea' : 'Nueva tarea';
    el('saveTask').textContent = task ? 'Guardar cambios' : 'Crear tarea';
    status('taskStatus', '');
    renderTimeline();
    dialog.showModal();
  }

  function record(task) {
    tasks = [...tasks.filter(item => item.id !== task.id), task];
    active = task;
    renderBoard();
    renderTimeline();
    el('taskDialogTitle').textContent = 'Detalle de tarea';
    el('saveTask').textContent = 'Guardar cambios';
  }

  function setSaving(value) {
    saving = value;
    for (const id of ['closeTask', 'saveTask', 'saveTaskNote']) el(id).disabled = value;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const fields = Object.fromEntries(keys.map(key => [key, form.elements[key].value]));
      const task = await request(active ? '/' + active.id : '', active ? 'PUT' : 'POST',
        { ...fields, id: draftId, version: active?.version });
      record(task);
      status('taskStatus', 'Tarea guardada.');
    } catch (error) {
      status('taskStatus', error.message, true);
      if (error.status === 409) loadBoard();
    } finally {
      setSaving(false);
    }
  });

  noteForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !active) return;
    setSaving(true);
    noteId ??= crypto.randomUUID();
    try {
      const task = await request('/' + active.id + '/notes', 'POST', { id: noteId, content: noteForm.elements.content.value });
      if (task.version === active.version) record(task);
      else {
        // Keep unsaved fields intact without switching to a version the editor didn't load.
        active = { ...active, notes: task.notes, activity: task.activity };
        renderTimeline();
        loadBoard();
      }
      noteId = null;
      noteForm.reset();
      status('taskStatus', 'Nota guardada.');
    } catch (error) {
      status('taskStatus', error.message, true);
    } finally {
      setSaving(false);
    }
  });

  el('newTask').addEventListener('click', () => editTask());
  el('closeTask').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  el('openTasks').addEventListener('click', () => { showHistory = false; renderBoard(); });
  el('doneTasks').addEventListener('click', () => { showHistory = true; renderBoard(); });
  el('taskSearch').addEventListener('input', renderBoard);
  window.addEventListener('focus', () => { if (!dialog.open) loadBoard(); });
  loadBoard();
})();
