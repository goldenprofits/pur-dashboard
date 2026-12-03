(() => {
  const panel = document.getElementById('preguntas');
  if (!panel) return;
  const count = document.getElementById('mlQuestionsCount');
  const list = document.getElementById('mlQuestionsList');
  const status = document.getElementById('mlQuestionsStatus');
  const refresh = document.getElementById('mlQuestionsRefresh');
  const more = document.getElementById('mlQuestionsMore');
  const timeZone = 'America/Argentina/Cordoba';
  const exactTime = new Intl.DateTimeFormat('es-AR', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
  const hour = new Intl.DateTimeFormat('es-AR', { timeZone, hour: '2-digit', minute: '2-digit' });
  const relative = new Intl.RelativeTimeFormat('es-AR', { numeric: 'always', style: 'long' });
  let report, busy = false, teamAccess = true, shown = 8;

  function waitingSince(iso) {
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
    if (!minutes) return 'Recién';
    if (minutes < 60) return relative.format(-minutes, 'minute');
    if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour');
    return relative.format(-Math.floor(minutes / 1440), 'day');
  }

  function renderQuestions() {
    const questions = report.questions;
    count.textContent = String(questions.length) + (report.truncated ? '+' : '');
    count.dataset.pending = String(questions.length > 0);
    count.hidden = false;
    list.replaceChildren();
    for (const question of questions.slice(0, shown)) {
      const row = document.createElement('li');
      const product = document.createElement(question.listing_url ? 'a' : 'span');
      product.className = 'ml-questions-product';
      product.textContent = question.listing_title || question.item_id || 'Publicación de Mercado Libre';
      if (question.listing_url) {
        product.href = question.listing_url;
        product.target = '_blank';
        product.rel = 'noopener noreferrer';
      }
      row.append(product);
      if (question.created_at) {
        const time = document.createElement('time');
        time.dateTime = question.created_at;
        time.title = exactTime.format(new Date(question.created_at));
        time.textContent = waitingSince(question.created_at);
        row.append(time);
      }
      const message = document.createElement('p');
      message.textContent = question.text || 'Mercado Libre no mostró el texto de esta pregunta.';
      row.append(message);
      list.append(row);
    }
    list.hidden = questions.length === 0;
    more.hidden = shown >= questions.length;
  }

  async function load(fresh = false) {
    if (busy || !teamAccess) return;
    busy = true;
    refresh.disabled = true;
    panel.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/mercadolibre/questions' + (fresh ? '?fresh=1' : ''),
        { signal: AbortSignal.timeout(25000) });
      const data = await response.json();
      status.dataset.error = 'false';
      if (response.status === 403) {
        teamAccess = false;
        list.replaceChildren();
        list.hidden = true;
        count.hidden = true;
        more.hidden = true;
        refresh.hidden = true;
        status.textContent = data.error;
        return;
      }
      if (!response.ok) throw new Error(data.error);
      report = data;
      renderQuestions();
      status.textContent = !report.questions.length && !report.truncated ? 'No hay preguntas pendientes.'
        : report.truncated ? 'Consultá la bandeja de Mercado Libre para ver las demás.'
          : 'De la más antigua a la más nueva · Actualizado a las ' + hour.format(new Date(report.updated_at));
    } catch (error) {
      status.dataset.error = 'true';
      status.textContent = (error.name === 'TimeoutError' || error.name === 'TypeError'
        ? 'No se pudieron consultar las preguntas.' : error.message || 'No se pudieron consultar las preguntas.') +
        (report ? ' Ves la última consulta.' : '');
    } finally {
      busy = false;
      refresh.hidden = !teamAccess;
      refresh.disabled = false;
      panel.removeAttribute('aria-busy');
    }
  }
  refresh.addEventListener('click', () => load(true));
  more.addEventListener('click', () => {
    shown += 8;
    renderQuestions();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
  setInterval(() => { if (!document.hidden) load(); }, 60000);
  load();
})();
