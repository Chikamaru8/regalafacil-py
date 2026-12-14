const BRAND_NAME = "Regalafacil PY";
let appData = { settings: {}, seller: null, sellers: [], cities: [], categories: [], tags: [], products: [] };
let state = { search: "", kind: "all", categoryId: "", maxBudget: 0, cities: [], sellers: [], sort: "featured", giftContext: null };
let selectedColor = "";
let currentProduct = null;
let pendingRef = "";
let currentActiveImageId = null;

// Estado de selección de fecha y horario para servicios antes de enviar a WhatsApp
let serviceSchedule = {
  dateIso: "",
  dateLabel: "",
  slot: "A coordinar"
};

// Estado de pedido rápido para gastronomía (cantidades por product.id y nota corta)
let foodOrder = {
  quantities: {},
  note: ""
};

// Estado del Modo Explorar 3D (scroll infinito)
let explorePool = [];
let exploreCursor = 0;

const formatGs = amount => "Gs. " + Number(amount || 0).toLocaleString('es-PY');
const IMG_VER = Date.now();

// ---------- Modo Oscuro automático + botón manual ----------
function syncThemeIcons() {
  const isDark = document.documentElement.classList.contains("dark");
  const sun = document.getElementById("themeIconSun");
  const moon = document.getElementById("themeIconMoon");
  if (sun) sun.classList.toggle("hidden", !isDark);
  if (moon) moon.classList.toggle("hidden", isDark);
}

window.toggleDarkMode = function() {
  const isDark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem("rf_theme", isDark ? "dark" : "light");
  } catch {}
  syncThemeIcons();
};

if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    try {
      if (!localStorage.getItem("rf_theme")) {
        document.documentElement.classList.toggle("dark", e.matches);
        syncThemeIcons();
      }
    } catch {}
  });
}

function normalizePhone(phone) {
  let d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("0")) d = "595" + d.slice(1);
  return d;
}

function getProductSeller(product) {
  const sellerId = product?.seller_id || product?.attributes?.seller_id;
  if (sellerId) {
    const found = (appData.sellers || []).find(s => Number(s.id) === Number(sellerId));
    if (found) return found;
  }
  return appData.seller || null;
}

function getProductStoreName(product) {
  const owner = getProductSeller(product);
  const name = String(owner?.name || "").trim();
  if (name) return name;
  return String(appData.settings?.business?.name || BRAND_NAME).trim();
}

function getProductPhone(product) {
  const owner = getProductSeller(product);
  return normalizePhone(owner?.phone || appData.settings.business?.default_phone || "595994354894");
}

function getProductOwnerKey(product) {
  const owner = getProductSeller(product);
  if (owner?.id != null) return `seller_${owner.id}`;
  if (owner?.slug) return `slug_${owner.slug}`;
  if (product?.seller_id != null) return `seller_${product.seller_id}`;
  if (product?.attributes?.seller_id != null) return `seller_${product.attributes.seller_id}`;
  return "default_store";
}

// ---------- Tipo de publicación (producto / servicio / gastronomía) ----------
function getItemKind(product) {
  const rawType = String(
    product?.attributes?.item_type ||
    product?.attributes?.type ||
    product?.item_type ||
    ""
  ).toLowerCase().trim();

  if (["service", "servicio", "servicios"].includes(rawType)) return "service";
  if (["food", "gastronomy", "gastronomia", "gastronomía", "comida", "comidas"].includes(rawType)) return "food";
  if (["product", "producto", "productos", "gift", "regalo"].includes(rawType)) return "product";

  const catObj = (appData.categories || []).find(c => String(c.id) === String(product?.category_id));
  const catName = String(catObj?.name || "").toLowerCase();
  const text = `${catName} ${product?.name || ""} ${product?.description || ""}`.toLowerCase();

  if (/\b(plomer[ií]a|electricidad|electricista|aire acondicionado|t[eé]cnico|limpieza|peluquer[ií]a|veterinari[ao]|taller|servicio|reparaci[oó]n|instalaci[oó]n|flete|mudanza)\b/.test(text)) {
    return "service";
  }
  if (/\b(pizza|pizzer[ií]a|hamburguesa|hamburgueser[ií]a|lomo|empanada|minuta|gastronom[ií]a|combo|bebida|almuerzo|cena|merienda)\b/.test(text)) {
    return "food";
  }
  return "product";
}

