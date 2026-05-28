const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const dbDir = path.join(__dirname, 'database');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir);
}

const dbPath = path.join(dbDir, 'shop.db');
const schemaPath = path.join(__dirname, 'schema.sql');

const PRODUCTS = [
    [
        "Aurora Mechanical Keyboard",
        "Keyboards",
        "Compact RGB mechanical keyboard with hot-swappable switches and a durable aluminium top plate.",
        "keyboard.svg",
        89.99,
        89.99,
        18,
        1,
    ],
    [
        "Pulse Wireless Mouse",
        "Mice",
        "Lightweight wireless mouse with adjustable DPI, silent clicks, and a 70-hour rechargeable battery.",
        "mouse.svg",
        49.99,
        49.99,
        24,
        1,
    ],
    [
        "Volt 65W USB-C Charger",
        "Chargers",
        "GaN fast charger with two USB-C ports and smart power sharing for laptops, tablets, and phones.",
        "charger.svg",
        39.99,
        39.99,
        31,
        0,
    ],
    [
        "Studio ANC Headphones",
        "Audio",
        "Noise-cancelling over-ear headphones with low-latency mode, memory foam earcups, and fold-flat design.",
        "headphones.svg",
        119.99,
        119.99,
        12,
        1,
    ],
    [
        "Orbit USB-C Hub",
        "Hubs",
        "Seven-in-one hub with HDMI, SD card reader, Ethernet, and pass-through charging for hybrid work desks.",
        "hub.svg",
        59.99,
        59.99,
        16,
        0,
    ],
    [
        "Lift Aluminium Laptop Stand",
        "Stands",
        "Adjustable aluminium stand that improves airflow, posture, and desk organisation for laptops up to 16 inches.",
        "stand.svg",
        34.99,
        34.99,
        20,
        0,
    ],
    [
        "Flex Braided USB-C Cable",
        "Cables",
        "Two-metre reinforced USB-C cable supporting fast charging and data transfer with strain relief tips.",
        "cable.svg",
        14.99,
        14.99,
        45,
        0,
    ],
    [
        "Snap MagSafe Power Bank",
        "Chargers",
        "Slim magnetic power bank with 10,000mAh capacity, LED charge indicators, and pass-through charging.",
        "powerbank.svg",
        54.99,
        54.99,
        14,
        1,
    ],
];

function getDbConnection() {
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    return db;
}

function initDb(force = false) {
    const shouldCreate = force || !fs.existsSync(dbPath);
    const db = getDbConnection();

    if (shouldCreate) {
        const schema = fs.readFileSync(schemaPath, 'utf8');
        db.exec(schema);
        
        const insert = db.prepare(`
            INSERT INTO products 
                (name, category, description, image, base_price, current_price, stock, featured)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        const transaction = db.transaction((products) => {
            for (const p of products) {
                insert.run(p);
            }
        });
        transaction(PRODUCTS);
    } else {
        const count = db.prepare("SELECT COUNT(*) as count FROM products").get().count;
        if (count === 0) {
            const insert = db.prepare(`
                INSERT INTO products 
                    (name, category, description, image, base_price, current_price, stock, featured)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            
            const transaction = db.transaction((products) => {
                for (const p of products) {
                    insert.run(p);
                }
            });
            transaction(PRODUCTS);
        }
    }
}

module.exports = { getDbConnection, initDb };
