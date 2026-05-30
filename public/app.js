const store = {
  get session() {
    return JSON.parse(localStorage.getItem("yourorder.session") || "null");
  },
  set session(value) {
    localStorage.setItem("yourorder.session", JSON.stringify(value));
  },
  clear() {
    localStorage.removeItem("yourorder.session");
  }
};

function decodeJwt(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload));
  } catch {
    return {};
  }
}

function currentUser() {
  const session = store.session;
  if (!session?.accessToken) return null;
  return { ...decodeJwt(session.accessToken), accessToken: session.accessToken, refreshToken: session.refreshToken };
}

function requireAuth() {
  const user = currentUser();
  if (!user) {
    location.href = "/login";
    return null;
  }
  return user;
}

function requireAdmin() {
  const user = requireAuth();
  if (!user) return null;
  if (user.role !== "ADMIN") {
    document.querySelector("main").innerHTML = `
      <section class="panel">
        <h1>Доступ закрыт</h1>
        <p>Админ-панель доступна только пользователям с ролью ADMIN.</p>
        <a class="button" href="/">На главную</a>
      </section>`;
    return null;
  }
  return user;
}

function updateShell() {
  const user = currentUser();
  document.querySelectorAll("[data-user]").forEach((node) => {
    node.textContent = user ? `${user.username} · ${user.role}` : "Гость";
  });
  document.querySelectorAll("[data-auth-only]").forEach((node) => {
    node.hidden = !user;
  });
  document.querySelectorAll("[data-admin-only]").forEach((node) => {
    node.hidden = user?.role !== "ADMIN";
  });
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const user = currentUser();
  if (user?.accessToken) headers.Authorization = `Bearer ${user.accessToken}`;

  const response = await fetch(`/api/proxy?path=${encodeURIComponent(path)}`, {
    ...options,
    headers,
    body: options.body && typeof options.body !== "string" ? JSON.stringify(options.body) : options.body
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    throw new Error(typeof data === "string" ? data : data?.message || `HTTP ${response.status}`);
  }

  return data;
}

function pageInfo(page) {
  if (!page) return { items: [], total: 0 };
  return { items: page.content || [], total: page.totalElements ?? (page.content || []).length };
}

function money(value) {
  return new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" }).format(Number(value || 0));
}

function setStatus(message, tone = "ok") {
  const node = document.querySelector("[data-status]");
  if (!node) return;
  node.textContent = message;
  node.dataset.tone = tone;
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function initLogin() {
  updateShell();
  const loginForm = document.querySelector("[data-login-form]");
  const registerForm = document.querySelector("[data-register-form]");
  const tabs = document.querySelectorAll("[data-auth-tab]");
  const panels = document.querySelectorAll("[data-auth-panel]");

  function selectTab(name) {
    tabs.forEach((tab) => {
      tab.setAttribute("aria-selected", String(tab.dataset.authTab === name));
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.authPanel !== name;
    });
    setStatus(name === "login" ? "Введите логин и пароль." : "Заполните данные нового пользователя.");
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => selectTab(tab.dataset.authTab));
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const body = formData(loginForm);
      const data = await api("/auth/login", { method: "POST", body });
      store.session = data.tokenResponseDTO;
      location.href = "/";
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const body = formData(registerForm);
      const data = await api("/auth/register", { method: "POST", body });
      store.session = data.tokenResponseDTO;
      location.href = "/";
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });
}

async function initHome() {
  updateShell();
  document.querySelector("[data-logout]")?.addEventListener("click", () => {
    store.clear();
    location.href = "/login";
  });
}