function getItemKindBadge(kind) {
  if (kind === "service") return { label: "Servicio", emoji: "🔧", cls: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-900/80 dark:text-sky-200 dark:border-sky-700" };
  if (kind === "food") return { label: "Gastronomía", emoji: "🍔", cls: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/80 dark:text-amber-200 dark:border-amber-700" };
  return { label: "Producto", emoji: "🎁", cls: "bg-rose-50 text-brand-700 border-rose-200 dark:bg-rose-900/80 dark:text-rose-200 dark:border-rose-700" };
}

function getLocationLabel(product) {
  const city = String(product?.attributes?.city || "").trim();
  const neighborhood = String(product?.attributes?.neighborhood || product?.attributes?.barrio || "").trim();
  if (city && neighborhood) return `${city} · ${neighborhood}`;
  return city || neighborhood || "";
}

function getServiceHoursLabel(product) {
  return String(
    product?.attributes?.service_hours ||
    product?.attributes?.hours ||
    product?.attributes?.schedule ||
    ""
  ).trim();
}

function getTodayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatIsoDateEs(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const days = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const dayName = days[dt.getDay()] || "";
  return `${dayName} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

function buildServiceTimeSlots(product) {
  const fromStr = String(product?.attributes?.service_hour_from || "08:00");
  const toStr = String(product?.attributes?.service_hour_to || "19:00");
  const startH = Math.max(0, Math.min(23, parseInt(fromStr.split(":")[0], 10) || 8));
  const endH = Math.max(startH + 1, Math.min(24, parseInt(toStr.split(":")[0], 10) || 19));

  const slots = ["A coordinar"];
  for (let h = startH; h < endH; h++) {
    const a = `${String(h).padStart(2, "0")}:00`;
    const b = `${String(h + 1).padStart(2, "0")}:00`;
    slots.push(`${a} a ${b}`);
  }
  return slots;
}

// ---------- Almacenamiento local seguro ----------
const ls = {
  get(k, d) {
    try {
      const v = localStorage.getItem('rf_' + k);
      return v ? JSON.parse(v) : d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('rf_' + k, JSON.stringify(v));
    } catch {}
  }
};

let vslug = new URLSearchParams(location.search).get('v');
if (vslug) {
  ls.set('seller', { slug: vslug, t: Date.now() });
} else {
  const s = ls.get('seller', null);
  if (s && Date.now() - s.t < 30 * 864e5) vslug = s.slug;
}

function getVisitorId() {
  let v = ls.get('visitor', '');
  if (!v) {
    const r = crypto.getRandomValues(new Uint8Array(12));
    v = Array.from(r, x => x.toString(16).padStart(2, '0')).join('');
    ls.set('visitor', v);
  }
  return v;
}

function generateRef() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(r, x => chars[x % chars.length]).join('');
}

// ---------- Colores ----------
function getColorObjects(p) {
  const raw = p?.attributes?.colors;
  if (!Array.isArray(raw)) return [];
  return raw.map(c => {
    if (typeof c === 'object' && c !== null) {
      return { name: String(c.name || '').trim(), image_id: c.image_id || null };
    }
    return { name: String(c || '').trim(), image_id: null };
  }).filter(c => c.name);
}

// ---------- Gastronomía: ítems del mismo local y resumen de pedido ----------
function getLocalFoodItems(product) {
  const ownerKey = getProductOwnerKey(product);
  const all = appData.products || [];
  const sameStoreFood = all.filter(p => getItemKind(p) === "food" && getProductOwnerKey(p) === ownerKey);
  if (sameStoreFood.length > 0) return sameStoreFood;
  return [product];
}

function getSelectedFoodLines(mainProduct) {
  const items = getLocalFoodItems(mainProduct);
  const lines = [];
  for (const item of items) {
    const qty = Math.max(0, Number(foodOrder.quantities[item.id] || 0));
    if (qty > 0) {
      const unitPrice = getEffectivePrice(item);
      lines.push({
        product: item,
        qty,
        unitPrice,
        subtotal: unitPrice * qty
      });
    }
  }
  if (!lines.length) {
    const fallbackPrice = getEffectivePrice(mainProduct);
    lines.push({
      product: mainProduct,
      qty: 1,
      unitPrice: fallbackPrice,
      subtotal: fallbackPrice
    });
  }
  return lines;
}

function getFoodTotal(mainProduct) {
  return getSelectedFoodLines(mainProduct).reduce((acc, line) => acc + line.subtotal, 0);
}

// ---------- WhatsApp y registro del pedido ----------
function buildWhatsAppUrl(product, price, ref) {
  const owner = getProductSeller(product);
  const sellerName = owner?.name ? ` (${owner.name})` : "";
  const imgQuery = currentActiveImageId ? `&img=${encodeURIComponent(currentActiveImageId)}` : "";
  const productUrl = window.location.origin + window.location.pathname + `?p=${product.id}${imgQuery}`;
  const colors = getColorObjects(product);
  const images = product.images || (product.image_ids ? product.image_ids.map(id => ({ id })) : []);
  const activeImgIndex = images.findIndex(img => String(img.id) === String(currentActiveImageId));
  const kind = getItemKind(product);
  const loc = getLocationLabel(product);

  if (kind === "service") {
    let message = `¡Hola${sellerName}! Consulto por este servicio en *${BRAND_NAME}*:\n\n`;
    message += `🔖 Ref: *#${ref}*\n`;
    message += `🔧 Servicio: *${product.name}*\n`;
    if (Number(price) > 0) {
      message += `💰 Referencia: *${formatGs(price)}*\n`;
    }
    if (loc) {
      message += `📍 Zona: *${loc}*\n`;
    }
    if (serviceSchedule.dateLabel) {
      message += `📅 Fecha sugerida: *${serviceSchedule.dateLabel}*\n`;
    }
    if (serviceSchedule.slot) {
      message += `⏰ Horario sugerido: *${serviceSchedule.slot}*\n`;
    }
    if (product.description && String(product.description).trim()) {
      message += `📝 Detalle: ${String(product.description).trim()}\n`;
    }
    message += `\n🔗 Ver publicación: ${productUrl}\n\n`;
    message += `¿Tenés disponibilidad en esa fecha y horario o qué horario me recomendás?`;
    return `https://wa.me/${getProductPhone(product)}?text=${encodeURIComponent(message)}`;
  }

  if (kind === "food") {
    const lines = getSelectedFoodLines(product);
    const total = lines.reduce((sum, l) => sum + l.subtotal, 0);
    let message = `¡Hola${sellerName}! Quiero hacer este pedido en *${BRAND_NAME}*:\n\n`;
    message += `🔖 Ref: *#${ref}*\n`;
    message += `🍔 Pedido:\n`;
    for (const l of lines) {
      message += `• ${l.qty}x *${l.product.name}* (${formatGs(l.subtotal)})\n`;
    }
    if (total > 0) {
      message += `💰 Total estimado: *${formatGs(total)}*\n`;
    }
    if (loc) {
      message += `📍 Zona: *${loc}*\n`;
    }
    if (foodOrder.note && String(foodOrder.note).trim()) {
      message += `📝 Aclaración: ${String(foodOrder.note).trim()}\n`;
    }
    message += `\n🔗 Ver local/ítem: ${productUrl}\n\n`;
    message += `¿Está disponible para pedir ahora y cómo coordinamos?`;
    return `https://wa.me/${getProductPhone(product)}?text=${encodeURIComponent(message)}`;
  }

  let message = `¡Hola${sellerName}! Me interesa este producto de *${BRAND_NAME}*:\n\n`;
  message += `🔖 Ref: *#${ref}*\n`;
  message += `🛍️ Producto: *${product.name}*\n`;
  message += `💰 Precio: *${formatGs(price)}*\n`;
  if (loc) {
    message += `📍 Zona: *${loc}*\n`;
  }

  if (product.description && String(product.description).trim()) {
    message += `📝 Detalle: ${String(product.description).trim()}\n`;
  }

  if (selectedColor) {
    message += `🎨 Variante elegida: *${selectedColor}*\n`;
  } else if (images.length > 1 && activeImgIndex >= 0) {
    message += `📸 Foto seleccionada: *Foto #${activeImgIndex + 1}*\n`;
  } else if (colors.length === 1) {
    message += `🎨 Variante disponible: *${colors[0].name}*\n`;
  } else if (colors.length > 1) {
    message += `🎨 Opciones disponibles: *${colors.map(c => c.name).join(", ")}* (indicar cuál preferís)\n`;
  }

  if (state.giftContext) {
    const parts = [];
    if (state.giftContext.recipientLabel) parts.push(state.giftContext.recipientLabel);
    if (state.giftContext.occasionLabel) parts.push(state.giftContext.occasionLabel);
    if (state.giftContext.ageLabel) parts.push(state.giftContext.ageLabel);
    if (parts.length) message += `🎁 Búsqueda: *${parts.join(" · ")}*\n`;
  }

  message += `\n🔗 Ver producto: ${productUrl}\n\n`;
  message += `¿Tienen disponibilidad y cómo coordinamos?`;

  return `https://wa.me/${getProductPhone(product)}?text=${encodeURIComponent(message)}`;
}

function registerLead(ref, product) {
  try {
    const owner = getProductSeller(product);
    const kind = getItemKind(product);
    const items = kind === "food"
      ? getSelectedFoodLines(product).map(l => ({ product_id: l.product.id, qty: l.qty }))
      : [{ product_id: product.id, qty: 1 }];

    fetch('/api/leads', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref,
        seller_slug: owner?.slug || vslug || '',
        visitor_id: getVisitorId(),
        items
      })
    }).catch(() => {});
  } catch {}
}

function getEffectivePrice(p) {
  const now = Math.floor(Date.now() / 1000);
  if (p.offer_price_gs != null && (!p.offer_ends_at || p.offer_ends_at > now)) {
    return Number(p.offer_price_gs);
  }
  return Number(p.price_gs || 0);
}

