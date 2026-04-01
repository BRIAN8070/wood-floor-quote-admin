const API_OVERRIDE_KEY = "wood_floor_admin_api_base";
const DEFAULT_REMOTE_API_BASE = "http://127.0.0.1:4010";

function resolveApiBase() {
  const params = new URLSearchParams(window.location.search);
  const queryApi = String(params.get("api") || "").trim();
  if (queryApi) {
    window.localStorage.setItem(API_OVERRIDE_KEY, queryApi);
    return queryApi.replace(/\/+$/u, "");
  }

  const savedApi = String(window.localStorage.getItem(API_OVERRIDE_KEY) || "").trim();
  if (savedApi) {
    return savedApi.replace(/\/+$/u, "");
  }

  const host = String(window.location.hostname || "").toLowerCase();
  if (host === "127.0.0.1" || host === "localhost") {
    return window.location.origin.replace(/\/+$/u, "");
  }
  return DEFAULT_REMOTE_API_BASE;
}

const API_BASE = resolveApiBase();
const TOKEN_KEY = "wood_floor_admin_token";
const SERIES_FILTER_BRANDS = new Set(["balterio", "egger"]);
const FILTER_ALL = "__ALL__";

const state = {
  token: window.localStorage.getItem(TOKEN_KEY) || "",
  user: null,
  catalog: null,
  editMode: false,
  dirty: false,
};

const $ = (selector) => document.querySelector(selector);

