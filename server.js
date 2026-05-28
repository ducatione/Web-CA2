const express = require('express');
const path = require('path');
const nunjucks = require('nunjucks');
const { getDbConnection, initDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Init DB 
initDb();

// Setup app
const env = nunjucks.configure(path.join(__dirname, 'templates'), {
    autoescape: true,
    express: app
});

env.addFilter('format', function(formatStr, val) {
    // Basic implementation for "%.2f" format used in Jinja templates
    if (formatStr === "%.2f") {
        return Number(val).toFixed(2);
    }
    return val;
});

env.addGlobal('url_for', function(route, kwargs) {
    if (route === 'static') {
        return `/static/${kwargs.filename}`;
    }
    if (route === 'index') return '/';
    if (route === 'basket') return '/basket';
    if (route === 'checkout') return '/checkout';
    if (route === 'admin') return '/admin';
    if (route === 'order_confirmation') return `/order/${kwargs.order_id}`;
    return '/';
});

app.set('view engine', 'html');
app.use(express.json());
// Assuming styles.css etc. are accessed via /static/... or /css/... depending on existing HTML.
// Serve static files from /static/ to match HTML paths.
app.use('/static', express.static(path.join(__dirname, 'static')));

// App-wide locals for templates
app.use((req, res, next) => {
    res.locals.basket_count = 0;
    next();
});

// Helper functions

function money(val) {
    return Number(Math.round(val + 'e2') + 'e-2');
}

function productPayload(row) {
    const product = { ...row };
    product.base_price = money(product.base_price);
    product.current_price = money(product.current_price);
    product.price_changed = product.current_price !== product.base_price;
    return product;
}

function getBasketSummary(db) {
    const rows = db.prepare(`
        SELECT
            basket_items.id AS basket_id,
            basket_items.quantity,
            products.id,
            products.name,
            products.category,
            products.description,
            products.image,
            products.current_price,
            products.stock
        FROM basket_items
        JOIN products ON products.id = basket_items.product_id
        ORDER BY basket_items.updated_at DESC
    `).all();

    let subtotal = 0;
    const items = rows.map(row => {
        const lineTotal = money(row.quantity * row.current_price);
        subtotal += lineTotal;
        return {
            basket_id: row.basket_id,
            product_id: row.id,
            name: row.name,
            category: row.category,
            description: row.description,
            image: row.image,
            current_price: money(row.current_price),
            stock: row.stock,
            quantity: row.quantity,
            line_total: lineTotal
        };
    });

    const delivery = (subtotal === 0 || subtotal >= 100) ? 0 : 5.99;
    const total = subtotal + delivery;
    const count = items.reduce((sum, item) => sum + item.quantity, 0);

    return {
        items,
        subtotal: money(subtotal),
        delivery: money(delivery),
        total: money(total),
        count
    };
}


// --- Routes (Render) ---
app.get('/', (req, res) => res.render('index', { page: 'home' }));
app.get('/basket', (req, res) => res.render('basket', { page: 'basket' }));
app.get('/checkout', (req, res) => res.render('checkout', { page: 'checkout' }));
app.get('/admin', (req, res) => res.render('admin', { page: 'admin' }));

app.get('/order/:order_id', (req, res) => {
    const orderId = req.params.order_id;
    const db = getDbConnection();
    
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
    if (!order) {
        return res.redirect('/');
    }
    
    const items = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id").all(orderId);
    
    res.render('order_confirmation', {
        page: 'order',
        order,
        items
    });
});

// --- Routes (API) ---

app.get('/api/products', (req, res) => {
    const search = (req.query.search || "").trim().toLowerCase();
    const category = (req.query.category || "All").trim();
    
    let query = "SELECT * FROM products";
    const clauses = [];
    const params = [];
    
    if (search) {
        clauses.push("(lower(name) LIKE ? OR lower(description) LIKE ?)");
        params.push(`%${search}%`, `%${search}%`);
    }
    if (category && category !== "All") {
        clauses.push("category = ?");
        params.push(category);
    }
    if (clauses.length > 0) {
        query += " WHERE " + clauses.join(" AND ");
    }
    query += " ORDER BY featured DESC, category, name";
    
    const db = getDbConnection();
    const productsRows = db.prepare(query).all(...params);
    const products = productsRows.map(productPayload);
    
    const categoryRows = db.prepare("SELECT DISTINCT category FROM products ORDER BY category").all();
    const categories = categoryRows.map(row => row.category);
    
    res.json({ products, categories });
});

app.get('/api/basket', (req, res) => {
    const db = getDbConnection();
    res.json(getBasketSummary(db));
});

app.post('/api/basket', (req, res) => {
    const data = req.body || {};
    const productId = parseInt(data.product_id) || 0;
    const quantity = Math.max(1, parseInt(data.quantity) || 1);
    
    const db = getDbConnection();
    const product = db.prepare("SELECT id, stock FROM products WHERE id = ?").get(productId);
    if (!product) {
        return res.status(404).json({ error: "Product not found" });
    }
    
    const current = db.prepare("SELECT quantity FROM basket_items WHERE product_id = ?").get(productId);
    const newQuantity = quantity + (current ? current.quantity : 0);
    
    if (newQuantity > product.stock) {
        return res.status(400).json({ error: "Requested quantity is above available stock" });
    }
    
    db.prepare(`
        INSERT INTO basket_items (product_id, quantity)
        VALUES (?, ?)
        ON CONFLICT(product_id) DO UPDATE SET
            quantity = excluded.quantity + basket_items.quantity,
            updated_at = CURRENT_TIMESTAMP
    `).run(productId, quantity);
    
    res.status(201).json(getBasketSummary(db));
});

app.patch('/api/basket/:product_id', (req, res) => {
    const data = req.body || {};
    const productId = parseInt(req.params.product_id);
    const quantity = parseInt(data.quantity) || 1;
    
    const db = getDbConnection();
    const product = db.prepare("SELECT stock FROM products WHERE id = ?").get(productId);
    if (!product) {
        return res.status(404).json({ error: "Product not found" });
    }
    
    if (quantity <= 0) {
        db.prepare("DELETE FROM basket_items WHERE product_id = ?").run(productId);
    } else if (quantity > product.stock) {
        return res.status(400).json({ error: "Requested quantity is above available stock" });
    } else {
        db.prepare(`
            UPDATE basket_items
            SET quantity = ?, updated_at = CURRENT_TIMESTAMP
            WHERE product_id = ?
        `).run(quantity, productId);
    }
    
    res.json(getBasketSummary(db));
});

app.delete('/api/basket/:product_id', (req, res) => {
    const productId = req.params.product_id;
    const db = getDbConnection();
    db.prepare("DELETE FROM basket_items WHERE product_id = ?").run(productId);
    res.json(getBasketSummary(db));
});

app.post('/api/checkout', (req, res) => {
    const data = req.body || {};
    const requiredFields = ["customer_name", "email", "address"];
    const missing = requiredFields.filter(f => !data[f] || !String(data[f]).trim());
    
    if (missing.length > 0) {
        return res.status(400).json({ error: "Please complete all checkout fields." });
    }
    
    const db = getDbConnection();
    const summary = getBasketSummary(db);
    
    if (summary.items.length === 0) {
        return res.status(400).json({ error: "Your basket is empty." });
    }
    
    const insertOrder = db.prepare(`
        INSERT INTO orders (customer_name, email, address, total)
        VALUES (?, ?, ?, ?)
    `);
    
    const insertOrderItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
        VALUES (?, ?, ?, ?, ?)
    `);
    
    const updateProductStock = db.prepare(`
        UPDATE products SET stock = stock - ? WHERE id = ?
    `);
    
    const clearBasket = db.prepare("DELETE FROM basket_items");
    
    let orderId;
    const transaction = db.transaction(() => {
        const info = insertOrder.run(
            String(data.customer_name).trim(),
            String(data.email).trim(),
            String(data.address).trim(),
            summary.total
        );
        orderId = info.lastInsertRowid;
        
        for (const item of summary.items) {
            insertOrderItem.run(
                orderId,
                item.product_id,
                item.name,
                item.current_price,
                item.quantity
            );
            updateProductStock.run(item.quantity, item.product_id);
        }
        clearBasket.run();
    });
    
    transaction();
    
    res.json({ order_id: orderId, redirect: `/order/${orderId}` });
});

app.patch('/api/admin/products/:product_id', (req, res) => {
    const data = req.body || {};
    const productId = parseInt(req.params.product_id);
    
    let current_price = parseFloat(data.current_price);
    let stock = parseInt(data.stock);
    
    if (isNaN(current_price) || isNaN(stock)) {
        return res.status(400).json({ error: "Price and stock must be valid numbers." });
    }
    
    current_price = money(current_price);
    
    if (current_price <= 0 || stock < 0) {
        return res.status(400).json({ error: "Price must be above zero and stock cannot be negative." });
    }
    
    const db = getDbConnection();
    const product = db.prepare("SELECT id FROM products WHERE id = ?").get(productId);
    if (!product) {
        return res.status(404).json({ error: "Product not found" });
    }
    
    db.prepare(`
        UPDATE products
        SET current_price = ?, stock = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(current_price, stock, productId);
    
    const updated = db.prepare("SELECT * FROM products WHERE id = ?").get(productId);
    res.json(productPayload(updated));
});


app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
