(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const status = message => { byId('teamStatus').textContent = message; };

  async function request(path, method = 'GET', body) {
    const response = await fetch(path, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'No se pudo completar la acción.');
    return data;
  }

  const activation = byId('activateDevice');
  if (activation) {
    const invite = location.hash.slice(1);
    if (!invite) {
      location.replace('/');
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
    const next = new URLSearchParams(location.search).get('next') || '/';
    byId('accessMessage').textContent = 'Activá este navegador para entrar al panel de PÜR.';
    activation.hidden = false;
    activation.addEventListener('click', async () => {
      activation.disabled = true;
      status('Verificando invitación…');
      try {
        const result = await request('/api/team/activate', 'POST', { invite, next });
        location.replace(result.next);
      } catch (error) {
        activation.disabled = false;
        status(error.message);
      }
    });
    return;
  }

  async function showDevices() {
    const { current, devices } = await request('/api/team/devices');
    const list = byId('teamDevices');
    list.replaceChildren();
    for (const device of devices) {
      const row = document.createElement('div');
      row.className = 'team-device';
      const name = document.createElement('span');
      name.textContent = device.label;
      row.append(name);
      if (current === device.id) {
        const badge = document.createElement('small');
        badge.textContent = 'Este navegador';
        row.append(badge);
      } else {
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'team-button';
        revoke.textContent = 'Quitar acceso';
        revoke.addEventListener('click', async () => {
          revoke.disabled = true;
          try {
            await request('/api/team/devices/' + encodeURIComponent(device.id), 'DELETE');
            await showDevices();
            status('Acceso quitado.');
          } catch (error) {
            revoke.disabled = false;
            status(error.message);
          }
        });
        row.append(revoke);
      }
      list.append(row);
    }
  }

  const form = byId('inviteDevice');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await request('/api/team/invites', 'POST', Object.fromEntries(new FormData(form)));
      byId('inviteLink').value = new URL(result.path, location.origin).href;
      byId('inviteResult').hidden = false;
      status('Invitación lista.');
      form.reset();
    } catch (error) {
      status(error.message);
    } finally {
      button.disabled = false;
    }
  });
  byId('copyInvite').addEventListener('click', async () => {
    const field = byId('inviteLink');
    try {
      await navigator.clipboard.writeText(field.value);
      status('Enlace copiado.');
    } catch {
      field.select();
    }
  });
  showDevices().catch(error => status(error.message));
})();
