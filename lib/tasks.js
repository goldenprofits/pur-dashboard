const express = require('express');
const store = require('./store');
const { validDate } = require('./manual-sales');

const TASKS_FILE = 'tasks.json';
const STATUSES = ['pending', 'in_progress', 'done'];
const PRIORITIES = ['normal', 'high', 'low'];
const validId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

const readTasks = () => store.read(TASKS_FILE, []);

function withCompletion(task) {
  const completedAt = task.status === 'done'
    ? task.activity.findLast(event => event.status === 'done')?.at ?? task.created_at
    : null;
  return { ...task, completed_at: completedAt };
}

function field(value, max, label, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new Error(`${label} debe tener ${required ? 'entre 1 y' : 'hasta'} ${max} caracteres.`);
  }
  return value.trim();
}

function taskFields(input, current) {
  const due = input?.due || '';
  if (due && !validDate(due)) throw new Error('Ingresá una fecha de vencimiento válida.');
  if (!STATUSES.includes(input?.status)) throw new Error('Elegí un estado de tarea.');
  if (!PRIORITIES.includes(input?.priority)) throw new Error('Elegí una prioridad.');
  const area = input.area ?? current?.area ?? '';
  if (!['', 'marketing'].includes(area)) throw new Error('Elegí un área válida.');
  const adsTarget = area ? input.ads_target ?? current?.ads_target ?? 0 : 0;
  const adsDone = area ? input.ads_done ?? current?.ads_done ?? 0 : 0;
  if (!Number.isSafeInteger(adsTarget) || adsTarget < 0 || adsTarget > 10000 ||
      !Number.isSafeInteger(adsDone) || adsDone < 0 || adsDone > adsTarget) {
    throw new Error('Revisá la cantidad de anuncios planificados y listos.');
  }
  return {
    title: field(input.title, 120, 'El título', true),
    description: field(input.description, 3000, 'La descripción'),
    assignee: field(input.assignee, 80, 'El responsable'),
    due, status: input.status, priority: input.priority,
    area, ads_target: adsTarget, ads_done: input.status === 'done' ? adsTarget : adsDone
  };
}

function router() {
  const api = express.Router();
  api.get('/', (req, res) => res.json({ tasks: readTasks().map(withCompletion) }));
  api.post('/', (req, res) => {
    const id = req.body?.id;
    if (!validId(id)) return res.status(400).json({ error: 'Identificador de tarea inválido.' });
    let fields;
    try { fields = taskFields(req.body); }
    catch (err) { return res.status(400).json({ error: err.message }); }
    const tasks = readTasks();
    const existing = tasks.find(task => task.id === id);
    if (existing) return res.json(withCompletion(existing));
    const now = new Date().toISOString();
    const activity = fields.status === 'done' ? [{ status: 'done', at: now }] : [];
    const task = { id, ...fields, version: 1, created_at: now, updated_at: now, notes: [], activity };
    tasks.push(task);
    store.write(TASKS_FILE, tasks);
    res.status(201).json(withCompletion(task));
  });

  api.put('/:id', (req, res) => {
    const tasks = readTasks();
    const index = tasks.findIndex(task => task.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'No encontramos esa tarea.' });
    const current = tasks[index];
    if (req.body?.version !== current.version) {
      return res.status(409).json({ error: 'La tarea cambió. Volvé a abrirla para ver la versión actual.' });
    }
    let fields;
    try { fields = taskFields(req.body, current); }
    catch (err) { return res.status(400).json({ error: err.message }); }
    const now = new Date().toISOString();
    const activity = fields.status === current.status ? current.activity
      : [...current.activity, { status: fields.status, at: now }];
    const task = { ...current, ...fields, version: current.version + 1, updated_at: now, activity };
    tasks[index] = task;
    store.write(TASKS_FILE, tasks);
    res.json(withCompletion(task));
  });

  api.post('/:id/notes', (req, res) => {
    if (!validId(req.body?.id)) return res.status(400).json({ error: 'Identificador de nota inválido.' });
    let content;
    try { content = field(req.body.content, 2000, 'La nota', true); }
    catch (err) { return res.status(400).json({ error: err.message }); }
    const tasks = readTasks();
    const index = tasks.findIndex(task => task.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'No encontramos esa tarea.' });
    const task = tasks[index];
    if (task.notes.some(note => note.id === req.body.id)) return res.json(withCompletion(task));
    const now = new Date().toISOString();
    task.notes.push({ id: req.body.id, content, author: 'Equipo PÜR', at: now });
    task.updated_at = now;
    store.write(TASKS_FILE, tasks);
    res.status(201).json(withCompletion(task));
  });
  return api;
}

module.exports = { readTasks, router };
