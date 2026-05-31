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

function requireRole(roles, message) {
  const user = requireAuth();
  if (!user) return null;
  if (!roles.includes(user.role)) {
    document.querySelector("main").innerHTML = `
      <section class="panel">
        <h1>Доступ закрыт</h1>
        <p>${message}</p>
        <a class="button" href="/">На главную</a>
      </section>`;
    updateShell();
    return null;
  }
  return user;
}

function updateShell() {
  const user = currentUser();
  document.querySelectorAll("[data-user]").forEach((node) => {
    node.textContent = user ? `${user.username} · ${user.role}` : "Гость";
  });
  document.querySelectorAll("[data-guest-only]").forEach((node) => {
    node.hidden = Boolean(user);
  });
  document.querySelectorAll("[data-auth-only]").forEach((node) => {
    node.hidden = !user;
  });
  document.querySelectorAll("[data-admin-only]").forEach((node) => {
    node.hidden = user?.role !== "ADMIN";
  });
  document.querySelectorAll("[data-role]").forEach((node) => {
    const roles = node.dataset.role.split(",").map((role) => role.trim());
    node.hidden = !user || !roles.includes(user.role);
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
    if (response.status === 401) {
      store.clear();
      location.href = "/login";
      throw new Error("Сессия истекла. Войдите заново.");
    }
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

function productImageHtml(product, className = "product-thumb") {
  return product.imageUrl
    ? `<img class="${className}" src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">`
    : `<div class="${className} placeholder">Нет изображения</div>`;
}

function productAvailability(product) {
  const quantity = Number(product.quantity ?? 0);
  const reserved = Number(product.reservedQuantity ?? 0);
  const available = quantity - reserved;
  if (available > 0) {
    return { label: `В наличии: ${available}`, canBuy: true, tone: "ok" };
  }
  if (reserved > 0) {
    return { label: "Скоро в наличии", canBuy: false, tone: "soon" };
  }
  return { label: "Нет в наличии", canBuy: false, tone: "bad" };
}

function orderSummary(order) {
  const names = (order.items || []).map((item) => item.productName).join(", ");
  return names || order.id;
}

function orderRow(order, className = "order-row") {
  return `
    <article class="row ${className}">
      <span>${escapeHtml(orderSummary(order))}</span>
      <span>${money(order.totalAmount)}</span>
      <span>${escapeHtml(order.status)}</span>
      <span>${escapeHtml(order.createdAt || "")}</span>
      <span>${escapeHtml(order.id)}</span>
    </article>`;
}

function downloadExcel(filename, rows) {
  const html = `
    <table>
      ${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
    </table>`;
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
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
  const user = requireRole(["RETAILER", "ADMIN"], "Каталог доступен только покупателям и администраторам.");
  if (!user) return;
  updateShell();
  const list = document.querySelector("[data-products]");
  const ordersList = document.querySelector("[data-buyer-orders]");
  const pageInput = document.querySelector("[name=page]");
  const modal = document.querySelector("[data-product-modal]");
  let currentProducts = [];
  let selectedProduct = null;

  function openProduct(productId) {
    selectedProduct = currentProducts.find((product) => product.id === productId);
    if (!selectedProduct) return;
    document.querySelector("[data-modal-name]").textContent = selectedProduct.name;
    document.querySelector("[data-modal-price]").textContent = money(selectedProduct.price);
    document.querySelector("[data-modal-id]").textContent = selectedProduct.id;
    document.querySelector("[data-modal-company]").textContent = selectedProduct.companyId || "не указано";
    const availability = productAvailability(selectedProduct);
    document.querySelector("[data-modal-payment]").textContent = availability.canBuy
      ? `При покупке будет создан заказ и платеж на сумму ${money(selectedProduct.price)}. Администратор должен подтвердить оплату.`
      : availability.label;
    const modalBuy = document.querySelector("[data-modal-buy]");
    modalBuy.disabled = !availability.canBuy;
    const image = document.querySelector("[data-modal-image]");
    image.hidden = !selectedProduct.imageUrl;
    image.src = selectedProduct.imageUrl || "";
    image.alt = selectedProduct.name;
    modal.hidden = false;
  }

  function closeProduct() {
    modal.hidden = true;
    selectedProduct = null;
  }

  async function createOrder(productId) {
    const order = await api("/customer/orders", {
      method: "POST",
      body: { items: [{ productId, quantity: 1 }] }
    });
    setStatus(`Заказ создан на сумму ${money(order.totalAmount)}. Оплата проходит через async-сервис.`);
    closeProduct();
    await loadOrders();
  }

  async function loadOrders() {
    const page = await api("/customer/orders?page=0&size=50");
    const { items, total } = pageInfo(page);
    ordersList.innerHTML = `
      <p class="muted">Всего покупок: ${total}</p>
      ${items.map((order) => orderRow(order)).join("") || `<p class="muted">Покупок пока нет.</p>`}
    `;
  }

  async function load() {
    try {
      const page = await api(`/customer/products?page=${pageInput.value || 0}&size=12`);
      const { items, total } = pageInfo(page);
      currentProducts = items;
      list.innerHTML = items.map((product) => `
        <article class="product-card">
          ${productImageHtml(product)}
          <div>
            <h3>${escapeHtml(product.name)}</h3>
            <p class="price">${money(product.price)}</p>
            <p class="stock-badge" data-tone="${productAvailability(product).tone}">${productAvailability(product).label}</p>
            <p class="muted">Компания: ${product.companyId || "не указана"}</p>
          </div>
          <div class="product-actions">
            <button data-view-product="${product.id}">Открыть</button>
            <button data-order="${product.id}" ${productAvailability(product).canBuy ? "" : "disabled"}>Купить</button>
          </div>
        </article>
      `).join("") || `<p class="muted">Товаров пока нет.</p>`;
      setStatus(`Найдено товаров: ${total}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  }

  list.addEventListener("click", async (event) => {
    const viewProductId = event.target.dataset.viewProduct;
    if (viewProductId) {
      openProduct(viewProductId);
      return;
    }

    const productId = event.target.dataset.order;
    if (!productId) return;
    try {
      await createOrder(productId);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  modal.addEventListener("click", async (event) => {
    if (event.target === modal || event.target.dataset.closeProduct !== undefined) {
      closeProduct();
      return;
    }
    if (event.target.dataset.modalBuy !== undefined && selectedProduct) {
      try {
        await createOrder(selectedProduct.id);
      } catch (error) {
        setStatus(error.message, "bad");
      }
    }
  });

  document.querySelector("[data-load-products]").addEventListener("click", load);
  document.querySelector("[data-load-orders]").addEventListener("click", loadOrders);
  await load();
  await loadOrders();
}

async function initMerchant() {
  const user = requireRole(["SUPPLIER", "ADMIN"], "Кабинет торговца доступен только торговцам и администраторам.");
  if (!user) return;
  updateShell();
  const companyPanel = document.querySelector("[data-company-panel]");
  const companySwitch = document.querySelector("[data-company-switch]");
  const companyList = document.querySelector("[data-company-list]");
  const companyName = document.querySelector("[data-company-name]");
  const companyPanelTitle = document.querySelector("[data-company-panel-title]");
  const companyDangerAction = document.querySelector("[data-company-danger-action]");
  const productForm = document.querySelector("[data-product-form]");
  const activeCompanyLabel = document.querySelector("[data-active-company-label]");
  const currentCompanyBadge = document.querySelector("[data-merchant-current-company]");
  const productImageInput = productForm.querySelector("[name=imageUrl]");
  const productImagePreview = document.querySelector("[data-product-image-preview]");
  const sellersList = document.querySelector("[data-company-sellers]");
  const products = document.querySelector("[data-merchant-products]");
  const salesList = document.querySelector("[data-sales-list]");
  const merchantTabs = document.querySelectorAll("[data-merchant-tab]");
  const merchantPanels = document.querySelectorAll("[data-merchant-panel]");
  let companies = [];
  let currentSales = [];

  function selectMerchantTab(name) {
    merchantTabs.forEach((tab) => {
      tab.setAttribute("aria-selected", String(tab.dataset.merchantTab === name));
    });
    merchantPanels.forEach((panel) => {
      panel.hidden = panel.dataset.merchantPanel !== name;
    });
  }

  function activeCompanyId() {
    return companySwitch.value || companies[0]?.id || "";
  }

  function currentCompany() {
    return companies.find((company) => company.id === activeCompanyId());
  }

  function syncCompanyFields() {
    const company = currentCompany();
    const isOwner = company?.ownerId === user.sub;
    if (companyName) companyName.value = company?.name || "";
    if (companyPanelTitle) companyPanelTitle.textContent = company?.name || "Компания";
    if (activeCompanyLabel) {
      activeCompanyLabel.textContent = company ? `Активная компания: ${company.name}` : "Сначала создайте компанию.";
    }
    if (currentCompanyBadge) {
      currentCompanyBadge.textContent = company?.name || "Не выбрана";
    }
    companyList?.querySelectorAll("[data-select-company]").forEach((button) => {
      const selected = button.dataset.selectCompany === company?.id;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
      button.querySelector("[data-company-action]").textContent = selected ? "Активна" : "Выбрать";
    });
    if (companyDangerAction) {
      companyDangerAction.innerHTML = company
        ? `<p class="muted">${isOwner ? "Вы владелец компании. Доступно удаление компании целиком." : "Вы участник компании. Можно только выйти из нее."}</p>
           <button type="button" class="danger" ${isOwner ? "data-delete-company" : "data-leave-company"}>
             ${isOwner ? "Удалить компанию" : "Выйти из компании"}
           </button>`
        : "";
    }
  }

  function setImagePreview(target, url) {
    if (!target) return;
    const value = String(url || "").trim();
    target.innerHTML = value
      ? `<img src="${escapeHtml(value)}" alt="Превью товара">`
      : "Превью появится после ссылки";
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
    if (companyList) {
      companyList.innerHTML = items.map((company) => `
        <button class="company-card" type="button" data-select-company="${company.id}" aria-pressed="false">
          <span>
            <strong>${escapeHtml(company.name)}</strong>
            <small>${company.ownerId === user.sub ? "Вы владелец" : "Вы участник"}</small>
          </span>
          <em data-company-action>Выбрать</em>
        </button>
      `).join("") || `<p class="muted">Компаний пока нет.</p>`;
    }
    companyPanel.hidden = items.length === 0;
    productForm.hidden = items.length === 0;
    syncCompanyFields();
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
      <article class="merchant-product-card" data-product-id="${product.id}">
        ${productImageHtml(product, "merchant-product-thumb")}
        <div class="merchant-product-main">
          <div class="merchant-product-head">
            <div>
              <h3>${escapeHtml(product.name)}</h3>
              <p class="muted">${money(product.price)} · склад ${product.quantity ?? 0}, резерв ${product.reservedQuantity ?? 0}</p>
            </div>
            <details class="inline-editor">
              <summary>Редактировать</summary>
              <div class="control-grid">
                <label>Название <input name="name" value="${escapeHtml(product.name)}"></label>
                <label>Цена <input name="price" type="number" min="0.01" step="0.01" value="${product.price}"></label>
                <label>Картинка товара <input name="imageUrl" value="${escapeHtml(product.imageUrl || "")}" placeholder="https://..."></label>
                <button data-update="${product.id}">Сохранить</button>
              </div>
            </details>
          </div>
          <div class="stock-actions">
            <label>Склад <input name="quantity" type="number" min="0" value="${product.quantity ?? 0}"></label>
            <button data-stock="${product.id}">Обновить</button>
            <label>Резерв <input name="amount" type="number" min="1" value="1"></label>
            <button data-reserve="${product.id}">+ резерв</button>
            <button data-release="${product.id}">- резерв</button>
            <button class="danger" data-delete="${product.id}">Удалить</button>
          </div>
        </div>
      </article>
    `).join("") || `<p class="muted">У торговца пока нет товаров.</p>`;
  }

  async function loadSales() {
    const companyId = activeCompanyId();
    if (!companyId) {
      salesList.innerHTML = `<p class="muted">Сначала выберите компанию.</p>`;
      currentSales = [];
      return;
    }
    const page = await api(`/customer/orders/sales?companyId=${companyId}&page=0&size=50`);
    const { items, total } = pageInfo(page);
    currentSales = items;
    salesList.innerHTML = `
      <p class="muted">Показано последних продаж: ${items.length} из ${total}</p>
      ${items.map((order) => orderRow(order, "sales-row")).join("") || `<p class="muted">Продаж пока нет.</p>`}
    `;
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

  merchantTabs.forEach((tab) => {
    tab.addEventListener("click", () => selectMerchantTab(tab.dataset.merchantTab));
  });

  productImageInput.addEventListener("input", () => setImagePreview(productImagePreview, productImageInput.value));

  companySwitch.addEventListener("change", async () => {
    try {
      syncCompanyFields();
      await loadSellers();
      await loadProducts();
      setStatus(`Активная компания: ${currentCompany()?.name || activeCompanyId()}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  companyList?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-select-company]");
    if (!button) return;
    companySwitch.value = button.dataset.selectCompany;
    try {
      syncCompanyFields();
      await loadSellers();
      await loadProducts();
      setStatus(`Вы работаете от лица компании ${currentCompany()?.name || activeCompanyId()}`);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-update-company]").addEventListener("click", async () => {
    try {
      await api(`/api/seller/companies/${activeCompanyId()}`, {
        method: "PUT",
        body: { name: companyName.value }
      });
      await loadCompanies();
      await loadSellers();
      await loadProducts();
      setStatus("Компания переименована");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  companyDangerAction?.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    try {
      if (button.dataset.deleteCompany !== undefined) {
        await api(`/api/seller/companies/${activeCompanyId()}`, { method: "DELETE" });
        await loadCompanies();
        if (companies.length > 0) {
          await loadSellers();
          await loadProducts();
        }
        setStatus("Компания удалена");
      }

      if (button.dataset.leaveCompany !== undefined) {
        await api(`/api/seller/companies/${activeCompanyId()}/sellers/${user.sub}`, { method: "DELETE" });
        await loadCompanies();
        await loadSellers();
        await loadProducts();
        setStatus("Вы вышли из компании");
      }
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

  document.querySelector("[data-product-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const body = formData(event.target);
      body.price = Number(body.price);
      body.quantity = Number(body.quantity);
      body.companyId = activeCompanyId();
      await api("/api/seller/products", { method: "POST", body });
      event.target.reset();
      setImagePreview(productImagePreview, "");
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
            price: Number(card.querySelector("[name=price]").value),
            imageUrl: card.querySelector("[name=imageUrl]").value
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

  document.querySelector("[data-load-sales]").addEventListener("click", async () => {
    try {
      await loadSales();
      setStatus("Продажи обновлены");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });

  document.querySelector("[data-export-sales]").addEventListener("click", () => {
    const rows = [
      ["ID заказа", "Товары", "Статус", "Сумма", "Дата"],
      ...currentSales.map((order) => [order.id, orderSummary(order), order.status, order.totalAmount, order.createdAt])
    ];
    downloadExcel(`sales-${activeCompanyId() || "company"}.xls`, rows);
  });
}

async function initAdmin() {
  const user = requireAdmin();
  if (!user) return;
  updateShell();
  let adminUsers = [];
  const userModal = document.querySelector("[data-user-modal]");
  const userForm = document.querySelector("[data-user-form]");

  function openUserModal(userData) {
    userForm.elements.id.value = userData.id;
    userForm.elements.username.value = userData.username;
    userForm.elements.email.value = userData.email;
    userForm.elements.tenantId.value = userData.tenantID || userData.tenantId || "";
    userForm.elements.role.value = userData.role;
    document.querySelector("[data-user-modal-title]").textContent = userData.username;
    userModal.hidden = false;
  }

  function closeUserModal() {
    userModal.hidden = true;
  }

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
      const usersPage = await api("/debug/users?page=0&size=50");
      const usersInfo = pageInfo(usersPage);
      adminUsers = usersInfo.items;
      document.querySelector("[data-admin-users]").innerHTML = `
        <p class="muted">Всего: ${usersInfo.total}</p>
        ${adminUsers.map((u) => `
          <article class="row compact">
            <span>${escapeHtml(u.username)}</span>
            <button data-open-user="${u.id}">Открыть</button>
          </article>`).join("") || "<p class=\"muted\">Пусто</p>"}
      `;
      await render("[data-admin-companies]", "/api/seller/companies?page=0&size=10", (c) => `
        <article class="row"><span>${c.name}</span><span>${c.id}</span></article>`);
      await render("[data-admin-orders]", "/customer/orders?page=0&size=10", (o) => `
        <article class="row"><span>${o.id}</span><span>${o.status}</span><span>${money(o.totalAmount)}</span></article>`);
      const payments = await api("/payments");
      document.querySelector("[data-admin-payments]").innerHTML = `
        <p class="muted">Всего: ${payments.length}</p>
        ${payments.map((payment) => `
          <article class="row payment-row">
            <span>${escapeHtml(payment.orderId)}</span>
            <span>${money(payment.amount)}</span>
            <span>${escapeHtml(payment.status)}</span>
            ${payment.status === "PENDING"
              ? `<button data-confirm-payment="${payment.id}">Подтвердить</button>
                 <button class="danger" data-cancel-payment="${payment.id}">Отменить</button>`
              : `<span class="muted">${escapeHtml(payment.processedAt || "")}</span>`}
          </article>`).join("") || "<p class=\"muted\">Платежей нет</p>"}
      `;
      setStatus("Админ-данные обновлены");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  }

  document.querySelector("[data-admin-refresh]").addEventListener("click", load);
  document.querySelector("[data-admin-payments]").addEventListener("click", async (event) => {
    const confirmId = event.target.dataset.confirmPayment;
    const cancelId = event.target.dataset.cancelPayment;
    if (!confirmId && !cancelId) return;
    try {
      await api(`/payments/${confirmId || cancelId}/${confirmId ? "confirm" : "cancel"}`, { method: "POST" });
      await load();
      setStatus(confirmId ? "Платеж подтвержден" : "Платеж отменен");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });
  document.querySelector("[data-admin-users]").addEventListener("click", (event) => {
    const id = event.target.dataset.openUser;
    if (!id) return;
    const userData = adminUsers.find((item) => item.id === id);
    if (userData) openUserModal(userData);
  });
  userModal.addEventListener("click", (event) => {
    if (event.target === userModal || event.target.dataset.closeUser !== undefined) closeUserModal();
  });
  userForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const body = formData(userForm);
      const id = body.id;
      delete body.id;
      if (!body.tenantId) delete body.tenantId;
      await api(`/debug/users/${id}`, { method: "PATCH", body });
      closeUserModal();
      await load();
      setStatus("Пользователь обновлен");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });
  document.querySelector("[data-delete-user]").addEventListener("click", async () => {
    try {
      await api(`/debug/users/${userForm.elements.id.value}`, { method: "DELETE" });
      closeUserModal();
      await load();
      setStatus("Пользователь удален");
    } catch (error) {
      setStatus(error.message, "bad");
    }
  });
  await load();
}

window.yourOrder = { initHome, initLogin, initProducts, initMerchant, initAdmin };
