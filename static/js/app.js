const state = {
    products: [],
    categoriesLoaded: false,
    quantityTimers: new Map(),
};

const euro = new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
});

function qs(selector) {
    return document.querySelector(selector);
}

function showToast(message) {
    const toast = qs("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2400);
}

async function requestJson(url, options = {}) {
    const response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        ...options,
    });
    const payload = await response.json();
    if (!response.ok) {
        throw new Error(payload.error || "Request failed");
    }
    return payload;
}

function productImage(filename) {
    return `/static/images/${filename}`;
}

async function updateNavCount() {
    try {
        const basket = await requestJson("/api/basket");
        const count = qs("#nav-count");
        if (count) count.textContent = basket.count;
    } catch (error) {
        console.error(error);
    }
}

async function loadProducts() {
    const search = qs("#search-input")?.value || "";
    const category = qs("#category-select")?.value || "All";
    const params = new URLSearchParams({ search, category });
    const payload = await requestJson(`/api/products?${params.toString()}`);
    state.products = payload.products;

    if (!state.categoriesLoaded) {
        renderCategories(payload.categories);
        state.categoriesLoaded = true;
    }
    renderProducts(payload.products);
}

function renderCategories(categories) {
    const select = qs("#category-select");
    if (!select) return;
    categories.forEach((category) => {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        select.appendChild(option);
    });
}

function renderProducts(products) {
    const grid = qs("#product-grid");
    if (!grid) return;
    if (!products.length) {
        grid.innerHTML = `<div class="empty-state">No products match that search.</div>`;
        return;
    }

    grid.innerHTML = products.map((product) => `
        <article class="product-card">
            <div class="product-image">
                <img src="${productImage(product.image)}" alt="${product.name}">
            </div>
            <div class="product-body">
                <div class="product-meta">
                    <span>${product.category}</span>
                    <span>${product.stock} in stock</span>
                </div>
                <h3>${product.name}</h3>
                <p>${product.description}</p>
                <div class="price-row">
                    <span class="price">${euro.format(product.current_price)}</span>
                    ${product.price_changed ? `<span class="changed">Market updated</span>` : ""}
                </div>
                <button class="button primary" data-add="${product.id}" ${product.stock <= 0 ? "disabled" : ""}>
                    Add to basket
                </button>
            </div>
        </article>
    `).join("");
}

async function addToBasket(productId) {
    const basket = await requestJson("/api/basket", {
        method: "POST",
        body: JSON.stringify({ product_id: Number(productId), quantity: 1 }),
    });
    qs("#nav-count").textContent = basket.count;
    showToast("Added to basket");
}

async function loadBasket() {
    const basket = await requestJson("/api/basket");
    renderBasket(basket);
    updateSummary(basket, "summary");
    return basket;
}

function renderBasket(basket) {
    const container = qs("#basket-items");
    if (!container) return;
    if (!basket.items.length) {
        container.innerHTML = `<div class="empty-state">Your basket is empty. Add a product from the catalogue to begin.</div>`;
        qs("#checkout-link")?.classList.add("disabled");
        return;
    }
    qs("#checkout-link")?.classList.remove("disabled");

    container.innerHTML = basket.items.map((item) => `
        <article class="basket-card">
            <img src="${productImage(item.image)}" alt="${item.name}">
            <div class="basket-main">
                <h3>${item.name}</h3>
                <p>${item.category} - ${euro.format(item.current_price)} each</p>
                <div class="basket-controls">
                    <label class="quantity-control">
                        <span>Qty</span>
                        <input type="number" min="1" max="${item.stock}" value="${item.quantity}" data-quantity="${item.product_id}">
                    </label>
                    <strong>${euro.format(item.line_total)}</strong>
                    <button class="button danger" data-remove="${item.product_id}">Remove</button>
                </div>
            </div>
        </article>
    `).join("");
}

function updateSummary(basket, prefix) {
    const subtotal = qs(`#${prefix}-subtotal`);
    const delivery = qs(`#${prefix}-delivery`);
    const total = qs(`#${prefix}-total`);
    if (subtotal) subtotal.textContent = euro.format(basket.subtotal);
    if (delivery) delivery.textContent = euro.format(basket.delivery);
    if (total) total.textContent = euro.format(basket.total);
    const nav = qs("#nav-count");
    if (nav) nav.textContent = basket.count;
}