// ---------- Selector múltiple de LOCALES / TIENDAS ----------
function getAvailableSellers() {
  const map = new Map();
  for (const p of appData.products || []) {
    const key = getProductOwnerKey(p);
    const name = getProductStoreName(p);
    if (!map.has(key)) {
      map.set(key, { key, name, count: 0 });
    }
    map.get(key).count++;
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function renderSellers(searchTerm = "") {
  const listEl = document.getElementById("sellerOptionsList");
  if (!listEl) return;

  const cleanTerm = String(searchTerm || "").trim().toLowerCase();
  const sellers = getAvailableSellers().filter(s => !cleanTerm || s.name.toLowerCase().includes(cleanTerm));

  if (!sellers.length) {
    listEl.innerHTML = `<p class="text-[11px] text-slate-400 px-2 py-2">Sin locales encontrados</p>`;
    updateSellerButtonLabel();
    return;
  }

  listEl.innerHTML = sellers.map(s => {
    const checked = state.sellers.includes(s.key) ? "checked" : "";
    return `
      <label class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-[#FAF7F5] dark:hover:bg-slate-800 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200 select-none">
        <span class="flex items-center gap-2 min-w-0">
          <input
            type="checkbox"
            value="${esc(s.key)}"
            ${checked}
            onchange="toggleSellerSelection('${esc(s.key)}')"
            class="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer shrink-0"
          >
          <span class="truncate">${esc(s.name)}</span>
        </span>
        <span class="text-[10px] font-bold text-slate-400 shrink-0">${s.count}</span>
      </label>
    `;
  }).join("");

  updateSellerButtonLabel();
}

window.filterSellerDropdownList = function(val) {
  renderSellers(val);
};

function updateSellerButtonLabel() {
  const labelEl = document.getElementById("sellerFilterLabel");
  if (!labelEl) return;

  if (!state.sellers.length) {
    labelEl.textContent = "Todos los locales";
    return;
  }

  const allSellers = getAvailableSellers();
  const selectedNames = state.sellers.map(k => allSellers.find(s => s.key === k)?.name || "Local");

  if (selectedNames.length === 1) {
    labelEl.textContent = selectedNames[0];
  } else {
    labelEl.textContent = `${selectedNames[0]} +${selectedNames.length - 1}`;
  }
}

window.toggleSellerDropdown = function() {
  const dd = document.getElementById("sellerDropdown");
  const cityDd = document.getElementById("cityDropdown");
  if (cityDd) cityDd.classList.add("hidden");
  if (!dd) return;
  dd.classList.toggle("hidden");
  if (!dd.classList.contains("hidden")) {
    const searchEl = document.getElementById("sellerSearchInput");
    if (searchEl) {
      searchEl.value = "";
      renderSellers("");
    }
  }
};

window.toggleSellerSelection = function(sellerKey) {
  const idx = state.sellers.indexOf(sellerKey);
  if (idx >= 0) {
    state.sellers.splice(idx, 1);
  } else {
    state.sellers.push(sellerKey);
  }
  updateSellerButtonLabel();
  renderProducts();
};

window.clearSellerFilter = function() {
  state.sellers = [];
  renderSellers("");
  renderProducts();
  const dd = document.getElementById("sellerDropdown");
  if (dd) dd.classList.add("hidden");
};

window.filterBySingleSeller = function(sellerKey) {
  state.sellers = [sellerKey];
  renderSellers("");
  updateSellerButtonLabel();
  renderProducts();
  const titleEl = document.getElementById("catalogTitle");
  if (titleEl) titleEl.scrollIntoView({ behavior: "smooth", block: "start" });
};

// ---------- Selector múltiple de ciudades ----------
function getAvailableCities() {
  const citiesMap = new Map();
  for (const c of appData.cities || []) {
    const clean = String(c || '').trim();
    if (clean) citiesMap.set(clean.toLowerCase(), clean);
  }
  for (const p of appData.products || []) {
    const clean = String(p?.attributes?.city || '').trim();
    if (clean) citiesMap.set(clean.toLowerCase(), clean);
  }
  return Array.from(citiesMap.values()).sort((a, b) => a.localeCompare(b, 'es'));
}

function renderCities() {
  const listEl = document.getElementById("cityOptionsList");
  if (!listEl) return;

  const cities = getAvailableCities();
  if (!cities.length) {
    listEl.innerHTML = `<p class="text-[11px] text-slate-400 px-2 py-2">Sin ciudades cargadas</p>`;
    updateCityButtonLabel();
    return;
  }

  listEl.innerHTML = cities.map(city => {
    const key = city.toLowerCase();
    const checked = state.cities.includes(key) ? "checked" : "";
    return `
      <label class="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#FAF7F5] dark:hover:bg-slate-800 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200 select-none">
        <input
          type="checkbox"
          value="${esc(key)}"
          ${checked}
          onchange="toggleCitySelection('${esc(key)}')"
          class="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
        >
        <span>${esc(city)}</span>
      </label>
    `;
  }).join("");

  updateCityButtonLabel();
}

function updateCityButtonLabel() {
  const labelEl = document.getElementById("cityFilterLabel");
  if (!labelEl) return;

  if (!state.cities.length) {
    labelEl.textContent = "Todas las ciudades";
    return;
  }

  const allCities = getAvailableCities();
  const selectedNames = state.cities.map(k => allCities.find(c => c.toLowerCase() === k) || k);

  if (selectedNames.length === 1) {
    labelEl.textContent = selectedNames[0];
  } else {
    labelEl.textContent = `${selectedNames[0]} +${selectedNames.length - 1}`;
  }
}

function toggleCityDropdown() {
  const dd = document.getElementById("cityDropdown");
  const sellerDd = document.getElementById("sellerDropdown");
  if (sellerDd) sellerDd.classList.add("hidden");
  if (!dd) return;
  dd.classList.toggle("hidden");
}

function toggleCitySelection(cityKey) {
  const idx = state.cities.indexOf(cityKey);
  if (idx >= 0) {
    state.cities.splice(idx, 1);
  } else {
    state.cities.push(cityKey);
  }
  updateCityButtonLabel();
  renderProducts();
}

function clearCityFilter() {
  state.cities = [];
  renderCities();
  renderProducts();
  const dd = document.getElementById("cityDropdown");
  if (dd) dd.classList.add("hidden");
}

document.addEventListener("click", (e) => {
  const cityWrap = document.getElementById("cityFilterWrap");
  const cityDd = document.getElementById("cityDropdown");
  if (cityWrap && cityDd && !cityWrap.contains(e.target)) {
    cityDd.classList.add("hidden");
  }
  const sellerWrap = document.getElementById("sellerFilterWrap");
  const sellerDd = document.getElementById("sellerDropdown");
  if (sellerWrap && sellerDd && !sellerWrap.contains(e.target)) {
    sellerDd.classList.add("hidden");
  }
});

async function initCatalog() {
  document.title = `${BRAND_NAME} · Productos, Servicios y Gastronomía`;
  syncThemeIcons();
  try {
    const res = await fetch(vslug ? `/api/catalog?v=${encodeURIComponent(vslug)}` : '/api/catalog');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && typeof data === 'object') {
      appData = { ...appData, ...data };
    }
  } catch (err) {
    console.error("Error conectando al backend D1:", err);
  }

  try { renderCategories(); } catch (err) { console.error(err); }
  try { renderSellers(); } catch (err) { console.error(err); }
  try { renderCities(); } catch (err) { console.error(err); }
  try { renderProducts(); } catch (err) { console.error(err); }

  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }

  const urlParams = new URLSearchParams(location.search);
  const prodId = urlParams.get('p');
  const imgIdParam = urlParams.get('img');
  if (prodId && Array.isArray(appData.products)) {
    const found = appData.products.find(x => String(x.id) === prodId);
    if (found) openProductModal(found.id, imgIdParam ? Number(imgIdParam) : null);
  }
}

function renderCategories() {
  const container = document.getElementById("categoryFilters");
  if (!container) return;

  const relevantProducts = (appData.products || []).filter(p =>
    state.kind === "all" || getItemKind(p) === state.kind
  );

  const activeCatIds = new Set(
    relevantProducts
      .map(p => p.category_id)
      .filter(id => id != null && id !== "")
      .map(id => String(id))
  );

  const isAllActive = state.categoryId === "";
  const baseCls = "bg-[#F6F1EE] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7DDD7] dark:border-slate-700 hover:border-slate-400 font-semibold";
  const activeCls = "active bg-brand-600 text-white shadow-sm shadow-brand-500/20 font-bold";

  let html = `<button onclick="setCategoryFilter('', this)" class="cat-chip ${isAllActive ? activeCls : baseCls} shrink-0 px-3.5 py-2 rounded-2xl text-xs flex items-center gap-1.5 transition cursor-pointer"><span>🔥</span> Todo</button>`;

  (appData.categories || [])
    .filter(c => activeCatIds.has(String(c.id)))
    .forEach(c => {
      const active = String(state.categoryId) === String(c.id);
      html += `<button onclick="setCategoryFilter('${c.id}', this)" class="cat-chip ${active ? activeCls : baseCls} shrink-0 px-3.5 py-2 rounded-2xl text-xs flex items-center gap-1.5 transition cursor-pointer"><span>📁</span> ${esc(c.name)}</button>`;
    });

  container.innerHTML = html;
}

function updateKindChipStyles(activeKind) {
  const baseByKind = {
    all: "kind-chip shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-[#F6F1EE] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7DDD7] dark:border-slate-700 hover:border-slate-400 flex items-center gap-1.5 transition cursor-pointer",
    product: "kind-chip shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-rose-50 dark:bg-rose-500/10 text-brand-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 hover:border-brand-500 flex items-center gap-1.5 transition cursor-pointer",
    service: "kind-chip shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-sky-50 dark:bg-sky-500/10 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30 hover:border-sky-500 flex items-center gap-1.5 transition cursor-pointer",
    food: "kind-chip shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 hover:border-amber-500 flex items-center gap-1.5 transition cursor-pointer"
  };

  const activeByKind = {
    all: "kind-chip active shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm flex items-center gap-1.5 transition cursor-pointer",
    product: "kind-chip active shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold bg-brand-600 text-white shadow-sm flex items-center gap-1.5 transition cursor-pointer",
    service: "kind-chip active shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold bg-sky-600 text-white shadow-sm flex items-center gap-1.5 transition cursor-pointer",
    food: "kind-chip active shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold bg-amber-600 text-white shadow-sm flex items-center gap-1.5 transition cursor-pointer"
  };

  document.querySelectorAll(".kind-chip").forEach(btn => {
    const k = btn.dataset.kind || "all";
    btn.className = k === activeKind ? (activeByKind[k] || activeByKind.all) : (baseByKind[k] || baseByKind.all);
  });
}

function setKindFilter(kind, btnEl) {
  state.kind = kind || "all";
  state.categoryId = "";
  if (state.kind !== "product") {
    state.giftContext = null;
    document.getElementById("assistantResultBanner")?.classList.add("hidden");
  }

  updateKindChipStyles(state.kind);

  const titles = {
    all: "Catálogo",
    product: "🎁 Productos y Regalos",
    service: "🔧 Servicios disponibles",
    food: "🍔 Gastronomía y Comidas"
  };
  const titleEl = document.getElementById("catalogTitle");
  if (titleEl) titleEl.textContent = titles[state.kind] || "Catálogo";

  renderCategories();
  renderProducts();
}

function getGiftMatchScore(product, giftContext) {
  if (!giftContext) return 0;
  const selectedTagIds = [
    giftContext.recipientTagId,
    giftContext.occasionTagId,
    giftContext.ageTagId
  ].filter(id => id != null && id !== "").map(Number);

  const prodTagIds = Array.isArray(product.tag_ids) ? product.tag_ids.map(Number) : [];
  let score = 0;

  for (const tagId of selectedTagIds) {
    if (prodTagIds.includes(tagId)) score += 10;
  }

  const text = `${product.name || ''} ${product.description || ''} ${product.attributes?.short_detail || ''}`.toLowerCase();
  const labels = [giftContext.recipientLabel, giftContext.occasionLabel, giftContext.ageLabel]
    .map(s => String(s || '').toLowerCase().trim())
    .filter(Boolean);

  for (const lbl of labels) {
    if (lbl && text.includes(lbl)) score += 2;
  }

  return score;
}

