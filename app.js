/**
 * FORNO VIVO — Prise de commandes & cuisine
 * FIFO · Préparation (2 min par défaut) → Cuisson / Sortie four (3 min par défaut)
 * Four : 10 plats maximum simultanément · Plusieurs plats par ticket
 */
(function () {
  'use strict';
  const FV = window.FornoVivo;
  const {
    OVEN_CAPACITY, STORAGE_OK, escapeHtml, formatPrice, formatDuration, formatTime, uid,
    loadMenu, saveMenu, loadOrders, saveOrders, exportData,
    orderStatusFromItems, getItemsInOven, countOvenItems, ovenHasSpace,
    getOrderTotal, getOrderPrepMinutes, getOrderCookMinutes,
    computeSchedule, getOrderEtaMinutes, getNextReadyMinutes,
    svgIcon, advanceItemPhase, buildTicketDetails
  } = FV;

  let menu = loadMenu();
  let orders = loadOrders();
  let selectedPizzaId = null;
  let currentIngredients = [];
  let cart = []; // { itemId, pizzaId, pizzaName, price, prepMinutes, cookMinutes, ingredients, note }
  let activeFilter = 'all';

  const $ = (id) => document.getElementById(id);
  const menuGrid = $('menu-grid');
  const ingredientsList = $('ingredients-list');
  const ingredientInput = $('ingredient-input');
  const customerNameInput = $('customer-name');
  const orderNoteInput = $('order-note');
  const composeEmpty = $('compose-empty');
  const composeDetail = $('compose-detail');
  const composeHint = $('compose-hint');
  const queueList = $('queue-list');       // peut être null
  const queueEmpty = $('queue-empty');     // peut être null
  const ticketOverlay = $('ticket-overlay');
  const toastContainer = $('toast-container');
  const btnAddIngredient = $('btn-add-ingredient');
  const btnResetIngredients = $('btn-reset-ingredients');
  const btnPlaceOrder = $('btn-place-order');

  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function getPizza(id) { return menu.find(p => p.id === id) || null; }
  function getOrder(id) { return orders.find(o => o.id === id) || null; }

  function nextOrderNumber() {
    let max = 0;
    for (const o of orders) {
      const m = String(o.number || '').match(/(\d+)/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return '#' + String(max + 1).padStart(3, '0');
  }

  // --------------------------------------------------
  // RENDER: MENU
  // --------------------------------------------------
  function renderMenu() {
    if (!menuGrid) return;
    if (menu.length === 0) {
      menuGrid.innerHTML = '<div class="queue-empty" style="grid-column:1/-1;"><p class="queue-empty-title">Aucun plat au menu</p><p class="queue-empty-text">Ajoutez des plats depuis la page Admin.</p></div>';
      return;
    }
    menuGrid.innerHTML = menu.map(pizza => {
      const selected = pizza.id === selectedPizzaId;
      const badges = [];
      if (pizza.popular) badges.push('<span class="badge pop">Populaire</span>');
      if (pizza.tags.includes('veg')) badges.push('<span class="badge veg">Végé</span>');
      if (pizza.tags.includes('hot')) badges.push('<span class="badge hot">Epicée</span>');
      return `
        <button type="button" class="pizza-card ${selected ? 'selected' : ''}" data-pizza-id="${escapeHtml(pizza.id)}" aria-pressed="${selected}" aria-label="Sélectionner ${escapeHtml(pizza.name)}">
          <div class="pizza-img-wrap">
            ${pizza.image ? `<img class="pizza-img" src="${escapeHtml(pizza.image)}" alt="Pizza ${escapeHtml(pizza.name)}" loading="lazy" draggable="false">` : '<div class="pizza-img-placeholder" aria-hidden="true">🍕</div>'}
            ${badges.length ? `<div class="pizza-badges">${badges.join('')}</div>` : ''}
          </div>
          <div class="pizza-card-top">
            <h3 class="pizza-name">${escapeHtml(pizza.name)}</h3>
            <span class="pizza-select-indicator" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 6 9 17l-5-5"/></svg>
            </span>
          </div>
          <p class="pizza-desc">${escapeHtml(pizza.description)}</p>
          <div class="pizza-card-bottom">
            <span class="pizza-time" title="Préparation ${pizza.prepMinutes} min + Cuisson ${pizza.cookMinutes} min">
              ${svgIcon('prep')} ${pizza.prepMinutes}m · ${svgIcon('oven')} ${pizza.cookMinutes}m
            </span>
            <span class="pizza-price">${formatPrice(pizza.price)}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  // --------------------------------------------------
  // RENDER: COMPOSER + CART
  // --------------------------------------------------
  function renderComposer() {
    const pizza = getPizza(selectedPizzaId);
    if (!pizza) {
      composeEmpty.style.display = 'block';
      composeDetail.style.display = 'none';
      return;
    }
    composeEmpty.style.display = 'none';
    composeDetail.style.display = 'flex';
    $('compose-img').src = pizza.image || '';
    $('compose-img').alt = 'Pizza ' + pizza.name;
    $('compose-name').textContent = pizza.name;
    $('compose-desc').textContent = pizza.description;
    $('compose-prep').textContent = pizza.prepMinutes + ' min préparation';
    $('compose-cook').textContent = pizza.cookMinutes + ' min cuisson';
    $('compose-price').textContent = formatPrice(pizza.price);
    renderIngredients();
  }

  function renderIngredients() {
    if (!ingredientsList) return;
    if (currentIngredients.length === 0) {
      ingredientsList.innerHTML = '<li class="ingredient-chip removed" style="pointer-events:none;"><span class="ingredient-name">Aucun ingrédient</span></li>';
      return;
    }
    ingredientsList.innerHTML = currentIngredients.map((ing, index) => {
      const removed = !ing.included;
      const label = removed ? 'Remettre ' + ing.name : 'Retirer ' + ing.name;
      const icon = removed
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>'
        : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      return `
        <li class="ingredient-chip ${removed ? 'removed' : ''} ${ing.custom && !removed ? 'custom' : ''}">
          <span class="ingredient-name">${escapeHtml(ing.name)}</span>
          <button type="button" class="ingredient-toggle" data-ing-index="${index}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${icon}</button>
        </li>`;
    }).join('');
  }

  function renderCart() {
    const list = $('cart-list');
    const count = cart.length;
    $('cart-count').textContent = count + (count > 1 ? ' plats' : ' plat');
    $('btn-clear-cart').style.display = count ? 'inline-block' : 'none';
    const total = cart.reduce((s, it) => s + it.price, 0);
    $('compose-total').textContent = formatPrice(total);

    if (count === 0) {
      list.innerHTML = '<li class="cart-empty">Aucun plat dans le ticket. Sélectionnez un plat dans la carte.</li>';
    } else {
      list.innerHTML = cart.map((it, idx) => {
        const included = it.ingredients.filter(i => i.included).map(i => i.name);
        const removed = it.ingredients.filter(i => !i.included && !i.custom).map(i => i.name);
        const custom = it.ingredients.filter(i => i.included && i.custom).map(i => i.name);
        let ingText = included.join(', ') || 'Aucun';
        if (custom.length) ingText += ' · <span class="ing-added">+ ' + escapeHtml(custom.join(', ')) + '</span>';
        if (removed.length) ingText += ' · <span class="ing-removed">sans ' + escapeHtml(removed.join(', ')) + '</span>';
        return `
          <li class="cart-item">
            <div class="cart-item-main">
              <div class="cart-item-top">
                <strong>${escapeHtml(it.pizzaName)}</strong>
                <span class="cart-item-price">${formatPrice(it.price)}</span>
              </div>
              <p class="cart-item-meta">
                <span class="pill-mini prep">${svgIcon('prep')} ${it.prepMinutes} min</span>
                <span class="pill-mini cook">${svgIcon('oven')} ${it.cookMinutes} min</span>
                ${it.note ? `<span class="cart-item-note">Note : ${escapeHtml(it.note)}</span>` : ''}
              </p>
              <p class="cart-item-ing">${ingText}</p>
            </div>
            <button type="button" class="icon-btn danger" data-remove-cart="${idx}" aria-label="Retirer ${escapeHtml(it.pizzaName)}" title="Retirer du ticket">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </li>`;
      }).join('');
    }

    const hasName = customerNameInput.value.trim().length > 0;
    $('btn-place-order').disabled = !(count > 0 && hasName);
    if (count === 0) {
      composeHint.textContent = 'Sélectionnez un plat dans le menu pour composer le ticket.';
      composeHint.className = 'compose-hint';
    } else if (!hasName) {
      composeHint.textContent = 'Indiquez le nom du client pour valider le ticket.';
      composeHint.className = 'compose-hint';
    } else {
      const prep = cart.reduce((s, it) => s + it.prepMinutes, 0);
      const cook = cart.reduce((s, it) => s + it.cookMinutes, 0);
      composeHint.textContent = `${count} plat(s) · Préparation ${prep} min · Cuisson ${cook} min · Four ${countOvenItems(orders)}/${OVEN_CAPACITY}`;
      composeHint.className = 'compose-hint';
    }
  }

  // --------------------------------------------------
  // ACTIONS: COMPOSER
  // --------------------------------------------------
  function selectPizza(pizzaId) {
    const pizza = getPizza(pizzaId);
    if (!pizza) return;
    selectedPizzaId = pizzaId;
    currentIngredients = pizza.ingredients.map(name => ({ name, included: true, custom: false }));
    $('item-qty').value = '1';
    $('item-note').value = '';
    renderMenu();
    renderComposer();
    if (window.innerWidth < 1120) {
      document.querySelector('.panel-compose').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function resetIngredients() {
    const pizza = getPizza(selectedPizzaId);
    if (!pizza) return;
    currentIngredients = pizza.ingredients.map(name => ({ name, included: true, custom: false }));
    renderIngredients();
  }

  function toggleIngredient(index) {
    if (!currentIngredients[index]) return;
    currentIngredients[index].included = !currentIngredients[index].included;
    renderIngredients();
  }

  function addIngredient() {
    const raw = ingredientInput.value.trim();
    if (!raw) { ingredientInput.focus(); return; }
    const found = currentIngredients.find(i => i.name.toLowerCase() === raw.toLowerCase());
    if (found) {
      if (!found.included) { found.included = true; renderIngredients(); toast('Ingrédient rétabli : ' + found.name); }
      else toast('Cet ingrédient est déjà dans la liste.', 'warn');
      ingredientInput.value = '';
      return;
    }
    currentIngredients.push({ name: raw, included: true, custom: true });
    ingredientInput.value = '';
    renderIngredients();
  }

  function addToCart() {
    const pizza = getPizza(selectedPizzaId);
    if (!pizza) { toast('Sélectionnez un plat d\'abord.', 'warn'); return; }
    const included = currentIngredients.filter(i => i.included);
    if (included.length === 0) { toast('Ajoutez au moins un ingrédient.', 'warn'); return; }
    const qty = Math.max(1, Math.min(20, Math.round(Number($('item-qty').value) || 1)));
    const note = $('item-note').value.trim();
    for (let n = 0; n < qty; n++) {
      cart.push({
        itemId: uid('it'),
        pizzaId: pizza.id,
        pizzaName: pizza.name,
        price: pizza.price,
        prepMinutes: pizza.prepMinutes,
        cookMinutes: pizza.cookMinutes,
        ingredients: currentIngredients.map(i => ({ ...i })),
        note
      });
    }
    toast(qty + ' × ' + pizza.name + ' ajouté(s) au ticket.', 'success');
    $('item-qty').value = '1';
    $('item-note').value = '';
    renderCart();
  }

  function placeOrder() {
    const name = customerNameInput.value.trim();
    if (!name) {
      composeHint.textContent = 'Le nom du client est requis.';
      composeHint.className = 'compose-hint error';
      customerNameInput.focus();
      return;
    }
    if (cart.length === 0) { toast('Ajoutez au moins un plat au ticket.', 'warn'); return; }

    const schedule = computeSchedule(orders);
    const now = new Date();
    const order = {
      id: uid('ord'),
      number: nextOrderNumber(),
      customerName: name,
      note: orderNoteInput.value.trim(),
      status: 'waiting',
      createdAt: now.toISOString(),
      startedAt: null,
      readyAt: null,
      servedAt: null,
      estimatedWaitMinutes: 0,
      items: cart.map(it => ({ ...it, ingredients: it.ingredients.map(x => ({ ...x })), phase: 'waiting' }))
    };
    const projected = computeSchedule(orders.concat([order]));
    let eta = 0;
    for (const it of order.items) {
      const t = projected.itemTimes[it.itemId];
      if (t && !t.done) eta = Math.max(eta, t.totalWait);
    }
    order.estimatedWaitMinutes = eta;

    orders.push(order);
    saveOrders(orders);

    customerNameInput.value = '';
    orderNoteInput.value = '';
    selectedPizzaId = null;
    currentIngredients = [];
    cart = [];

    renderAll();
    showTicket(order);
    toast('Ticket ' + order.number + ' enregistré (' + order.items.length + ' plat(s)).', 'success');
  }

  // --------------------------------------------------
  // RENDER: QUEUE / KITCHEN BOARD (neutralisé si absent)
  // --------------------------------------------------
  function renderQueue() {
    if (!queueList || !queueEmpty) return;
    const visible = orders.filter(o => activeFilter === 'all' ? true : o.status === activeFilter);
    if (visible.length === 0) {
      queueList.innerHTML = '';
      queueEmpty.classList.remove('hidden');
      const textEl = queueEmpty.querySelector('.queue-empty-text');
      if (textEl) {
        textEl.textContent = activeFilter === 'all'
          ? "Les nouvelles commandes apparaîtront ici, dans l'ordre d'arrivée."
          : 'Aucune commande dans cette catégorie pour le moment.';
      }
      return;
    }
    queueEmpty.classList.add('hidden');
    if (typeof FV.renderQueueCards === 'function') {
      queueList.innerHTML = FV.renderQueueCards(orders, menu, activeFilter);
    }
  }

  function advancePhase(orderId, itemId, newPhase) {
    const result = advanceItemPhase(orders, orderId, itemId, newPhase);
    if (result.ok) renderAll();
    toast(result.message, result.type);
  }

  // --------------------------------------------------
  // RENDER: STATS
  // --------------------------------------------------
  function renderStats() {
    const waiting = orders.filter(o => o.status === 'waiting').length;
    const preparing = orders.filter(o => o.status === 'preparing').length;
    const done = orders.filter(o => o.status === 'ready' || o.status === 'served').length;
    const next = getNextReadyMinutes(orders);

    $('stat-waiting').textContent = String(waiting);
    $('stat-prep').textContent = String(preparing);
    $('stat-done').textContent = String(done);
    $('stat-next').textContent = next === null ? '—' : formatDuration(next);

    const ovenCount = $('oven-count');
    const ovenBadge = $('oven-badge');
    if (ovenCount) ovenCount.textContent = countOvenItems(orders) + '/' + OVEN_CAPACITY;
    if (ovenBadge) ovenBadge.classList.toggle('is-full', countOvenItems(orders) >= OVEN_CAPACITY);
  }

  function renderAll() {
    renderMenu();
    renderComposer();
    renderCart();
    renderQueue();
    renderStats();
  }

  // --------------------------------------------------
  // TICKET
  // --------------------------------------------------
  function showTicket(order) {
    if (!order) return;
    const d = buildTicketDetails(order, orders);
    $('ticket-number').textContent = d.number;
    $('ticket-customer').textContent = d.customer;
    $('ticket-time').textContent = d.time;
    $('ticket-position').textContent = d.positionText;
    $('ticket-items').innerHTML = d.itemsHtml;
    if (d.note) {
      $('ticket-note-wrap').style.display = 'block';
      $('ticket-note').textContent = d.note;
    } else {
      $('ticket-note-wrap').style.display = 'none';
      $('ticket-note').textContent = '';
    }
    $('ticket-wait').textContent = d.wait;
    $('ticket-wait-note').textContent = d.waitNote;
    $('ticket-total').textContent = d.total;

    ticketOverlay.classList.add('open');
    ticketOverlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => $('ticket-close').focus({ preventScroll: true }));
  }

  function closeTicket() {
    ticketOverlay.classList.remove('open');
    ticketOverlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  // --------------------------------------------------
  // EVENTS
  // --------------------------------------------------
  function bindEvents() {
    menuGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pizza-id]');
      if (card) selectPizza(card.getAttribute('data-pizza-id'));
    });
    ingredientsList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ing-index]');
      if (btn) toggleIngredient(parseInt(btn.getAttribute('data-ing-index'), 10));
    });
    btnAddIngredient.addEventListener('click', addIngredient);
    ingredientInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addIngredient(); }
    });
    btnResetIngredients.addEventListener('click', resetIngredients);
    $('btn-add-to-ticket').addEventListener('click', addToCart);
    $('cart-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-cart]');
      if (!btn) return;
      cart.splice(parseInt(btn.getAttribute('data-remove-cart'), 10), 1);
      renderCart();
    });
    $('btn-clear-cart').addEventListener('click', () => { cart = []; renderCart(); });
    customerNameInput.addEventListener('input', renderCart);

    btnPlaceOrder.addEventListener('click', placeOrder);

    // File de préparation : uniquement si les éléments existent
    if (queueList) {
      queueList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'ticket') showTicket(getOrder(btn.getAttribute('data-order')));
        if (action === 'phase') advancePhase(btn.getAttribute('data-order'), btn.getAttribute('data-item'), btn.getAttribute('data-phase'));
      });
    }

    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFilter = btn.getAttribute('data-filter') || 'all';
        renderQueue();
      });
    });

    $('ticket-close').addEventListener('click', closeTicket);
    $('ticket-print').addEventListener('click', () => window.print());
    $('ticket-new').addEventListener('click', () => {
      closeTicket();
      customerNameInput.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    ticketOverlay.addEventListener('click', (e) => { if (e.target === ticketOverlay) closeTicket(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ticketOverlay.classList.contains('open')) closeTicket();
    });

    window.addEventListener('storage', (e) => {
      if (e.key === FV.MENU_KEY) { menu = loadMenu(); if (!getPizza(selectedPizzaId)) { selectedPizzaId = null; currentIngredients = []; } }
      if (e.key === FV.ORDERS_KEY) orders = loadOrders();
      renderAll();
    });
    setInterval(() => {
      const fresh = loadOrders();
      if (JSON.stringify(fresh) !== JSON.stringify(orders)) { orders = fresh; renderAll(); }
    }, 4000);

    if (!STORAGE_OK) $('storage-warning').style.display = 'block';
    $('btn-export-data').addEventListener('click', () => exportData());
  }

  function updateClock() { $('clock').textContent = formatTime(new Date()); }

  function seedDemoOrders() {
    if (orders.length > 0) return;
    const now = Date.now();
    const p1 = getPizza('margherita') || menu[0];
    const p2 = getPizza('diavola') || menu[1];
    if (!p1) return;
    const mkItem = (pizza, phase, note) => ({
      itemId: uid('it'), pizzaId: pizza.id, pizzaName: pizza.name, price: pizza.price,
      prepMinutes: pizza.prepMinutes, cookMinutes: pizza.cookMinutes,
      ingredients: pizza.ingredients.map(name => ({ name, included: true, custom: false })),
      note: note || '', phase
    });
    orders = [
      {
        id: uid('ord'), number: '#001', customerName: 'Sophie', note: '', status: 'preparing',
        createdAt: new Date(now - 5 * 60000).toISOString(), startedAt: new Date(now - 4 * 60000).toISOString(), readyAt: null, servedAt: null,
        estimatedWaitMinutes: p1.prepMinutes + p1.cookMinutes,
        items: [mkItem(p1, 'prep', '')]
      },
      {
        id: uid('ord'), number: '#002', customerName: 'Marc', note: 'À emporter', status: 'waiting',
        createdAt: new Date(now - 3 * 60000).toISOString(), startedAt: null, readyAt: null, servedAt: null,
        estimatedWaitMinutes: p1.prepMinutes + p1.cookMinutes + (p2 ? p2.prepMinutes + p2.cookMinutes : 0),
        items: [mkItem(p2 || p1, 'waiting', 'Bien cuite'), ...(p2 ? [mkItem(p1, 'waiting', '')] : [])]
      }
    ];
    saveOrders(orders);
  }

  function init() {
    seedDemoOrders();
    bindEvents();
    renderAll();
    updateClock();
    setInterval(updateClock, 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