async function updateBasketQuantity(productId, quantity) {
    const basket = await requestJson(`/api/basket/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: Number(quantity) }),
    });
    renderBasket(basket);
    updateSummary(basket, "summary");
    showToast("Basket updated");
}

function scheduleBasketQuantityUpdate(productId, quantity) {
    window.clearTimeout(state.quantityTimers.get(productId));
    const timer = window.setTimeout(() => {
        if (Number(quantity) > 0) {
            updateBasketQuantity(productId, quantity).catch((error) => showToast(error.message));
        }
    }, 350);
    state.quantityTimers.set(productId, timer);
}

async function removeBasketItem(productId) {
    const basket = await requestJson(`/api/basket/${productId}`, {
        method: "DELETE",
    });
    renderBasket(basket);
    updateSummary(basket, "summary");
    showToast("Item removed");
}

async function loadCheckout() {
    const basket = await requestJson("/api/basket");
    const container = qs("#checkout-items");
    if (!container) return;
    if (!basket.items.length) {
        container.innerHTML = `<div class="empty-state">Your basket is empty.</div>`;
    } else {
        container.innerHTML = basket.items.map((item) => `
            <div class="checkout-item">
                <span>${item.name} x ${item.quantity}</span>
                <strong>${euro.format(item.line_total)}</strong>
            </div>
        `).join("");
    }
    qs("#checkout-total").textContent = euro.format(basket.total);
    qs("#nav-count").textContent = basket.count;
}

async function submitCheckout(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());
    const result = await requestJson("/api/checkout", {
        method: "POST",
        body: JSON.stringify(payload),
    });
    window.location.assign(result.redirect);
}

async function loadAdmin() {
    const payload = await requestJson("/api/products");
    const body = qs("#admin-products");
    if (!body) return;
    body.innerHTML = payload.products.map((product) => `
        <tr>
            <td><strong>${product.name}</strong></td>
            <td>${product.category}</td>
            <td>${euro.format(product.base_price)}</td>
            <td>
                <label>
                    <span class="sr-only">Market price for ${product.name}</span>
                    <input type="number" min="0.01" step="0.01" value="${product.current_price}" data-price="${product.id}">
                </label>
            </td>
            <td>
                <label>
                    <span class="sr-only">Stock for ${product.name}</span>
                    <input type="number" min="0" step="1" value="${product.stock}" data-stock="${product.id}">
                </label>
            </td>
            <td><button class="button primary" data-save="${product.id}">Save</button></td>
        </tr>
    `).join("");
}

async function saveAdminProduct(productId) {
    const price = qs(`[data-price="${productId}"]`).value;
    const stock = qs(`[data-stock="${productId}"]`).value;
    await requestJson(`/api/admin/products/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({ current_price: price, stock }),
    });
    showToast("Market price saved");
}

function bindEvents() {
    qs("#product-filters")?.addEventListener("input", () => loadProducts().catch((error) => showToast(error.message)));

    document.addEventListener("click", (event) => {
        const addButton = event.target.closest("[data-add]");
        const removeButton = event.target.closest("[data-remove]");
        const saveButton = event.target.closest("[data-save]");

        if (addButton) {
            addToBasket(addButton.dataset.add).catch((error) => showToast(error.message));
        }
        if (removeButton) {
            removeBasketItem(removeButton.dataset.remove).catch((error) => showToast(error.message));
        }
        if (saveButton) {
            saveAdminProduct(saveButton.dataset.save).catch((error) => showToast(error.message));
        }
    });

    document.addEventListener("change", (event) => {
        if (event.target.matches("[data-quantity]")) {
            updateBasketQuantity(event.target.dataset.quantity, event.target.value).catch((error) => showToast(error.message));
        }
    });

    document.addEventListener("input", (event) => {
        if (event.target.matches("[data-quantity]")) {
            scheduleBasketQuantityUpdate(event.target.dataset.quantity, event.target.value);
        }
    });

    qs("#checkout-form")?.addEventListener("submit", (event) => {
        submitCheckout(event).catch((error) => showToast(error.message));
    });
}

document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;
    bindEvents();
    updateNavCount();

    if (page === "home") {
        loadProducts().catch((error) => showToast(error.message));
    }
    if (page === "basket") {
        loadBasket().catch((error) => showToast(error.message));
    }
    if (page === "checkout") {
        loadCheckout().catch((error) => showToast(error.message));
    }
    if (page === "admin") {
        loadAdmin().catch((error) => showToast(error.message));
    }
});