function getSearchMatchScore(product, query) {
  if (!query) return 0;
  const kind = getItemKind(product);
  const catObj = (appData.categories || []).find(c => String(c.id) === String(product.category_id));
  const storeName = getProductStoreName(product);
  const hay = [
    product.name || "",
    product.description || "",
    product.attributes?.short_detail || "",
    product.attributes?.neighborhood || "",
    product.attributes?.barrio || "",
    catObj?.name || "",
    storeName || "",
    kind
  ].join(" ").toLowerCase();

  if (!hay.includes(query)) return -1;

  let score = 1;
  if (String(product.name || "").toLowerCase().includes(query)) score += 4;
  if (storeName.toLowerCase().includes(query)) score += 3;
  if (String(catObj?.name || "").toLowerCase().includes(query)) score += 3;
  if (kind === "service") score += 2;
  return score;
}

function getFilteredProducts() {
  let list = (appData.products || []).filter(p => {
    const matchesKind = state.kind === "all" || getItemKind(p) === state.kind;
    const matchesSearch = state.search === "" || getSearchMatchScore(p, state.search) >= 0;
    const matchesCat = state.categoryId === "" || String(p.category_id) === String(state.categoryId);
    const price = getEffectivePrice(p);
    const matchesBudget = state.maxBudget === 0 || price <= state.maxBudget;
    const prodCity = String(p?.attributes?.city || '').trim().toLowerCase();
    const matchesCity = state.cities.length === 0 || state.cities.includes(prodCity);
    const ownerKey = getProductOwnerKey(p);
    const matchesSeller = state.sellers.length === 0 || state.sellers.includes(ownerKey);
    return matchesKind && matchesSearch && matchesCat && matchesBudget && matchesCity && matchesSeller;
  });

  const assistantTitleEl = document.getElementById("assistantTitleMsg");
  if (state.giftContext) {
    const hasSelectedCriteria = Boolean(
      state.giftContext.recipientTagId ||
      state.giftContext.occasionTagId ||
      state.giftContext.ageTagId ||
      state.giftContext.recipientLabel ||
      state.giftContext.occasionLabel ||
      state.giftContext.ageLabel
    );

    if (hasSelectedCriteria && list.length > 0) {
      const scored = list.map(p => ({ p, score: getGiftMatchScore(p, state.giftContext) }));
      const matched = scored.filter(item => item.score > 0);

      if (matched.length > 0) {
        matched.sort((a, b) => b.score - a.score);
        list = matched.map(item => item.p);
        if (assistantTitleEl) assistantTitleEl.textContent = "Ideas recomendadas para vos";
      } else {
        if (assistantTitleEl) assistantTitleEl.textContent = "Opciones sugeridas dentro de tu presupuesto";
      }
    } else if (assistantTitleEl) {
      assistantTitleEl.textContent = "Ideas recomendadas para vos";
    }
  }

  if (state.sort === "price_asc") {
    list.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
  } else if (state.sort === "price_desc") {
    list.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
  } else if (state.sort === "name_asc") {
    list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  } else if (state.search !== "") {
    list.sort((a, b) => getSearchMatchScore(b, state.search) - getSearchMatchScore(a, state.search));
  }

  return list;
}

