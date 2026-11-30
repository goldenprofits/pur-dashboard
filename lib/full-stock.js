const CATALOG_TTL = 15 * 60000;
const STOCK_TTL = 2 * 60000;
const PASTA_LIMIT = 200;
const ITEM_ID = /^ML[A-Z]\d+$/;
const INVENTORY_ID = /^[A-Z0-9]+$/;
const isQuantity = value => Number.isSafeInteger(value) && value >= 0;
const pastaTitle = title => /\bpastas?\b/i.test(title);

async function listingIds(get, seller) {
  const ids = new Set();
  let cursor;
  for (;;) {
    const page = await get(`/users/${seller}/items/search`, {
      search_type: 'scan', limit: 100, ...(cursor && { scroll_id: cursor })
    });
    if (!page || !Array.isArray(page.results) || page.results.some(id => !ITEM_ID.test(id))) {
      throw new Error('Mercado Libre no informó el catálogo completo.');
    }
    const previousSize = ids.size;
    page.results.forEach(id => ids.add(id));
    const total = page.paging?.total;
    if (Number.isInteger(total) && ids.size >= total) return [...ids];
    if (page.results.length === 0 && !Number.isInteger(total)) return [...ids];
    if (ids.size === previousSize || !page.scroll_id) {
      throw new Error('Quedaron publicaciones pendientes de consultar.');
    }
    cursor = page.scroll_id;
  }
}

async function productsInFull(get, seller) {
  const ids = await listingIds(get, seller);
  const inventories = new Map();
  let unknown = 0;
  let missing = 0;
  let missingPasta = 0;

  for (let offset = 0; offset < ids.length; offset += 20) {
    const batch = ids.slice(offset, offset + 20);
    const response = await get('/items/bulk', { ids: batch.join(',') });
    if (!Array.isArray(response)) throw new Error('Mercado Libre no informó el detalle de publicaciones.');
    const items = new Map(response.filter(row => (row.status_code ?? row.code) === 200)
      .map(row => [row.id || row.body?.id, row.body]));
    for (const id of batch) {
      const item = items.get(id);
      if (!item || item.id !== id || String(item.seller_id) !== seller || typeof item.title !== 'string') {
        unknown++;
        continue;
      }
      const full = item.shipping?.logistic_type === 'fulfillment';
      const variants = Array.isArray(item.variations) && item.variations.length ? item.variations : [item];
      for (const variant of variants) {
        const inventory = variant.inventory_id;
        const pasta = pastaTitle(item.title);
        if (typeof inventory !== 'string' || !INVENTORY_ID.test(inventory)) {
          if (full && item.status !== 'closed') {
            missing++;
            if (pasta) missingPasta++;
          }
          continue;
        }
        const variantName = variant.attribute_combinations?.map(attr => attr.value_name).filter(Boolean).join(' · ');
        const title = variantName ? `${item.title} · ${variantName}` : item.title;
        const previous = inventories.get(inventory);
        if (!previous) inventories.set(inventory, { inventory, title, pasta });
        else if (pasta && !previous.pasta) {
          previous.title = title;
          previous.pasta = true;
        }
      }
    }
  }

  return { inventories: [...inventories.values()], unknown, missing, missingPasta };
}

async function quantities(get, inventories) {
  const rows = [];
  for (let offset = 0; offset < inventories.length; offset += 5) {
    const batch = inventories.slice(offset, offset + 5);
    rows.push(...await Promise.all(batch.map(async ({ inventory, title, pasta }) => {
      try {
        const data = await get(`/inventories/${inventory}/stock/fulfillment`);
        if (!isQuantity(data?.available_quantity)) throw new Error('Stock no informado.');
        return { title, pasta, available: data.available_quantity,
          unavailable: isQuantity(data.not_available_quantity) ? data.not_available_quantity : null };
      } catch {
        return { title, pasta, available: null, unavailable: null };
      }
    })));
  }
  return rows;
}

function createFullStock(mercadoLibre, getSeller) {
  let catalog, catalogAt, latest, pending;
  const get = (...args) => mercadoLibre.get(...args);

  async function load() {
    try {
      const seller = String(getSeller() || '');
      if (!/^\d+$/.test(seller)) throw new Error('Falta configurar el vendedor de Mercado Libre.');
      if (!catalog || Date.now() - catalogAt >= CATALOG_TTL) {
        catalog = await productsInFull(get, seller);
        catalogAt = Date.now();
      }
      const products = await quantities(get, catalog.inventories);
      const pendingCount = catalog.unknown + catalog.missing + products.filter(product => product.available === null).length;
      const pastas = products.filter(product => product.pasta);
      const pasta = !catalog.unknown && !catalog.missingPasta && pastas.length && pastas.every(p => p.available !== null)
        ? pastas.reduce((sum, product) => sum + product.available, 0)
        : null;
      return {
        updated_at: new Date().toISOString(),
        available: pendingCount ? null : products.reduce((sum, product) => sum + product.available, 0),
        pasta, threshold: PASTA_LIMIT, alert: pasta !== null && pasta <= PASTA_LIMIT,
        pending: pendingCount, products
      };
    } catch (error) {
      console.warn('Stock Full:', error.message);
      return { updated_at: null, available: null, pasta: null, threshold: PASTA_LIMIT, alert: false,
        pending: null, products: [], error: 'No se pudo consultar el inventario Full de Mercado Libre.' };
    }
  }

  return function fullStock() {
    if (latest && Date.now() - latest.at < STOCK_TTL) return Promise.resolve(latest.data);
    pending ??= load().then(data => {
      latest = { at: Date.now(), data };
      return data;
    }).finally(() => { pending = null; });
    return pending;
  };
}

module.exports = { createFullStock };