const modeBadge = $("#modeBadge");
const loginPanel = $("#loginPanel");
const toolbarPanel = $("#toolbarPanel");
const passwordPanel = $("#passwordPanel");
const loginMsg = $("#loginMsg");
const sessionText = $("#sessionText");
const syncText = $("#syncText");
const pwdMsg = $("#pwdMsg");
const catalogRoot = $("#catalogRoot");

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseNumberOrUndefined(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseTags(raw) {
  return String(raw ?? "")
    .split(/[,\n，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function specsPreview(specs) {
  const parts = [];
  if (specs?.length_mm) parts.push(`${specs.length_mm}mm`);
  if (specs?.width_mm) parts.push(`${specs.width_mm}mm`);
  if (specs?.thickness_mm) parts.push(`${specs.thickness_mm}mm`);
  return parts.join(" × ");
}

function toSeriesKey(seriesName) {
  return encodeURIComponent(String(seriesName || "").trim());
}

async function request(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await response.text();

  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text };
    }
  }

  if (!response.ok) {
    throw new Error(payload?.error || response.statusText);
  }
  return payload;
}

function setToken(nextToken) {
  state.token = String(nextToken || "");
  if (state.token) {
    window.localStorage.setItem(TOKEN_KEY, state.token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

function setDirty(nextValue) {
  state.dirty = Boolean(nextValue);
  if (!state.user) return;
  syncText.textContent = state.dirty
    ? "有尚未儲存的修改，請按「儲存並同步」。"
    : `目前資料版本：${state.catalog?.last_updated_at || "-"}`;
}

function updateAuthUi() {
  const loggedIn = Boolean(state.user && state.token);
  loginPanel.classList.toggle("d-none", loggedIn);
  toolbarPanel.classList.toggle("d-none", !loggedIn);
  passwordPanel.classList.toggle("d-none", !loggedIn);

  if (!loggedIn) {
    modeBadge.textContent = "尚未登入";
    modeBadge.classList.remove("alert");
    catalogRoot.innerHTML = "";
    return;
  }

  modeBadge.textContent = state.editMode ? "後台管理模式（可編輯）" : "後台管理模式（檢視）";
  modeBadge.classList.add("alert");
}

function toggleReadonlyMode() {
  const readOnly = !state.editMode;
  catalogRoot.querySelectorAll(".brand-section").forEach((section) => {
    section.classList.toggle("readonly", readOnly);
  });
  catalogRoot.querySelectorAll(".editable").forEach((input) => {
    input.disabled = readOnly;
  });
}

function applySeriesFilter(section, selectedSeriesKey) {
  const cards = section.querySelectorAll(".product-card-wrap");
  cards.forEach((card) => {
    const matched = selectedSeriesKey === FILTER_ALL || card.dataset.seriesKey === selectedSeriesKey;
    card.classList.toggle("series-hidden", !matched);
  });
}

function initSeriesFilters() {
  catalogRoot.querySelectorAll(".series-filter").forEach((select) => {
    const section = select.closest(".brand-section");
    const defaultKey = select.dataset.defaultSeries || FILTER_ALL;
    select.value = defaultKey;
    applySeriesFilter(section, defaultKey);
    select.addEventListener("change", () => {
      applySeriesFilter(section, select.value);
    });
  });
}

function collectProductsFromDom() {
  const nodes = catalogRoot.querySelectorAll(".product-card");
  const products = [];
  for (const node of nodes) {
    products.push({
      id: node.dataset.productId,
      series: node.querySelector('[data-field="series"]').value.trim(),
      name: node.querySelector('[data-field="name"]').value.trim(),
      status: node.querySelector('[data-field="status"]').value,
      pricing: {
        unit: node.querySelector('[data-field="unit"]').value.trim(),
        owner: Number(node.querySelector('[data-field="owner"]').value),
        designer: Number(node.querySelector('[data-field="designer"]').value),
      },
      specs: {
        thickness_mm: parseNumberOrUndefined(node.querySelector('[data-field="thickness_mm"]').value),
        length_mm: parseNumberOrUndefined(node.querySelector('[data-field="length_mm"]').value),
        width_mm: parseNumberOrUndefined(node.querySelector('[data-field="width_mm"]').value),
      },
      tags: parseTags(node.querySelector('[data-field="tags"]').value),
    });
  }
  return products;
}

function renderSeriesFilter(brandId, products) {
  if (!SERIES_FILTER_BRANDS.has(brandId)) return "";
  const uniqueSeries = Array.from(new Set(products.map((item) => item.series).filter(Boolean)));
  if (uniqueSeries.length <= 1) return "";

  const defaultSeriesKey = toSeriesKey(uniqueSeries[0]);
  const options = [
    `<option value="${FILTER_ALL}">全部系列</option>`,
    ...uniqueSeries.map((series) => `<option value="${toSeriesKey(series)}">${escapeHtml(series)}</option>`),
  ];

  return `
    <div class="series-filter-wrap">
      <label class="series-filter-label">系列快速篩選</label>
      <select class="compact-select series-filter series-filter-select" data-default-series="${defaultSeriesKey}">
        ${options.join("")}
      </select>
    </div>
  `;
}

function renderCatalog() {
  if (!state.catalog) {
    catalogRoot.innerHTML = "";
    return;
  }

  const productsByBrand = new Map();
  for (const brand of state.catalog.brands) {
    productsByBrand.set(brand.id, []);
  }
  for (const product of state.catalog.products) {
    if (!productsByBrand.has(product.brand_id)) {
      productsByBrand.set(product.brand_id, []);
    }
    productsByBrand.get(product.brand_id).push(product);
  }

  const sections = state.catalog.brands.map((brand) => {
    const products = productsByBrand.get(brand.id) || [];
    const filterHtml = renderSeriesFilter(brand.id, products);

    const cards = products
      .map((product) => {
        const tagsText = Array.isArray(product.tags) ? product.tags.join(", ") : "";
        return `
          <div class="col-12 col-xl-6 product-card-wrap" data-series-key="${toSeriesKey(product.series)}">
            <article class="product-card" data-product-id="${escapeHtml(product.id)}">
              <div class="row g-2">
                <div class="col-12">
                  <span class="field-label">系列</span>
                  <input class="compact-input editable" data-field="series" value="${escapeHtml(product.series)}" />
                </div>
                <div class="col-12">
                  <span class="field-label">品名</span>
                  <input class="compact-input editable" data-field="name" value="${escapeHtml(product.name)}" />
                </div>
                <div class="col-4">
                  <span class="field-label">業主價</span>
                  <input class="compact-input editable" data-field="owner" type="number" step="1" value="${escapeHtml(product.pricing.owner)}" />
                </div>
                <div class="col-4">
                  <span class="field-label">設計師價</span>
                  <input class="compact-input editable" data-field="designer" type="number" step="1" value="${escapeHtml(product.pricing.designer)}" />
                </div>
                <div class="col-4">
                  <span class="field-label">單位</span>
                  <input class="compact-input editable" data-field="unit" value="${escapeHtml(product.pricing.unit)}" />
                </div>
                <div class="col-4">
                  <span class="field-label">長度(mm)</span>
                  <input class="compact-input editable" data-field="length_mm" type="number" step="1" value="${escapeHtml(product.specs?.length_mm ?? "")}" />
                </div>
                <div class="col-4">
                  <span class="field-label">寬度(mm)</span>
                  <input class="compact-input editable" data-field="width_mm" type="number" step="1" value="${escapeHtml(product.specs?.width_mm ?? "")}" />
                </div>
                <div class="col-4">
                  <span class="field-label">厚度(mm)</span>
                  <input class="compact-input editable" data-field="thickness_mm" type="number" step="1" value="${escapeHtml(product.specs?.thickness_mm ?? "")}" />
                </div>
                <div class="col-8">
                  <span class="field-label">標籤（逗號分隔）</span>
                  <textarea class="compact-textarea editable" data-field="tags">${escapeHtml(tagsText)}</textarea>
                </div>
                <div class="col-4">
                  <span class="field-label">狀態</span>
                  <select class="compact-select editable" data-field="status">
                    <option value="active" ${product.status === "active" ? "selected" : ""}>啟用</option>
                    <option value="inactive" ${product.status === "inactive" ? "selected" : ""}>停用</option>
                  </select>
                </div>
                <div class="col-12">
                  <small class="text-secondary">ID: ${escapeHtml(product.id)} · 規格預覽：${escapeHtml(specsPreview(product.specs) || "-")}</small>
                </div>
              </div>
            </article>
          </div>
        `;
      })
      .join("");

    return `
      <section class="brand-section ${escapeHtml(brand.id)}">
        <div class="brand-head">
          <div class="brand-pill">${escapeHtml(brand.name)}</div>
          <div class="small text-secondary d-flex gap-2 align-items-center flex-wrap">
            <span>${escapeHtml(brand.origin || "")}</span>
            ${
              brand.website_url
                ? `<a href="${escapeHtml(brand.website_url)}" target="_blank" rel="noreferrer">品牌官網</a>`
                : ""
            }
          </div>
        </div>
        ${filterHtml}
        <div class="row g-3">${cards || '<div class="col-12 text-secondary">此品牌目前沒有產品</div>'}</div>
      </section>
    `;
  });

  catalogRoot.innerHTML = sections.join("");
  initSeriesFilters();
  toggleReadonlyMode();
}

async function loadProfile() {
  if (!state.token) return;
  const me = await request("/api/v1/auth/me");
  state.user = me;
  sessionText.textContent = `已登入：${me.name} (${me.account}) / ${me.role}`;
}

async function loadCatalog() {
  state.catalog = await request("/api/v1/admin/master-catalog");
  renderCatalog();
  setDirty(false);
}

async function handleLogin() {
  loginMsg.textContent = "";
  const account = $("#account").value.trim();
  const password = $("#password").value;
  if (!account || !password) {
    loginMsg.textContent = "請輸入帳號與密碼";
    return;
  }

  try {
    const result = await request("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ account, password }),
    });
    setToken(result.token);
    state.editMode = false;
    await loadProfile();
    await loadCatalog();
    updateAuthUi();
    loginMsg.textContent = "登入成功，已進入後台管理模式。";
  } catch (error) {
    setToken("");
    state.user = null;
    updateAuthUi();
    loginMsg.textContent = error.message;
  }
}

async function handleSave() {
  if (!state.user) return;
  try {
    const products = collectProductsFromDom();
    const result = await request("/api/v1/admin/master-catalog/products", {
      method: "PUT",
      body: JSON.stringify({ products }),
    });
    syncText.textContent = `儲存成功：已同步 ${result.updated_count} 筆，更新時間 ${result.last_updated_at}`;
    setDirty(false);
    await loadCatalog();
  } catch (error) {
    syncText.textContent = `儲存失敗：${error.message}`;
  }
}

async function handleChangePassword() {
  pwdMsg.textContent = "";
  const currentPassword = $("#currentPassword").value;
  const newPassword = $("#newPassword").value;
  if (!currentPassword || !newPassword) {
    pwdMsg.textContent = "請填寫目前密碼與新密碼";
    return;
  }
  try {
    await request("/api/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    $("#currentPassword").value = "";
    $("#newPassword").value = "";
    pwdMsg.textContent = "密碼更新成功";
  } catch (error) {
    pwdMsg.textContent = error.message;
  }
}

function setupEvents() {
  $("#loginBtn").addEventListener("click", handleLogin);

  $("#refreshBtn").addEventListener("click", async () => {
    if (!state.user) return;
    await loadCatalog();
  });

  $("#toggleEditBtn").addEventListener("click", () => {
    if (!state.user) return;
    state.editMode = !state.editMode;
    toggleReadonlyMode();
    modeBadge.textContent = state.editMode ? "後台管理模式（可編輯）" : "後台管理模式（檢視）";
    $("#toggleEditBtn").textContent = state.editMode ? "切回檢視模式" : "切換管理模式";
  });

  $("#saveBtn").addEventListener("click", handleSave);
  $("#changePasswordBtn").addEventListener("click", handleChangePassword);

  $("#logoutBtn").addEventListener("click", () => {
    setToken("");
    state.user = null;
    state.catalog = null;
    state.editMode = false;
    setDirty(false);
    pwdMsg.textContent = "";
    syncText.textContent = "尚未載入資料";
    updateAuthUi();
  });

  catalogRoot.addEventListener("input", (event) => {
    if (!state.editMode) return;
    if (event.target.classList.contains("editable")) {
      setDirty(true);
    }
  });
}

async function bootstrap() {
  setupEvents();
  updateAuthUi();
  if (!state.token) return;
  try {
    await loadProfile();
    await loadCatalog();
    updateAuthUi();
  } catch {
    setToken("");
    state.user = null;
    updateAuthUi();
  }
}

bootstrap();