function renderProducts() {
  const grid = document.getElementById("productGrid");
  const emptyState = document.getElementById("emptyState");
  const countLabel = document.getElementById("productCount");
  const resetMob = document.getElementById("resetHeaderBtnMobile");
  const resetDesk = document.getElementById("resetHeaderBtnDesktop");

  const list = getFilteredProducts();

  const hasActiveFilter = state.kind !== "all" || state.search !== "" || state.categoryId !== "" || state.maxBudget > 0 || state.cities.length > 0 || state.sellers.length > 0 || state.giftContext !== null;
  if (resetMob) resetMob.classList.toggle("hidden", !hasActiveFilter);
  if (resetDesk) resetDesk.classList.toggle("hidden", !hasActiveFilter);
  if (countLabel) countLabel.textContent = `${list.length} ${list.length === 1 ? 'opción' : 'opciones'}`;

  if (list.length === 0) {
    if (grid) grid.innerHTML = "";
    if (emptyState) emptyState.classList.remove("hidden");
    return;
  }

  if (emptyState) emptyState.classList.add("hidden");
  if (!grid) return;

  grid.innerHTML = list.map((p, index) => {
    const price = getEffectivePrice(p);
    const hasOffer = p.offer_price_gs != null && price < Number(p.price_gs);
    const imgUrl = p.image_ids && p.image_ids.length ? `/api/image/${p.image_ids[0]}?v=${IMG_VER}` : 'https://placehold.co/400x400/f1f5f9/64748b?text=Sin+Foto';
    const catObj = (appData.categories || []).find(c => c.id === p.category_id);
    const catStr = catObj ? catObj.name : 'General';
    const locStr = getLocationLabel(p);
    const storeName = getProductStoreName(p);
    const ownerKey = getProductOwnerKey(p);
    const kind = getItemKind(p);
    const kindBadge = getItemKindBadge(kind);
    const hoursStr = kind === "service" ? getServiceHoursLabel(p) : "";
    const customBadge = p.attributes?.badge ? String(p.attributes.badge).trim() : '';

    const badgeHtml = hasOffer
      ? `<span class="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-brand-600 text-white shadow-sm">Oferta</span>`
      : (customBadge
          ? `<span class="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-white shadow-xs">${esc(customBadge)}</span>`
          : '');

    const ctaLabel = kind === "service"
      ? "Elegir fecha y horario"
      : (kind === "food" ? "Pedir / Cantidades" : "Me interesa");

    return `
      <article
        onclick="openProductModal(${p.id})"
        style="animation-delay: ${Math.min(index, 12) * 20}ms"
        class="animate-pop bg-white dark:bg-slate-900 rounded-3xl overflow-hidden border border-[#EFE8E3] dark:border-slate-800 shadow-sm hover:shadow-md transition flex flex-col cursor-pointer active:scale-[0.98]"
      >
        <div class="relative aspect-square bg-[#F6F1EE] dark:bg-slate-800 overflow-hidden">
          <img src="${imgUrl}" alt="${esc(p.name)}" loading="lazy" class="w-full h-full object-cover hover:scale-105 transition duration-300">
          ${badgeHtml}
          <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs ${kindBadge.cls}">
            ${kindBadge.emoji} ${esc(kindBadge.label)}
          </span>
        </div>

        <div class="p-3.5 flex-1 flex flex-col justify-between gap-2">
          <div>
            <!-- Nombre del local visible en la tarjeta -->
            <button
              type="button"
              onclick="event.stopPropagation(); filterBySingleSeller('${esc(ownerKey)}')"
              title="Ver todo de ${esc(storeName)}"
              class="inline-flex items-center gap-1 max-w-full text-[10px] font-bold text-slate-600 dark:text-slate-300 bg-[#F6F1EE] dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-500/20 hover:text-brand-600 dark:hover:text-rose-300 px-2 py-0.5 rounded-full mb-1.5 transition cursor-pointer"
            >
              <span>🏪</span>
              <span class="truncate">${esc(storeName)}</span>
            </button>

            <span class="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide block truncate">${esc(catStr)}${locStr ? ` · ${esc(locStr)}` : ''}</span>
            <h4 class="font-display font-bold text-xs sm:text-sm text-slate-900 dark:text-white line-clamp-2 leading-snug mt-0.5">
              ${esc(p.name)}
            </h4>
            ${hoursStr ? `<p class="text-[10px] font-semibold text-sky-700 dark:text-sky-400 mt-1 truncate">⏰ ${esc(hoursStr)}</p>` : ''}
          </div>

          <div class="pt-1">
            <div class="flex items-baseline gap-1.5">
              <p class="font-display font-extrabold text-sm sm:text-base text-brand-600 dark:text-rose-400">${price > 0 ? formatGs(price) : 'A consultar'}</p>
              ${hasOffer ? `<s class="text-[11px] text-slate-400">${formatGs(p.price_gs)}</s>` : ''}
            </div>
            <div class="mt-2.5 w-full py-2.5 px-3 rounded-xl bg-whatsapp-500 hover:bg-whatsapp-600 text-white font-bold text-xs shadow-sm shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition">
              <i data-lucide="message-circle" class="w-3.5 h-3.5"></i>
              <span>${esc(ctaLabel)}</span>
            </div>
          </div>
        </div>
      </article>
    `;
  }).join("");

  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function handleSearch(val) {
  state.search = val.trim().toLowerCase();
  document.getElementById("clearSearchBtn").classList.toggle("hidden", state.search === "");
  renderProducts();
}

function clearSearch() {
  const input = document.getElementById("searchInput");
  input.value = "";
  handleSearch("");
  input.focus();
}

function handleSort(val) {
  state.sort = val;
  renderProducts();
}

function setBudgetFilter(max, btnEl) {
  state.maxBudget = max;
  document.querySelectorAll(".budget-chip").forEach(btn => {
    btn.className = "budget-chip shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#F6F1EE] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7DDD7] dark:border-slate-700 hover:border-slate-400 transition cursor-pointer";
  });
  if (btnEl) {
    btnEl.className = "budget-chip active shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm transition cursor-pointer";
  }
  document.getElementById("budgetLabel").textContent = max === 0 ? "Todos los precios" : `Hasta ${formatGs(max)}`;
  renderProducts();
}

function setCategoryFilter(catId, btnEl) {
  state.categoryId = catId;
  document.querySelectorAll(".cat-chip").forEach(btn => {
    btn.className = "cat-chip shrink-0 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-[#F6F1EE] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7DDD7] dark:border-slate-700 hover:border-slate-400 flex items-center gap-1.5 transition cursor-pointer";
  });
  if (btnEl) {
    btnEl.className = "cat-chip active shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold bg-brand-600 text-white shadow-sm shadow-brand-500/20 flex items-center gap-1.5 transition cursor-pointer";
  }
  document.getElementById("catalogTitle").textContent = catId === "" ? "Catálogo" : "Filtrado por categoría";
  renderProducts();
}

function resetAllFilters() {
  state.search = "";
  state.kind = "all";
  state.categoryId = "";
  state.maxBudget = 0;
  state.cities = [];
  state.sellers = [];
  state.sort = "featured";
  state.giftContext = null;

  document.getElementById("searchInput").value = "";
  updateKindChipStyles("all");
  renderSellers("");
  renderCities();
  const cityDd = document.getElementById("cityDropdown");
  if (cityDd) cityDd.classList.add("hidden");
  const sellerDd = document.getElementById("sellerDropdown");
  if (sellerDd) sellerDd.classList.add("hidden");

  document.getElementById("sortSelect").value = "featured";
  document.getElementById("clearSearchBtn").classList.add("hidden");
  document.getElementById("assistantResultBanner").classList.add("hidden");
  document.getElementById("catalogTitle").textContent = "Catálogo";
  document.getElementById("budgetLabel").textContent = "Todos los precios";

  const firstB = document.querySelector(".budget-chip");
  if (firstB) setBudgetFilter(0, firstB);
  renderCategories();
  renderProducts();
}

// ---------- MODO EXPLORAR 3D (SCROLL INFINITO ESTILO TIKTOK) ----------
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildExploreSlideHtml(p, isFirst) {
  const price = getEffectivePrice(p);
  const hasOffer = p.offer_price_gs != null && price < Number(p.price_gs);
  const imgUrl = p.image_ids && p.image_ids.length ? `/api/image/${p.image_ids[0]}?v=${IMG_VER}` : 'https://placehold.co/600x600/0f172a/cbd5e1?text=Sin+Foto';
  const kind = getItemKind(p);
  const kindBadge = getItemKindBadge(kind);
  const storeName = getProductStoreName(p);
  const locStr = getLocationLabel(p);
  const shortDesc = p.attributes?.short_detail || p.description || "";

  const btnText = kind === "service"
    ? "Ver servicio y agendar"
    : (kind === "food" ? "Ver menú y pedir" : "Ver detalle del producto");

  return `
    <section class="explore-slide relative flex items-center justify-center p-4 sm:p-6 overflow-hidden">
      <!-- Fondo ambiental difuminado -->
      <div class="absolute inset-0 bg-cover bg-center scale-110 blur-3xl opacity-35" style="background-image:url('${imgUrl}');"></div>
      <div class="absolute inset-0 bg-gradient-to-b from-slate-950/70 via-slate-950/50 to-slate-950/90"></div>

      <!-- Tarjeta 3D interactiva -->
      <div class="explore-card-3d explore-card-idle relative z-10 w-full max-w-sm bg-slate-900/90 backdrop-blur-xl border border-white/15 rounded-[2rem] overflow-hidden shadow-[0_25px_70px_rgba(0,0,0,0.65)] flex flex-col max-h-[82dvh]">
        <div class="relative aspect-[4/4] sm:aspect-square bg-slate-950 overflow-hidden shrink-0">
          <img src="${imgUrl}" alt="${esc(p.name)}" loading="lazy" class="w-full h-full object-cover">
          <div class="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-900 to-transparent"></div>
          ${hasOffer ? `<span class="absolute top-3.5 left-3.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-brand-600 text-white shadow-lg">🔥 Oferta</span>` : ''}
          <span class="absolute top-3.5 right-3.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-black/55 backdrop-blur-md text-white border border-white/15">
            ${kindBadge.emoji} ${esc(kindBadge.label)}
          </span>
        </div>

        <div class="p-5 flex-1 flex flex-col justify-between gap-3.5">
          <div class="space-y-1.5">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="inline-flex items-center gap-1 text-[11px] font-bold text-rose-200 bg-rose-500/20 border border-rose-400/30 px-2.5 py-0.5 rounded-full">
                🏪 ${esc(storeName)}
              </span>
              ${locStr ? `<span class="text-[11px] font-semibold text-slate-300">📍 ${esc(locStr)}</span>` : ''}
            </div>

            <h3 class="font-display font-extrabold text-lg sm:text-xl text-white leading-snug line-clamp-2">
              ${esc(p.name)}
            </h3>

            ${shortDesc ? `<p class="text-xs text-slate-300 line-clamp-2 leading-relaxed">${esc(shortDesc)}</p>` : ''}
          </div>

          <div class="space-y-3">
            <div class="flex items-baseline gap-2">
              <span class="font-display font-extrabold text-2xl text-white">${price > 0 ? formatGs(price) : 'A consultar'}</span>
              ${hasOffer ? `<s class="text-xs text-slate-400">${formatGs(p.price_gs)}</s>` : ''}
            </div>

            <button
              type="button"
              onclick="openFromExplore(${p.id})"
              class="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-brand-600 to-rose-500 hover:brightness-110 text-white font-display font-extrabold text-sm shadow-lg shadow-brand-600/35 flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
            >
              <span>✨ ${esc(btnText)}</span>
              <i data-lucide="arrow-right" class="w-4 h-4"></i>
            </button>
          </div>
        </div>
      </div>

      ${isFirst ? `
        <div class="absolute bottom-4 inset-x-0 flex justify-center pointer-events-none z-20">
          <span class="px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-slate-200 animate-bounce">
            ↑ Deslizá hacia arriba para ver más
          </span>
        </div>
      ` : ''}
    </section>
  `;
}

function attachExplore3DTilt(container) {
  container.querySelectorAll(".explore-card-3d:not([data-tilt-ready])").forEach(card => {
    card.dataset.tiltReady = "true";
    card.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      card.classList.remove("explore-card-idle");
      card.style.transform = `rotateX(${(-y * 10).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg) scale(1.015)`;
    });
    card.addEventListener("pointerleave", () => {
      card.style.transform = "";
      card.classList.add("explore-card-idle");
    });
  });
}

