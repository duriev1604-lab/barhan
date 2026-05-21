/* BARHAN — админ-панель */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const fmt = (n) => Number(n || 0).toLocaleString('ru-RU') + ' ₽';

  const STATUS = {
    new: 'Новая',
    processing: 'В обработке',
    shipped: 'Отправлена',
    completed: 'Выполнена',
    cancelled: 'Отменена',
  };

  let categories = [];
  let confirmHandler = null;

  // ============ API ============
  async function api(url, opts = {}) {
    const res = await fetch(url, { credentials: 'same-origin', ...opts });
    if (res.status === 401) { showLogin(); throw new Error('Требуется вход'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ошибка запроса');
    return data;
  }

  // ============ Авторизация ============
  async function checkAuth() {
    try {
      const me = await api('/api/admin/me');
      showApp(me);
    } catch {
      showLogin();
    }
  }

  function showLogin() {
    $('#login-screen').hidden = false;
    $('#app').hidden = true;
  }

  function showApp(me) {
    $('#login-screen').hidden = true;
    $('#app').hidden = false;
    $('#admin-login-name').textContent = 'Вы вошли: ' + me.login;
    loadAll();
  }

  $('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#login-error');
    err.hidden = true;
    const f = e.target;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: f.login.value, password: f.password.value }),
      });
      f.reset();
      checkAuth();
    } catch (e2) {
      err.textContent = e2.message;
      err.hidden = false;
    }
  };

  $('#logout-btn').onclick = async () => {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
    showLogin();
  };

  // ============ Навигация ============
  $$('.side-link').forEach((btn) => {
    btn.onclick = () => {
      $$('.side-link').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      $$('.tab').forEach((t) => (t.hidden = true));
      $('#tab-' + btn.dataset.tab).hidden = false;
      $('.sidebar').classList.remove('open');
    };
  });
  $('#mobile-side-toggle').onclick = () => $('.sidebar').classList.toggle('open');

  // ============ Загрузка данных ============
  async function loadAll() {
    categories = await api('/api/categories').catch(() => []);
    fillCategorySelect();
    loadStats();
    loadProducts();
    loadOrders();
  }

  function fillCategorySelect() {
    $('#product-category').innerHTML = categories
      .map((c) => `<option value="${c}">${c}</option>`)
      .join('');
  }

  // ============ Сводка ============
  async function loadStats() {
    const s = await api('/api/admin/stats').catch(() => null);
    if (!s) return;
    $('#stat-grid').innerHTML = `
      ${statCell(s.products, 'Товаров в каталоге')}
      ${statCell(s.orders, 'Всего заявок')}
      ${statCell(s.new_orders, 'Новых заявок')}
      ${statCell(fmt(s.revenue), 'Выручка (выполненные)')}
    `;
    const recent = (await api('/api/admin/orders').catch(() => [])).slice(0, 5);
    $('#recent-orders').innerHTML = recent.length
      ? ordersTable(recent)
      : '<div class="empty-row">Заявок пока нет</div>';
  }

  function statCell(val, label) {
    return `<div class="stat-cell">
      <div class="stat-val">${val}</div>
      <div class="stat-label">${label}</div>
    </div>`;
  }

  function ordersTable(orders) {
    return `<table><thead><tr>
        <th>№</th><th>Клиент</th><th>Телефон</th><th>Сумма</th><th>Статус</th><th>Дата</th>
      </tr></thead><tbody>
      ${orders
        .map(
          (o) => `<tr>
        <td><strong>${o.id}</strong></td>
        <td>${esc(o.customer_name)}</td>
        <td>${esc(o.phone)}</td>
        <td>${fmt(o.total)}</td>
        <td><span class="badge ${o.status}">${STATUS[o.status]}</span></td>
        <td>${dt(o.created_at)}</td>
      </tr>`
        )
        .join('')}
      </tbody></table>`;
  }

  // ============ Товары ============
  async function loadProducts() {
    const items = await api('/api/admin/products').catch(() => []);
    const wrap = $('#products-table');
    if (!items.length) {
      wrap.innerHTML = '<div class="empty-row">Товаров пока нет. Нажмите «Добавить товар».</div>';
      return;
    }
    wrap.innerHTML = `<table><thead><tr>
        <th>Фото</th><th>Название</th><th>Категория</th><th>Цена</th><th>Склад</th><th></th>
      </tr></thead><tbody>
      ${items
        .map(
          (p) => `<tr>
        <td><img class="t-thumb" src="${p.image}" alt=""></td>
        <td><strong>${esc(p.name)}</strong></td>
        <td>${esc(p.category)}</td>
        <td>${fmt(p.price)}${
            p.old_price > p.price
              ? ` <s style="color:#999">${fmt(p.old_price)}</s>`
              : ''
          }</td>
        <td>${p.stock} шт.</td>
        <td><div class="t-actions">
          <button class="icon-btn" data-edit="${p.id}">Изменить</button>
          <button class="icon-btn danger" data-del="${p.id}">Удалить</button>
        </div></td>
      </tr>`
        )
        .join('')}
      </tbody></table>`;

    wrap.querySelectorAll('[data-edit]').forEach((b) => {
      b.onclick = () => editProduct(items.find((p) => p.id == b.dataset.edit));
    });
    wrap.querySelectorAll('[data-del]').forEach((b) => {
      const p = items.find((x) => x.id == b.dataset.del);
      b.onclick = () =>
        confirmAction(`Удалить товар «${p.name}»?`, async () => {
          await api('/api/admin/products/' + p.id, { method: 'DELETE' });
          toast('Товар удалён');
          loadProducts();
          loadStats();
        });
    });
  }

  $('#add-product-btn').onclick = () => openProductModal(null);

  function editProduct(p) { openProductModal(p); }

  function openProductModal(p) {
    const form = $('#product-form');
    form.reset();
    $('#product-msg').hidden = true;
    $('#img-preview').hidden = true;
    $('#product-modal-title').textContent = p ? 'Редактирование товара' : 'Новый товар';
    form.id.value = p ? p.id : '';
    if (p) {
      form.name.value = p.name;
      form.price.value = p.price;
      form.old_price.value = p.old_price || '';
      form.category.value = p.category;
      form.stock.value = p.stock;
      form.description.value = p.description || '';
      $('#img-preview-el').src = p.image;
      $('#img-preview').hidden = false;
    }
    openModal('#product-modal');
  }

  $('#product-form').image.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('#img-preview-el').src = URL.createObjectURL(file);
    $('#img-preview').hidden = false;
  };

  $('#product-form').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const msg = $('#product-msg');
    msg.hidden = true;
    const fd = new FormData(form);
    const id = form.id.value;
    const url = id ? '/api/admin/products/' + id : '/api/admin/products';
    // PHP не парсит multipart/form-data в PUT-запросах, поэтому
    // обновление шлём как POST с признаком _method=PUT.
    if (id) fd.append('_method', 'PUT');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api(url, { method: 'POST', body: fd });
      closeAll();
      toast(id ? 'Товар обновлён' : 'Товар добавлен');
      loadProducts();
      loadStats();
    } catch (e2) {
      msg.textContent = e2.message;
      msg.hidden = false;
    } finally {
      btn.disabled = false;
    }
  };

  // ============ Заявки ============
  async function loadOrders() {
    const status = $('#order-filter').value;
    const orders = await api(
      '/api/admin/orders' + (status ? '?status=' + status : '')
    ).catch(() => []);
    const list = $('#orders-list');
    if (!orders.length) {
      list.innerHTML = '<div class="empty-row" style="background:#fff;border:1px solid var(--line)">Заявок не найдено</div>';
      return;
    }
    list.innerHTML = orders.map(orderCard).join('');

    list.querySelectorAll('[data-status]').forEach((sel) => {
      sel.onchange = async () => {
        try {
          await api('/api/admin/orders/' + sel.dataset.status, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: sel.value }),
          });
          toast('Статус обновлён');
          loadOrders();
          loadStats();
        } catch (e) {
          toast(e.message, true);
        }
      };
    });
    list.querySelectorAll('[data-delorder]').forEach((b) => {
      b.onclick = () =>
        confirmAction(`Удалить заявку №${b.dataset.delorder}?`, async () => {
          await api('/api/admin/orders/' + b.dataset.delorder, { method: 'DELETE' });
          toast('Заявка удалена');
          loadOrders();
          loadStats();
        });
    });
  }

  $('#order-filter').onchange = loadOrders;

  function orderCard(o) {
    const items = (o.items || [])
      .map(
        (it) => `<div class="order-item-row">
          <span>${esc(it.name)} × ${it.qty}</span>
          <span>${fmt(it.sum)}</span>
        </div>`
      )
      .join('');
    const opts = Object.keys(STATUS)
      .map(
        (k) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${STATUS[k]}</option>`
      )
      .join('');
    return `<div class="order-card">
      <div class="order-head">
        <div>
          <span class="order-id">Заявка №${o.id}</span>
          <span class="order-date">${dt(o.created_at)}</span>
        </div>
        <span class="badge ${o.status}">${STATUS[o.status]}</span>
      </div>
      <div class="order-body">
        <div class="order-customer">
          <p><span class="lbl">Клиент:</span> <strong>${esc(o.customer_name)}</strong></p>
          <p><span class="lbl">Телефон:</span> ${esc(o.phone)}</p>
          ${o.email ? `<p><span class="lbl">E-mail:</span> ${esc(o.email)}</p>` : ''}
          ${o.address ? `<p><span class="lbl">Адрес:</span> ${esc(o.address)}</p>` : ''}
          ${o.comment ? `<p><span class="lbl">Комментарий:</span> ${esc(o.comment)}</p>` : ''}
        </div>
        <div class="order-items">
          ${items}
          <div class="order-total"><span>Итого</span><span>${fmt(o.total)}</span></div>
        </div>
      </div>
      <div class="order-foot">
        <label>Статус заявки:</label>
        <select class="select" data-status="${o.id}">${opts}</select>
        <button class="icon-btn danger" data-delorder="${o.id}">Удалить заявку</button>
      </div>
    </div>`;
  }

  // ============ Настройки ============
  $('#password-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#password-msg');
    msg.hidden = true;
    try {
      await api('/api/admin/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: f.current.value, next: f.next.value }),
      });
      f.reset();
      msg.textContent = 'Пароль успешно изменён';
      msg.className = 'form-msg ok';
      msg.hidden = false;
    } catch (e2) {
      msg.textContent = e2.message;
      msg.className = 'form-msg';
      msg.hidden = false;
    }
  };

  // ============ Подтверждение ============
  function confirmAction(text, handler) {
    $('#confirm-text').textContent = text;
    confirmHandler = handler;
    openModal('#confirm-modal');
  }
  $('#confirm-ok').onclick = async () => {
    if (confirmHandler) {
      try { await confirmHandler(); }
      catch (e) { toast(e.message, true); }
    }
    closeAll();
  };

  // ============ Утилиты ============
  function openModal(sel) { $(sel).classList.add('active'); }
  function closeAll() { $$('.modal').forEach((m) => m.classList.remove('active')); }
  $$('[data-close]').forEach((b) => (b.onclick = closeAll));
  $$('.modal').forEach((m) => {
    m.onclick = (e) => { if (e.target === m) closeAll(); };
  });

  let toastTimer;
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = 'toast'), 2600);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function dt(iso) {
    const d = new Date(iso);
    return d.toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  }

  checkAuth();
})();
