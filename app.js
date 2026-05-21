/* BARHAN — витрина: каталог, корзина, оформление заказа, анимации */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Number(n).toLocaleString('ru-RU') + ' ₽';
  const CART_KEY = 'barhan_cart';

  // ---------- Состояние ----------
  let products = [];
  let cart = loadCart();
  let activeCategory = 'Все';
  let modalProduct = null;
  let modalQty = 1;

  function loadCart() {
    try {
      const v = JSON.parse(localStorage.getItem(CART_KEY));
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {}
  }

  // ---------- Загрузка ----------
  async function init() {
    $('#year').textContent = new Date().getFullYear();
    setupScroll();
    await loadCategories();
    await loadProducts();
    renderCart();
    bindEvents();
    revealObserve();
  }

  function setCategory(cat) {
    activeCategory = cat;
    // Синхронизируем выделение в чипах и в панели
    document.querySelectorAll('.chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.cat === cat);
    });
    document.querySelectorAll('.cat-panel-item').forEach((c) => {
      c.classList.toggle('active', c.dataset.cat === cat);
    });
    loadProducts();
  }

  async function loadCategories() {
    const cats = await fetch('/api/categories').then((r) => r.json()).catch(() => []);
    const all = ['Все', ...cats];

    // Чипы в каталоге
    const wrap = $('#category-chips');
    wrap.innerHTML = '';
    all.forEach((cat) => {
      const b = document.createElement('button');
      b.className = 'chip' + (cat === activeCategory ? ' active' : '');
      b.dataset.cat = cat;
      b.textContent = cat;
      b.onclick = () => setCategory(cat);
      wrap.appendChild(b);
    });

    // Список в выезжающей панели категорий
    const panel = $('#cat-panel-list');
    panel.innerHTML = '';
    all.forEach((cat) => {
      const b = document.createElement('button');
      b.className = 'cat-panel-item' + (cat === activeCategory ? ' active' : '');
      b.dataset.cat = cat;
      b.textContent = cat;
      b.onclick = () => {
        setCategory(cat);
        closeCatPanel();
        document.getElementById('catalog')
          .scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      panel.appendChild(b);
    });
  }

  async function loadProducts() {
    const params = new URLSearchParams();
    if (activeCategory !== 'Все') params.set('category', activeCategory);
    const sort = $('#sort').value;
    if (sort) params.set('sort', sort);
    const search = $('#search').value.trim();
    if (search) params.set('search', search);

    try {
      products = await fetch('/api/products?' + params).then((r) => r.json());
    } catch {
      products = [];
    }
    renderProducts();
  }

  function renderProducts() {
    const grid = $('#products');
    grid.innerHTML = '';
    $('#empty-state').hidden = products.length > 0;

    products.forEach((p, i) => {
      const onSale = p.old_price && p.old_price > p.price;
      const discPct = onSale ? Math.round((1 - p.price / p.old_price) * 100) : 0;
      const out = Number(p.stock) <= 0;
      const card = document.createElement('article');
      card.className = 'card';
      card.setAttribute('data-reveal', '');
      card.style.transitionDelay = Math.min(i, 8) * 0.06 + 's';
      card.innerHTML = `
        <div class="card-img-wrap">
          <img class="card-img" src="${p.image}" alt="${escapeAttr(p.name)}"
            loading="lazy" decoding="async" />
          ${out ? '<span class="card-out">Нет в наличии</span>' : ''}
        </div>
        <div class="card-body">
          <div class="card-cat">${escapeHtml(p.category)}</div>
          <div class="card-name">${escapeHtml(p.name)}</div>
          <div class="card-price-row">
            <span class="card-price">${fmt(p.price)}</span>
            ${onSale ? `<span class="card-old">${fmt(p.old_price)}</span>` : ''}
          </div>
          ${onSale ? `<div class="card-disc-row"><span class="card-disc">Скидка −${discPct}%</span></div>` : ''}
        </div>`;
      card.onclick = () => openProduct(p);
      grid.appendChild(card);
    });
    revealObserve();
  }

  // ---------- Модальное окно товара ----------
  function openProduct(p) {
    modalProduct = p;
    modalQty = 1;
    const onSale = p.old_price && p.old_price > p.price;
    const img = $('#pm-img');
    img.src = p.image;
    img.alt = p.name;
    $('#pm-cat').textContent = p.category;
    $('#pm-name').textContent = p.name;
    $('#pm-price').textContent = fmt(p.price);
    $('#pm-old').textContent = onSale ? fmt(p.old_price) : '';
    $('#pm-old').style.display = onSale ? '' : 'none';
    $('#pm-desc').textContent = p.description || 'Описание появится позже.';
    $('#pm-qty').textContent = '1';
    const out = Number(p.stock) <= 0;
    $('#pm-stock').textContent = out ? 'Нет в наличии' : `В наличии: ${p.stock} шт.`;
    const addBtn = $('#pm-add');
    addBtn.disabled = out;
    addBtn.textContent = out ? 'Нет в наличии' : 'Добавить в корзину';
    openModal('#product-modal');
  }

  function changeQty(delta) {
    if (!modalProduct) return;
    const max = Number(modalProduct.stock) || 99;
    modalQty = Math.max(1, Math.min(max, modalQty + delta));
    $('#pm-qty').textContent = modalQty;
  }

  // ---------- Корзина ----------
  function addToCart(product, qty) {
    const q = Math.max(1, Number(qty) || 1);
    const line = cart.find((c) => c.id === product.id);
    if (line) {
      line.qty = Math.min(99, line.qty + q);
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        price: Number(product.price),
        image: product.image,
        qty: q,
      });
    }
    saveCart();
    renderCart();
    toast('Товар добавлен в корзину');
  }

  function cartTotal() {
    return cart.reduce((s, c) => s + c.price * c.qty, 0);
  }

  function renderCart() {
    const count = cart.reduce((s, c) => s + c.qty, 0);
    const badge = $('#cart-count');
    badge.textContent = count;
    badge.hidden = count === 0;

    const box = $('#cart-items');
    box.innerHTML = '';
    if (cart.length === 0) {
      box.innerHTML = '<p class="cart-empty">Корзина пуста. Добавьте товары из каталога.</p>';
      $('#cart-summary').style.display = 'none';
      $('#to-checkout').disabled = true;
    } else {
      $('#cart-summary').style.display = '';
      $('#to-checkout').disabled = false;
      cart.forEach((c) => {
        const row = document.createElement('div');
        row.className = 'cart-line';
        row.innerHTML = `
          <img class="cart-line-img" src="${c.image}" alt="${escapeAttr(c.name)}"
            loading="lazy" decoding="async" />
          <div class="cart-line-main">
            <div class="cart-line-name">${escapeHtml(c.name)}</div>
            <div class="cart-line-price">${fmt(c.price)} × ${c.qty} = ${fmt(c.price * c.qty)}</div>
            <div class="cart-line-foot">
              <div class="mini-qty">
                <button data-act="dec" data-id="${c.id}">−</button>
                <span>${c.qty}</span>
                <button data-act="inc" data-id="${c.id}">+</button>
              </div>
              <button class="cart-remove" data-act="rm" data-id="${c.id}">Удалить</button>
            </div>
          </div>`;
        box.appendChild(row);
      });
    }
    $('#cart-total').textContent = fmt(cartTotal());
    $('#checkout-total').textContent = fmt(cartTotal());
  }

  function cartAction(act, id) {
    const line = cart.find((c) => c.id === id);
    if (!line) return;
    if (act === 'inc') line.qty = Math.min(99, line.qty + 1);
    if (act === 'dec') line.qty = Math.max(1, line.qty - 1);
    if (act === 'rm') cart = cart.filter((c) => c.id !== id);
    saveCart();
    renderCart();
  }

  // ---------- Оформление заказа ----------
  async function submitOrder(e) {
    e.preventDefault();
    const form = e.target;
    const err = $('#checkout-error');
    err.hidden = true;

    if (cart.length === 0) { showError('Корзина пуста'); return; }
    if (!form.consent.checked) {
      showError('Необходимо согласие на обработку персональных данных');
      return;
    }

    const payload = {
      customer_name: form.customer_name.value.trim(),
      phone: form.phone.value.trim(),
      email: form.email.value.trim(),
      address: form.address.value.trim(),
      comment: form.comment.value.trim(),
      consent: true,
      items: cart.map((c) => ({ id: c.id, qty: c.qty })),
    };

    const btn = $('#checkout-submit');
    btn.disabled = true;
    btn.textContent = 'Отправка…';
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка оформления');

      cart = [];
      saveCart();
      renderCart();
      form.reset();
      closeModal('#checkout-modal');
      $('#success-order').textContent = '№ ' + data.order_id;
      openModal('#success-modal');
    } catch (e2) {
      showError(e2.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Отправить заявку';
    }

    function showError(msg) { err.textContent = msg; err.hidden = false; }
  }

  // ---------- Модальные окна ----------
  function openModal(sel) { $(sel).classList.add('active'); document.body.style.overflow = 'hidden'; }
  function closeModal(sel) { $(sel).classList.remove('active'); document.body.style.overflow = ''; }
  function closeAll() {
    document.querySelectorAll('.modal').forEach((m) => m.classList.remove('active'));
    document.body.style.overflow = '';
  }

  // ---------- Прокрутка: прогресс-бар + reveal ----------
  function setupScroll() {
    const bar = $('#scroll-progress');
    const fab = $('#cat-fab');
    const catalog = $('#catalog');
    const onScroll = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      const pct = max > 0 ? (h.scrollTop / max) * 100 : 0;
      bar.style.width = pct + '%';

      // Плавающая кнопка категорий: видна, только пока на экране сам каталог.
      // Прячется и до каталога, и после него (в блоке «О нас» и ниже).
      const r = catalog.getBoundingClientRect();
      const vh = window.innerHeight;
      const show = r.top < vh * 0.5 && r.bottom > vh * 0.2;
      fab.classList.toggle('visible', show);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  }

  // ---- Панель категорий ----
  function openCatPanel() {
    $('#cat-panel').classList.add('active');
    $('#cat-panel-overlay').classList.add('active');
    document.body.style.overflow = 'hidden';
  }
  function closeCatPanel() {
    $('#cat-panel').classList.remove('active');
    $('#cat-panel-overlay').classList.remove('active');
    document.body.style.overflow = '';
  }

  let revealIO;
  function revealObserve() {
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('revealed'));
      return;
    }
    if (!revealIO) {
      revealIO = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add('revealed');
            revealIO.unobserve(en.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    }
    document.querySelectorAll('[data-reveal]:not(.revealed)').forEach((el) => revealIO.observe(el));
  }

  // ---------- Утилиты ----------
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s); }

  // ---------- События ----------
  function bindEvents() {
    $('#sort').onchange = loadProducts;
    let searchTimer;
    $('#search').oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadProducts, 300);
    };

    // Корзина открывается ТОЛЬКО по кнопке в хедере
    $('#cart-toggle').onclick = () => openModal('#cart-modal');

    // Плавающая кнопка и панель категорий
    $('#cat-fab').onclick = openCatPanel;
    $('#cat-panel-close').onclick = closeCatPanel;
    $('#cat-panel-overlay').onclick = closeCatPanel;

    // Мобильное меню
    const burger = $('#burger');
    const mobileNav = $('#mobile-nav');
    const navOverlay = $('#nav-overlay');
    function setMenu(open) {
      burger.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      mobileNav.classList.toggle('active', open);
      navOverlay.classList.toggle('active', open);
      document.body.style.overflow = open ? 'hidden' : '';
    }
    burger.onclick = () => setMenu(!mobileNav.classList.contains('active'));
    navOverlay.onclick = () => setMenu(false);
    document.querySelectorAll('#mobile-nav a').forEach((a) => {
      a.onclick = () => setMenu(false);
    });

    // Товар
    $('#pm-minus').onclick = () => changeQty(-1);
    $('#pm-plus').onclick = () => changeQty(1);
    $('#pm-add').onclick = () => {
      if (modalProduct && Number(modalProduct.stock) > 0) {
        addToCart(modalProduct, modalQty);
        closeModal('#product-modal');
        // Корзина НЕ открывается автоматически — только уведомление
      }
    };

    $('#cart-items').onclick = (e) => {
      const btn = e.target.closest('[data-act]');
      if (btn) cartAction(btn.dataset.act, Number(btn.dataset.id));
    };
    $('#to-checkout').onclick = () => {
      if (cart.length) { closeModal('#cart-modal'); openModal('#checkout-modal'); }
    };
    $('#checkout-form').onsubmit = submitOrder;

    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeAll));
    document.querySelectorAll('.modal').forEach((m) => {
      m.onclick = (e) => { if (e.target === m) closeAll(); };
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeAll(); setMenu(false); closeCatPanel(); }
    });
  }

  init();
})();
