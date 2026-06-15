import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import fs from 'fs';

dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const uploadsDir = path.join(__dirname, 'uploads');
const dataFile = path.join(__dirname, 'data', 'menu.json');

// multer storage to keep original filename with timestamp
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ts = Date.now();
    const ext = path.extname(file.originalname) || '';
    const name = path.basename(file.originalname, ext).replace(/[^a-z0-9]/gi, '_');
    cb(null, `${name}-${ts}${ext}`);
  }
});
const upload = multer({ storage });

function readMenu() {
  const raw = fs.readFileSync(dataFile, 'utf8');
  return JSON.parse(raw || '{}');
}
function writeMenu(menu) {
  fs.writeFileSync(dataFile, JSON.stringify(menu, null, 2), 'utf8');
}

function checkAdmin(req, res, next) {
  const pass = req.header('X-Admin-Password') || '';
  if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ error: 'ADMIN_PASSWORD not configured' });
  if (pass !== process.env.ADMIN_PASSWORD) return res.status(401).json({ error: 'unauthorized' });
  next();
}

app.get('/api/menu', (req, res) => {
  try {
    const menu = readMenu();
    res.json(menu);
  } catch (e) {
    res.status(500).json({ error: 'could not read menu' });
  }
});

app.get('/api/menu/special', (req, res) => {
  try {
    const menu = readMenu();
    res.json(menu.special_today || null);
  } catch (e) {
    res.status(500).json({ error: 'could not read special' });
  }
});

app.post('/api/admin/special', checkAdmin, (req, res) => {
  try {
    const menu = readMenu();
    const payload = req.body || {};
    menu.special_today = Object.assign({}, menu.special_today || {}, payload);
    menu.special_today.updated_at = new Date().toISOString();
    writeMenu(menu);
    res.json(menu.special_today);
  } catch (e) {
    res.status(500).json({ error: 'could not update special' });
  }
});

// add or edit an item
// body: { categoryId: 'comidas', item: { id?, name, desc, price } }
app.post('/api/admin/item', checkAdmin, (req, res) => {
  try {
    const { categoryId, item } = req.body || {};
    if (!categoryId || !item || !item.name) return res.status(400).json({ error: 'categoryId and item.name required' });
    const menu = readMenu();
    let category = (menu.categories || []).find(c => c.id === categoryId);
    if (!category) {
      category = { id: categoryId, name: categoryId, items: [] };
      menu.categories = menu.categories || [];
      menu.categories.push(category);
    }
    if (item.id) {
      // edit
      const idx = category.items.findIndex(i => i.id === item.id);
      if (idx === -1) return res.status(404).json({ error: 'item not found' });
      category.items[idx] = Object.assign({}, category.items[idx], item);
    } else {
      // create id
      const newId = (item.name || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30) + '_' + Date.now();
      const newItem = Object.assign({ id: newId }, item);
      category.items.push(newItem);
    }
    writeMenu(menu);
    res.json({ categoryId: category.id, items: category.items });
  } catch (e) {
    res.status(500).json({ error: 'could not add/edit item' });
  }
});

app.delete('/api/admin/item/:categoryId/:itemId', checkAdmin, (req, res) => {
  try {
    const { categoryId, itemId } = req.params;
    const menu = readMenu();
    const category = (menu.categories || []).find(c => c.id === categoryId);
    if (!category) return res.status(404).json({ error: 'category not found' });
    const idx = category.items.findIndex(i => i.id === itemId);
    if (idx === -1) return res.status(404).json({ error: 'item not found' });
    category.items.splice(idx, 1);
    writeMenu(menu);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'could not delete item' });
  }
});

// upload full menu image
app.post('/api/upload/menu-image', checkAdmin, upload.single('menuImage'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no file uploaded' });
  const url = `/uploads/${req.file.filename}`;
  res.json({ url });
});

