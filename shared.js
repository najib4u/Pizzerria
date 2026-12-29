/**
 * FORNO VIVO — Module partagé (menu, commandes, calculs de file/four, horaires)
 * Utilisé par index.html (prise de commande/cuisine) et admin.html (administration/planning).
 */
window.FornoVivo = (function () {
  'use strict';

  const MENU_KEY = 'forno-vivo-menu-v2';
  const ORDERS_KEY = 'forno-vivo-orders-v2';
  const OVEN_CAPACITY = 10;

  // Detect whether localStorage works on this page's origin (blocked in some isolated previews)
  const STORAGE_OK = (function () {
    try {
      const k = '__forno_vivo_storage_test__';
      localStorage.setItem(k, '1');
      const ok = localStorage.getItem(k) === '1';
      localStorage.removeItem(k);
      return ok;
    } catch (e) {
      return false;
    }
  })();

  const DEFAULT_MENU = [
    {
      id: 'margherita',
      name: 'Margherita',
      description: 'La classique napolitaine, simple et généreuse.',
      price: 11.90,
      prepMinutes: 2,
      cookMinutes: 3,
      image: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&h=600&fit=crop&crop=center&q=75&auto=format',
      tags: ['veg'],
      popular: true,
      ingredients: ['Sauce tomate San Marzano', 'Mozzarella fior di latte', 'Basilic frais', "Huile d'olive extra vierge"]
    },
    {
      id: 'regina',
      name: 'Regina',
      description: 'Jambon, champignons et mozzarella fondante.',
      price: 13.90,
      prepMinutes: 2,
      cookMinutes: 3,
      image: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&h=600&fit=crop&crop=center&q=75&auto=format',
      tags: [],
      popular: false,
      ingredients: ['Sauce tomate', 'Mozzarella', 'Jambon blanc', 'Champignons de Paris', 'Origan']
    },
    {
      id: 'diavola',
      name: 'Diavola',
      description: 'Le caractère du salami piquant et du piment.',
      price: 14.90,
      prepMinutes: 2,
      cookMinutes: 3,
      image: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=600&h=600&fit=crop&crop=center&q=75&auto=format',
      tags: ['hot'],
      popular: false,
      ingredients: ['Sauce tomate', 'Mozzarella', 'Salami piquant', 'Piments calabrais', 'Oignons rouges']
    },
    {
      id: 'quattro-formaggi',
      name: '4 Fromaggi',
      description: 'Quatre fromages fondus, crémeux à souhait.',
      price: 15.50,
      prepMinutes: 2,
      cookMinutes: 3,
      image: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&h=600&fit=crop&crop=center&q=75&auto=format',
      tags: ['veg'],
      popular: false,
      ingredients: ['Crème fraîche', 'Mozzarella', 'Gorgonzola', 'Parmesan', 'Chèvre']
    },
    {
      id: 'vegetariana',
      name: 'Vegetariana',
      description: 'Légumes grillés, fraîcheur et saveurs du jardin.',
      price: 14.50,
      prepMinutes: 2,
      cookMinutes: 3,
      image: 'https://images.unsplash.com/photo-1601924582970-9238bcb495d9?w=600&h=600&fit=crop&crop=center&q=75&auto=format',
      tags: ['veg'],
      popular: false,
      ingredients: ['Sauce tomate', 'Mozzarella', 'Poivrons grillés', 'Courgettes', 'Aubergines', 'Olives noires']
    }
  ];

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(value) {
    return Number(value || 0).toFixed(2).replace('.', ',') + ' €';
  }

  function formatDuration(totalMinutes) {
    const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem === 0 ? h + ' h' : h + ' h ' + String(rem).padStart(2, '0') + ' min';
  }

  function formatTime(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '--:--';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function formatDateTime(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '—';
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + formatTime(d);
  }

  function isSameDay(a, b) {
    const d1 = new Date(a), d2 = new Date(b);
    return d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function normalizeDish(p) {
    return {
      id: String(p.id),
      name: String(p.name || '').trim(),
      description: String(p.description || '').trim(),
      price: Math.max(0, Number(p.price) || 0),
      prepMinutes: Math.max(1, Math.round(Number(p.prepMinutes) || 2)),
      cookMinutes: Math.max(1, Math.round(Number(p.cookMinutes) || 3)),
      image: String(p.image || '').trim(),
      tags: Array.isArray(p.tags) ? p.tags.filter(t => t === 'veg' || t === 'hot') : [],
      popular: !!p.popular,
      ingredients: Array.isArray(p.ingredients) ? p.ingredients.map(x => String(x).trim()).filter(Boolean) : []
    };
  }

  // In-memory fallback when localStorage is blocked (isolated file:// previews)
  let memoryMenu = null;
  let memoryOrders = null;

  function readRaw(key) {
    if (!STORAGE_OK) return null;
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function writeRaw(key, value) {
    if (!STORAGE_OK) return false;
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function loadMenu() {
    const raw = readRaw(MENU_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          memoryMenu = parsed.filter(p => p && p.id && p.name).map(normalizeDish);
          return memoryMenu;
        }
      } catch (e) { /* fall through */ }
    }
    if (memoryMenu) return memoryMenu;
    return migrateMenu();
  }

  function migrateMenu() {
    // Read previous version menu if present: split old 'minutes' into prep 2 min + cook 3 min
    try {
      const old = localStorage.getItem('forno-vivo-menu-v1');
      if (old) {
        const parsed = JSON.parse(old);
        if (Array.isArray(parsed) && parsed.length) {
          const migrated = parsed.filter(p => p && p.id && p.name).map(p => normalizeDish({
            id: p.id, name: p.name, description: p.description, price: p.price,
            prepMinutes: 2, cookMinutes: 3, image: p.image, tags: p.tags,
            popular: p.popular, ingredients: p.ingredients
          }));
          saveMenu(migrated);
          return migrated;
        }
      }
    } catch (e) { /* ignore */ }
    const fresh = DEFAULT_MENU.map(normalizeDish);
    saveMenu(fresh);
    return fresh;
  }

  function saveMenu(menu) {
    memoryMenu = menu;
    writeRaw(MENU_KEY, JSON.stringify(menu));
  }

  function loadOrders() {
    const raw = readRaw(ORDERS_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) { memoryOrders = parsed; return parsed; }
      } catch (e) { /* fall through */ }
    }
    if (memoryOrders) return memoryOrders;
    return migrateOrders();
  }

  function migrateOrders() {
    // Convert previous single-dish orders into the new multi-item format
    try {
      const old = localStorage.getItem('forno-vivo-orders-v1');
      if (!old) return [];
      const parsed = JSON.parse(old);
      if (!Array.isArray(parsed)) return [];
      const converted = parsed.filter(o => o && o.id).map(o => ({
        id: o.id,
        number: o.number || '#001',
        customerName: o.customerName || 'Client',
        note: o.note || '',
        status: o.status === 'waiting' ? 'waiting' : o.status === 'preparing' ? 'preparing' : o.status === 'ready' ? 'ready' : 'served',
        createdAt: o.createdAt || new Date().toISOString(),
        startedAt: o.startedAt || null,
        readyAt: o.readyAt || null,
        servedAt: o.servedAt || null,
        estimatedWaitMinutes: o.estimatedWaitMinutes || (Number(o.cookMinutes) || 5),
        items: [{
          itemId: uid('it'),
          pizzaId: o.pizzaId || '',
          pizzaName: o.pizzaName || 'Pizza',
          price: Number(o.price) || 0,
          prepMinutes: 2,
          cookMinutes: 3,
          ingredients: Array.isArray(o.ingredients) ? o.ingredients : [],
          note: '',
          phase: o.status === 'waiting' ? 'waiting' : o.status === 'preparing' ? 'prep' : 'done'
        }]
      }));
      saveOrders(converted);
      return converted;
    } catch (e) { return []; }
  }

  function saveOrders(orders) {
    memoryOrders = orders;
    writeRaw(ORDERS_KEY, JSON.stringify(orders));
  }

  // --------------------------------------------------
  // STATUS / PHASE MODEL
  // Orders: waiting | preparing | ready | served
  // Items:  waiting | prep | oven | ready | served
  // --------------------------------------------------
  function orderStatusFromItems(items) {
    if (!items || items.length === 0) return 'waiting';
    const phases = items.map(i => i.phase || 'waiting');
    if (phases.every(p => p === 'served')) return 'served';
    if (phases.every(p => p === 'ready' || p === 'served')) return 'ready';
    if (phases.some(p => p === 'prep' || p === 'oven')) return 'preparing';
    return 'waiting';
  }

  function getItemsInOven(order) {
    return (order.items || []).filter(i => i.phase === 'oven');
  }

  function countOvenItems(orders) {
    let count = 0;
    for (const o of orders) count += getItemsInOven(o).length;
    return count;
  }

  function ovenHasSpace(orders) {
    return countOvenItems(orders) < OVEN_CAPACITY;
  }

  function getOrderTotal(order) {
    return (order.items || []).reduce((s, it) => s + (Number(it.price) || 0), 0);
  }

  function getOrderPrepMinutes(order) {
    return (order.items || []).reduce((s, it) => s + (Number(it.prepMinutes) || 0), 0);
  }

  function getOrderCookMinutes(order) {
    return (order.items || []).reduce((s, it) => s + (Number(it.cookMinutes) || 0), 0);
  }

  function getOrderRemainingMinutes(order) {
    return (order.items || []).reduce((s, it) => {
      if (it.phase === 'ready' || it.phase === 'served') return s;
      if (it.phase === 'prep') return s + (Number(it.prepMinutes) || 0) + (Number(it.cookMinutes) || 0);
      if (it.phase === 'oven') return s + (Number(it.cookMinutes) || 0);
      return s + (Number(it.prepMinutes) || 0) + (Number(it.cookMinutes) || 0);
    }, 0);
  }

  /**
   * Build a projected timeline for all active items (FIFO + oven capacity).
   * - Preparation happens before the oven (2 min default per dish, parallel prep stations).
   * - Oven accepts at most OVEN_CAPACITY dishes simultaneously (3 min default per dish).
   * - Items enter the oven in FIFO order; ETA = prep + oven waiting + cook.
   * Returns: { now, itemTimes: { itemId: {prepStart, prepEnd, ovenStart, ovenEnd, totalWait} }, ovenEnds }
   */
  function computeSchedule(orders, nowMs) {
    const now = nowMs || Date.now();
    const itemTimes = {};
    const ovenEnds = []; // absolute ms timestamp when each oven slot becomes free
    const fifoOrders = orders.slice(); // insertion order = FIFO
    const pending = [];

    // 1. Items already in the oven occupy a slot until their cook time elapses.
    for (const order of fifoOrders) {
      if (order.status === 'served') continue;
      for (const item of (order.items || [])) {
        const cook = Math.max(1, Number(item.cookMinutes) || 1);
        if (item.phase === 'oven') {
          const ovenEnd = now + cook * 60000;
          ovenEnds.push(ovenEnd);
          itemTimes[item.itemId] = {
            prepStart: now, prepEnd: now, ovenStart: now, ovenEnd,
            totalWait: Math.round(cook)
          };
        } else if (item.phase === 'ready' || item.phase === 'served') {
          itemTimes[item.itemId] = { done: true };
        } else {
          pending.push(item);
        }
      }
    }

    // 2. Assign oven slots in strict FIFO order to items in prep or waiting.
    for (const item of pending) {
      const prep = Math.max(1, Number(item.prepMinutes) || 1);
      const cook = Math.max(1, Number(item.cookMinutes) || 1);
      const prepStart = now;
      const prepEnd = now + prep * 60000;

      // Earliest freed slot usable once preparation is done
      let slotIdx = -1;
      let bestFree = Infinity;
      for (let i = 0; i < ovenEnds.length; i++) {
        if (ovenEnds[i] <= prepEnd && ovenEnds[i] < bestFree) {
          bestFree = ovenEnds[i];
          slotIdx = i;
        }
      }

      let ovenStart, ovenEnd;
      if (slotIdx !== -1) {
        ovenStart = Math.max(prepEnd, bestFree);
        ovenEnd = ovenStart + cook * 60000;
        ovenEnds[slotIdx] = ovenEnd;
      } else if (ovenEnds.length < OVEN_CAPACITY) {
        ovenStart = prepEnd;
        ovenEnd = ovenStart + cook * 60000;
        ovenEnds.push(ovenEnd);
      } else {
        // All 10 slots busy past prepEnd: wait for the earliest one
        slotIdx = 0;
        for (let i = 1; i < ovenEnds.length; i++) {
          if (ovenEnds[i] < ovenEnds[slotIdx]) slotIdx = i;
        }
        ovenStart = ovenEnds[slotIdx];
        ovenEnd = ovenStart + cook * 60000;
        ovenEnds[slotIdx] = ovenEnd;
      }

      itemTimes[item.itemId] = {
        prepStart, prepEnd, ovenStart, ovenEnd,
        totalWait: Math.max(0, Math.round((ovenEnd - now) / 60000))
      };
    }

    return { now, itemTimes, ovenEnds };
  }

  function getOrderEtaMinutes(order, schedule) {
    const s = schedule || computeSchedule(loadOrders());
    let best = 0;
    for (const it of (order.items || [])) {
      const t = s.itemTimes[it.itemId];
      if (t && !t.done) best = Math.max(best, t.totalWait);
    }
    return best;
  }

  function getNextReadyMinutes(orders, schedule) {
    const s = schedule || computeSchedule(orders);
    const now = s.now || Date.now();
    let best = null;
    for (const o of orders) {
      if (o.status === 'served') continue;
      for (const it of (o.items || [])) {
        const t = s.itemTimes[it.itemId];
        if (!t || t.done) continue;
        const mins = Math.max(0, Math.round((t.ovenEnd - now) / 60000));
        if (best === null || mins < best) best = mins;
      }
    }
    return best;
  }

  // --------------------------------------------------
  // SHARED KITCHEN QUEUE (used by index.html and admin.html)
  // --------------------------------------------------
  function svgIcon(name) {
    const icons = {
      clock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
      check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
      prep: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 13c-1.5 0-3-1-3-2.5S4.5 8 6 8c.5-2 2.5-3 4-3 1 0 2 .5 2.5 1 .5-.5 1.5-1 2.5-1 1.5 0 3.5 1 4 3 1.5 0 3 1 3 2.5S20.5 13 19 13"/><path d="M5 13h14v2a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-2Z"/></svg>',
      oven: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 7h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/><path d="M4 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></svg>',
      ticket: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4Z"/><path d="M12 8v8"/></svg>'
    };
    return icons[name] || '';
  }

  function phaseLabel(phase) {
    return { waiting: 'En attente', prep: 'Préparation', oven: 'Cuisson / Four', ready: 'Sortie four · Prêt', served: 'Servi' }[phase] || phase;
  }

  function statusLabel(status) {
    return { waiting: 'En attente', preparing: 'En cours', ready: 'Prête', served: 'Servie' }[status] || status;
  }

  function getQueuePosition(orders, orderId) {
    let pos = 0;
    for (const o of orders) {
      if (o.status === 'served') continue;
      pos += 1;
      if (o.id === orderId) return pos;
    }
    return pos;
  }

  function getFirstActiveWaitingOrder(orders) {
    return orders.find(o => o.status === 'waiting' || (o.items || []).some(i => i.phase === 'waiting')) || null;
  }

  function isFirstWaitingItem(orders, order, item) {
    for (const o of orders) {
      if (o.status === 'served') continue;
      for (const it of (o.items || [])) {
        if (it.phase === 'waiting') return o.id === order.id && it.itemId === item.itemId;
      }
    }
    return false;
  }

  function buildItemIngredientsSummary(item) {
    const list = Array.isArray(item.ingredients) ? item.ingredients : [];
    const base = list.filter(i => i.included && !i.custom).map(i => escapeHtml(i.name));
    const removed = list.filter(i => !i.included && !i.custom).map(i => escapeHtml(i.name));
    const added = list.filter(i => i.included && i.custom).map(i => escapeHtml(i.name));
    const parts = [];
    if (base.length) parts.push(base.join(', '));
    if (added.length) parts.push('<span class="ing-added">+ ' + added.join(', ') + '</span>');
    if (removed.length) parts.push('<span class="ing-removed">sans ' + removed.join(', ') + '</span>');
    return parts.length ? parts.join(' · ') : '<em>Aucun ingrédient</em>';
  }

  function renderQueueCards(orders, menu, filter) {
    const schedule = computeSchedule(orders);
    const visible = orders.filter(o => !filter || filter === 'all' ? true : o.status === filter);
    const firstWaiting = getFirstActiveWaitingOrder(orders);
    const ovenFull = !ovenHasSpace(orders);

    return visible.map(order => {
      const position = getQueuePosition(orders, order.id);
      const eta = getOrderEtaMinutes(order, schedule);
      const total = getOrderTotal(order);
      const prepTotal = getOrderPrepMinutes(order);
      const cookTotal = getOrderCookMinutes(order);

      const itemsHtml = (order.items || []).map(item => {
        const phase = item.phase || 'waiting';
        const pizza = (menu || []).find(p => p.id === item.pizzaId);
        const img = pizza && pizza.image ? pizza.image : '';
        let buttons = '';
        if (phase === 'waiting') {
          const canPrep = firstWaiting && firstWaiting.id === order.id && isFirstWaitingItem(orders, order, item);
          buttons = `<button type="button" class="q-btn q-btn-primary" data-action="phase" data-order="${escapeHtml(order.id)}" data-item="${escapeHtml(item.itemId)}" data-phase="prep" ${canPrep ? '' : 'disabled'} title="${escapeHtml(canPrep ? 'Lancer la préparation' : "Respecter l'ordre d'arrivée (premier arrivé, premier servi)")}">${svgIcon('prep')} Lancer préparation</button>`;
        } else if (phase === 'prep') {
          buttons = `<button type="button" class="q-btn q-btn-ready" data-action="phase" data-order="${escapeHtml(order.id)}" data-item="${escapeHtml(item.itemId)}" data-phase="oven" ${ovenFull ? 'disabled' : ''} title="${ovenFull ? 'Four complet : 10 plats maximum' : 'Enfourner (cuisson ' + item.cookMinutes + ' min)'}">${svgIcon('oven')} Enfourner · ${item.cookMinutes} min</button>`;
        } else if (phase === 'oven') {
          buttons = `<button type="button" class="q-btn q-btn-ready" data-action="phase" data-order="${escapeHtml(order.id)}" data-item="${escapeHtml(item.itemId)}" data-phase="ready">${svgIcon('check')} Sortie four · Prêt</button>`;
        } else if (phase === 'ready') {
          buttons = `<button type="button" class="q-btn q-btn-secondary" data-action="phase" data-order="${escapeHtml(order.id)}" data-item="${escapeHtml(item.itemId)}" data-phase="served">${svgIcon('check')} Remettre au client</button>`;
        }

        return `
          <div class="order-item-row phase-${phase}">
            <div class="order-item-thumb">${img ? `<img src="${escapeHtml(img)}" alt="" loading="lazy">` : '<span>🍕</span>'}</div>
            <div class="order-item-body">
              <div class="order-item-top">
                <strong class="order-item-name">${escapeHtml(item.pizzaName)}</strong>
                <span class="phase-badge ${phase}">${phaseLabel(phase)}</span>
              </div>
              <p class="order-item-timing">${svgIcon('prep')} ${item.prepMinutes} min préparation · ${svgIcon('oven')} ${item.cookMinutes} min cuisson (sortie four)</p>
              <p class="order-ingredients">${buildItemIngredientsSummary(item)}</p>
              ${item.note ? `<div class="order-note"><strong>Note :</strong> ${escapeHtml(item.note)}</div>` : ''}
            </div>
            <div class="order-item-actions">${buttons}</div>
          </div>`;
      }).join('');

      const blockedNote = ovenFull && (order.items || []).some(i => i.phase === 'prep')
        ? `<div class="oven-note full">Four complet (${OVEN_CAPACITY}/${OVEN_CAPACITY}) : libérez une place avant d'enfourner.</div>`
        : '';

      return `
        <article class="order-card status-${order.status}" data-order-id="${escapeHtml(order.id)}">
          <div class="order-rank">
            <span class="order-rank-label">File</span>
            <span class="order-rank-num">#${position}</span>
          </div>
          <div class="order-main order-main-full">
            <div class="order-top">
              <div>
                <p class="order-id">${escapeHtml(order.number)}</p>
                <h3 class="order-customer">${escapeHtml(order.customerName)} <span>· ${order.items.length} plat${order.items.length > 1 ? 's' : ''}</span></h3>
              </div>
              <span class="order-status ${order.status}"><span class="status-dot" aria-hidden="true"></span>${statusLabel(order.status)}</span>
            </div>
            <p class="order-pizza-line">
              <strong>${formatPrice(total)}</strong>
              <span class="order-time-meta"> · Préparation ${prepTotal} min · Cuisson ${cookTotal} min · commandée à ${formatTime(order.createdAt)}</span>
            </p>
            ${order.note ? `<div class="order-note"><strong>Note ticket :</strong> ${escapeHtml(order.note)}</div>` : ''}
            <div class="order-items">${itemsHtml}</div>
            ${blockedNote}
            <div class="order-meta-row">
              ${order.status !== 'served'
                ? `<span class="order-meta-item eta">${svgIcon('clock')} <span>Prêt dans <strong>${formatDuration(eta)}</strong></span></span>`
                : '<span class="order-meta-item">Servie</span>'}
              <span class="order-meta-item">Attente annoncée au ticket : <strong>${formatDuration(order.estimatedWaitMinutes)}</strong></span>
              <button type="button" class="q-btn q-btn-ghost" data-action="ticket" data-order="${escapeHtml(order.id)}">${svgIcon('ticket')} Voir le ticket</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function advanceItemPhase(orders, orderId, itemId, newPhase) {
    const order = orders.find(o => o.id === orderId);
    if (!order) return { ok: false, message: 'Commande introuvable.' };
    const item = (order.items || []).find(i => i.itemId === itemId);
    if (!item) return { ok: false, message: 'Plat introuvable.' };

    if (newPhase === 'prep') {
      if (!isFirstWaitingItem(orders, order, item)) {
        return { ok: false, message: "Premier arrivé, premier servi : lancez la première commande en attente.", type: 'warn' };
      }
      item.prepStartedAt = new Date().toISOString();
    } else if (newPhase === 'oven') {
      if (!ovenHasSpace(orders)) {
        return { ok: false, message: 'Four complet : maximum ' + OVEN_CAPACITY + ' plats en cuisson simultanément.', type: 'warn' };
      }
      item.ovenStartedAt = new Date().toISOString();
    } else if (newPhase === 'ready') {
      item.readyAt = new Date().toISOString();
    } else if (newPhase === 'served') {
      item.servedAt = new Date().toISOString();
    } else {
      return { ok: false, message: 'Phase inconnue.' };
    }

    item.phase = newPhase;
    order.status = orderStatusFromItems(order.items);
    if (order.status === 'preparing' && !order.startedAt) order.startedAt = new Date().toISOString();
    if (order.status === 'ready' && !order.readyAt) order.readyAt = new Date().toISOString();
    if (order.status === 'served' && !order.servedAt) order.servedAt = new Date().toISOString();
    saveOrders(orders);

    const msgs = {
      prep: 'Préparation lancée : ' + item.pizzaName + ' (' + order.number + ')',
      oven: 'Au four (' + item.cookMinutes + ' min) : ' + item.pizzaName + ' · ' + countOvenItems(orders) + '/' + OVEN_CAPACITY,
      ready: 'Sortie four · ' + item.pizzaName + ' est prête !',
      served: item.pizzaName + ' remise au client.'
    };
    return { ok: true, message: msgs[newPhase] || 'Statut mis à jour.', type: newPhase === 'ready' ? 'success' : '' };
  }

  function buildTicketDetails(order, orders) {
    const schedule = computeSchedule(orders);
    const position = getQueuePosition(orders, order.id);
    let positionText = position + (position === 1 ? 'ère' : 'e') + ' dans la file';
    if (order.status === 'served') positionText = 'Commande servie';
    else if (order.status === 'ready') positionText = 'Prête au comptoir';

    const itemsHtml = (order.items || []).map(it => {
      const list = Array.isArray(it.ingredients) ? it.ingredients : [];
      const included = list.filter(i => i.included).map(i => i.name);
      const removed = list.filter(i => !i.included && !i.custom).map(i => i.name);
      let ing = included.length ? included.join(', ') : 'Aucun';
      if (removed.length) ing += ' (sans ' + removed.join(', ') + ')';
      return `
        <div class="ticket-item-line">
          <div class="ticket-item-head">
            <strong>${escapeHtml(it.pizzaName)}</strong>
            <span>${formatPrice(it.price)}</span>
          </div>
          <p class="ticket-item-times">Préparation ${it.prepMinutes} min · Cuisson ${it.cookMinutes} min (sortie four)</p>
          <p class="ticket-item-ing">${escapeHtml(ing)}</p>
          ${it.note ? `<p class="ticket-item-note">Note : ${escapeHtml(it.note)}</p>` : ''}
        </div>`;
    }).join('');

    let note = '';
    if (order.status === 'ready') note = 'Votre commande est prête. Vous pouvez la récupérer au comptoir.';
    else if (order.status === 'served') note = 'Cette commande a déjà été remise. Merci et à bientôt !';
    else note = "Premier arrivé, premier servi · Préparation puis cuisson (four : " + OVEN_CAPACITY + ' plats max). Votre commande sera prête dans environ ' + formatDuration(getOrderEtaMinutes(order, schedule)) + '.';

    return {
      number: order.number,
      customer: order.customerName,
      time: formatTime(order.createdAt),
      positionText,
      itemsHtml,
      note: order.note || '',
      wait: formatDuration(order.estimatedWaitMinutes),
      waitNote: note,
      total: formatPrice(getOrderTotal(order))
    };
  }

  // --------------------------------------------------
  // EXPORT / IMPORT (fallback when pages use isolated storage)
  // --------------------------------------------------
  function exportData() {
    const payload = {
      app: 'forno-vivo', version: 2,
      exportedAt: new Date().toISOString(),
      menu: loadMenu(),
      orders: loadOrders()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'forno-vivo-donnees-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function parseImport(text) {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') throw new Error('Contenu JSON invalide.');
    const result = {};
    if (Array.isArray(data.menu)) {
      result.menu = data.menu.filter(p => p && p.id && p.name).map(normalizeDish);
    }
    if (Array.isArray(data.orders)) {
      result.orders = data.orders.filter(o => o && o.id && Array.isArray(o.items)).map(o => ({
        id: String(o.id),
        number: String(o.number || '#?'),
        customerName: String(o.customerName || 'Client'),
        note: String(o.note || ''),
        status: o.status || orderStatusFromItems(o.items),
        createdAt: o.createdAt || new Date().toISOString(),
        startedAt: o.startedAt || null,
        readyAt: o.readyAt || null,
        servedAt: o.servedAt || null,
        estimatedWaitMinutes: Number(o.estimatedWaitMinutes) || 0,
        items: o.items
      }));
    }
    if (!result.menu && !result.orders) throw new Error('Aucun menu ni commande trouvé dans ce fichier.');
    return result;
  }

  return {
    MENU_KEY, ORDERS_KEY, OVEN_CAPACITY, DEFAULT_MENU, STORAGE_OK,
    escapeHtml, formatPrice, formatDuration, formatTime, formatDateTime, isSameDay, uid,
    normalizeDish, loadMenu, saveMenu, loadOrders, saveOrders,
    orderStatusFromItems, getItemsInOven, countOvenItems, ovenHasSpace,
    getOrderTotal, getOrderPrepMinutes, getOrderCookMinutes, getOrderRemainingMinutes,
    computeSchedule, getOrderEtaMinutes, getNextReadyMinutes,
    svgIcon, phaseLabel, statusLabel, getQueuePosition, getFirstActiveWaitingOrder,
    isFirstWaitingItem, buildItemIngredientsSummary, renderQueueCards, advanceItemPhase,
    buildTicketDetails, exportData, parseImport
  };
})();