async function initProducts() {
  const user = requireAuth();
  if (!user) return;
  updateShell();
  const list = document.querySelector("[data-products]");
  const pageInput = document.querySelector("[name=page]");

  async function load() {
    try {
      const page = await api(`/customer/products?page=${pageInput.value || 0}&size=12`);
      const { items, total } = pageInfo(page);
      list.innerHTML = items.map((product) => `
        <article class="item">
          <h3>${product.name}</h3>
          <p>${money(product.price)}</p>
          <button data-order="${product.id}">Купить</button>
        </article>
      `).join("") || `<p class="muted">Товаров пока нет.</p>`;
      setStatus(`Найдено товаров: ${total}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  }

  list.addEventListener("click", async (event) => {
    const productId = event.target.dataset.order;
    if (!productId) return;
    try {
      const order = await api("/customer/orders", {
        method: "POST",
        body: { items: [{ productId, quantity: 1 }] }
      });
      setStatus(`Заказ создан: ${order.id}. Статус: ${order.status}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-load-products]").addEventListener("click", load);
  await load();
}

async function initMerchant() {
  const user = requireAuth();
  if (!user) return;
  updateShell();
  const companyPanel = document.querySelector("[data-company-panel]");
  const companySwitch = document.querySelector("[data-company-switch]");
  const productForm = document.querySelector("[data-product-form]");
  const sellersList = document.querySelector("[data-company-sellers]");
  const products = document.querySelector("[data-merchant-products]");
  let companies = [];

  function activeCompanyId() {
    return companySwitch.value || companies[0]?.id || "";
  }

  function currentCompany() {
    return companies.find((company) => company.id === activeCompanyId());
  }

  async function loadCompanies() {
    const page = await api("/api/seller/companies/my?page=0&size=50");
    const { items } = pageInfo(page);
    const previousCompanyId = activeCompanyId();
    companies = items;
    companySwitch.innerHTML = items.map((company) => `<option value="${company.id}">${escapeHtml(company.name)}</option>`).join("");
    if (items.some((company) => company.id === previousCompanyId)) {
      companySwitch.value = previousCompanyId;
    }
    companyPanel.hidden = items.length === 0;
    productForm.hidden = items.length === 0;
    if (items.length === 0) {
      products.innerHTML = `<p class="muted">Сначала создайте компанию, потом можно будет публиковать товары.</p>`;
      sellersList.innerHTML = "";
      setStatus("У вас пока нет компаний. Создайте первую компанию.");
    }
    return items;
  }

  async function loadSellers() {
    const companyId = activeCompanyId();
    if (!companyId) return;
    const company = currentCompany();
    const page = await api(`/api/seller/companies/${companyId}/sellers?page=0&size=50`);
    const { items } = pageInfo(page);
    sellersList.innerHTML = `
      <p class="muted">Пользователи компании</p>
      ${items.map((seller) => {
        const isMe = seller.userId === user.sub;
        const isOwner = seller.userId === company?.ownerId || seller.role === "OWNER";
        const action = isOwner
          ? `<span class="muted">владелец</span>`
          : `<button data-remove-seller="${seller.userId}">${isMe ? "Выйти" : "Удалить"}</button>`;
        return `<article class="mini-row"><span>${seller.userId}</span><span>${seller.role}</span>${action}</article>`;
      }).join("") || `<p class="muted">Пользователей нет.</p>`}
    `;
  }

  async function loadProducts() {
    const companyId = activeCompanyId();
    if (!companyId) return;
    const page = await api(`/api/seller/products?companyId=${companyId}&page=0&size=50`);
    const { items } = pageInfo(page);
    products.innerHTML = items.map((product) => `
      <article class="management-card" data-product-id="${product.id}">
        <div>
          <h3>${escapeHtml(product.name)}</h3>
          <p class="muted">${money(product.price)} · склад ${product.quantity ?? 0}, резерв ${product.reservedQuantity ?? 0}</p>
        </div>
        <div class="control-grid">
          <label>Название <input name="name" value="${escapeHtml(product.name)}"></label>
          <label>Цена <input name="price" type="number" min="0.01" step="0.01" value="${product.price}"></label>
          <button data-update="${product.id}">Сохранить</button>
          <label>Количество <input name="quantity" type="number" min="0" value="${product.quantity ?? 0}"></label>
          <button data-stock="${product.id}">Обновить склад</button>
          <label>Резерв <input name="amount" type="number" min="1" value="1"></label>
          <button data-reserve="${product.id}">+ резерв</button>
          <button data-release="${product.id}">- резерв</button>
          <button class="danger" data-delete="${product.id}">Удалить</button>
        </div>
      </article>
    `).join("") || `<p class="muted">У торговца пока нет товаров.</p>`;
  }

    document.querySelector("[data-company-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/seller/companies", { method: "POST", body: formData(event.target) });
      await loadCompanies();
      await loadSellers();
      await loadProducts();
      setStatus("Компания создана");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  companySwitch.addEventListener("change", async () => {
    try {
      await loadSellers();
      await loadProducts();
      setStatus(`Активная компания: ${currentCompany()?.name || activeCompanyId()}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-refresh-company]").addEventListener("click", async () => {
    try {
      await loadCompanies();
      await loadSellers();
      await loadProducts();
      setStatus("Компания обновлена");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-add-seller-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api(`/api/seller/companies/${activeCompanyId()}/sellers`, {
        method: "POST",
        body: formData(event.target)
      });
      event.target.reset();
      await loadSellers();
      setStatus("Пользователь добавлен в компанию");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  sellersList.addEventListener("click", async (event) => {
    const sellerUserId = event.target.dataset.removeSeller;
    if (!sellerUserId) return;
    try {
      await api(`/api/seller/companies/${activeCompanyId()}/sellers/${sellerUserId}`, { method: "DELETE" });
      await loadCompanies();
      await loadSellers();
      await loadProducts();
      setStatus(sellerUserId === user.sub ? "Вы вышли из компании" : "Пользователь удален из компании");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-leave-company]").addEventListener("click", async () => {
    try {
      await api(`/api/seller/companies/${activeCompanyId()}/sellers/${user.sub}`, { method: "DELETE" });
      await loadCompanies();
      await loadSellers();
      await loadProducts();
      setStatus("Вы вышли из компании");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-product-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const body = formData(event.target);
      body.price = Number(body.price);
      body.quantity = Number(body.quantity);
      body.companyId = activeCompanyId();
      await api("/api/seller/products", { method: "POST", body });
      await loadProducts();
      setStatus("Товар опубликован");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  products.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const productId = button.dataset.update || button.dataset.stock || button.dataset.reserve || button.dataset.release || button.dataset.delete;
    if (!productId) return;
    const card = button.closest("[data-product-id]");
    try {
      if (button.dataset.update) {
        await api(`/api/seller/products/${productId}`, {
          method: "PUT",
          body: {
            name: card.querySelector("[name=name]").value,
            price: Number(card.querySelector("[name=price]").value)
          }
        });
        setStatus("Товар обновлен");
      }

      if (button.dataset.stock) {
        await api(`/api/seller/products/${productId}/stock`, {
          method: "PUT",
          body: { quantity: Number(card.querySelector("[name=quantity]").value) }
        });
        setStatus("Количество обновлено");
      }

      if (button.dataset.reserve) {
        await api(`/api/seller/products/${productId}/stock/reserve`, {
          method: "PATCH",
          body: { amount: Number(card.querySelector("[name=amount]").value) }
        });
        setStatus("Резерв увеличен");
      }

      if (button.dataset.release) {
        await api(`/api/seller/products/${productId}/stock/release`, {
          method: "PATCH",
          body: { amount: Number(card.querySelector("[name=amount]").value) }
        });
        setStatus("Резерв уменьшен");
      }

      if (button.dataset.delete) {
        await api(`/api/seller/products/${productId}`, { method: "DELETE" });
        setStatus("Товар удален");
      }

      await loadProducts();
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  await loadCompanies();
  if (companies.length > 0) {
    await loadSellers();
    await loadProducts();
  }
}

async function initAdmin() {
  const user = requireAdmin();
  if (!user) return;
  updateShell();

  async function render(target, path, mapper) {
    const page = await api(path);
    const { items, total } = pageInfo(page);
    document.querySelector(target).innerHTML = `
      <p class="muted">Всего: ${total}</p>
      ${items.map(mapper).join("") || "<p class=\"muted\">Пусто</p>"}
    `;
  }

  async function load() {
    try {
      await render("[data-admin-users]", "/debug/users?page=0&size=10", (u) => `
        <article class="row"><span>${u.username}</span><span>${u.email}</span><span>${u.role}</span></article>`);
      await render("[data-admin-companies]", "/api/seller/companies?page=0&size=10", (c) => `
        <article class="row"><span>${c.name}</span><span>${c.id}</span></article>`);
      await render("[data-admin-orders]", "/customer/orders?page=0&size=10", (o) => `
        <article class="row"><span>${o.id}</span><span>${o.status}</span><span>${money(o.totalAmount)}</span></article>`);
      setStatus("Админ-данные обновлены");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  }

  document.querySelector("[data-admin-refresh]").addEventListener("click", load);
  await load();
}

window.yourOrder = { initHome, initLogin, initProducts, initMerchant, initAdmin };