// upload special image and save to special_today.image
app.post('/api/upload/special-image', checkAdmin, upload.single('specialImage'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no file uploaded' });
  try {
    const menu = readMenu();
    menu.special_today = menu.special_today || {};
    menu.special_today.image = `/uploads/${req.file.filename}`;
    menu.special_today.updated_at = new Date().toISOString();
    writeMenu(menu);
    res.json(menu.special_today);
  } catch (e) {
    res.status(500).json({ error: 'could not save special image' });
  }
});

// AI parse order - uses DeepSeek (rate-limited)
const _deepseekRate = new Map(); // ip -> {count, start}
app.post('/api/ai/parse-order', async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.status(400).json({ error: 'text required' });

  // Rate limiting: max 20 requests per IP per minute
  try {
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = _deepseekRate.get(ip) || { count: 0, start: now };
    if (now - entry.start > 60_000) {
      entry.count = 0; entry.start = now;
    }
    entry.count += 1;
    _deepseekRate.set(ip, entry);
    if (entry.count > 20) {
      res.setHeader('Retry-After', Math.ceil((60_000 - (now - entry.start)) / 1000));
      return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Máximo 20 requests por minuto alcanzado' });
    }
  } catch (e) {
    // fallback continue
  }

  const menu = readMenu();

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return res.status(502).json({ error: 'deepseek_not_configured', message: 'DEEPSEEK_API_KEY no está configurada' });
  }

  // Build flat menu list
  const flat = [];
  (menu.categories || []).forEach(cat => {
    (cat.items || []).forEach(it => flat.push({ name: it.name, price: it.price || 0 }));
  });

  const systemPrompt = `Eres un asistente de pedidos para un restaurante mexicano.\nRecibirás un texto dictado por un cliente y el menú disponible.\nAnaliza qué platillos está pidiendo el cliente (pueden ser varios, con cantidades).\nDevuelve ÚNICAMENTE un JSON válido con esta estructura:\n{\n  "items": [\n    { "name": "nombre del platillo", "qty": 1, "price": 0, "subtotal": 0 }\n  ],\n  "total": 0,\n  "summary": "Resumen en texto para WhatsApp",\n  "confidence": "high|medium|low"\n}\nSi el cliente pide algo que no está en el menú, inclúyelo con price: 0 y una nota.\nEl summary debe ser un mensaje listo para copiar en WhatsApp, amigable y en español.`;

  const userContent = `Texto del cliente:\n${text}\n\nMenú:\n${JSON.stringify(flat)}`;

  try {
    const resp = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }], temperature: 0 })
    });

    if (!resp.ok) {
      const txt = await resp.text().catch(() => 'no body');
      return res.status(502).json({ error: 'deepseek_error', status: resp.status, body: txt });
    }

    const body = await resp.json();
    // Attempt to extract assistant content
    let assistant = null;
    if (body.choices && body.choices[0]) {
      assistant = (body.choices[0].message && body.choices[0].message.content) || body.choices[0].text || null;
    }
    if (!assistant && body.output) assistant = body.output;
    if (!assistant) assistant = JSON.stringify(body);

    // Find first JSON object inside assistant content
    const textContent = typeof assistant === 'string' ? assistant : JSON.stringify(assistant);
    const jsonMatch = textContent.match(/\{[\s\S]*\}/m);
    if (!jsonMatch) return res.status(502).json({ error: 'invalid_response', message: 'DeepSeek devolvió contenido no JSON', raw: textContent });
    let parsed = null;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch (e) {
      return res.status(502).json({ error: 'parse_error', message: 'No se pudo parsear JSON de DeepSeek', raw: jsonMatch[0] });
    }

    // Basic validation: ensure items array and total
    parsed.items = parsed.items || [];
    parsed.total = parsed.total || parsed.items.reduce((s,it)=>s+((it.subtotal!=null)?it.subtotal:((it.price||0)*(it.qty||1))),0);
    parsed.summary = parsed.summary || '';
    parsed.confidence = parsed.confidence || 'medium';

    return res.json(parsed);
  } catch (e) {
    return res.status(502).json({ error: 'deepseek_request_failed', message: String(e) });
  }
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
