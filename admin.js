/**
 * FORNO VIVO — Admin : édition du menu + planning temps réel filtrable
 */
(function () {
  'use strict';
  const FV = window.FornoVivo;
  const {
    OVEN_CAPACITY, STORAGE_OK, escapeHtml, formatPrice, formatDuration, formatTime, uid,
    normalizeDish, loadMenu, saveMenu, loadOrders, saveOrders,
    countOvenItems, getOrderEtaMinutes, computeSchedule, exportData, parseImport,
    renderQueueCards, advanceItemPhase, buildTicketDetails
  } = FV;

  let menu = loadMenu();
  let orders = loadOrders();
  let editingId = null;
  let draftIngredients = [];
  let activeTab = 'planning';
  let queueFilter = 'all';

  const $ = (id) => document.getElementById(id);

  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    $('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function todayInputValue(d) {
    const date = d || new Date();
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }

  function updateClock() {
    $('admin-clock').textContent = formatTime(new Date());
  }

  function setError(msg) {
    const el = $('form-error');
    if (!msg) { el.textContent = ''; el.classList.remove('show'); }
    else { el.textContent = msg; el.classList.add('show'); }
  }

  // --------------------------------------------------
  // TABS
  // --------------------------------------------------
  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.admin-tab').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
    document.querySelectorAll('.admin-view').forEach(v => v.classList.toggle('active', v.id === 'view-' + tab));
    if (tab === 'planning' || tab === 'clients') refreshPlanning();
    else if (tab === 'queue') renderQueueAdmin();
    else renderMenuAdmin();
  }

  // --------------------------------------------------
  // PLANNING + FILTERED DISHES BY CLIENT
  // --------------------------------------------------
  function getFilteredOrders() {
    const dateStr = $('plan-date').value;
    const client = $('plan-client').value.trim().toLowerCase();
    const status = $('plan-status').value;
    return orders.filter(o => {
      if (dateStr) {
        const [y, m, d] = dateStr.split('-').map(Number);
        const created = new Date(o.createdAt);
        if (created.getFullYear() !== y || created.getMonth() + 1 !== m || created.getDate() !== d) return false;
      }
      if (client && !(o.customerName || '').toLowerCase().includes(client)) return false;
      if (status !== 'all' && o.status !== status) return false;
      return true;
    });
  }

  function getClientFilteredRows() {
    const dateStr = $('client-date').value;
    const client = $('client-filter').value.trim().toLowerCase();
    const phase = $('client-phase').value;
    const schedule = computeSchedule(orders);
    const rows = [];
    for (const o of orders) {
      if (dateStr) {
        const [y, m, d] = dateStr.split('-').map(Number);
        const created = new Date(o.createdAt);
        if (created.getFullYear() !== y || created.getMonth() + 1 !== m || created.getDate() !== d) continue;
      }
      if (client && !(o.customerName || '').toLowerCase().includes(client)) continue;
      for (const it of (o.items || [])) {
        const p = it.phase || 'waiting';
        if (phase !== 'all' && p !== phase) continue;
        rows.push({ order: o, item: it, timing: schedule.itemTimes[it.itemId] });
      }
    }
    return rows;
  }

  function phaseLabel(phase) {
    return {
      waiting: 'En attente', prep: 'Préparation', oven: 'Cuisson / Four',
      ready: 'Sortie four · Prêt', served: 'Servi'
    }[phase] || phase;
  }

  function statusLabel(status) {
    return { waiting: 'En attente', preparing: 'En cours', ready: 'Prête', served: 'Servie' }[status] || status;
  }

  function updateOvenBadge() {
    const ovenCount = countOvenItems(orders);
    $('admin-oven-count').textContent = ovenCount + '/' + OVEN_CAPACITY;
    $('oven-badge-admin').classList.toggle('is-full', ovenCount >= OVEN_CAPACITY);
  }

  // --------------------------------------------------
  // KITCHEN PREPARATION QUEUE (FIFO, same engine as index.html)
  // --------------------------------------------------
  function renderQueueAdmin() {
    $('data-status').textContent = orders.length + (orders.length > 1 ? ' commandes chargées' : ' commande chargée');
    updateOvenBadge();
    const html = renderQueueCards(orders, menu, queueFilter);
    $('admin-queue-list').innerHTML = html;
    $('admin-queue-empty').style.display = html ? 'none' : 'block';
    $('admin-queue-empty').querySelector('.queue-empty-text').textContent = queueFilter === 'all'
      ? "Les nouvelles commandes apparaîtront ici, dans l'ordre d'arrivée."
      : 'Aucune commande dans cette catégorie pour le moment.';
  }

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

    $('ticket-overlay').classList.add('open');
    $('ticket-overlay').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => $('ticket-close').focus({ preventScroll: true }));
  }

  function closeTicket() {
    $('ticket-overlay').classList.remove('open');
    $('ticket-overlay').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function refreshPlanning() {
    $('data-status').textContent = orders.length + (orders.length > 1 ? ' commandes chargées' : ' commande chargée');
    if (!STORAGE_OK) $('storage-warning').style.display = 'block';
    const filtered = getFilteredOrders();
    const schedule = computeSchedule(orders);
    updateOvenBadge();

    // Client datalist
    const names = Array.from(new Set(orders.map(o => o.customerName).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr'));
    $('client-list').innerHTML = names.map(n => `<option value="${escapeHtml(n)}"></option>`).join('');

    // Stats of the day (date-filtered, ignoring client/status filters)
    const dateStr = $('plan-date').value;
    const dayOrders = orders.filter(o => {
      if (!dateStr) return true;
      const [y, m, d] = dateStr.split('-').map(Number);
      const c = new Date(o.createdAt);
      return c.getFullYear() === y && c.getMonth() + 1 === m && c.getDate() === d;
    });
    const dayItems = dayOrders.reduce((s, o) => s + (o.items || []).length, 0);
    const activeItems = dayOrders.reduce((s, o) => s + (o.items || []).filter(i => i.phase === 'prep' || i.phase === 'oven').length, 0);
    const readyItems = dayOrders.reduce((s, o) => s + (o.items || []).filter(i => i.phase === 'ready' || i.phase === 'served').length, 0);
    $('plan-stat-tickets').textContent = String(dayOrders.length);
    $('plan-stat-dishes').textContent = String(dayItems);
    $('plan-stat-active').textContent = String(activeItems);
    $('plan-stat-ready').textContent = String(readyItems);

    // Planning table
    const tbody = $('plan-tbody');
    $('plan-empty').style.display = filtered.length ? 'none' : 'block';
    tbody.innerHTML = filtered.map(o => {
      const items = o.items || [];
      const itemsHtml = items.map(it => {
        const t = schedule.itemTimes[it.itemId];
        const etaStr = t && !t.done ? formatTime(new Date(t.ovenEnd)) : (it.phase === 'served' ? 'Servi' : 'Prêt');
        return `<div class="plan-dish-line">
          <strong>${escapeHtml(it.pizzaName)}</strong>
          <span class="pill-mini prep">prép ${it.prepMinutes}m</span>
          <span class="pill-mini cook">four ${it.cookMinutes}m</span>
          <span class="phase-badge ${it.phase || 'waiting'}">${phaseLabel(it.phase)}</span>
          <span class="plan-dish-eta">sortie ~${etaStr}</span>
        </div>`;
      }).join('');

      const eta = getOrderEtaMinutes(o, schedule);
      const etaTime = o.status === 'served' ? 'Servie' : o.status === 'ready' ? 'Prête' : formatTime(new Date(schedule.now + eta * 60000));
      return `
        <tr>
          <td><strong>${escapeHtml(o.number)}</strong></td>
          <td>${formatTime(o.createdAt)}</td>
          <td><strong>${escapeHtml(o.customerName)}</strong></td>
          <td>${itemsHtml}</td>
          <td>${items.filter(i => i.phase === 'ready' || i.phase === 'served').length}/${items.length} prêt(s)</td>
          <td><strong>${etaTime}</strong> <span class="plan-dish-eta">(${formatDuration(eta)})</span></td>
          <td><span class="order-status ${o.status}"><span class="status-dot"></span>${statusLabel(o.status)}</span></td>
        </tr>`;
    }).join('');

    // Client filtered dish rows
    const rows = getClientFilteredRows();
    const byClient = {};
    rows.forEach(r => {
      const k = r.order.customerName;
      byClient[k] = (byClient[k] || 0) + 1;
    });
    const summaryKeys = Object.keys(byClient);
    $('client-summary').innerHTML = summaryKeys.length
      ? `<p class="client-summary-title">${summaryKeys.length} client(s) · ${rows.length} plat(s)</p><div class="client-chips">${summaryKeys.map(k => `<span class="client-chip"><strong>${escapeHtml(k)}</strong> · ${byClient[k]}</span>`).join('')}</div>`
      : '<p class="client-summary-title">Aucun plat pour ce filtre</p>';

    $('client-empty').style.display = rows.length ? 'none' : 'block';
    $('client-tbody').innerHTML = rows.map(r => {
      const o = r.order, it = r.item;
      const included = (it.ingredients || []).filter(i => i.included).map(i => i.name);
      const removed = (it.ingredients || []).filter(i => !i.included && !i.custom).map(i => i.name);
      let ing = escapeHtml(included.join(', ') || 'Aucun');
      if (removed.length) ing += ' <span class="ing-removed">(sans ' + escapeHtml(removed.join(', ')) + ')</span>';
      const eta = r.timing && !r.timing.done ? formatTime(new Date(r.timing.ovenEnd)) : '—';
      return `
        <tr>
          <td><strong>${escapeHtml(o.customerName)}</strong></td>
          <td>${escapeHtml(o.number)}</td>
          <td><strong>${escapeHtml(it.pizzaName)}</strong> ${it.note ? `<span class="table-note">(${escapeHtml(it.note)})</span>` : ''}</td>
          <td><span class="pill-mini prep">${it.prepMinutes} min</span></td>
          <td><span class="pill-mini cook">${it.cookMinutes} min</span></td>
          <td class="table-ing">${ing}</td>
          <td><span class="phase-badge ${it.phase || 'waiting'}">${phaseLabel(it.phase)}</span></td>
          <td>${eta}</td>
        </tr>`;
    }).join('');

    $('plan-last-refresh').textContent = 'mis à jour à ' + formatTime(new Date());
  }

  // --------------------------------------------------
  // MENU ADMIN
  // --------------------------------------------------
  function renderMenuStats() {
    $('admin-stat-count').textContent = String(menu.length);
    const avgPrep = menu.length ? Math.round(menu.reduce((s, p) => s + p.prepMinutes, 0) / menu.length) : 0;
    const avgCook = menu.length ? Math.round(menu.reduce((s, p) => s + p.cookMinutes, 0) / menu.length) : 0;
    $('admin-stat-prep').textContent = menu.length ? avgPrep + ' min' : '—';
    $('admin-stat-cook').textContent = menu.length ? avgCook + ' min' : '—';
    $('admin-stat-oven').textContent = String(OVEN_CAPACITY);
    $('oven-setting-value').textContent = String(OVEN_CAPACITY);
  }

  function renderMenuAdmin() {
    renderMenuStats();
    const list = $('admin-dish-list');
    $('admin-empty').style.display = menu.length ? 'none' : 'block';
    if (menu.length === 0) { list.innerHTML = ''; return; }
    list.innerHTML = menu.map(p => {
      const tags = [];
      if (p.popular) tags.push('Populaire');
      if (p.tags.includes('veg')) tags.push('Végé');
      if (p.tags.includes('hot')) tags.push('Epicée');
      const tagText = tags.length ? ' · ' + tags.join(' · ') : '';
      const img = p.image
        ? `<img class="admin-dish-img" src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"><div class="admin-dish-img placeholder" style="display:none;" aria-hidden="true">🍕</div>`
        : '<div class="admin-dish-img placeholder" aria-hidden="true">🍕</div>';
      return `
        <article class="admin-dish-card ${editingId === p.id ? 'editing' : ''}" data-dish-id="${escapeHtml(p.id)}">
          ${img}
          <div>
            <h3 class="admin-dish-name">${escapeHtml(p.name)}</h3>
            <div class="admin-dish-meta">
              <span><strong style="color:var(--ink);">${formatPrice(p.price)}</strong></span>
              <span><span class="pill-mini prep">prép ${p.prepMinutes} min</span></span>
              <span><span class="pill-mini cook">cuisson ${p.cookMinutes} min</span></span>
              ${tagText}
            </div>
            <p class="admin-dish-ing">${p.ingredients.length ? escapeHtml(p.ingredients.join(', ')) : '<em>Aucun ingrédient</em>'}</p>
          </div>
          <div class="admin-dish-actions">
            <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(p.id)}" aria-label="Modifier ${escapeHtml(p.name)}" title="Modifier">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${escapeHtml(p.id)}" aria-label="Supprimer ${escapeHtml(p.name)}" title="Supprimer">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </article>`;
    }).join('');
  }

  function renderDraftIngredients() {
    $('ing-count').textContent = draftIngredients.length + (draftIngredients.length > 1 ? ' ingrédients' : ' ingrédient');
    if (draftIngredients.length === 0) {
      $('dish-ingredients-list').innerHTML = '<li class="ingredient-chip removed" style="pointer-events:none;"><span class="ingredient-name">Aucun ingrédient — ajoutez-en au moins un.</span></li>';
      return;
    }
    $('dish-ingredients-list').innerHTML = draftIngredients.map((name, index) => `
      <li class="ingredient-chip">
        <span class="ingredient-name">${escapeHtml(name)}</span>
        <button type="button" class="ing-remove" data-remove-ing="${index}" aria-label="Retirer ${escapeHtml(name)}" title="Retirer">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </li>`).join('');
  }

  function resetForm() {
    editingId = null;
    draftIngredients = [];
    $('dish-form').reset();
    $('dish-id').value = '';
    $('dish-prep').value = '2';
    $('dish-cook').value = '3';
    $('editor-title').textContent = 'Ajouter un plat';
    $('editor-sub').textContent = 'Définissez le temps de préparation, le temps de cuisson (sortie four) et les ingrédients.';
    $('btn-save-label').textContent = 'Enregistrer le plat';
    setError('');
    renderDraftIngredients();
    renderMenuAdmin();
  }

  function startEdit(id) {
    const dish = menu.find(p => p.id === id);
    if (!dish) return;
    editingId = dish.id;
    draftIngredients = dish.ingredients.slice();
    $('dish-id').value = dish.id;
    $('dish-name').value = dish.name;
    $('dish-price').value = Number(dish.price).toFixed(2);
    $('dish-desc').value = dish.description || '';
    $('dish-prep').value = dish.prepMinutes;
    $('dish-cook').value = dish.cookMinutes;
    $('dish-image').value = dish.image || '';
    $('dish-veg').checked = dish.tags.includes('veg');
    $('dish-hot').checked = dish.tags.includes('hot');
    $('dish-popular').checked = !!dish.popular;
    $('editor-title').textContent = 'Modifier le plat';
    $('editor-sub').textContent = 'Mettez à jour les informations de « ' + dish.name + ' ».';
    $('btn-save-label').textContent = 'Mettre à jour le plat';
    setError('');
    renderDraftIngredients();
    renderMenuAdmin();
    $('editor-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('dish-name').focus({ preventScroll: true });
  }

  function deleteDish(id) {
    const dish = menu.find(p => p.id === id);
    if (!dish) return;
    if (!window.confirm('Supprimer « ' + dish.name + ' » du menu ? Les commandes existantes conservent leur historique.')) return;
    menu = menu.filter(p => p.id !== id);
    saveMenu(menu);
    if (editingId === id) resetForm();
    renderMenuAdmin();
    toast('Plat supprimé : ' + dish.name, 'success');
  }

  function addIngredient() {
    const input = $('dish-ingredient-input');
    const raw = input.value.trim();
    if (!raw) { input.focus(); return; }
    if (draftIngredients.some(i => i.toLowerCase() === raw.toLowerCase())) { setError('Cet ingrédient est déjà dans la liste.'); return; }
    draftIngredients.push(raw);
    input.value = '';
    setError('');
    renderDraftIngredients();
    input.focus();
  }

  function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const name = $('dish-name').value.trim();
    const price = Number($('dish-price').value);
    const description = $('dish-desc').value.trim();
    const prepMinutes = Math.round(Number($('dish-prep').value));
    const cookMinutes = Math.round(Number($('dish-cook').value));
    const image = $('dish-image').value.trim();
    const tags = [];
    if ($('dish-veg').checked) tags.push('veg');
    if ($('dish-hot').checked) tags.push('hot');
    const popular = $('dish-popular').checked;

    if (!name) { setError('Le nom du plat est obligatoire.'); $('dish-name').focus(); return; }
    if (!Number.isFinite(price) || price < 0) { setError('Le prix doit être un nombre valide (0 ou plus).'); $('dish-price').focus(); return; }
    if (!Number.isFinite(prepMinutes) || prepMinutes < 1 || prepMinutes > 120) { setError('Temps de préparation : entre 1 et 120 minutes.'); $('dish-prep').focus(); return; }
    if (!Number.isFinite(cookMinutes) || cookMinutes < 1 || cookMinutes > 120) { setError('Temps de cuisson : entre 1 et 120 minutes.'); $('dish-cook').focus(); return; }
    if (draftIngredients.length === 0) { setError('Ajoutez au moins un ingrédient au plat.'); $('dish-ingredient-input').focus(); return; }
    if (menu.some(p => p.id !== editingId && p.name.toLowerCase() === name.toLowerCase())) { setError('Un plat porte déjà ce nom.'); $('dish-name').focus(); return; }

    const dishData = normalizeDish({
      id: editingId || uid('plat'), name, description, price: Math.round(price * 100) / 100,
      prepMinutes, cookMinutes, image, tags, popular, ingredients: draftIngredients
    });

    if (editingId) {
      const idx = menu.findIndex(p => p.id === editingId);
      if (idx === -1) { setError('Plat introuvable.'); return; }
      menu[idx] = dishData;
      saveMenu(menu);
      renderMenuAdmin();
      toast('Plat mis à jour : ' + name, 'success');
      $('editor-sub').textContent = 'Mettez à jour les informations de « ' + name + ' ».';
    } else {
      menu.push(dishData);
      saveMenu(menu);
      toast('Plat ajouté : ' + name, 'success');
      resetForm();
    }
  }

  function bindEvents() {
    document.querySelectorAll('.admin-tab').forEach(tab => {
      tab.addEventListener('click', () => switchTab(tab.getAttribute('data-tab')));
    });

    ['plan-date', 'plan-client', 'plan-status', 'client-filter', 'client-date', 'client-phase'].forEach(id => {
      $(id).addEventListener('input', refreshPlanning);
      $(id).addEventListener('change', refreshPlanning);
    });
    $('plan-refresh').addEventListener('click', () => { orders = loadOrders(); refreshPlanning(); toast('Planning actualisé.'); });

    document.querySelectorAll('[data-today]').forEach(btn => {
      btn.addEventListener('click', () => { $(btn.getAttribute('data-today')).value = todayInputValue(); refreshPlanning(); });
    });
    document.querySelectorAll('[data-clear-date]').forEach(btn => {
      btn.addEventListener('click', () => { $(btn.getAttribute('data-clear-date')).value = ''; refreshPlanning(); });
    });

    $('btn-export-data').addEventListener('click', () => { exportData(); toast('Export JSON téléchargé.'); });
    $('btn-import-data').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = parseImport(reader.result);
          if (data.menu) { menu = data.menu; saveMenu(menu); renderMenuAdmin(); }
          if (data.orders) { orders = data.orders; saveOrders(orders); }
          refreshPlanning();
          if (activeTab === 'queue') renderQueueAdmin();
          toast('Données importées : ' + (data.orders ? data.orders.length : 0) + ' commande(s).', 'success');
        } catch (err) {
          toast('Import impossible : ' + err.message);
        }
        e.target.value = '';
      };
      reader.readAsText(file, 'utf-8');
    });

    $('btn-new-dish').addEventListener('click', () => { resetForm(); $('dish-name').focus(); });
    $('btn-reset-form').addEventListener('click', resetForm);
    $('btn-cancel-edit').addEventListener('click', resetForm);
    $('btn-add-dish-ingredient').addEventListener('click', addIngredient);
    $('dish-ingredient-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addIngredient(); } });
    $('dish-ingredients-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-ing]');
      if (btn) { draftIngredients.splice(parseInt(btn.getAttribute('data-remove-ing'), 10), 1); renderDraftIngredients(); }
    });
    $('admin-dish-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (action === 'edit') startEdit(id);
      if (action === 'delete') deleteDish(id);
    });
    $('dish-form').addEventListener('submit', handleSubmit);

    // Preparation queue filters & actions
    document.querySelectorAll('#view-queue .filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        queueFilter = btn.getAttribute('data-filter') || 'all';
        document.querySelectorAll('#view-queue .filter-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderQueueAdmin();
      });
    });
    $('admin-queue-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'phase') {
        const result = advanceItemPhase(orders, btn.getAttribute('data-order'), btn.getAttribute('data-item'), btn.getAttribute('data-phase'));
        if (result.ok) { renderQueueAdmin(); refreshPlanning(); }
        toast(result.message, result.type);
      } else if (action === 'ticket') {
        showTicket(orders.find(o => o.id === btn.getAttribute('data-order')));
      }
    });
    $('ticket-close').addEventListener('click', closeTicket);
    $('ticket-close-bottom').addEventListener('click', closeTicket);
    $('ticket-print').addEventListener('click', () => window.print());
    $('ticket-overlay').addEventListener('click', (e) => { if (e.target === $('ticket-overlay')) closeTicket(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('ticket-overlay').classList.contains('open')) closeTicket(); });

    // Live refresh from other tabs
    window.addEventListener('storage', (e) => {
      if (e.key === FV.MENU_KEY) { menu = loadMenu(); renderMenuAdmin(); if (activeTab === 'queue') renderQueueAdmin(); }
      if (e.key === FV.ORDERS_KEY) {
        orders = loadOrders();
        if (activeTab === 'queue') renderQueueAdmin();
        else refreshPlanning();
      }
    });
  }

  // --------------------------------------------------
  // AUTH (local session gate)
  // --------------------------------------------------
  const AUTH_USER = 'admin';
  const AUTH_PASS = 'fornovivo';
  const AUTH_KEY = 'forno-vivo-admin-auth-v1';
  let appStarted = false;

  function isAuthed() {
    try { return sessionStorage.getItem(AUTH_KEY) === '1'; } catch (e) { return false; }
  }
  function setAuthed(v) {
    try { if (v) sessionStorage.setItem(AUTH_KEY, '1'); else sessionStorage.removeItem(AUTH_KEY); } catch (e) { /* ignore */ }
  }
  function showLogin(msg) {
    $('login-overlay').style.display = 'flex';
    $('admin-app').style.display = 'none';
    const err = $('login-error');
    if (msg) { err.textContent = msg; err.classList.add('show'); } else { err.textContent = ''; err.classList.remove('show'); }
  }
  function showApp() {
    $('login-overlay').style.display = 'none';
    $('admin-app').style.display = '';
  }
  function startApp() {
    if (appStarted) { showApp(); refreshPlanning(); return; }
    appStarted = true;
    // No date filter by default: show all dates. Use "Aujourd'hui" to restrict.
    $('plan-date').value = '';
    $('client-date').value = '';
    bindEvents();
    refreshPlanning();
    resetForm();
    updateClock();
    setInterval(updateClock, 15000);
    // Auto-refresh every 2.5s as orders are launched on the orders page
    setInterval(() => {
      orders = loadOrders();
      updateOvenBadge();
      if (activeTab === 'queue') renderQueueAdmin();
      else if (activeTab === 'planning' || activeTab === 'clients') refreshPlanning();
    }, 2500);
    showApp();
  }

  function init() {
    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const user = $('login-user').value.trim();
      const pass = $('login-pass').value;
      if (user === AUTH_USER && pass === AUTH_PASS) {
        setAuthed(true);
        $('login-pass').value = '';
        startApp();
      } else {
        showLogin('Identifiant ou mot de passe incorrect.');
      }
    });
    $('btn-logout').addEventListener('click', () => {
      setAuthed(false);
      $('login-pass').value = '';
      showLogin('');
    });

    if (isAuthed()) startApp();
    else showLogin('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
