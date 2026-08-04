require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { db, testConnection, initDatabase } = require('./database-mysql');

const app = express();
const PORT = process.env.PORT || 5000;

// ===== MIDDLEWARE =====
app.use(cors({
    origin: ['http://localhost:5500', 'http://127.0.0.1:5500', 'http://localhost:3000', '*'],
    credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ===== RATE LIMITER =====
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    message: { error: 'Terlalu banyak permintaan, coba lagi nanti.' }
});
app.use('/api/', limiter);

// ===== INIT DATABASE =====
(async () => {
    await testConnection();
    await initDatabase();
})();

// =============================================
// ===== ROUTES API =====
// =============================================

// 📩 POST /api/messages - Kirim pesan
app.post('/api/messages', async (req, res) => {
    try {
        const { name, email, message } = req.body;

        if (!name || !email || !message) {
            return res.status(400).json({ 
                success: false, 
                error: 'Semua field wajib diisi' 
            });
        }

        const ipAddress = req.ip || req.headers['x-forwarded-for'] || null;
        const userAgent = req.headers['user-agent'] || null;

        const [result] = await db.query(
            `INSERT INTO messages (name, email, message, ipAddress, userAgent) VALUES (?, ?, ?, ?, ?)`,
            [name.trim(), email.trim().toLowerCase(), message.trim(), ipAddress, userAgent]
        );

        res.status(201).json({
            success: true,
            message: 'Pesan berhasil dikirim!',
            data: {
                id: result.insertId,
                name: name.trim(),
                email: email.trim().toLowerCase(),
                createdAt: new Date().toISOString()
            }
        });

    } catch (error) {
        console.error('Error saving message:', error);
        res.status(500).json({
            success: false,
            error: 'Terjadi kesalahan server.'
        });
    }
});

// 📋 GET /api/messages - Ambil semua pesan
app.get('/api/messages', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const token = authHeader.split(' ')[1];
        if (token !== process.env.ADMIN_TOKEN) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const [rows] = await db.query(
            `SELECT * FROM messages ORDER BY createdAt DESC LIMIT 100`
        );

        res.json({
            success: true,
            count: rows.length,
            data: rows
        });

    } catch (error) {
        console.error('Error fetching messages:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// ✅ PUT /api/messages/:id/read - Tandai dibaca
app.put('/api/messages/:id/read', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const token = authHeader.split(' ')[1];
        if (token !== process.env.ADMIN_TOKEN) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const [result] = await db.query(
            `UPDATE messages SET isRead = TRUE WHERE id = ?`,
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Pesan tidak ditemukan' });
        }

        res.json({ success: true, message: 'Pesan ditandai sudah dibaca' });

    } catch (error) {
        console.error('Error updating message:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// 🗑️ DELETE /api/messages/:id - Hapus pesan
app.delete('/api/messages/:id', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const token = authHeader.split(' ')[1];
        if (token !== process.env.ADMIN_TOKEN) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const [result] = await db.query(
            `DELETE FROM messages WHERE id = ?`,
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Pesan tidak ditemukan' });
        }

        res.json({ success: true, message: 'Pesan berhasil dihapus' });

    } catch (error) {
        console.error('Error deleting message:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// 🔐 POST /api/auth/login - Login admin
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Username dan password wajib diisi' });
    }

    if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
        return res.json({
            success: true,
            token: process.env.ADMIN_TOKEN,
            user: { username: process.env.ADMIN_USERNAME }
        });
    }

    res.status(401).json({ error: 'Username atau password salah' });
});

// 📊 GET /api/stats - Statistik pesan
app.get('/api/stats', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const token = authHeader.split(' ')[1];
        if (token !== process.env.ADMIN_TOKEN) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const [rows] = await db.query(`
            SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN isRead = 0 THEN 1 ELSE 0 END) as unread,
                SUM(CASE WHEN isRead = 1 THEN 1 ELSE 0 END) as read
            FROM messages
        `);

        res.json({
            success: true,
            data: {
                total: rows[0]?.total || 0,
                unread: rows[0]?.unread || 0,
                read: rows[0]?.read || 0
            }
        });

    } catch (error) {
        console.error('Error getting stats:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// ===== START SERVER =====
app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`📝 API Endpoints:`);
    console.log(`   POST   /api/messages       - Kirim pesan`);
    console.log(`   GET    /api/messages       - Lihat semua pesan (auth)`);
    console.log(`   PUT    /api/messages/:id/read - Tandai dibaca (auth)`);
    console.log(`   DELETE /api/messages/:id   - Hapus pesan (auth)`);
    console.log(`   POST   /api/auth/login     - Login admin`);
    console.log(`   GET    /api/stats          - Statistik (auth)`);
    console.log(`📦 Database: MySQL (via Docker)`);
});