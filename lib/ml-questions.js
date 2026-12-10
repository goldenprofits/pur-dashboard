const PAGE_SIZE = 50;
const SEARCH_LIMIT = 1000;

function listingLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(?:^|\.)mercadolibre\.com\.ar$/.test(url.hostname) &&
      !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

async function listingDetails(ml, questions) {
  const ids = [...new Set(questions.map(row => row.item_id).filter(Boolean))];
  const details = new Map();
  for (let offset = 0; offset < ids.length; offset += 60) {
    const lookups = [0, 20, 40].map(start => ids.slice(offset + start, offset + start + 20)).filter(group => group.length);
    const results = await Promise.allSettled(lookups.map(group =>
      ml.get('/items', { ids: group.join(','), attributes: 'id,title,permalink' })));
    for (const result of results) {
      if (result.status !== 'fulfilled' || !Array.isArray(result.value)) continue;
      for (const item of result.value) {
        const row = item.body;
        if (item.code === 200 && row?.id && typeof row.title === 'string') {
          details.set(row.id, { listing_title: row.title, listing_url: listingLink(row.permalink) });
        }
      }
    }
  }
  return details;
}

function createPendingQuestions(ml, getSeller) {
  let cached, pending;

  async function load() {
    const seller = String(getSeller() || '');
    if (!seller) throw new Error('Falta configurar la cuenta de Mercado Libre.');
    const params = { seller_id: seller, api_version: 4, status: 'UNANSWERED', sort_fields: 'date_created',
      sort_types: 'ASC', limit: PAGE_SIZE };
    const results = new Map();
    let total = 0;
    let offset = 0;
    do {
      const page = await ml.get('/questions/search', { ...params, offset });
      if (!Number.isSafeInteger(page?.total) || page.total < 0 || !Array.isArray(page.questions)) {
        throw new Error('Mercado Libre envió una respuesta incompleta.');
      }
      if (!page.questions.length && offset < page.total) throw new Error('La lista de preguntas llegó incompleta.');
      total = page.total;
      offset += page.questions.length;
      for (const row of page.questions) {
        if (row.status !== 'UNANSWERED' || row.answer || row.hold || row.deleted_from_listing ||
            (row.seller_id != null && String(row.seller_id) !== seller)) continue;
        const id = String(row.id ?? '');
        if (!/^\d+$/.test(id)) continue;
        const itemId = /^MLA\d+$/.test(row.item_id) ? row.item_id : '';
        const item = { id, text: typeof row.text === 'string' ? row.text : '',
          item_id: itemId,
          ...(itemId ? { reply_url: `https://www.mercadolibre.com.ar/preguntas/vendedor/articulo/${itemId}?question_id=${id}` } : {}),
          created_at: Number.isFinite(Date.parse(row.date_created)) ? new Date(row.date_created).toISOString() : null };
        results.set(id, item);
      }
    } while (offset < Math.min(total, SEARCH_LIMIT));
    const questions = [...results.values()].sort((a, b) =>
      (a.created_at || '\uffff').localeCompare(b.created_at || '\uffff') || a.id.localeCompare(b.id));
    const labels = await listingDetails(ml, questions.slice(0, 50));
    return { questions: questions.map(row => ({ ...row, ...labels.get(row.item_id) })),
      truncated: total > SEARCH_LIMIT, updated_at: new Date().toISOString() };
  }

  return async ({ fresh = false } = {}) => {
    const maxAge = fresh ? 5000 : 45000;
    if (cached && Date.now() - Date.parse(cached.updated_at) < maxAge) return cached;
    pending ??= load().then(result => (cached = result)).finally(() => { pending = null; });
    return pending;
  };
}

module.exports = { createPendingQuestions };
