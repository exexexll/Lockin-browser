/**
 * Lockin Browser - Waitlist API
 * Deploy on Railway with PostgreSQL
 */

const express = require('express');
const { Pool } = require('pg');

// Load env if available
try { require('dotenv').config(); } catch(e) {}

const app = express();
const PORT = process.env.PORT || 3000;

// CORS - Allow ALL origins explicitly
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});
app.use(express.json());

// PostgreSQL connection - only if DATABASE_URL exists
let pool = null;
let dbConnected = false;

if (process.env.DATABASE_URL) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });
  
  // Test connection
  pool.query('SELECT 1')
    .then(() => {
      dbConnected = true;
      console.log('✅ Database connected');
      initDB();
    })
    .catch(err => {
      console.error('❌ Database connection failed:', err.message);
      dbConnected = false;
    });
} else {
  console.log('⚠️ No DATABASE_URL - running without database');
}

// Initialize database table
async function initDB() {
  if (!pool) return;
  
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS waitlist (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255),
        email VARCHAR(255) NOT NULL UNIQUE,
        source VARCHAR(50) DEFAULT 'website',
        ip_address VARCHAR(45),
        user_agent TEXT,
        referrer VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Database initialized');
  } catch (error) {
    console.error('❌ Database init error:', error.message);
  }
}

// Health check
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'Lockin Waitlist API',
    database: dbConnected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString()
  });
});

// Subscribe endpoint
app.post('/subscribe', async (req, res) => {
  try {
    const { email, name = '', source = 'website' } = req.body;

    // Validate email
    if (!email || !email.includes('@')) {
      return res.status(400).json({ 
        success: false, 
        message: 'Please enter a valid email address' 
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanName = name ? name.trim().substring(0, 255) : null;

    // If no database, just log and return success
    if (!pool || !dbConnected) {
      console.log(`📧 Signup (no DB): ${cleanEmail}`);
      return res.json({ 
        success: true, 
        message: 'Thanks! We\'ll be in touch soon.' 
      });
    }

    const ipAddress = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || '';
    const referrer = req.headers['referer'] || req.headers['referrer'] || '';

    // Check if already exists
    const existing = await pool.query(
      'SELECT id FROM waitlist WHERE email = $1',
      [cleanEmail]
    );

    if (existing.rows.length > 0) {
      if (cleanName) {
        await pool.query(
          'UPDATE waitlist SET name = $1 WHERE email = $2 AND name IS NULL',
          [cleanName, cleanEmail]
        );
      }
      return res.json({ 
        success: true, 
        message: "You're already on the list! We'll notify you when we launch." 
      });
    }

    // Insert new subscriber
    await pool.query(
      'INSERT INTO waitlist (name, email, source, ip_address, user_agent, referrer) VALUES ($1, $2, $3, $4, $5, $6)',
      [cleanName, cleanEmail, source, ipAddress, userAgent, referrer]
    );

    console.log(`✅ New signup: ${cleanEmail}${cleanName ? ` (${cleanName})` : ''}`);

    res.json({ 
      success: true, 
      message: 'Successfully joined the waitlist!' 
    });

  } catch (error) {
    console.error('Subscribe error:', error.message);
    res.status(500).json({ 
      success: false, 
      message: 'Something went wrong. Please try again.' 
    });
  }
});

// Get stats (protected)
app.get('/stats', async (req, res) => {
  if (req.query.key !== process.env.ADMIN_KEY) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  if (!pool || !dbConnected) {
    return res.status(503).json({ error: 'Database not connected' });
  }

  try {
    const total = await pool.query('SELECT COUNT(*) FROM waitlist');
    const today = await pool.query(
      "SELECT COUNT(*) FROM waitlist WHERE created_at >= CURRENT_DATE"
    );
    const recent = await pool.query(
      'SELECT name, email, source, created_at FROM waitlist ORDER BY created_at DESC LIMIT 20'
    );

    res.json({
      total: parseInt(total.rows[0].count),
      today: parseInt(today.rows[0].count),
      recent: recent.rows
    });
  } catch (error) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Export (protected)
app.get('/export', async (req, res) => {
  if (req.query.key !== process.env.ADMIN_KEY) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  if (!pool || !dbConnected) {
    return res.status(503).json({ error: 'Database not connected' });
  }

  try {
    const result = await pool.query(
      'SELECT name, email, source, ip_address, referrer, created_at FROM waitlist ORDER BY created_at DESC'
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=lockin_waitlist_${new Date().toISOString().split('T')[0]}.csv`);
    
    let csv = 'Name,Email,Source,IP Address,Referrer,Signed Up\n';
    result.rows.forEach(row => {
      const name = row.name ? `"${row.name.replace(/"/g, '""')}"` : '';
      const referrer = row.referrer ? `"${row.referrer.replace(/"/g, '""')}"` : '';
      csv += `${name},${row.email},${row.source},${row.ip_address || ''},${referrer},${row.created_at}\n`;
    });
    
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