function appendExploreBatch(count = 6) {
  const feed = document.getElementById("exploreFeed");
  if (!feed || !explorePool.length) return;

  let html = "";
  for (let i = 0; i < count; i++) {
    const prod = explorePool[exploreCursor % explorePool.length];
    const isFirst = exploreCursor === 0;
    html += buildExploreSlideHtml(prod, isFirst);
    exploreCursor++;
    if (exploreCursor % explorePool.length === 0 && explorePool.length > 2) {
      explorePool = shuffleArray(explorePool);
    }
  }
  feed.insertAdjacentHTML("beforeend", html);
  attachExplore3DTilt(feed);
  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

window.openExploreMode = function() {
  const modal = document.getElementById("exploreModal");
  const feed = document.getElementById("exploreFeed");
  if (!modal || !feed) return;

  const base = getFilteredProducts();
  const source = base.length ? base : (appData.products || []);
  if (!source.length) {
    alert("Todavía no hay publicaciones cargadas para explorar.");
    return;
  }

  explorePool = shuffleArray(source);
  exploreCursor = 0;
  feed.innerHTML = "";
  appendExploreBatch(6);

  if (!feed.dataset.scrollBound) {
    feed.dataset.scrollBound = "true";
    feed.addEventListener("scroll", () => {
      if (feed.scrollTop + feed.clientHeight >= feed.scrollHeight - feed.clientHeight * 1.5) {
        appendExploreBatch(4);
      }
    }, { passive: true });
  }

  feed.scrollTop = 0;
  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
};

window.closeExploreMode = function() {
  const modal = document.getElementById("exploreModal");
  if (modal) modal.classList.add("hidden");
  document.body.style.overflow = "";
};

window.openFromExplore = function(productId) {
  closeExploreMode();
  openProductModal(productId);
};

// ---------- Selector con calendario real y horarios para Servicios dentro del modal ----------
function getServicePickerElement() {
  let box = document.getElementById("serviceScheduleBox");
  if (box) return box;

  const bulletsEl = document.getElementById("modalBullets");
  const infoCard = bulletsEl ? bulletsEl.closest(".rounded-2xl") : null;
  if (!infoCard || !infoCard.parentElement) return null;

  box = document.createElement("div");
  box.id = "serviceScheduleBox";
  box.className = "hidden bg-sky-50/80 dark:bg-sky-950/50 rounded-2xl p-3.5 border border-sky-200 dark:border-sky-800 space-y-2.5";
  box.innerHTML = `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <p class="text-[11px] font-bold uppercase tracking-wider text-sky-900 dark:text-sky-200">¿Cuándo te gustaría coordinar?</p>
      <span id="serviceRefHoursBadge" class="text-[10px] font-bold text-sky-700 dark:text-sky-200 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-sky-200 dark:border-sky-700 hidden"></span>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <div>
        <label for="serviceDateInput" class="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Fecha</label>
        <input
          type="date"
          id="serviceDateInput"
          onchange="updateServiceSchedule()"
          class="w-full bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-700 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-sky-500"
        >
      </div>
      <div>
        <label for="serviceSlotSelect" class="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Horario</label>
        <select id="serviceSlotSelect" onchange="updateServiceSchedule()" class="w-full bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-700 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-sky-500">
          <option value="A coordinar">A coordinar</option>
        </select>
      </div>
    </div>
  `;
  infoCard.parentElement.appendChild(box);
  return box;
}

window.updateServiceSchedule = function() {
  const dateEl = document.getElementById("serviceDateInput");
  const slotEl = document.getElementById("serviceSlotSelect");
  const iso = dateEl ? dateEl.value : "";
  serviceSchedule.dateIso = iso;
  serviceSchedule.dateLabel = iso ? formatIsoDateEs(iso) : "A coordinar";
  serviceSchedule.slot = slotEl ? slotEl.value : "A coordinar";
  updateModalWhatsappButton();
};

function configureServiceUi(product) {
  const box = getServicePickerElement();
  const kind = getItemKind(product);

  if (kind !== "service") {
    if (box) box.classList.add("hidden");
    return;
  }

  if (box) {
    box.classList.remove("hidden");
    const dateEl = document.getElementById("serviceDateInput");
    const slotEl = document.getElementById("serviceSlotSelect");
    const hoursBadge = document.getElementById("serviceRefHoursBadge");
    const hoursStr = getServiceHoursLabel(product);
    const todayIso = getTodayIsoLocal();

    if (dateEl) {
      dateEl.min = todayIso;
      dateEl.value = todayIso;
    }

    if (slotEl) {
      const slots = buildServiceTimeSlots(product);
      slotEl.innerHTML = slots.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
      slotEl.value = "A coordinar";
    }

    serviceSchedule = {
      dateIso: todayIso,
      dateLabel: formatIsoDateEs(todayIso),
      slot: "A coordinar"
    };

    if (hoursBadge) {
      if (hoursStr) {
        hoursBadge.textContent = `Atiende: ${hoursStr}`;
        hoursBadge.classList.remove("hidden");
      } else {
        hoursBadge.classList.add("hidden");
      }
    }
  }
}

// ---------- Selector rápido de cantidades para Gastronomía dentro del modal ----------
function getFoodPickerElement() {
  let box = document.getElementById("foodOrderBox");
  if (box) return box;

  const bulletsEl = document.getElementById("modalBullets");
  const infoCard = bulletsEl ? bulletsEl.closest(".rounded-2xl") : null;
  if (!infoCard || !infoCard.parentElement) return null;

  box = document.createElement("div");
  box.id = "foodOrderBox";
  box.className = "hidden bg-amber-50/80 dark:bg-amber-950/40 rounded-2xl p-3.5 border border-amber-200 dark:border-amber-800 space-y-2.5";
  box.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <p class="text-[11px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">Elegí cantidades del local</p>
      <span id="foodSubtotalBadge" class="text-[11px] font-extrabold text-amber-900 dark:text-amber-200 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-md border border-amber-200 dark:border-amber-700">Gs. 0</span>
    </div>
    <div id="foodItemsList" class="space-y-2 max-h-44 overflow-y-auto pr-0.5"></div>
    <div>
      <label for="foodNoteInput" class="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Aclaración rápida (opcional)</label>
      <input
        type="text"
        id="foodNoteInput"
        oninput="updateFoodNote(this.value)"
        placeholder="Ej: sin cebolla, tamaño grande..."
        class="w-full bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-700 rounded-xl px-2.5 py-2 text-xs text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500"
      >
    </div>
  `;
  infoCard.parentElement.appendChild(box);
  return box;
}

function renderFoodItemsList(mainProduct) {
  const listEl = document.getElementById("foodItemsList");
  const subtotalBadge = document.getElementById("foodSubtotalBadge");
  if (!listEl) return;

  const localItems = getLocalFoodItems(mainProduct);
  listEl.innerHTML = localItems.map(item => {
    const qty = Math.max(0, Number(foodOrder.quantities[item.id] || 0));
    const unitPrice = getEffectivePrice(item);
    return `
      <div class="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-2.5 py-2 border border-amber-100 dark:border-slate-700">
        <div class="min-w-0 flex-1">
          <p class="text-xs font-bold text-slate-800 dark:text-white truncate">${esc(item.name)}</p>
          <p class="text-[11px] font-semibold text-amber-800 dark:text-amber-300">${unitPrice > 0 ? formatGs(unitPrice) : 'A consultar'}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="changeFoodQty(${item.id}, -1)" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-bold text-xs flex items-center justify-center cursor-pointer transition">-</button>
          <span class="w-5 text-center text-xs font-extrabold text-slate-900 dark:text-white">${qty}</span>
          <button type="button" onclick="changeFoodQty(${item.id}, 1)" class="w-7 h-7 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center justify-center cursor-pointer transition">+</button>
        </div>
      </div>
    `;
  }).join("");

  const total = getFoodTotal(mainProduct);
  if (subtotalBadge) {
    subtotalBadge.textContent = total > 0 ? `Total: ${formatGs(total)}` : "A consultar";
  }

  const priceEl = document.getElementById("modalPrice");
  if (priceEl && total > 0) {
    priceEl.textContent = formatGs(total);
  }
}

window.changeFoodQty = function(itemId, delta) {
  if (!currentProduct) return;
  const nextQty = Math.max(0, Number(foodOrder.quantities[itemId] || 0) + Number(delta));
  foodOrder.quantities[itemId] = nextQty;
  renderFoodItemsList(currentProduct);
  updateModalWhatsappButton();
};

window.updateFoodNote = function(val) {
  foodOrder.note = val || "";
  updateModalWhatsappButton();
};

function configureFoodUi(product) {
  const box = getFoodPickerElement();
  const kind = getItemKind(product);

  if (kind !== "food") {
    if (box) box.classList.add("hidden");
    return;
  }

  foodOrder = {
    quantities: { [product.id]: 1 },
    note: ""
  };

  if (box) {
    box.classList.remove("hidden");
    const noteInput = document.getElementById("foodNoteInput");
    if (noteInput) noteInput.value = "";
    renderFoodItemsList(product);
  }
}

function openProductModal(id, initialImageId = null) {
  const p = (appData.products || []).find(item => item.id === id);
  if (!p) return;

  currentProduct = p;
  pendingRef = generateRef();
  const price = getEffectivePrice(p);
  const kind = getItemKind(p);
  const kindBadge = getItemKindBadge(kind);
  const storeName = getProductStoreName(p);
  const ownerKey = getProductOwnerKey(p);
  const waLabelEl = document.querySelector("#modalWhatsappBtn span");

  const images = p.images || (p.image_ids ? p.image_ids.map(imgId => ({ id: imgId })) : []);
  const hasInitial = initialImageId && images.some(img => Number(img.id) === Number(initialImageId));
  currentActiveImageId = hasInitial ? Number(initialImageId) : (images.length ? images[0].id : null);
  updateModalImageDisplay();

  renderModalThumbnails(images);

  const catObj = (appData.categories || []).find(c => c.id === p.category_id);

  document.getElementById("modalBadge").textContent = p.attributes?.badge || `${kindBadge.emoji} ${kindBadge.label}`;
  document.getElementById("modalCategory").textContent = catObj ? catObj.name : "General";
  document.getElementById("modalTitle").textContent = p.name;
  document.getElementById("modalPrice").textContent = price > 0 ? formatGs(price) : "Consultar precio";

  const storeLine = document.getElementById("modalStoreLine");
  if (storeLine) {
    storeLine.innerHTML = `<span>🏪 Local:</span> <button type="button" onclick="closeProductModal(); filterBySingleSeller('${esc(ownerKey)}')" class="text-brand-600 dark:text-rose-400 font-bold hover:underline cursor-pointer">${esc(storeName)}</button>`;
    storeLine.classList.remove("hidden");
  }

  syncSelectedVariantByImage(currentActiveImageId);
  configureServiceUi(p);
  configureFoodUi(p);

  if (waLabelEl) {
    if (kind === "service") {
      waLabelEl.textContent = "Enviar consulta con fecha y horario";
    } else if (kind === "food") {
      waLabelEl.textContent = "Enviar pedido por WhatsApp";
    } else {
      waLabelEl.textContent = "Me interesa · Consultar por WhatsApp";
    }
  }

  updateModalWhatsappButton();

  const highlights = Array.isArray(p.attributes?.highlights) ? p.attributes.highlights.filter(Boolean) : [];
  const locStr = getLocationLabel(p);
  const hoursStr = kind === "service" ? getServiceHoursLabel(p) : "";
  const extraMeta = [];
  if (locStr) extraMeta.push(`<li class="flex items-start gap-2"><span class="text-brand-600 font-bold">📍</span><span><strong>Zona:</strong> ${esc(locStr)}</span></li>`);
  if (hoursStr) extraMeta.push(`<li class="flex items-start gap-2"><span class="text-sky-700 dark:text-sky-400 font-bold">⏰</span><span><strong>Horario habitual:</strong> ${esc(hoursStr)}</span></li>`);

  let bulletsHtml = extraMeta.join("");
  if (highlights.length > 0) {
    bulletsHtml += highlights.map(h => `<li class="flex items-start gap-2"><span class="text-emerald-600 font-bold">✓</span><span>${esc(h)}</span></li>`).join("");
  } else if (p.description && String(p.description).trim()) {
    bulletsHtml += `<li class="text-slate-600 dark:text-slate-300">${esc(p.description)}</li>`;
  } else if (!bulletsHtml) {
    bulletsHtml = `<li class="text-slate-600 dark:text-slate-300">Disponible para consultar por WhatsApp.</li>`;
  }
  document.getElementById("modalBullets").innerHTML = bulletsHtml;

  document.getElementById("productModal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

function updateModalImageDisplay() {
  const imgEl = document.getElementById("modalImg");
  if (currentActiveImageId) {
    imgEl.src = `/api/image/${currentActiveImageId}?v=${IMG_VER}`;
  } else {
    imgEl.src = 'https://placehold.co/400x400/f1f5f9/64748b?text=Sin+Foto';
  }
}

function renderModalThumbnails(images) {
  const thumbContainer = document.getElementById("modalThumbnails");
  if (!thumbContainer) return;

  if (images.length <= 1) {
    thumbContainer.innerHTML = "";
    thumbContainer.classList.add("hidden");
    return;
  }

  thumbContainer.classList.remove("hidden");
  thumbContainer.innerHTML = images.map((img) => `
    <button type="button" onclick="setActiveImage(${img.id})" class="w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 ${currentActiveImageId === img.id ? 'border-brand-600 shadow-sm' : 'border-slate-200 dark:border-slate-700 opacity-70 hover:opacity-100'} transition cursor-pointer">
      <img src="/api/image/${img.id}?v=${IMG_VER}" class="w-full h-full object-cover" />
    </button>
  `).join("");
}

function syncSelectedVariantByImage(imgId) {
  if (!currentProduct) {
    selectedColor = "";
    return;
  }
  const colors = getColorObjects(currentProduct);
  const images = currentProduct.images || (currentProduct.image_ids ? currentProduct.image_ids.map(id => ({ id })) : []);
  const matched = colors.find(c => String(c.image_id) === String(imgId));

  if (matched) {
    selectedColor = matched.name;
  } else if ((colors.length > 0 || images.length > 1) && images.length > 0 && String(images[0].id) === String(imgId)) {
    selectedColor = "Modelo principal (foto de portada)";
  } else {
    selectedColor = "";
  }
}

window.setActiveImage = function(imgId) {
  currentActiveImageId = imgId;
  updateModalImageDisplay();

  syncSelectedVariantByImage(imgId);
  updateModalWhatsappButton();

  const thumbContainer = document.getElementById("modalThumbnails");
  if (thumbContainer) {
    thumbContainer.querySelectorAll("button").forEach(btn => {
      const isActive = btn.getAttribute("onclick").includes(`setActiveImage(${imgId})`);
      btn.className = isActive
        ? "w-14 h-14 rounded-xl overflow-hidden border-2 border-brand-600 shadow-sm shrink-0 transition cursor-pointer"
        : "w-14 h-14 rounded-xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 opacity-70 hover:opacity-100 shrink-0 transition cursor-pointer";
    });
  }
};

function updateModalWhatsappButton() {
  if (!currentProduct) return;
  const kind = getItemKind(currentProduct);
  const effectivePrice = kind === "food"
    ? getFoodTotal(currentProduct)
    : getEffectivePrice(currentProduct);

  document.getElementById("modalWhatsappBtn").href =
    buildWhatsAppUrl(currentProduct, effectivePrice, pendingRef);
}

function closeProductModal() {
  document.getElementById("productModal").classList.add("hidden");
  document.body.style.overflow = "";
}

// ---------- Asistente Regalito (Hub + Asistente de Regalos) ----------
let wizardData = {
  recipientTagId: null,
  recipientLabel: "",
  occasionTagId: null,
  occasionLabel: "",
  ageTagId: null,
  ageLabel: "",
  budget: 0
};

function classifyTagGroup(tag) {
  const rawGroup = String(tag?.group || tag?.kind || tag?.type || tag?.category || "").toLowerCase();
  if (rawGroup.includes("recip") || rawGroup.includes("quien") || rawGroup.includes("who") || rawGroup.includes("person")) return "recipient";
  if (rawGroup.includes("occas") || rawGroup.includes("ocasion") || rawGroup.includes("event")) return "occasion";
  if (rawGroup.includes("age") || rawGroup.includes("edad")) return "age";

  const label = String(tag?.label || tag?.name || "").toLowerCase().trim();
  if (["cumpleaños", "cumpleanos", "navidad", "aniversario"].includes(label)) return "occasion";
  if (["joven", "adulto", "adulto mayor"].includes(label)) return "age";
  return "recipient";
}

function findTagIdByLabel(targetLabel) {
  const clean = String(targetLabel || "").toLowerCase().trim();
  if (!clean) return null;
  const found = (appData.tags || []).find(
    t => String(t?.label || t?.name || "").toLowerCase().trim() === clean
  );
  return found ? Number(found.id) : null;
}

function renderWizardTagOptions() {
  const allTags = appData.tags || [];
  const recipientTags = allTags.filter(t => classifyTagGroup(t) === "recipient");
  const occasionTags = allTags.filter(t => classifyTagGroup(t) === "occasion");
  const ageTags = allTags.filter(t => classifyTagGroup(t) === "age");

  const exactRecipients = [
    { emoji: "👩", label: "Mamá" },
    { emoji: "👨", label: "Papá" },
    { emoji: "❤️", label: "Pareja" },
    { emoji: "🤝", label: "Amigo/a" },
    { emoji: "🧸", label: "Niño/a" }
  ].map(item => ({
    id: findTagIdByLabel(item.label),
    label: item.label,
    display: `${item.emoji} ${item.label}`
  }));

  const exactOccasions = [
    { emoji: "🎂", label: "Cumpleaños" },
    { emoji: "🎄", label: "Navidad" },
    { emoji: "💖", label: "Aniversario" }
  ].map(item => ({
    id: findTagIdByLabel(item.label),
    label: item.label,
    display: `${item.emoji} ${item.label}`
  }));

  const exactAges = [
    { emoji: "🧑", label: "Joven" },
    { emoji: "🧔", label: "Adulto" },
    { emoji: "👵", label: "Adulto mayor" }
  ].map(item => ({
    id: findTagIdByLabel(item.label),
    label: item.label,
    display: `${item.emoji} ${item.label}`
  }));

  const recSource = recipientTags.length
    ? recipientTags.map(t => ({ id: Number(t.id), label: t.label, display: t.label }))
    : exactRecipients;

  const occSource = occasionTags.length
    ? occasionTags.map(t => ({ id: Number(t.id), label: t.label, display: t.label }))
    : exactOccasions;

  const ageSource = ageTags.length
    ? ageTags.map(t => ({ id: Number(t.id), label: t.label, display: t.label }))
    : exactAges;

  const recBox = document.getElementById("wizardRecipientOptions");
  if (recBox) {
    recBox.innerHTML =
      recSource.map(t => `
        <button type="button" onclick="selectRecipientTag(${t.id === null ? 'null' : t.id}, '${esc(t.label)}')" class="p-3.5 rounded-2xl border-2 border-slate-100 dark:border-slate-800 hover:border-brand-500 bg-slate-50 dark:bg-slate-800/70 text-left transition active:scale-95 cursor-pointer">
          <span class="font-display font-bold text-xs sm:text-sm text-slate-800 dark:text-white block">${esc(t.display)}</span>
        </button>
      `).join("") +
      `<button type="button" onclick="selectRecipientTag(null, '')" class="col-span-2 p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-brand-500 bg-white dark:bg-slate-900 text-center text-xs font-semibold text-slate-600 dark:text-slate-300 transition cursor-pointer">
        Cualquiera / Saltar este paso →
      </button>`;
  }

  const occBox = document.getElementById("wizardOccasionOptions");
  if (occBox) {
    occBox.innerHTML =
      occSource.map(t => `
        <button type="button" onclick="selectOccasionTag(${t.id === null ? 'null' : t.id}, '${esc(t.label)}')" class="w-full p-3.5 rounded-2xl border-2 border-slate-100 dark:border-slate-800 hover:border-brand-500 bg-slate-50 dark:bg-slate-800/70 text-left transition flex items-center justify-between active:scale-[0.98] cursor-pointer">
          <span class="font-display font-bold text-xs sm:text-sm text-slate-800 dark:text-white">${esc(t.display)}</span>
          <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
        </button>
      `).join("") +
      `<button type="button" onclick="selectOccasionTag(null, '')" class="w-full p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-brand-500 bg-white dark:bg-slate-900 text-center text-xs font-semibold text-slate-600 dark:text-slate-300 transition cursor-pointer">
        Cualquier ocasión / Saltar este paso →
      </button>`;
  }

  const ageBox = document.getElementById("wizardAgeOptions");
  if (ageBox) {
    ageBox.innerHTML =
      ageSource.map(t => `
        <button type="button" onclick="selectAgeTag(${t.id === null ? 'null' : t.id}, '${esc(t.label)}')" class="p-3.5 rounded-2xl border-2 border-slate-100 dark:border-slate-800 hover:border-brand-500 bg-slate-50 dark:bg-slate-800/70 text-left transition active:scale-95 cursor-pointer">
          <span class="font-display font-bold text-xs sm:text-sm text-slate-800 dark:text-white block">${esc(t.display)}</span>
        </button>
      `).join("") +
      `<button type="button" onclick="selectAgeTag(null, '')" class="col-span-2 p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-brand-500 bg-white dark:bg-slate-900 text-center text-xs font-semibold text-slate-600 dark:text-slate-300 transition cursor-pointer">
        Cualquier edad / Saltar este paso →
      </button>`;
  }
}

function openGiftAssistant() {
  wizardData = {
    recipientTagId: null,
    recipientLabel: "",
    occasionTagId: null,
    occasionLabel: "",
    ageTagId: null,
    ageLabel: "",
    budget: 0
  };
  renderWizardTagOptions();
  goToWizardStep(0);
  document.getElementById("giftModal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

function closeGiftAssistant() {
  document.getElementById("giftModal").classList.add("hidden");
  document.body.style.overflow = "";
}

function regalitoQuickAction(kind) {
  closeGiftAssistant();
  setKindFilter(kind);
  const catalogEl = document.getElementById("catalogTitle");
  if (catalogEl) {
    catalogEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function goToWizardStep(step) {
  const step0 = document.getElementById("wizardStep0");
  if (step0) step0.classList.toggle("hidden", step !== 0);
  document.getElementById("wizardStep1").classList.toggle("hidden", step !== 1);
  document.getElementById("wizardStep2").classList.toggle("hidden", step !== 2);
  document.getElementById("wizardStep3").classList.toggle("hidden", step !== 3);
  document.getElementById("wizardStep4").classList.toggle("hidden", step !== 4);

  const indicator = document.getElementById("stepIndicator");
  const progress = document.getElementById("wizardProgress");
  if (step === 0) {
    if (indicator) indicator.textContent = "¿En qué te ayudo hoy?";
    if (progress) progress.style.width = "15%";
  } else {
    if (indicator) indicator.textContent = `Paso ${step} de 4`;
    if (progress) progress.style.width = `${(step / 4) * 100}%`;
  }

  if (window.lucide && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

function selectRecipientTag(tagId, label) {
  wizardData.recipientTagId = tagId;
  wizardData.recipientLabel = label || "";
  goToWizardStep(2);
}

function selectOccasionTag(tagId, label) {
  wizardData.occasionTagId = tagId;
  wizardData.occasionLabel = label || "";
  goToWizardStep(3);
}

function selectAgeTag(tagId, label) {
  wizardData.ageTagId = tagId;
  wizardData.ageLabel = label || "";
  goToWizardStep(4);
}

function finishGiftAssistant(budget) {
  wizardData.budget = Number(budget) || 0;
  closeGiftAssistant();

  state.kind = "product";
  state.search = "";
  state.categoryId = "";
  state.maxBudget = wizardData.budget;
  state.giftContext = { ...wizardData };

  updateKindChipStyles("product");
  renderCategories();

  document.getElementById("searchInput").value = "";
  document.getElementById("clearSearchBtn").classList.add("hidden");
  document.getElementById("budgetLabel").textContent = state.maxBudget === 0 ? "Todos los precios" : `Hasta ${formatGs(state.maxBudget)}`;

  const summaryParts = [];
  if (wizardData.recipientLabel) summaryParts.push(`Para: <strong>${esc(wizardData.recipientLabel)}</strong>`);
  if (wizardData.occasionLabel) summaryParts.push(`Ocasión: <strong>${esc(wizardData.occasionLabel)}</strong>`);
  if (wizardData.ageLabel) summaryParts.push(`Edad: <strong>${esc(wizardData.ageLabel)}</strong>`);
  summaryParts.push(`Presupuesto: <strong>${state.maxBudget === 0 ? 'Sin límite' : 'Hasta ' + formatGs(state.maxBudget)}</strong>`);

  document.getElementById("assistantSummaryText").innerHTML = summaryParts.join(" · ");
  document.getElementById("assistantResultBanner").classList.remove("hidden");
  document.getElementById("catalogTitle").textContent = "🎁 Ideas recomendadas";

  renderProducts();
}

// ---------- Regalito Bot (barra superior rotativa + burbuja flotante) ----------
const REGALITO_TOP_PHRASES = [
  "¿Buscás producto, servicio o comida hoy?",
  "Tocame y te ayudo a elegir en 10 segundos ✨",
  "¿Querés contratar un servicio con fecha y hora?",
  "¿Tenés tienda o servicio? Publicalo gratis 🚀"
];
let topPhraseIndex = 0;

function startRegalitoTopRotation() {
  const el = document.getElementById("regalitoTopSpeech");
  if (!el) return;
  setInterval(() => {
    topPhraseIndex = (topPhraseIndex + 1) % REGALITO_TOP_PHRASES.length;
    el.textContent = REGALITO_TOP_PHRASES[topPhraseIndex];
  }, 4500);
}

let bubbleTimer = null;
let typingTimer = null;
let greetingSwitchTimer = null;

function getAllRegalitoBubbles() {
  return [
    document.getElementById("regalitoBubble"),
    document.getElementById("regalitoBubbleMobile")
  ].filter(Boolean);
}

function setRegalitoMessage(text) {
  for (const bubble of getAllRegalitoBubbles()) {
    const span = bubble.querySelector("span");
    if (span) span.textContent = text;
  }
}

function showAllRegalitoBubbles() {
  for (const bubble of getAllRegalitoBubbles()) {
    bubble.classList.remove("hidden");
  }
}

function hideRegalitoBubble() {
  for (const bubble of getAllRegalitoBubbles()) {
    bubble.classList.add("hidden");
  }
  clearTimeout(bubbleTimer);
  clearTimeout(typingTimer);
  clearTimeout(greetingSwitchTimer);
}

function showRegalitoBubble(mode = "default") {
  const bubbles = getAllRegalitoBubbles();
  if (!bubbles.length) return;

  clearTimeout(bubbleTimer);
  clearTimeout(typingTimer);
  clearTimeout(greetingSwitchTimer);

  if (mode === "welcome") {
    setRegalitoMessage("Regalito está escribiendo...");
    showAllRegalitoBubbles();

    typingTimer = setTimeout(() => {
      setRegalitoMessage("¡Hola! Soy Regalito 🤖✨");
    }, 900);

    greetingSwitchTimer = setTimeout(() => {
      setRegalitoMessage("¿Buscás un producto, servicio o comida hoy?");
    }, 4000);

    bubbleTimer = setTimeout(hideRegalitoBubble, 12000);
    return;
  }

  setRegalitoMessage("¿Buscás producto, servicio o comida? 🤖✨");
  showAllRegalitoBubbles();
  bubbleTimer = setTimeout(hideRegalitoBubble, 10000);
}

window.addEventListener("load", () => {
  startRegalitoTopRotation();
  setTimeout(() => showRegalitoBubble("welcome"), 1000);
});

window.addEventListener("scroll", () => {
  if (window.scrollY > 180) hideRegalitoBubble();
}, { passive: true });

document.addEventListener("DOMContentLoaded", () => {
  const waBtn = document.getElementById("modalWhatsappBtn");
  if (waBtn) {
    waBtn.addEventListener("click", () => {
      if (currentProduct && pendingRef) registerLead(pendingRef, currentProduct);
    });
  }
  initCatalog();
});