const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const bcrypt = require('bcryptjs');
const multer = require('multer');
const Tesseract = require('tesseract.js');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Setup Multer
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

// ─── Session Setup ────────────────────────────────────────────────────────────
// Use /app/data/sessions if the volume is mounted, otherwise fall back to app dir
const volumeDataDir = '/app/data';
const baseSessionDir = fs.existsSync(volumeDataDir) ? volumeDataDir : (() => {
    try { fs.mkdirSync(volumeDataDir, { recursive: true }); return volumeDataDir; } catch(e) { return __dirname; }
})();
const sessionsDir = path.join(baseSessionDir, 'sessions');
if (!fs.existsSync(sessionsDir)) fs.mkdirSync(sessionsDir, { recursive: true });
console.log('Sessions dir:', sessionsDir);

let sessionStore;
try {
    sessionStore = new FileStore({ path: sessionsDir, retries: 0, logFn: () => {} });
} catch(e) {
    console.warn('FileStore failed, using MemoryStore:', e.message);
}


// Middleware
app.use(cors({ credentials: true, origin: true }));
app.use(express.json({ limit: '200mb' }));
app.use(session({
    secret: process.env.SESSION_SECRET || 'tubaroes-cansados-secret-2026',
    resave: false,
    saveUninitialized: false,
    ...(sessionStore ? { store: sessionStore } : {}),
    cookie: { httpOnly: true, maxAge: 8 * 60 * 60 * 1000 } // 8 hours
}));


// ─── Auth Middleware ────────────────────────────────────────────────────────

function requireAuth(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    if (req.accepts('html')) {
        return res.redirect('/admin/login.html');
    }
    return res.status(401).json({ error: 'Não autorizado. Faça login.' });
}

function requireMaster(req, res, next) {
    if (req.session && req.session.isMaster) {
        return next();
    }
    return res.status(403).json({ error: 'Acesso negado. Apenas o usuário master pode realizar esta ação.' });
}

app.post('/api/admin/sync-database-clean', requireAuth, requireMaster, (req, res) => {
    const { syncProductionDatabase } = require('./sync_production_db');
    syncProductionDatabase(db, (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, result });
    });
});

// ─── Landing page, Inscrição & Confirmação ──────────────────────────────────
// Controle de liberação das inscrições (defina true quando for abrir oficialmente)
const INSCRICOES_ABERTAS = process.env.INSCRICOES_ABERTAS !== 'false';

function checkInscricoesAbertas(req, res, next) {
    if (INSCRICOES_ABERTAS || (req.session && req.session.userId) || req.query.preview === 'admin') {
        return next();
    }
    return res.redirect('/#invasao-vix');
}

app.get('/', (req, res) => {
    res.sendFile('landing.html', { root: path.join(__dirname, 'public') });
});

app.get('/inscricao', checkInscricoesAbertas, (req, res) => {
    res.sendFile('inscricao.html', { root: path.join(__dirname, 'public') });
});

app.get('/inscricao-elis', checkInscricoesAbertas, (req, res) => {
    res.sendFile('inscricao-elis.html', { root: path.join(__dirname, 'public') });
});

app.get('/aniversario-elis', checkInscricoesAbertas, (req, res) => {
    res.redirect('/inscricao-elis');
});

app.get('/confirmacao-inscricao', checkInscricoesAbertas, (req, res) => {
    res.sendFile('confirmacao.html', { root: path.join(__dirname, 'public') });
});

app.get('/produtos', (req, res) => {
    res.sendFile('produtos.html', { root: path.join(__dirname, 'public') });
});

app.get('/conhecer-produtos', (req, res) => {
    res.sendFile('produtos.html', { root: path.join(__dirname, 'public') });
});

app.get('/membros', (req, res) => {
    res.sendFile('membros.html', { root: path.join(__dirname, 'public') });
});

app.get('/perfil', (req, res) => {
    res.redirect('/membros');
});

// Uploads persistentes de membros (Comprovante Touca Preta e Avatar)
const membersUploadDir = path.join(baseSessionDir, 'uploads', 'members');
if (!fs.existsSync(membersUploadDir)) fs.mkdirSync(membersUploadDir, { recursive: true });
app.use('/uploads/members', express.static(membersUploadDir));

const memberStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, membersUploadDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
        cb(null, `member-${req.session.memberId || 'anon'}-${Date.now()}${safeExt}`);
    }
});
const memberUpload = multer({
    storage: memberStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (/^image\/(jpeg|png|webp|gif)$/i.test(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Envie apenas arquivos de imagem (JPG, PNG, WEBP ou GIF).'));
        }
    }
});



// ─── Public static assets (CSS, JS, images) ──────────────────────────────────
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ─── Admin area ───────────────────────────────────────────────────────────────
// Auth middleware: blocks /admin and /admin/index.html, allows everything else
// (login.html, CSS, JS, images needed by the login page)
app.use('/admin', (req, res, next) => {
    // Public assets and login page — always allowed
    const pub = ['/login.html', '/login', ''];
    const isPublicAsset = /\.(css|js|jpg|jpeg|png|ico|svg|woff2?)$/i.test(req.path);
    if (pub.includes(req.path) || isPublicAsset) return next();

    // Everything else (index.html, /, '') requires auth
    if (!req.session || !req.session.userId) {
        return res.redirect('/admin/login.html');
    }
    next();
});

// Serve all admin files (index.html served for / and /index.html)
app.use('/admin', express.static(path.join(__dirname, 'public', 'admin'), {
    index: 'index.html'
}));



// ─── Auth Routes ────────────────────────────────────────────────────────────

app.post('/auth/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Usuário e senha são obrigatórios.' });
    }
    db.get("SELECT * FROM users WHERE username = ?", [username.toLowerCase()], (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!user) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });

        const valid = bcrypt.compareSync(password, user.password_hash);
        if (!valid) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });

        req.session.userId = user.id;
        req.session.username = user.username;
        req.session.isMaster = user.is_master === 1;
        res.json({ ok: true, username: user.username, isMaster: user.is_master === 1 });
    });
});

app.post('/auth/logout', (req, res) => {
    req.session.destroy(() => {
        res.json({ ok: true });
    });
});

app.get('/auth/me', requireAuth, (req, res) => {
    res.json({ username: req.session.username, isMaster: req.session.isMaster });
});

// ─── User Management (master only) ─────────────────────────────────────────

app.get('/api/users', requireAuth, requireMaster, (req, res) => {
    db.all("SELECT id, username, is_master, created_at FROM users ORDER BY id ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/users', requireAuth, requireMaster, (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Usuário e senha são obrigatórios.' });
    if (password.length < 6) return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });

    const hash = bcrypt.hashSync(password, 10);
    db.run(
        "INSERT INTO users (username, password_hash, is_master) VALUES (?, ?, 0)",
        [username.toLowerCase(), hash],
        function(err) {
            if (err) {
                if (err.message.includes('UNIQUE')) return res.status(409).json({ error: 'Esse usuário já existe.' });
                return res.status(500).json({ error: err.message });
            }
            res.json({ id: this.lastID, username: username.toLowerCase(), is_master: 0 });
        }
    );
});

app.delete('/api/users/:id', requireAuth, requireMaster, (req, res) => {
    const id = req.params.id;
    // Prevent deleting yourself
    if (parseInt(id) === req.session.userId) {
        return res.status(400).json({ error: 'Você não pode excluir sua própria conta.' });
    }
    db.run("DELETE FROM users WHERE id = ? AND is_master = 0", [id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(400).json({ error: 'Usuário não encontrado ou não pode ser excluído.' });
        res.json({ deleted: true });
    });
});

// ─── Event Categories & Inscrições ──────────────────────────────────────────
const EVENT_CATEGORIES = {
    // ── PROVAS DE 2 KM (Principal) ──
    'adulto_2k': {
        id: 'adulto_2k',
        name: 'Travessia de Adultos (2 km)',
        distance: '2 km',
        price: 149.00,
        description: 'Prova de 2 km em águas abertas para adultos. Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'adulto_assessoria_2k': {
        id: 'adulto_assessoria_2k',
        name: 'Travessia de Adultos (2 km) — Alunos de Assessorias',
        distance: '2 km',
        price: 119.00,
        description: 'Desconto exclusivo com cupom para alunos de assessorias parceiras (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.',
        requires_coupon: true
    },
    'promocional_2k': {
        id: 'promocional_2k',
        name: 'Travessia de Adultos (2 km) — Promocional de Largada',
        distance: '2 km',
        price: 99.00,
        description: 'Lote promocional limitado de largada (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'pcd_2k': {
        id: 'pcd_2k',
        name: 'Travessia de Adultos (2 km) — PCD',
        distance: '2 km',
        price: 79.00,
        description: 'Inscrição e apoio especializado para atletas com deficiência (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },

    // ── PROVAS DE 1 KM (Nova Prova) ──
    'adulto_1k': {
        id: 'adulto_1k',
        name: 'Travessia de Adultos (1 km)',
        distance: '1 km',
        price: 149.00,
        description: 'Prova de 1 km em águas abertas para adultos. Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'adulto_assessoria_1k': {
        id: 'adulto_assessoria_1k',
        name: 'Travessia de Adultos (1 km) — Alunos de Assessorias',
        distance: '1 km',
        price: 119.00,
        description: 'Desconto exclusivo com cupom para alunos de assessorias parceiras (1 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.',
        requires_coupon: true
    },
    'promocional_1k': {
        id: 'promocional_1k',
        name: 'Travessia de Adultos (1 km) — Promocional de Largada',
        distance: '1 km',
        price: 99.00,
        description: 'Lote promocional limitado de largada (1 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'pcd_1k': {
        id: 'pcd_1k',
        name: 'Travessia de Adultos (1 km) — PCD',
        distance: '1 km',
        price: 79.00,
        description: 'Inscrição e apoio especializado para atletas com deficiência (1 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },

    // ── PROVA KIDS ──
    'kids': {
        id: 'kids',
        name: 'Travessia Kids',
        distance: 'Kids',
        price: 79.00,
        description: 'Percurso adaptado e seguro para as crianças. Inclui Kit Kids: Bolsa, Touca, Medalha e Brindes.'
    },

    // ── ANIVERSÁRIO DA ELIS (Edição Especial 2 km - Sem Camisa) ──
    'elis_2k': {
        id: 'elis_2k',
        name: 'Travessia de Adultos (2 km) — Aniversário da Elis',
        distance: '2 km',
        price: 79.00,
        requires_coupon: true,
        no_tshirt: true,
        description: 'Inscrição exclusiva Aniversário da Elis (2 km). Inclui Kit Especial: Bolsa, Medalha e Touca (sem camisa).'
    },

    // ── ALIASES DE COMPATIBILIDADE ──
    'adulto_25k': {
        id: 'adulto_2k',
        name: 'Travessia de Adultos (2 km)',
        distance: '2 km',
        price: 149.00,
        description: 'Prova de 2 km em águas abertas para adultos. Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'adulto_assessoria': {
        id: 'adulto_assessoria_2k',
        name: 'Travessia de Adultos (2 km) — Alunos de Assessorias',
        distance: '2 km',
        price: 119.00,
        description: 'Desconto exclusivo com cupom para alunos de assessorias parceiras (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.',
        requires_coupon: true
    },
    'pcd': {
        id: 'pcd_2k',
        name: 'Travessia de Adultos (2 km) — PCD',
        distance: '2 km',
        price: 79.00,
        description: 'Inscrição e apoio especializado para atletas com deficiência (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'promocional': {
        id: 'promocional_2k',
        name: 'Travessia de Adultos (2 km) — Promocional de Largada',
        distance: '2 km',
        price: 99.00,
        description: 'Lote promocional limitado de largada (2 km). Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    'adulto': {
        id: 'adulto_2k',
        name: 'Travessia de Adultos (2 km)',
        distance: '2 km',
        price: 149.00,
        description: 'Prova de 2 km em águas abertas para adultos. Inclui Kit Atleta: Touca, Camisa oficial, Bolsa, Medalha e Brindes.'
    },
    '2k': {
        id: 'promocional_2k',
        name: 'Travessia de Adultos (2 km) — Promocional de Largada',
        distance: '2 km',
        price: 99.00,
        description: 'Prova de 2 km em águas abertas para adultos.'
    },
    '1k': {
        id: 'promocional_1k',
        name: 'Travessia de Adultos (1 km) — Promocional de Largada',
        distance: '1 km',
        price: 99.00,
        description: 'Prova de 1 km em águas abertas para adultos.'
    }
};

// Public endpoint: List Categories
app.get('/api/public/categories', (req, res) => {
    const unique = Object.values(EVENT_CATEGORIES).filter((cat, idx, arr) => arr.findIndex(c => c.id === cat.id) === idx);
    res.json(unique);
});

// Public endpoint: Validar Cupom de Assessoria (Formato: 5 letras e 2 números)
app.get('/api/public/validate-coupon', (req, res) => {
    const rawCode = req.query.code;
    const targetCategory = String(req.query.category || '').trim().toLowerCase();
    if (!rawCode) {
        return res.status(400).json({ valid: false, error: 'Código do cupom não informado.' });
    }

    const code = String(rawCode).trim().toUpperCase();

    // Validação estrita: 5 letras seguidas de 2 números
    if (!/^[A-Z]{5}[0-9]{2}$/.test(code)) {
        return res.status(400).json({
            valid: false,
            error: 'O cupom deve conter exatamente 5 letras e 2 números (Exemplo: TUBAS01).'
        });
    }

    const sql = `
        SELECT c.id, c.code, c.discount_price, c.active, a.id as assessoria_id, a.name as assessoria_name
        FROM coupons c
        JOIN assessorias a ON c.assessoria_id = a.id
        WHERE c.code = ? AND c.active = 1
    `;

    db.get(sql, [code], (err, row) => {
        if (err) return res.status(500).json({ valid: false, error: err.message });
        if (!row) {
            return res.status(404).json({ valid: false, error: 'Cupom não encontrado ou inativo.' });
        }
        const isElisCoupon = String(row.assessoria_name || '').toLowerCase().includes('elis') || row.code === 'ELISS10';
        if (targetCategory === 'elis_2k' && !isElisCoupon) {
            return res.status(400).json({ valid: false, error: 'Use o cupom exclusivo do Aniversário da Elis.' });
        }
        if (targetCategory !== 'elis_2k' && isElisCoupon) {
            return res.status(400).json({ valid: false, error: 'Este cupom é exclusivo para o link de inscrição do Aniversário da Elis.' });
        }
        res.json({
            valid: true,
            code: row.code,
            assessoria_name: row.assessoria_name,
            assessoria_id: row.assessoria_id,
            discount_price: row.discount_price || 119.00
        });
    });
});

// Public endpoint: Vagas exclusivas Aniversário da Elis (limite 10)
app.get('/api/public/elis-vacancies', (req, res) => {
    db.all(
        "SELECT id FROM athletes WHERE payment_status != 'Cancelado' AND category LIKE '%Aniversário da Elis%'",
        [],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            const used = (rows || []).length;
            const limit = 17;
            res.json({ limit, used, remaining: Math.max(0, limit - used) });
        }
    );
});

// Helper: Obter contagem de vagas, lotes promocionais e limites das provas
function getRaceVacancies(callback) {
    const LIMIT_2K = 60;
    const LIMIT_1K = 40;
    const LIMIT_PROMO = 10;
    const LIMIT_KIDS = 20;
    const LIMIT_ELIS = 17;

    const query = `
        SELECT 
            id,
            category,
            distance,
            payment_status
        FROM athletes
        WHERE payment_status != 'Cancelado'
    `;

    db.all(query, [], (err, rows) => {
        if (err) return callback(err);
        
        let total_2k = 0;
        let promo_2k = 0;
        let total_elis = 0;
        let total_1k = 0;
        let promo_1k = 0;
        let total_kids = 0;

        (rows || []).forEach(r => {
            const cat = (r.category || '').toLowerCase();
            const dist = (r.distance || '').toLowerCase();

            if (dist.includes('kid') || cat.includes('kid')) {
                total_kids++;
            } else if (cat.includes('elis')) {
                total_elis++;
            } else if (dist.includes('2') || cat.includes('2')) {
                total_2k++;
                if (cat.includes('promocional')) {
                    promo_2k++;
                }
            } else if (dist.includes('1') || cat.includes('1')) {
                total_1k++;
                if (cat.includes('promocional')) {
                    promo_1k++;
                }
            }
        });

        const promo_sold_out_2k = promo_2k >= LIMIT_PROMO;
        const promo_sold_out_1k = promo_1k >= LIMIT_PROMO;

        callback(null, {
            '2 km': {
                limit: LIMIT_2K,
                registered: total_2k,
                available: Math.max(0, LIMIT_2K - total_2k),
                is_sold_out: total_2k >= LIMIT_2K,
                promo: {
                    limit: LIMIT_PROMO,
                    registered: promo_2k,
                    available: Math.max(0, LIMIT_PROMO - promo_2k),
                    is_sold_out: promo_sold_out_2k,
                    active: !promo_sold_out_2k
                },
                regular_unlocked: promo_sold_out_2k
            },
            'elis_2k': {
                limit: LIMIT_ELIS,
                registered: total_elis,
                available: Math.max(0, LIMIT_ELIS - total_elis),
                is_sold_out: total_elis >= LIMIT_ELIS
            },
            '1 km': {
                limit: LIMIT_1K,
                registered: total_1k,
                available: Math.max(0, LIMIT_1K - total_1k),
                is_sold_out: total_1k >= LIMIT_1K,
                promo: {
                    limit: LIMIT_PROMO,
                    registered: promo_1k,
                    available: Math.max(0, LIMIT_PROMO - promo_1k),
                    is_sold_out: promo_sold_out_1k,
                    active: !promo_sold_out_1k
                },
                regular_unlocked: promo_sold_out_1k
            },
            'kids': {
                limit: LIMIT_KIDS,
                registered: total_kids,
                available: Math.max(0, LIMIT_KIDS - total_kids),
                is_sold_out: total_kids >= LIMIT_KIDS
            }
        });
    });
}

// Public endpoint: Vagas Disponíveis nas Provas (Limite de 50 para 1 km e 2 km, Lotes Promo de 10, e 20 para Kids)
app.get('/api/public/race-vacancies', (req, res) => {
    getRaceVacancies((err, vacancies) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(vacancies);
    });
});

// Public endpoint: Estoque das Camisas Oficiais (M, G, XG)
app.get('/api/public/tshirt-stock', (req, res) => {
    db.all("SELECT id, name, stock, tshirt_size FROM store_products WHERE tshirt_size IN ('M', 'G', 'XG')", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const stockMap = {
            M: { stock: 0, available: false },
            G: { stock: 0, available: false },
            XG: { stock: 0, available: false }
        };
        (rows || []).forEach(r => {
            if (r.tshirt_size) {
                stockMap[r.tshirt_size] = {
                    id: r.id,
                    name: r.name,
                    stock: r.stock,
                    available: r.stock > 0
                };
            }
        });
        res.json(stockMap);
    });
});

// Public endpoint: Listar Produtos da Loja com Estoque Disponível para Compra Adicional (Apenas marcados para Checkout)
app.get('/api/public/store-products', (req, res) => {
    db.all("SELECT id, name, stock, sell_price FROM store_products WHERE stock > 0 AND show_in_checkout = 1 ORDER BY name ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows || []);
    });
});

// Helper: Validar vagas, lotes promocionais (10 vagas) e estoque de camisas
function validateVacanciesAndTshirt(cat, cleanTshirt, existingAthlete, callback) {
    const dist = cat.distance;
    const catId = cat.id || '';

    // 1. Verificação de Limites de Vagas e Lotes Promocionais
    const checkVac = (cbVac) => {
        // Prova Kids: Limite de 20 inscrições
        if (catId === 'kids' || dist === 'Kids') {
            const excludeClause = existingAthlete ? 'AND id != ' + existingAthlete.id : '';
            db.get(`
                SELECT COUNT(*) as count 
                FROM athletes 
                WHERE payment_status != 'Cancelado' 
                AND (distance LIKE '%Kid%' OR category LIKE '%Kid%')
                ${excludeClause}
            `, [], (errK, rowK) => {
                if (errK) return cbVac(errK);
                if (rowK && rowK.count >= 20) {
                    return cbVac(new Error('As inscrições para a Travessia Kids estão esgotadas (limite máximo de 20 vagas atingido).'));
                }
                cbVac(null);
            });
            return;
        }

        // Modalidade exclusiva Aniversário da Elis (17 vagas extras dedicadas, independentes das 50 vagas gerais)
        if (catId === 'elis_2k') {
            const excludeClause = existingAthlete ? 'AND id != ' + existingAthlete.id : '';
            db.all(`
                SELECT id FROM athletes
                WHERE payment_status != 'Cancelado'
                AND category LIKE '%Aniversário da Elis%'
                ${excludeClause}
            `, [], (errElis, rowsElis) => {
                if (errElis) return cbVac(errElis);
                if ((rowsElis || []).length >= 17) {
                    return cbVac(new Error('As 17 vagas exclusivas para o Aniversário da Elis estão esgotadas.'));
                }
                cbVac(null);
            });
            return;
        }

        // Provas de 2 km (60 vagas) e 1 km (40 vagas) — total 100 vagas gerais; 10 promocionais por prova
        if (dist === '1 km' || dist === '2 km') {
            const excludeClause = existingAthlete ? 'AND id != ' + existingAthlete.id : '';
            const patternDist = `%${dist}%`;

            db.all(`
                SELECT category, distance
                FROM athletes
                WHERE payment_status != 'Cancelado'
                AND (distance = ? OR category LIKE ?)
                AND category NOT LIKE '%Aniversário da Elis%'
                ${excludeClause}
            `, [dist, patternDist], (errRows, rows) => {
                if (errRows) return cbVac(errRows);
                
                const totalCount = (rows || []).length;
                let promoCount = 0;
                (rows || []).forEach(r => {
                    const cName = (r.category || '').toLowerCase();
                    if (cName.includes('promocional')) promoCount++;
                });

                // Teto global da prova: 60 vagas para 2 km e 40 vagas para 1 km
                const raceLimit = dist === '2 km' ? 60 : 40;
                if (totalCount >= raceLimit) {
                    return cbVac(new Error(`As inscrições para a prova de ${dist} estão esgotadas (limite máximo de ${raceLimit} vagas preenchido).`));
                }

                const isPromoCategory = catId.includes('promocional');
                const isPcdCategory = catId.includes('pcd');

                // Se o atleta escolheu categoria Promocional de Largada
                if (isPromoCategory) {
                    if (promoCount >= 10) {
                        return cbVac(new Error(`O lote promocional de largada para a prova de ${dist} está esgotado (limite de 10 vagas preenchido). Por favor, selecione as inscrições regulares.`));
                    }
                } 
                // Se escolheu inscrições regulares (Adulto ou Assessoria), PCD não é bloqueada
                else if (!isPcdCategory) {
                    // Só libera regular/assessoria se o lote promocional de 10 vagas já tiver acabado
                    if (promoCount < 10) {
                        return cbVac(new Error(`As inscrições regulares e de assessorias para a prova de ${dist} só estarão disponíveis após o término do Lote Promocional de Largada (ainda restam ${10 - promoCount} vagas promocionais). Aproveite o valor promocional!`));
                    }
                }

                cbVac(null);
            });
        } else {
            cbVac(null);
        }
    };

    // 2. Verificação de Estoque da Camisa (Aniversário da Elis e Kids não incluem camisa)
    const checkTshirt = (cbTshirt) => {
        const isAdultOrPcd = catId !== 'kids' && dist !== 'Kids' && !cat.no_tshirt && catId !== 'elis_2k';
        const size = (cleanTshirt || '').trim().toUpperCase();
        if (isAdultOrPcd && ['M', 'G', 'XG'].includes(size)) {
            db.get("SELECT id, name, stock FROM store_products WHERE tshirt_size = ?", [size], (errT, rowT) => {
                if (errT) return cbTshirt(errT);
                const isSameSize = existingAthlete && existingAthlete.tshirt_size === size;
                if (!isSameSize && (!rowT || rowT.stock <= 0)) {
                    return cbTshirt(new Error(`A camisa oficial no tamanho "${size}" está esgotada no estoque. Por favor, escolha outro tamanho.`));
                }
                cbTshirt(null, { size, isSameSize });
            });
        } else {
            cbTshirt(null, null);
        }
    };

    checkVac((errVac) => {
        if (errVac) return callback(errVac);
        checkTshirt((errT, tResult) => {
            if (errT) return callback(errT);
            callback(null, tResult);
        });
    });
}

// Helper: Ajustar estoque da camisa oficial após confirmação de inscrição
function adjustTshirtStock(cleanTshirt, existingAthlete) {
    const size = (cleanTshirt || '').trim().toUpperCase();
    if (['M', 'G', 'XG'].includes(size)) {
        const isSameSize = existingAthlete && existingAthlete.tshirt_size === size;
        if (!isSameSize) {
            db.run("UPDATE store_products SET stock = MAX(0, stock - 1) WHERE tshirt_size = ?", [size]);
            if (existingAthlete && existingAthlete.tshirt_size && existingAthlete.tshirt_size !== size) {
                db.run("UPDATE store_products SET stock = stock + 1 WHERE tshirt_size = ?", [existingAthlete.tshirt_size]);
            }
        }
    }
}

// Public endpoint: Concluir Inscrição com Validação, Produtos da Loja e Pagamento PIX
app.post('/api/public/complete-registration', (req, res) => {
    if (!INSCRICOES_ABERTAS && !(req.session && req.session.userId)) {
        return res.status(403).json({ error: 'As inscrições ainda não estão abertas ao público. Aguarde a abertura oficial!' });
    }
    const { athlete, store_items = [] } = req.body;
    const payment_method = 'Pix';

    if (!athlete) {
        return res.status(400).json({ error: 'Dados do atleta não fornecidos.' });
    }

    const {
        name,
        cpf,
        email,
        phone,
        birth_date,
        gender,
        category_id,
        coupon_code,
        tshirt_size,
        emergency_contact_name,
        emergency_contact_phone,
        medical_notes,
        responsible_name,
        responsible_cpf,
        responsible_phone,
        responsible_email,
        responsible_birth
    } = athlete;

    const cleanCatId = String(category_id || '').trim().toLowerCase();
    const cat = EVENT_CATEGORIES[category_id] || EVENT_CATEGORIES[cleanCatId];
    if (!cat) {
        return res.status(400).json({ error: 'Modalidade de prova inválida selecionada.' });
    }

    const isKids = cleanCatId === 'kids' || cat.id === 'kids';
    const isElis = cleanCatId === 'elis_2k' || cat.id === 'elis_2k';
    const finalEmail = isKids ? (responsible_email || email) : email;
    const finalPhone = isKids ? (responsible_phone || phone) : phone;
    const finalTshirt = isKids ? 'Kids' : (isElis ? 'Sem camisa' : (tshirt_size || 'M'));

    if (isKids) {
        if (!name || !cpf || !birth_date || !gender || !responsible_name || !responsible_cpf || !responsible_phone || !responsible_email || !responsible_birth) {
            return res.status(400).json({ error: 'Preencha todos os campos obrigatórios da Travessia Kids (dados da criança e dados do responsável).' });
        }
    } else {
        if (!name || !cpf || !finalEmail || !finalPhone || !category_id) {
            return res.status(400).json({ error: 'Preencha todos os campos obrigatórios (Nome, CPF, E-mail, Celular e Modalidade).' });
        }
    }

    const cleanCpf = String(cpf).replace(/\D/g, '');
    if (cleanCpf.length !== 11) {
        return res.status(400).json({ error: 'CPF inválido. Deve conter 11 dígitos numéricos.' });
    }

    if (isKids && responsible_cpf) {
        const cleanRespCpf = String(responsible_cpf).replace(/\D/g, '');
        if (cleanRespCpf.length !== 11) {
            return res.status(400).json({ error: 'CPF do responsável inválido. Deve conter 11 dígitos numéricos.' });
        }
    }

    if (!payment_method || (payment_method !== 'Pix' && payment_method !== 'Cartão')) {
        return res.status(400).json({ error: 'Selecione uma forma de pagamento válida (Pix ou Cartão).' });
    }

    // 1. Validar cupom caso seja modalidade com assessoria
    const validateCouponPromise = new Promise((resolve, reject) => {
        if (cat.requires_coupon || category_id.includes('assessoria')) {
            if (!coupon_code) {
                return reject(new Error('Para a modalidade de assessorias, informe um cupom válido (5 letras e 2 números).'));
            }
            const cleanCode = String(coupon_code).trim().toUpperCase();
            if (!/^[A-Z]{5}[0-9]{2}$/.test(cleanCode)) {
                return reject(new Error('O cupom deve conter exatamente 5 letras e 2 números (Ex: TUBAS01).'));
            }

            const sql = `
                SELECT c.id, c.code, c.discount_price, a.name as assessoria_name
                FROM coupons c
                JOIN assessorias a ON c.assessoria_id = a.id
                WHERE c.code = ? AND c.active = 1
            `;
            db.get(sql, [cleanCode], (err, row) => {
                if (err) return reject(err);
                if (!row) return reject(new Error('Cupom não encontrado ou inativo.'));
                const isElisCoupon = String(row.assessoria_name || '').toLowerCase().includes('elis') || row.code === 'ELISS10';
                if (isElis && !isElisCoupon) {
                    return reject(new Error('Para o Aniversário da Elis, informe um cupom exclusivo válido.'));
                }
                if (!isElis && isElisCoupon) {
                    return reject(new Error('Este cupom é exclusivo para o link do Aniversário da Elis.'));
                }
                resolve({
                    price: isElis ? 79.00 : (row.discount_price || cat.price || 119.00),
                    assessoria_name: row.assessoria_name,
                    coupon_code: cleanCode
                });
            });
        } else {
            resolve({
                price: cat.price,
                assessoria_name: null,
                coupon_code: null
            });
        }
    });

    validateCouponPromise.then(catResult => {
        // 2. Verificar se já existe atleta com CPF confirmado
        db.get("SELECT id, name, payment_status, tshirt_size FROM athletes WHERE cpf = ?", [cleanCpf], (err, existing) => {
            if (err) return res.status(500).json({ error: err.message });
            if (existing && existing.payment_status === 'Confirmado') {
                return res.status(400).json({ error: `O CPF informado já possui uma inscrição confirmada (${existing.name}).` });
            }

            // Validar limite de 50 vagas e estoque da camisa
            validateVacanciesAndTshirt(cat, tshirt_size, existing, (valErr) => {
                if (valErr) {
                    return res.status(400).json({ error: valErr.message });
                }

                // 3. Processar produtos da loja
                db.all("SELECT * FROM store_products", [], (err2, allProducts) => {
                    if (err2) return res.status(500).json({ error: err2.message });

                    const prodMap = new Map((allProducts || []).map(p => [p.id, p]));
                    let storeAmount = 0;
                    const purchasedItems = [];

                    if (Array.isArray(store_items)) {
                        for (const item of store_items) {
                            const qty = parseInt(item.quantity, 10);
                            if (qty > 0) {
                                const p = prodMap.get(parseInt(item.id, 10));
                                if (!p) {
                                    return res.status(400).json({ error: `Produto #${item.id} não encontrado na loja.` });
                                }
                                if (p.stock < qty) {
                                    return res.status(400).json({ error: `Estoque insuficiente para o produto "${p.name}". Restam ${p.stock} unidades.` });
                                }
                                const itemTotal = p.sell_price * qty;
                                storeAmount += itemTotal;
                                purchasedItems.push({
                                    id: p.id,
                                    name: p.name,
                                    unit_price: p.sell_price,
                                    quantity: qty,
                                    subtotal: itemTotal
                                });
                            }
                        }
                    }

                    // Decrementar estoque dos produtos comprados
                    purchasedItems.forEach(pItem => {
                        db.run("UPDATE store_products SET stock = MAX(0, stock - ?) WHERE id = ?", [pItem.quantity, pItem.id]);
                    });

                    // Decrementar estoque da camisa do evento (exceto Kids / Aniversário da Elis)
                    adjustTshirtStock(finalTshirt, existing);

                const inscriptionPrice = catResult.price;
                const totalAmount = inscriptionPrice + storeAmount;
                const storeItemsJson = JSON.stringify(purchasedItems);
                const initialTeamName = catResult.assessoria_name ? String(catResult.assessoria_name).trim() : null;

                const defaultPixKey = 'ostubaroescansados@gmail.com';
                const defaultPixPayload = '00020126850014br.gov.bcb.pix0128ostubaroescansados@gmail.com0231Pagamento aos Tubarões Cansados5204000053039865802BR5918Michel C. M. Alves6002NA62070503***6304E5D9';
                const defaultPixReceiver = 'Michel Cipriano Macedo Alves';
                const defaultPixQrImage = '/pix_qrcode.jpg';
                const defaultCardLink = 'https://mpago.la/tubaroescansados';

                if (existing) {
                    const sqlUpdate = `UPDATE athletes SET
                        name = ?, email = ?, phone = ?, birth_date = ?, gender = ?,
                        category = ?, distance = ?, price = ?, coupon_code = ?, assessoria_name = ?,
                        team_name = COALESCE(NULLIF(team_name, ''), ?),
                        tshirt_size = ?, emergency_contact_name = ?, emergency_contact_phone = ?,
                        medical_notes = ?, payment_method = ?, store_items = ?, store_amount = ?, total_amount = ?,
                        responsible_name = ?, responsible_cpf = ?, responsible_phone = ?, responsible_email = ?, responsible_birth = ?
                        WHERE id = ?`;
                    db.run(sqlUpdate, [
                        name.trim(), String(finalEmail).trim(), String(finalPhone).trim(), birth_date || null, gender || null,
                        cat.name, cat.distance, inscriptionPrice, catResult.coupon_code,
                        catResult.assessoria_name, initialTeamName, finalTshirt, emergency_contact_name ? emergency_contact_name.trim() : null,
                        emergency_contact_phone ? emergency_contact_phone.trim() : null,
                        medical_notes ? medical_notes.trim() : null, payment_method,
                        storeItemsJson, storeAmount, totalAmount,
                        responsible_name ? responsible_name.trim() : null,
                        responsible_cpf ? String(responsible_cpf).replace(/\D/g, '') : null,
                        responsible_phone ? responsible_phone.trim() : null,
                        responsible_email ? responsible_email.trim() : null,
                        responsible_birth || null,
                        existing.id
                    ], function(err3) {
                        if (err3) return res.status(500).json({ error: err3.message });
                        return res.json({
                            success: true,
                            athlete_id: existing.id,
                            athlete_name: name.trim(),
                            cpf: cleanCpf,
                            category: cat.name,
                            inscription_price: inscriptionPrice,
                            store_items: purchasedItems,
                            store_amount: storeAmount,
                            total_amount: totalAmount,
                            payment_method,
                            pix_key: defaultPixKey,
                            pix_payload: defaultPixPayload,
                            pix_receiver: defaultPixReceiver,
                            pix_qr_image: defaultPixQrImage,
                            card_payment_link: defaultCardLink,
                            message: 'Inscrição confirmada com sucesso!'
                        });
                    });
                } else {
                    const sqlInsert = `INSERT INTO athletes (
                        name, cpf, email, phone, birth_date, gender,
                        category, distance, price, coupon_code, assessoria_name, team_name,
                        tshirt_size, emergency_contact_name, emergency_contact_phone,
                        medical_notes, payment_status, payment_method, store_items, store_amount, total_amount,
                        responsible_name, responsible_cpf, responsible_phone, responsible_email, responsible_birth
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente', ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

                    db.run(sqlInsert, [
                        name.trim(), cleanCpf, String(finalEmail).trim(), String(finalPhone).trim(), birth_date || null, gender || null,
                        cat.name, cat.distance, inscriptionPrice, catResult.coupon_code,
                        catResult.assessoria_name, initialTeamName, finalTshirt, emergency_contact_name ? emergency_contact_name.trim() : null,
                        emergency_contact_phone ? emergency_contact_phone.trim() : null,
                        medical_notes ? medical_notes.trim() : null, payment_method,
                        storeItemsJson, storeAmount, totalAmount,
                        responsible_name ? responsible_name.trim() : null,
                        responsible_cpf ? String(responsible_cpf).replace(/\D/g, '') : null,
                        responsible_phone ? responsible_phone.trim() : null,
                        responsible_email ? responsible_email.trim() : null,
                        responsible_birth || null
                    ], function(err3) {
                        if (err3) return res.status(500).json({ error: err3.message });
                        const newId = this.lastID;
                        return res.json({
                            success: true,
                            athlete_id: newId,
                            athlete_name: name.trim(),
                            cpf: cleanCpf,
                            category: cat.name,
                            inscription_price: inscriptionPrice,
                            store_items: purchasedItems,
                            store_amount: storeAmount,
                            total_amount: totalAmount,
                            payment_method,
                            pix_key: defaultPixKey,
                            pix_payload: defaultPixPayload,
                            pix_receiver: defaultPixReceiver,
                            pix_qr_image: defaultPixQrImage,
                            card_payment_link: defaultCardLink,
                            message: 'Inscrição confirmada com sucesso!'
                        });
                    });
                }
            });
        });
        });
    }).catch(err => {
        return res.status(400).json({ error: err.message });
    });
});

// Public endpoint: Register Athlete
app.post('/api/public/register-athlete', (req, res) => {
    const {
        name,
        cpf,
        email,
        phone,
        birth_date,
        gender,
        category_id,
        coupon_code,
        assessoria_name,
        tshirt_size,
        emergency_contact_name,
        emergency_contact_phone,
        medical_notes,
        responsible_name,
        responsible_cpf,
        responsible_phone,
        responsible_email,
        responsible_birth
    } = req.body;

    const cleanCatId = String(category_id || '').trim().toLowerCase();
    const cat = EVENT_CATEGORIES[category_id] || EVENT_CATEGORIES[cleanCatId];
    if (!cat) {
        return res.status(400).json({ error: 'Modalidade de prova inválida selecionada.' });
    }

    const isKids = cleanCatId === 'kids' || cat.id === 'kids';
    const isElis = cleanCatId === 'elis_2k' || cat.id === 'elis_2k';
    const finalEmail = isKids ? (responsible_email || email) : email;
    const finalPhone = isKids ? (responsible_phone || phone) : phone;
    const finalTshirt = isKids ? 'Kids' : (isElis ? 'Sem camisa' : (tshirt_size || 'M'));

    if (isKids) {
        if (!name || !cpf || !birth_date || !gender || !responsible_name || !responsible_cpf || !responsible_phone || !responsible_email || !responsible_birth) {
            return res.status(400).json({ error: 'Preencha todos os campos obrigatórios da Travessia Kids (dados da criança e do responsável).' });
        }
    } else {
        if (!name || !cpf || !finalEmail || !finalPhone || !category_id) {
            return res.status(400).json({ error: 'Preencha todos os campos obrigatórios (Nome, CPF, E-mail, Celular e Modalidade).' });
        }
    }

    const cleanCpf = String(cpf).replace(/\D/g, '');
    if (cleanCpf.length !== 11) {
        return res.status(400).json({ error: 'CPF inválido. Deve conter 11 dígitos numéricos.' });
    }

    if (isKids && responsible_cpf) {
        const cleanRespCpf = String(responsible_cpf).replace(/\D/g, '');
        if (cleanRespCpf.length !== 11) {
            return res.status(400).json({ error: 'CPF do responsável inválido. Deve conter 11 dígitos numéricos.' });
        }
    }

    // Check if athlete already registered
    db.get("SELECT id, name, payment_status, tshirt_size FROM athletes WHERE cpf = ?", [cleanCpf], (err, existing) => {
        if (err) return res.status(500).json({ error: err.message });
        if (existing && existing.payment_status === 'Confirmado') {
            return res.status(400).json({ error: `O CPF informado já possui uma inscrição confirmada (${existing.name}). Em caso de dúvidas, contate os organizadores.` });
        }

        // Validar limite de 50 vagas e estoque da camisa
        validateVacanciesAndTshirt(cat, tshirt_size, existing, (valErr) => {
            if (valErr) {
                return res.status(400).json({ error: valErr.message });
            }

            const categoryName = cat.name;
            const distance = cat.distance;
            const price = cat.price;

            // Ajustar estoque da camisa oficial
            adjustTshirtStock(finalTshirt, existing);

            if (existing) {
                // Update existing pending registration
                const sqlUpdate = `UPDATE athletes SET
                    name = ?, email = ?, phone = ?, birth_date = ?, gender = ?,
                    category = ?, distance = ?, price = ?, coupon_code = ?, assessoria_name = ?,
                    tshirt_size = ?, emergency_contact_name = ?, emergency_contact_phone = ?,
                    medical_notes = ?,
                    responsible_name = ?, responsible_cpf = ?, responsible_phone = ?, responsible_email = ?, responsible_birth = ?
                    WHERE id = ?`;
                db.run(sqlUpdate, [
                    name.trim(), String(finalEmail).trim(), String(finalPhone).trim(), birth_date || null, gender || null,
                    categoryName, distance, price, coupon_code ? coupon_code.trim().toUpperCase() : null,
                    assessoria_name ? assessoria_name.trim() : null,
                    finalTshirt, emergency_contact_name ? emergency_contact_name.trim() : null,
                    emergency_contact_phone ? emergency_contact_phone.trim() : null,
                    medical_notes ? medical_notes.trim() : null,
                    responsible_name ? responsible_name.trim() : null,
                    responsible_cpf ? String(responsible_cpf).replace(/\D/g, '') : null,
                    responsible_phone ? responsible_phone.trim() : null,
                    responsible_email ? responsible_email.trim() : null,
                    responsible_birth || null,
                    existing.id
                ], function(err2) {
                    if (err2) return res.status(500).json({ error: err2.message });
                    return res.json({
                        success: true,
                        athlete_id: existing.id,
                        updated: true,
                        message: 'Inscrição atualizada com sucesso!',
                        athlete: {
                            id: existing.id,
                            name: name.trim(),
                            cpf: cleanCpf,
                            category: categoryName,
                            distance,
                            price,
                            payment_status: 'Pendente'
                        }
                    });
                });
            } else {
                // Insert new athlete
                const sqlInsert = `INSERT INTO athletes (
                    name, cpf, email, phone, birth_date, gender,
                    category, distance, price, coupon_code, assessoria_name,
                    tshirt_size, emergency_contact_name, emergency_contact_phone,
                    medical_notes, payment_status,
                    responsible_name, responsible_cpf, responsible_phone, responsible_email, responsible_birth
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente', ?, ?, ?, ?, ?)`;

                db.run(sqlInsert, [
                    name.trim(), cleanCpf, String(finalEmail).trim(), String(finalPhone).trim(), birth_date || null, gender || null,
                    categoryName, distance, price, coupon_code ? coupon_code.trim().toUpperCase() : null,
                    assessoria_name ? assessoria_name.trim() : null,
                    finalTshirt, emergency_contact_name ? emergency_contact_name.trim() : null,
                    emergency_contact_phone ? emergency_contact_phone.trim() : null,
                    medical_notes ? medical_notes.trim() : null,
                    responsible_name ? responsible_name.trim() : null,
                    responsible_cpf ? String(responsible_cpf).replace(/\D/g, '') : null,
                    responsible_phone ? responsible_phone.trim() : null,
                    responsible_email ? responsible_email.trim() : null,
                    responsible_birth || null
                ], function(err2) {
                    if (err2) return res.status(500).json({ error: err2.message });
                    const newId = this.lastID;
                    return res.json({
                        success: true,
                        athlete_id: newId,
                        message: 'Inscrição realizada com sucesso!',
                        athlete: {
                            id: newId,
                            name: name.trim(),
                            cpf: cleanCpf,
                            category: categoryName,
                            distance,
                            price,
                            payment_status: 'Pendente'
                        }
                    });
                });
            }
        });
    });
});

// ─── Protected Athlete Management Routes (Área dos Organizadores) ───────────
app.get('/api/athletes', requireAuth, (req, res) => {
    let sql = "SELECT * FROM athletes WHERE 1=1";
    const params = [];

    if (req.query.status && req.query.status !== 'all') {
        sql += " AND payment_status = ?";
        params.push(req.query.status);
    }
    if (req.query.checkin !== undefined && req.query.checkin !== 'all' && req.query.checkin !== '') {
        sql += " AND checkin_status = ?";
        params.push(parseInt(req.query.checkin, 10));
    }
    if (req.query.search) {
        sql += " AND (name LIKE ? OR cpf LIKE ? OR email LIKE ? OR assessoria_name LIKE ?)";
        const term = `%${req.query.search.trim()}%`;
        params.push(term, term, term, term);
    }

    sql += " ORDER BY id DESC";

    db.all(sql, params, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/athletes/:id', requireAuth, (req, res) => {
    db.get("SELECT * FROM athletes WHERE id = ?", [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Atleta não encontrado.' });
        res.json(row);
    });
});

// Confirm Payment (Cartão ou Pix)
app.put('/api/athletes/:id/confirm-payment', requireAuth, (req, res) => {
    const { payment_method, price } = req.body;
    if (!payment_method || (payment_method !== 'Pix' && payment_method !== 'Cartão')) {
        return res.status(400).json({ error: 'Forma de confirmação inválida. Escolha "Pix" ou "Cartão".' });
    }

    const confirmedBy = req.session && req.session.userId ? (req.session.username || 'Organizador') : 'Organizador';

    let sql = `UPDATE athletes SET
        payment_status = 'Confirmado',
        payment_method = ?,
        payment_date = datetime('now', 'localtime'),
        confirmed_by = ?`;
    const params = [payment_method, confirmedBy];

    if (price !== undefined && price !== null && !isNaN(price)) {
        sql += `, price = ?, total_amount = COALESCE(total_amount, ?)`;
        params.push(parseFloat(price), parseFloat(price));
    }

    sql += ` WHERE id = ?`;
    params.push(req.params.id);

    db.run(sql, params, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });

        db.get("SELECT * FROM athletes WHERE id = ?", [req.params.id], (err2, updated) => {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ success: true, message: `Pagamento via ${payment_method} confirmado com sucesso!`, athlete: updated });
        });
    });
});

// Revert Payment to Pending
app.put('/api/athletes/:id/cancel-payment', requireAuth, (req, res) => {
    db.run(`UPDATE athletes SET
        payment_status = 'Pendente',
        payment_method = NULL,
        payment_date = NULL,
        confirmed_by = NULL
        WHERE id = ?`, [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
        res.json({ success: true, message: 'Status de pagamento revertido para Pendente.' });
    });
});

// Check-in Athlete
app.put('/api/athletes/:id/checkin', requireAuth, (req, res) => {
    const { kit_retrieved_by, cap_number, tshirt_size, checkin_photo } = req.body;
    db.run(`UPDATE athletes SET
        checkin_status = 1,
        checkin_date = datetime('now', 'localtime'),
        kit_retrieved_by = COALESCE(?, kit_retrieved_by, 'Próprio atleta'),
        cap_number = COALESCE(?, cap_number),
        tshirt_size = COALESCE(?, tshirt_size),
        checkin_photo = COALESCE(?, checkin_photo)
        WHERE id = ?`,
        [kit_retrieved_by || null, cap_number || null, tshirt_size || null, checkin_photo || null, req.params.id],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            if (this.changes === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
            res.json({ success: true, message: 'Check-in realizado com sucesso!' });
        }
    );
});

// Undo Check-in
app.put('/api/athletes/:id/undo-checkin', requireAuth, (req, res) => {
    db.run(`UPDATE athletes SET
        checkin_status = 0,
        checkin_date = NULL,
        cap_number = NULL,
        kit_retrieved_by = NULL
        WHERE id = ?`, [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
        res.json({ success: true, message: 'Check-in cancelado.' });
    });
});

// Update Athlete Details
app.put('/api/athletes/:id', requireAuth, (req, res) => {
    const { name, email, phone, tshirt_size, category, price, cap_number, notes, team_name } = req.body;
    const hasTeamUpdate = team_name !== undefined;
    db.run(`UPDATE athletes SET
        name = COALESCE(?, name),
        email = COALESCE(?, email),
        phone = COALESCE(?, phone),
        tshirt_size = COALESCE(?, tshirt_size),
        category = COALESCE(?, category),
        price = COALESCE(?, price),
        cap_number = COALESCE(?, cap_number),
        notes = COALESCE(?, notes),
        team_name = CASE WHEN ? = 1 THEN ? ELSE team_name END
        WHERE id = ?`,
        [
            name ?? null,
            email ?? null,
            phone ?? null,
            tshirt_size ?? null,
            category ?? null,
            price ?? null,
            cap_number ?? null,
            notes ?? null,
            hasTeamUpdate ? 1 : 0,
            hasTeamUpdate ? String(team_name || '').trim() : null,
            req.params.id
        ],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            if (this.changes === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
            res.json({ success: true, message: 'Cadastro do atleta atualizado com sucesso!' });
        }
    );
});

// Delete Athlete Registration (Restores allocated t-shirt and store items)
app.delete('/api/athletes/:id', requireAuth, (req, res) => {
    db.get("SELECT id, tshirt_size, store_items FROM athletes WHERE id = ?", [req.params.id], (err, athlete) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!athlete) return res.status(404).json({ error: 'Atleta não encontrado.' });

        // Devolver camisa ao estoque
        if (athlete.tshirt_size && ['M', 'G', 'XG'].includes(athlete.tshirt_size.trim().toUpperCase())) {
            db.run("UPDATE store_products SET stock = stock + 1 WHERE tshirt_size = ?", [athlete.tshirt_size.trim().toUpperCase()]);
        }

        // Devolver produtos comprados da loja
        if (athlete.store_items) {
            try {
                const items = JSON.parse(athlete.store_items);
                if (Array.isArray(items)) {
                    items.forEach(it => {
                        db.run("UPDATE store_products SET stock = stock + ? WHERE id = ?", [it.quantity, it.id]);
                    });
                }
            } catch (e) {}
        }

        db.run("DELETE FROM athletes WHERE id = ?", [req.params.id], function(err2) {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ deleted: true });
        });
    });
});

// Upload Check-in Photo
app.post('/api/athletes/:id/photo', requireAuth, (req, res) => {
    const { photo } = req.body;
    if (!photo) return res.status(400).json({ error: 'Nenhuma imagem enviada.' });

    const photoDir = path.join(__dirname, 'public', 'uploads', 'checkin');
    if (!fs.existsSync(photoDir)) fs.mkdirSync(photoDir, { recursive: true });

    const matches = photo.match(/^data:image\/([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
        return res.status(400).json({ error: 'Formato de imagem base64 inválido.' });
    }

    const ext = matches[1].includes('png') ? 'png' : 'jpg';
    const buffer = Buffer.from(matches[2], 'base64');
    const fileName = `atleta_${req.params.id}_${Date.now()}.${ext}`;
    const filePath = path.join(photoDir, fileName);
    const photoUrl = `/uploads/checkin/${fileName}`;

    fs.writeFile(filePath, buffer, (err) => {
        if (err) {
            console.error('Erro ao salvar foto de check-in:', err);
            return res.status(500).json({ error: 'Erro ao salvar arquivo da foto.' });
        }
        db.run("UPDATE athletes SET checkin_photo = ? WHERE id = ?", [photoUrl, req.params.id], (err2) => {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ success: true, photoUrl });
        });
    });
});

// ─── API Routes (all protected) ─────────────────────────────────────────────

// --- Registrations (Batches) ---
app.get('/api/registrations', requireAuth, (req, res) => {
    db.all("SELECT * FROM registrations ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/registrations', requireAuth, (req, res) => {
    const { name, quantity, unit_amount, date } = req.body;
    const total_amount = quantity * unit_amount;
    db.run("INSERT INTO registrations (name, quantity, unit_amount, total_amount, date) VALUES (?, ?, ?, ?, ?)",
    [name, quantity, unit_amount, total_amount, date], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, quantity, unit_amount, total_amount, date });
    });
});
app.delete('/api/registrations/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM registrations WHERE id = ?", req.params.id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});

// --- Registrations Modality 2 ---
app.get('/api/registrations_mod2', requireAuth, (req, res) => {
    db.all("SELECT * FROM registrations_mod2 ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/registrations_mod2', requireAuth, (req, res) => {
    const { name, email, cap_name, amount, has_receipt, is_confirmed, date } = req.body;
    db.run("INSERT INTO registrations_mod2 (name, email, cap_name, amount, has_receipt, is_confirmed, date) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [name, email, cap_name, amount, has_receipt ? 1 : 0, is_confirmed ? 1 : 0, date], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, email, cap_name, amount, has_receipt, is_confirmed, date });
    });
});
app.delete('/api/registrations_mod2/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM registrations_mod2 WHERE id = ?", req.params.id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});
app.put('/api/registrations_mod2/:id/toggle', requireAuth, (req, res) => {
    const { field, value } = req.body;
    if (field !== 'has_receipt' && field !== 'is_confirmed') {
        return res.status(400).json({ error: "Invalid field" });
    }
    db.run(`UPDATE registrations_mod2 SET ${field} = ? WHERE id = ?`, [value ? 1 : 0, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes > 0 });
    });
});
app.put('/api/registrations_mod2/:id/cap_name', requireAuth, (req, res) => {
    const { cap_name } = req.body;
    db.run(`UPDATE registrations_mod2 SET cap_name = ? WHERE id = ?`, [cap_name, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes > 0 });
    });
});

// --- Party Tickets ---
app.get('/api/party_tickets', requireAuth, (req, res) => {
    db.all("SELECT * FROM party_tickets ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/party_tickets', requireAuth, (req, res) => {
    const { name, amount, has_store_coupon, has_beer_voucher, date } = req.body;
    db.run(
        "INSERT INTO party_tickets (name, amount, has_store_coupon, has_beer_voucher, date) VALUES (?, ?, ?, ?, ?)",
        [name, amount, has_store_coupon ? 1 : 0, has_beer_voucher ? 1 : 0, date],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ id: this.lastID, name, amount, has_store_coupon, has_beer_voucher, date });
        }
    );
});
app.put('/api/party_tickets/:id/:field', requireAuth, (req, res) => {
    const allowedFields = ['has_store_coupon', 'has_beer_voucher'];
    const field = req.params.field;
    if (!allowedFields.includes(field)) return res.status(400).json({ error: "Invalid field" });
    
    const { value } = req.body;
    db.run(`UPDATE party_tickets SET ${field} = ? WHERE id = ?`, [value ? 1 : 0, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes > 0 });
    });
});
app.delete('/api/party_tickets/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM party_tickets WHERE id = ?", req.params.id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});

// ─── Assessorias & Cupons (Área Administrativa) ────────────────────────────

// Listar todas as Assessorias com contagem de cupons e atletas inscritos
app.get('/api/assessorias', requireAuth, (req, res) => {
    const sql = `
        SELECT a.*, 
            (SELECT COUNT(*) FROM coupons c WHERE c.assessoria_id = a.id) as coupons_count,
            (SELECT COUNT(*) FROM athletes ath WHERE ath.assessoria_name = a.name) as athletes_count
        FROM assessorias a 
        ORDER BY a.name ASC
    `;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows || []);
    });
});

// Cadastrar Assessoria
app.post('/api/assessorias', requireAuth, (req, res) => {
    const { name, responsible_name, phone, email } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'O nome da assessoria é obrigatório.' });
    }

    db.run(
        "INSERT INTO assessorias (name, responsible_name, phone, email) VALUES (?, ?, ?, ?)",
        [name.trim(), responsible_name ? responsible_name.trim() : null, phone ? phone.trim() : null, email ? email.trim() : null],
        function(err) {
            if (err) {
                if (err.message && err.message.includes('UNIQUE')) {
                    return res.status(400).json({ error: 'Já existe uma assessoria cadastrada com este nome.' });
                }
                return res.status(500).json({ error: err.message });
            }
            res.json({ id: this.lastID, name: name.trim(), responsible_name, phone, email });
        }
    );
});

// Excluir Assessoria (e seus cupons)
app.delete('/api/assessorias/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM coupons WHERE assessoria_id = ?", [req.params.id], () => {
        db.run("DELETE FROM assessorias WHERE id = ?", [req.params.id], function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ deleted: this.changes > 0 });
        });
    });
});

// Listar Cupons com Nome da Assessoria e Quantidade de Usos
app.get('/api/coupons', requireAuth, (req, res) => {
    const sql = `
        SELECT c.*, a.name as assessoria_name,
            (SELECT COUNT(*) FROM athletes ath WHERE ath.coupon_code = c.code) as uses_count
        FROM coupons c
        JOIN assessorias a ON c.assessoria_id = a.id
        ORDER BY c.id DESC
    `;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows || []);
    });
});

// Cadastrar Cupom (Validação: 5 letras seguidas de 2 números)
app.post('/api/coupons', requireAuth, (req, res) => {
    const { assessoria_id, code } = req.body;
    if (!assessoria_id || !code) {
        return res.status(400).json({ error: 'Selecione a assessoria e informe o código do cupom.' });
    }

    const cleanCode = String(code).trim().toUpperCase();

    // Validação estrita: 5 letras e 2 números (ex: TUBAS01)
    if (!/^[A-Z]{5}[0-9]{2}$/.test(cleanCode)) {
        return res.status(400).json({
            error: 'O código do cupom deve conter exatamente 5 letras seguidas de 2 números (Exemplo: TUBAS01, RUNVV26).'
        });
    }

    db.run(
        "INSERT INTO coupons (code, assessoria_id, discount_price) VALUES (?, ?, 119.00)",
        [cleanCode, assessoria_id],
        function(err) {
            if (err) {
                if (err.message && err.message.includes('UNIQUE')) {
                    return res.status(400).json({ error: `O cupom "${cleanCode}" já foi cadastrado no sistema.` });
                }
                return res.status(500).json({ error: err.message });
            }
            res.json({ id: this.lastID, code: cleanCode, assessoria_id, discount_price: 119.00 });
        }
    );
});

// Excluir Cupom
app.delete('/api/coupons/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM coupons WHERE id = ?", [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});

// --- Store Products ---
app.get('/api/store_products', requireAuth, (req, res) => {
    db.all("SELECT * FROM store_products ORDER BY name ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.get('/api/public/store_products', (req, res) => {
    db.all("SELECT id, name, stock, sell_price FROM store_products WHERE stock > 0 ORDER BY name ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/store_products', requireAuth, (req, res) => {
    const { name, stock, cost_price, sell_price, show_in_checkout } = req.body;
    const inCheckout = show_in_checkout ? 1 : 0;
    db.run("INSERT INTO store_products (name, stock, cost_price, sell_price, show_in_checkout) VALUES (?, ?, ?, ?, ?)", [name, stock, cost_price, sell_price, inCheckout], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, stock, cost_price, sell_price, show_in_checkout: inCheckout });
    });
});
app.delete('/api/store_products/:id', requireAuth, (req, res) => {
    db.get("SELECT id, name, is_system, tshirt_size FROM store_products WHERE id = ?", [req.params.id], (err, prod) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!prod) return res.status(404).json({ error: "Produto não encontrado." });
        if (prod.is_system === 1 || prod.tshirt_size) {
            return res.status(400).json({ error: "Este produto é um item fixo do estoque (camisa oficial do evento) e não pode ser excluído." });
        }
        db.run("DELETE FROM store_products WHERE id = ?", [req.params.id], function(err2) {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ deleted: this.changes > 0 });
        });
    });
});
app.put('/api/store_products/:id', requireAuth, (req, res) => {
    db.get("SELECT * FROM store_products WHERE id = ?", [req.params.id], (err, current) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!current) return res.status(404).json({ error: "Produto não encontrado." });

        const name = req.body.name !== undefined ? req.body.name : current.name;
        const stock = req.body.stock !== undefined ? parseInt(req.body.stock, 10) : current.stock;
        const cost_price = req.body.cost_price !== undefined ? parseFloat(req.body.cost_price) : current.cost_price;
        const sell_price = req.body.sell_price !== undefined ? parseFloat(req.body.sell_price) : current.sell_price;
        const show_in_checkout = req.body.show_in_checkout !== undefined ? (req.body.show_in_checkout ? 1 : 0) : (current.show_in_checkout !== undefined ? current.show_in_checkout : 0);

        db.run(
            "UPDATE store_products SET name = ?, stock = ?, cost_price = ?, sell_price = ?, show_in_checkout = ? WHERE id = ?",
            [name, Math.max(0, stock), cost_price, sell_price, show_in_checkout, req.params.id],
            function(err2) {
                if (err2) return res.status(500).json({ error: err2.message });
                res.json({ updated: this.changes > 0, id: req.params.id, name, stock: Math.max(0, stock), sell_price, show_in_checkout });
            }
        );
    });
});
app.put('/api/store_products/:id/stock', requireAuth, (req, res) => {
    const { stock } = req.body;
    db.run("UPDATE store_products SET stock = stock + ? WHERE id = ?", [stock, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes > 0 });
    });
});

// --- Store Sales ---
app.get('/api/store_sales', requireAuth, (req, res) => {
    const query = `
        SELECT s.id, p.name as product_name, s.buyer_name, s.quantity, s.discount, s.total_amount, s.date, s.payment_method, s.package_id
        FROM store_sales s
        JOIN store_products p ON s.product_id = p.id
        ORDER BY s.id DESC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/store_sales', requireAuth, (req, res) => {
    const { product_id, buyer_name, quantity, discount, date, payment_method } = req.body;
    db.get("SELECT sell_price, stock FROM store_products WHERE id = ?", [product_id], (err, product) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!product) return res.status(404).json({ error: "Product not found" });
        if (product.stock < quantity) return res.status(400).json({ error: "Insufficient stock" });

        const total_amount = (product.sell_price * quantity) - (parseFloat(discount) || 0);
        
        db.run("INSERT INTO store_sales (product_id, buyer_name, quantity, discount, payment_method, total_amount, date) VALUES (?, ?, ?, ?, ?, ?, ?)", 
        [product_id, buyer_name || 'Anônimo', quantity, parseFloat(discount) || 0, payment_method || 'Não informado', total_amount, date], 
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            
            // Only update stock if the insert was successful
            db.run("UPDATE store_products SET stock = stock - ? WHERE id = ?", [quantity, product_id], function(errStock) {
                if (errStock) return res.status(500).json({ error: errStock.message });
                res.json({ success: true, total_amount });
            });
        });
    });
});
app.delete('/api/store_sales/:id', requireAuth, (req, res) => {
    db.get("SELECT product_id, quantity FROM store_sales WHERE id = ?", [req.params.id], (err, sale) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!sale) return res.status(404).json({ error: "Sale not found" });
        db.serialize(() => {
            db.run("DELETE FROM store_sales WHERE id = ?", [req.params.id]);
            db.run("UPDATE store_products SET stock = stock + ? WHERE id = ?", [sale.quantity, sale.product_id], function(err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ deleted: true });
            });
        });
    });
});
app.put('/api/store_sales/:id/discount', requireAuth, (req, res) => {
    const { discount } = req.body;
    db.get(`
        SELECT s.quantity, p.sell_price 
        FROM store_sales s 
        JOIN store_products p ON s.product_id = p.id 
        WHERE s.id = ?
    `, [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: "Sale not found" });
        
        const new_total = (row.sell_price * row.quantity) - (parseFloat(discount) || 0);
        db.run("UPDATE store_sales SET discount = ?, total_amount = ? WHERE id = ?", [parseFloat(discount) || 0, new_total, req.params.id], function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ updated: this.changes > 0, total_amount: new_total });
        });
    });
});
// --- Store Packages ---
app.get('/api/store_packages', requireAuth, (req, res) => {
    db.all("SELECT * FROM store_packages ORDER BY id DESC", [], (err, packages) => {
        if (err) return res.status(500).json({ error: err.message });
        
        // Fetch items for each package
        const pkgPromises = packages.map(pkg => {
            return new Promise((resolve, reject) => {
                db.all(`
                    SELECT s.quantity, p.name as product_name 
                    FROM store_sales s 
                    JOIN store_products p ON s.product_id = p.id 
                    WHERE s.package_id = ?
                `, [pkg.id], (err, items) => {
                    if (err) reject(err);
                    else {
                        pkg.items = items;
                        resolve(pkg);
                    }
                });
            });
        });

        Promise.all(pkgPromises)
            .then(completedPackages => res.json(completedPackages))
            .catch(err => res.status(500).json({ error: err.message }));
    });
});

app.post('/api/store_packages', requireAuth, (req, res) => {
    const { recipient_name, sale_ids } = req.body;
    if (!sale_ids || sale_ids.length === 0) return res.status(400).json({ error: "Nenhuma venda selecionada" });

    db.run("INSERT INTO store_packages (recipient_name) VALUES (?)", [recipient_name], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        const packageId = this.lastID;
        
        const placeholders = sale_ids.map(() => '?').join(',');
        db.run(`UPDATE store_sales SET package_id = ? WHERE id IN (${placeholders})`, [packageId, ...sale_ids], function(errUpdate) {
            if (errUpdate) return res.status(500).json({ error: errUpdate.message });
            res.json({ success: true, package_id: packageId });
        });
    });
});

app.put('/api/store_packages/:id/status', requireAuth, (req, res) => {
    const { status } = req.body;
    db.run("UPDATE store_packages SET status = ? WHERE id = ?", [status, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes > 0 });
    });
});
app.delete('/api/store_packages/:id', requireAuth, (req, res) => {
    const pkgId = req.params.id;
    db.all("SELECT id, product_id, quantity FROM store_sales WHERE package_id = ?", [pkgId], (err, sales) => {
        if (err) return res.status(500).json({ error: err.message });
        
        db.serialize(() => {
            db.run("BEGIN TRANSACTION");
            let hasError = false;
            
            db.run("DELETE FROM store_packages WHERE id = ?", [pkgId], (err) => { if (err) hasError = true; });
            
            sales.forEach(sale => {
                db.run("DELETE FROM store_sales WHERE id = ?", [sale.id], (err) => { if (err) hasError = true; });
                db.run("UPDATE store_products SET stock = stock + ? WHERE id = ?", [sale.quantity, sale.product_id], (err) => { if (err) hasError = true; });
            });
            
            db.run("COMMIT", (err) => {
                if (err || hasError) {
                    db.run("ROLLBACK");
                    return res.status(500).json({ error: "Erro ao excluir o pacote." });
                }
                res.json({ success: true });
            });
        });
    });
});

// --- Costs ---
app.get('/api/costs/:type', requireAuth, (req, res) => {
    const table = req.params.type === 'party' ? 'party_costs' : 'event_costs';
    db.all(`SELECT * FROM ${table} ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/costs/:type', requireAuth, (req, res) => {
    const table = req.params.type === 'party' ? 'party_costs' : 'event_costs';
    const { description, amount, date } = req.body;
    db.run(`INSERT INTO ${table} (description, amount, date) VALUES (?, ?, ?)`, [description, amount, date], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, description, amount, date });
    });
});
app.delete('/api/costs/:type/:id', requireAuth, (req, res) => {
    const table = req.params.type === 'party' ? 'party_costs' : 'event_costs';
    db.run(`DELETE FROM ${table} WHERE id = ?`, req.params.id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});
app.put('/api/costs/:type/:id', requireAuth, (req, res) => {
    const table = req.params.type === 'party' ? 'party_costs' : 'event_costs';
    const { description, amount, date } = req.body;
    db.run(
        `UPDATE ${table} SET description = ?, amount = ?, date = ? WHERE id = ?`,
        [description, amount, date, req.params.id],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ updated: this.changes > 0 });
        }
    );
});

// --- Sponsors ---
app.get('/api/sponsors', requireAuth, (req, res) => {
    db.all("SELECT * FROM sponsors ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});
app.post('/api/sponsors', requireAuth, (req, res) => {
    const { name, amount, date } = req.body;
    db.run("INSERT INTO sponsors (name, amount, date) VALUES (?, ?, ?)", [name, amount, date], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, amount, date });
    });
});
app.delete('/api/sponsors/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM sponsors WHERE id = ?", req.params.id, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ deleted: this.changes > 0 });
    });
});



// --- Dashboard Summary Integrado ---
app.get('/api/summary', requireAuth, (req, res) => {
    const summary = {
        athletes: {
            total_count: 0,
            confirmed_count: 0,
            confirmed_amount: 0,
            pix_count: 0,
            pix_amount: 0,
            pix_pending_count: 0,
            pix_pending_amount: 0,
            pix_total_count: 0,
            card_count: 0,
            card_amount: 0,
            card_pending_count: 0,
            card_pending_amount: 0,
            card_total_count: 0,
            pending_count: 0,
            pending_amount: 0,
            checkin_count: 0,
            categories: {}
        },
        income: {
            athletes: 0,
            athletes_pix: 0,
            athletes_card: 0,
            sponsors: 0,
            store_sales: 0
        },
        expenses: {
            event_costs: 0,
            party_costs: 0,
            store_costs: 0
        },
        costs: {
            event_costs: 0,
            party_costs: 0,
            store_costs: 0,
            total: 0
        },
        sponsors: {
            total_amount: 0
        },
        total_income: 0,
        total_expenses: 0,
        total_balance: 0
    };

    const qAthletes = new Promise((resolve) => {
        db.all("SELECT category, payment_status, payment_method, price, total_amount, checkin_status FROM athletes", (err, rows) => {
            if (!err && rows) {
                summary.athletes.total_count = rows.length;
                rows.forEach(r => {
                    const price = (parseFloat(r.total_amount) > 0 ? parseFloat(r.total_amount) : (parseFloat(r.price) || 0));
                    const catName = r.category || 'Não categorizado';
                    if (!summary.athletes.categories[catName]) {
                        summary.athletes.categories[catName] = { total: 0, confirmed: 0, revenue: 0 };
                    }
                    summary.athletes.categories[catName].total++;

                    const isConfirmed = r.payment_status === 'Confirmado';
                    const method = String(r.payment_method || '').trim();

                    if (method === 'Pix') {
                        summary.athletes.pix_total_count++;
                    } else if (method === 'Cartão' || method === 'Cartao') {
                        summary.athletes.card_total_count++;
                    }

                    if (isConfirmed) {
                        summary.athletes.confirmed_count++;
                        summary.athletes.confirmed_amount += price;
                        summary.athletes.categories[catName].confirmed++;
                        summary.athletes.categories[catName].revenue += price;

                        if (method === 'Pix') {
                            summary.athletes.pix_count++;
                            summary.athletes.pix_amount += price;
                        } else if (method === 'Cartão' || method === 'Cartao') {
                            summary.athletes.card_count++;
                            summary.athletes.card_amount += price;
                        }
                    } else if (r.payment_status !== 'Cancelado') {
                        summary.athletes.pending_count++;
                        summary.athletes.pending_amount += price;

                        if (method === 'Pix') {
                            summary.athletes.pix_pending_count++;
                            summary.athletes.pix_pending_amount += price;
                        } else if (method === 'Cartão' || method === 'Cartao') {
                            summary.athletes.card_pending_count++;
                            summary.athletes.card_pending_amount += price;
                        }
                    }

                    if (r.checkin_status === 1) {
                        summary.athletes.checkin_count++;
                    }
                });
            }
            summary.income.athletes = summary.athletes.confirmed_amount;
            summary.income.athletes_pix = summary.athletes.pix_amount;
            summary.income.athletes_card = summary.athletes.card_amount;
            resolve();
        });
    });

    const qSponsors = new Promise((resolve) => {
        db.get("SELECT COALESCE(SUM(amount), 0) as s FROM sponsors", (e, r) => {
            if (r) summary.income.sponsors = r.s || 0;
            resolve();
        });
    });

    const qEventCosts = new Promise((resolve) => {
        db.get("SELECT COALESCE(SUM(amount), 0) as s FROM event_costs", (e, r) => {
            if (r) summary.expenses.event_costs = r.s || 0;
            resolve();
        });
    });

    const qPartyCosts = new Promise((resolve) => {
        db.get("SELECT COALESCE(SUM(amount), 0) as s FROM party_costs", (e, r) => {
            if (r) summary.expenses.party_costs = r.s || 0;
            resolve();
        });
    });

    Promise.all([qAthletes, qSponsors, qEventCosts, qPartyCosts]).then(() => {
        summary.total_income = summary.income.athletes + summary.income.sponsors;
        summary.total_expenses = summary.expenses.event_costs + summary.expenses.party_costs;
        summary.total_balance = summary.total_income - summary.total_expenses;
        summary.costs = {
            event_costs: summary.expenses.event_costs,
            party_costs: summary.expenses.party_costs,
            store_costs: summary.expenses.store_costs,
            total: summary.total_expenses
        };
        summary.sponsors = {
            total_amount: summary.income.sponsors
        };
        summary.database_type = db.isPostgres ? 'supabase' : 'sqlite';
        summary.database_label = db.isPostgres ? '☁️ Supabase (PostgreSQL)' : '💾 SQLite Local';
        res.json(summary);
    }).catch(err => {
        res.status(500).json({ error: err.message });
    });
});

// ─── Check-in Tutubas ────────────────────────────────────────────────────────
const checkinVolumeDir = path.join(baseSessionDir, 'checkin');
const checkinUploadsDir = path.join(checkinVolumeDir, 'uploads');
const checkinDataFile = path.join(checkinVolumeDir, 'data.json');

if (!fs.existsSync(checkinUploadsDir)) fs.mkdirSync(checkinUploadsDir, { recursive: true });

// --- INÍCIO PATCH DE CORREÇÃO (Desfazer check-out da Daniela) ---
try {
    if (fs.existsSync(checkinDataFile)) {
        let liveData = JSON.parse(fs.readFileSync(checkinDataFile, 'utf8'));
        let fixed = false;
        for (let a of liveData) {
            if (a.cpf === '05888502766') {
                if (a.checkout3kmRealizado || a.checkoutRealizado) {
                    a.checkout3kmRealizado = false;
                    a.checkoutRealizado = false;
                    fixed = true;
                }
            }
        }
        if (fixed) {
            fs.writeFileSync(checkinDataFile, JSON.stringify(liveData, null, 2));
            console.log("Patch executado: check-out da Daniela desfeito com sucesso.");
        }
    }
} catch(e) {
    console.error("Erro ao rodar patch:", e);
}
// --- FIM PATCH ---


const sourceDataFile = path.join(__dirname, 'checkin', 'public', 'data.json');
if (fs.existsSync(sourceDataFile)) {
    // FORCED RESET - requested by user to clear tests
    const resetMarker = path.join(checkinVolumeDir, 'reset_v5.txt');
    if (!fs.existsSync(resetMarker)) {
        fs.copyFileSync(sourceDataFile, checkinDataFile);
        fs.writeFileSync(resetMarker, 'done');
        console.log("Banco de dados resetado com sucesso para as informações originais!");
    }

    const sourceData = JSON.parse(fs.readFileSync(sourceDataFile, 'utf8'));
    let currentData = [];
    if (fs.existsSync(checkinDataFile)) {
        try { currentData = JSON.parse(fs.readFileSync(checkinDataFile, 'utf8')); } catch(e){}
    }
    
    const currentMap = new Map(currentData.map(a => [a.id, a]));
    let changed = false;
    for (const a of sourceData) {
        if (!currentMap.has(a.id)) {
            currentData.push(a);
            changed = true;
        } else {
            // Update existing athlete data but preserve their checkin status
            const existing = currentMap.get(a.id);
            if (existing.nome !== a.nome || existing.cpf !== a.cpf || existing.prova !== a.prova || existing.camisa !== a.camisa) {
                existing.nome = a.nome;
                existing.cpf = a.cpf;
                existing.prova = a.prova;
                existing.camisa = a.camisa;
                changed = true;
            }
        }
    }
    
    if (currentData.length === 0 && sourceData.length > 0) {
        currentData = sourceData;
        changed = true;
    }
    
    if (changed) {
        fs.writeFileSync(checkinDataFile, JSON.stringify(currentData, null, 2));
        console.log("Banco de dados fundido/restaurado com sucesso do arquivo public/data.json");
    }
} else if (!fs.existsSync(checkinDataFile)) {
    fs.writeFileSync(checkinDataFile, '[]');
}

// Em vez de restringir a pasta inteira para /checkin (que limitaria requests sem a barra no final), 
// montamos a pasta estática sob /checkin
app.use('/checkin', express.static(path.join(__dirname, 'checkin')));
app.use('/checkin/uploads', express.static(checkinUploadsDir));

app.get('/checkin/data.json', (req, res) => {
    db.all("SELECT * FROM athletes ORDER BY name ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const formatted = rows.map(a => ({
            id: a.id,
            nome: a.name,
            cpf: a.cpf,
            telefone: a.phone || '',
            camisa: a.tshirt_size || 'M',
            prova: a.distance || a.category,
            categoria: a.category,
            pagamentoStatus: a.payment_status,
            pagamentoMetodo: a.payment_method,
            checkinRealizado: a.checkin_status === 1,
            fotoUrl: a.checkin_photo || null,
            kitRetiradoPor: a.kit_retrieved_by || null,
            numeroTouca: a.cap_number || null
        }));
        res.json(formatted);
    });
});

app.post('/checkin/data.json', (req, res) => {
    try {
        const incoming = req.body; // array de atletas do iPad
        if (!Array.isArray(incoming)) return res.status(400).json({ error: "Invalid data" });

        // Lê o estado atual do servidor
        let current = [];
        if (fs.existsSync(checkinDataFile)) {
            try { current = JSON.parse(fs.readFileSync(checkinDataFile, 'utf8')); } catch(e) {}
        }

        // Merge: mantém servidor como base, aplica check-ins do iPad que o servidor não tem
        const serverMap = new Map(current.map(a => [String(a.id), a]));
        let merged = 0;

        incoming.forEach(local => {
            const key = String(local.id);
            if (serverMap.has(key)) {
                const srv = serverMap.get(key);
                let changed = false;
                if (local.checkinRealizado && !srv.checkinRealizado) {
                    srv.checkinRealizado = true;
                    srv.fotoUrl = local.fotoUrl || srv.fotoUrl;
                    srv.telefone = local.telefone || srv.telefone;
                    srv.camisa = local.camisa || srv.camisa;
                    srv.prova = local.prova || srv.prova;
                    srv.kitRetiradoPor = local.kitRetiradoPor || srv.kitRetiradoPor;
                    changed = true;
                }
                
                if (local.checkoutRealizado && !srv.checkoutRealizado) {
                    srv.checkoutRealizado = true;
                    srv.checkoutProva = local.checkoutProva || srv.checkoutProva;
                    srv.checkoutTime = local.checkoutTime || srv.checkoutTime;
                    changed = true;
                }
                
                if (local.checkout1kmRealizado && !srv.checkout1kmRealizado) {
                    srv.checkout1kmRealizado = true;
                    changed = true;
                }
                if (local.checkout3kmRealizado && !srv.checkout3kmRealizado) {
                    srv.checkout3kmRealizado = true;
                    changed = true;
                }
                
                if (changed) merged++;
            }
            // Não adiciona IDs desconhecidos para evitar "fantasmas" de caches corrompidos
        });

        fs.writeFile(checkinDataFile, JSON.stringify(current, null, 2), (err) => {
            if (err) return res.status(500).json({ error: "Failed to save data" });
            console.log(`[checkin] Sync recebido: ${merged} check-ins mesclados de ${incoming.length} atletas.`);
            res.json({ success: true, merged });
        });
    } catch(e) {
        console.error('[checkin] Erro no sync:', e);
        res.status(500).json({ error: e.message });
    }
});

app.post('/checkin/upload.php', (req, res) => {
    const { image, id } = req.body;
    if (!image || !id) return res.status(400).json({ error: "Missing image or ID" });

    const imageParts = image.split(";base64,");
    if (imageParts.length !== 2) return res.status(400).json({ error: "Invalid image format" });

    const imageTypeAux = imageParts[0].split("image/");
    const imageType = imageTypeAux[1] || 'jpg';
    const imageBase64 = Buffer.from(imageParts[1], 'base64');

    const sanitizedId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `atleta_${sanitizedId}.${imageType}`;
    const filePath = path.join(checkinUploadsDir, fileName);

    fs.writeFile(filePath, imageBase64, (err) => {
        if (err) return res.status(500).json({ error: "Failed to save image" });
        res.status(200).json({ success: true, url: `uploads/${fileName}` });
    });
});

// ─── Online Orders (Public Store) ──────────────────────────────────────────
app.post('/api/process-receipt', upload.single('receipt'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No image provided" });
    
    try {
        const result = await Tesseract.recognize(req.file.path, 'por');
        const text = result.data.text.toLowerCase();
        
        let extractedAmount = 0;
        // Attempt to find R$ XXX,XX
        const amountMatch = text.match(/r\$\s*(\d+[.,]\d{2})/);
        if (amountMatch) {
            extractedAmount = parseFloat(amountMatch[1].replace(',', '.'));
        }

        res.json({ 
            success: true, 
            text: result.data.text,
            extractedAmount,
            imagePath: `/uploads/${req.file.filename}`
        });
    } catch (err) {
        res.status(500).json({ error: "Failed to process image OCR" });
    }
});

app.post('/api/online_orders', (req, res) => {
    const { buyer_name, total_amount, receipt_image_path, selected_products } = req.body;
    db.run(
        "INSERT INTO online_orders (buyer_name, total_amount, receipt_image_path, selected_products) VALUES (?, ?, ?, ?)",
        [buyer_name, total_amount, receipt_image_path, JSON.stringify(selected_products)],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

app.get('/api/online_orders', requireAuth, (req, res) => {
    db.all("SELECT * FROM online_orders WHERE status = 'Pendente' ORDER BY id ASC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/online_orders/:id/approve', requireAuth, (req, res) => {
    db.get("SELECT * FROM online_orders WHERE id = ?", [req.params.id], (err, order) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!order) return res.status(404).json({ error: "Order not found" });
        if (order.status === 'Aprovado') return res.status(400).json({ error: "Order already approved" });

        const products = JSON.parse(order.selected_products);
        
        db.serialize(() => {
            db.run("BEGIN TRANSACTION");
            
            // 1. Create store_package
            db.run("INSERT INTO store_packages (recipient_name) VALUES (?)", [order.buyer_name], function(err) {
                if (err) { db.run("ROLLBACK"); return res.status(500).json({ error: err.message }); }
                const packageId = this.lastID;
                
                let completedCount = 0;
                let hasError = false;

                if (products.length === 0) {
                    db.run("UPDATE online_orders SET status = 'Aprovado' WHERE id = ?", [order.id]);
                    db.run("COMMIT");
                    return res.json({ success: true });
                }

                products.forEach(prod => {
                    // 2. Decrement stock
                    db.run("UPDATE store_products SET stock = stock - ? WHERE id = ?", [prod.quantity, prod.id], (err) => {
                        if (err) hasError = true;
                        
                        // 3. Create store_sales
                        const total_amount = prod.sell_price * prod.quantity;
                        db.run("INSERT INTO store_sales (product_id, buyer_name, quantity, payment_method, total_amount, package_id, date) VALUES (?, ?, ?, 'Pix', ?, ?, datetime('now', 'localtime'))",
                            [prod.id, order.buyer_name, prod.quantity, total_amount, packageId], (err) => {
                            if (err) hasError = true;
                            
                            completedCount++;
                            if (completedCount === products.length) {
                                if (hasError) {
                                    db.run("ROLLBACK");
                                    return res.status(500).json({ error: "Failed to process items" });
                                } else {
                                    // 4. Mark online_orders as Aprovado
                                    db.run("UPDATE online_orders SET status = 'Aprovado' WHERE id = ?", [order.id], (err) => {
                                        if (err) { db.run("ROLLBACK"); return res.status(500).json({ error: err.message }); }
                                        db.run("COMMIT");
                                        res.json({ success: true, package_id: packageId });
                                    });
                                }
                            }
                        });
                    });
                });
            });
        });
    });
});

app.post('/api/online_orders/:id/reject', requireAuth, (req, res) => {
    db.run("UPDATE online_orders SET status = 'Rejeitado' WHERE id = ?", [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true });
    });
});

// ─── Área de Membros & Tutubas do Mês ─────────────────────────────────────────

function requireMemberAuth(req, res, next) {
    if (req.session && req.session.memberId) {
        return next();
    }
    return res.status(401).json({ error: 'Sessão expirada ou não autenticado. Faça login novamente.' });
}

function sanitizeMember(row) {
    if (!row) return null;
    let parsedSports = [];
    try {
        parsedSports = row.sports ? (typeof row.sports === 'string' ? JSON.parse(row.sports) : row.sports) : [];
        if (!Array.isArray(parsedSports)) parsedSports = [];
    } catch (e) {
        parsedSports = [];
    }
    return {
        id: row.id,
        username: row.username,
        email: row.email,
        auth_provider: row.auth_provider,
        full_name: row.full_name || '',
        address: row.address || '',
        phone: row.phone || '',
        birth_date: row.birth_date || '',
        joined_month: row.joined_month ? parseInt(row.joined_month, 10) : null,
        joined_year: row.joined_year ? parseInt(row.joined_year, 10) : null,
        sports: parsedSports,
        other_sports: row.other_sports || '',
        titles: row.titles || '',
        black_cap_event: row.black_cap_event || '',
        black_cap_date: row.black_cap_date || '',
        black_cap_proof: row.black_cap_proof || '',
        avatar_url: row.avatar_url || '',
        created_at: row.created_at
    };
}

function getBrazilDateParts() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(now);
    const map = {};
    parts.forEach(p => { map[p.type] = p.value; });
    return {
        year: parseInt(map.year, 10),
        month: parseInt(map.month, 10),
        day: parseInt(map.day, 10)
    };
}

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '531889065079-3upjlnedfq0enmtvajrduhcr3q9gj2tl.apps.googleusercontent.com';

app.get('/api/members/auth-config', (req, res) => {
    res.json({
        googleClientId: GOOGLE_CLIENT_ID || null
    });
});

app.get('/api/members/me', (req, res) => {
    if (!req.session || !req.session.memberId) {
        return res.json({ authenticated: false });
    }
    db.get("SELECT * FROM members WHERE id = ?", [req.session.memberId], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) {
            delete req.session.memberId;
            return res.json({ authenticated: false });
        }
        res.json({ authenticated: true, member: sanitizeMember(row) });
    });
});

app.post('/api/members/register', (req, res) => {
    const { username, email, password, full_name } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const cleanName = String(full_name || '').trim();

    if (!cleanName) return res.status(400).json({ error: 'Informe seu nome completo.' });
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
    }
    if (!cleanUser || cleanUser.length < 3) {
        return res.status(400).json({ error: 'O usuário deve ter pelo menos 3 caracteres (letras, números, . _ -).' });
    }
    if (!password || String(password).length < 6) {
        return res.status(400).json({ error: 'A senha deve ter no mínimo 6 caracteres.' });
    }

    db.get("SELECT id, email, username FROM members WHERE LOWER(email) = ? OR LOWER(username) = ?", [cleanEmail, cleanUser], (err, existing) => {
        if (err) return res.status(500).json({ error: err.message });
        if (existing) {
            if (existing.email && existing.email.toLowerCase() === cleanEmail) {
                return res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
            }
            return res.status(409).json({ error: 'Este nome de usuário já está em uso. Escolha outro.' });
        }

        const hash = bcrypt.hashSync(String(password), 10);
        db.run(
            "INSERT INTO members (username, email, password_hash, auth_provider, full_name) VALUES (?, ?, ?, 'local', ?)",
            [cleanUser, cleanEmail, hash, cleanName],
            function(insertErr) {
                if (insertErr) return res.status(500).json({ error: insertErr.message });
                const newId = this.lastID;
                req.session.memberId = newId;
                db.get("SELECT * FROM members WHERE id = ?", [newId], (err2, created) => {
                    if (err2) return res.status(500).json({ error: err2.message });
                    res.json({ success: true, member: sanitizeMember(created) });
                });
            }
        );
    });
});

app.post('/api/members/login', (req, res) => {
    const { login, password } = req.body;
    const cleanLogin = String(login || '').trim().toLowerCase();
    if (!cleanLogin || !password) {
        return res.status(400).json({ error: 'Informe seu usuário (ou e-mail) e senha.' });
    }

    db.get("SELECT * FROM members WHERE LOWER(username) = ? OR LOWER(email) = ?", [cleanLogin, cleanLogin], (err, member) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!member) {
            return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
        }
        if (!member.password_hash) {
            return res.status(401).json({ error: 'Esta conta foi criada via Google. Clique em "Continuar com Google" para entrar.' });
        }

        const valid = bcrypt.compareSync(String(password), member.password_hash);
        if (!valid) {
            return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
        }

        req.session.memberId = member.id;
        res.json({ success: true, member: sanitizeMember(member) });
    });
});

app.post('/api/members/google-auth', async (req, res) => {
    const { credential } = req.body;
    const expectedClientId = GOOGLE_CLIENT_ID;
    if (!expectedClientId) {
        return res.status(503).json({ error: 'Autenticação via Google não está configurada no servidor.' });
    }
    if (!credential) {
        return res.status(400).json({ error: 'Token do Google não recebido.' });
    }

    try {
        const https = require('https');
        const tokenInfo = await new Promise((resolve, reject) => {
            https.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, (resp) => {
                let data = '';
                resp.on('data', chunk => { data += chunk; });
                resp.on('end', () => {
                    try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
                });
            }).on('error', reject);
        });

        if (tokenInfo.error || tokenInfo.aud !== expectedClientId || tokenInfo.email_verified !== 'true') {
            return res.status(401).json({ error: 'Token do Google inválido ou expirado.' });
        }

        const googleId = String(tokenInfo.sub);
        const email = String(tokenInfo.email).toLowerCase();
        const name = String(tokenInfo.name || email.split('@')[0]);
        const picture = tokenInfo.picture || '';

        db.get("SELECT * FROM members WHERE google_id = ? OR LOWER(email) = ?", [googleId, email], (err, existing) => {
            if (err) return res.status(500).json({ error: err.message });

            if (existing) {
                const newProvider = existing.password_hash ? 'both' : 'google';
                db.run(
                    "UPDATE members SET google_id = COALESCE(google_id, ?), auth_provider = ?, avatar_url = CASE WHEN avatar_url = '' OR avatar_url IS NULL THEN ? ELSE avatar_url END, updated_at = datetime('now', 'localtime') WHERE id = ?",
                    [googleId, newProvider, picture, existing.id],
                    (updErr) => {
                        if (updErr) return res.status(500).json({ error: updErr.message });
                        req.session.memberId = existing.id;
                        db.get("SELECT * FROM members WHERE id = ?", [existing.id], (e2, updated) => {
                            if (e2) return res.status(500).json({ error: e2.message });
                            res.json({ success: true, member: sanitizeMember(updated) });
                        });
                    }
                );
            } else {
                const baseUsername = email.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'tutuba';
                const uniqueUsername = `${baseUsername}_${Date.now().toString().slice(-4)}`;
                db.run(
                    "INSERT INTO members (username, email, google_id, auth_provider, full_name, avatar_url) VALUES (?, ?, ?, 'google', ?, ?)",
                    [uniqueUsername, email, googleId, name, picture],
                    function(insErr) {
                        if (insErr) return res.status(500).json({ error: insErr.message });
                        const newId = this.lastID;
                        req.session.memberId = newId;
                        db.get("SELECT * FROM members WHERE id = ?", [newId], (e2, created) => {
                            if (e2) return res.status(500).json({ error: e2.message });
                            res.json({ success: true, member: sanitizeMember(created) });
                        });
                    }
                );
            }
        });
    } catch (err) {
        console.error('Erro no Google Auth:', err);
        res.status(500).json({ error: 'Falha ao validar login com o Google.' });
    }
});

app.post('/api/members/logout', (req, res) => {
    if (req.session) {
        delete req.session.memberId;
    }
    res.json({ success: true });
});

app.put('/api/members/profile', requireMemberAuth, (req, res) => {
    const {
        full_name,
        address,
        phone,
        birth_date,
        joined_month,
        joined_year,
        sports,
        other_sports,
        titles,
        black_cap_event,
        black_cap_date
    } = req.body;

    if (!full_name || !String(full_name).trim()) {
        return res.status(400).json({ error: 'O nome completo é obrigatório.' });
    }

    const sportsArr = Array.isArray(sports) ? sports.map(s => String(s).trim()).filter(Boolean) : [];
    const sportsJson = JSON.stringify(sportsArr);
    const cleanJoinedMonth = joined_month ? parseInt(joined_month, 10) : null;
    const cleanJoinedYear = joined_year ? parseInt(joined_year, 10) : null;

    db.run(
        `UPDATE members SET
            full_name = ?,
            address = ?,
            phone = ?,
            birth_date = ?,
            joined_month = ?,
            joined_year = ?,
            sports = ?,
            other_sports = ?,
            titles = ?,
            black_cap_event = ?,
            black_cap_date = ?,
            updated_at = datetime('now', 'localtime')
        WHERE id = ?`,
        [
            String(full_name).trim(),
            String(address || '').trim(),
            String(phone || '').trim(),
            String(birth_date || '').trim(),
            (cleanJoinedMonth >= 1 && cleanJoinedMonth <= 12) ? cleanJoinedMonth : null,
            (cleanJoinedYear >= 2010 && cleanJoinedYear <= 2100) ? cleanJoinedYear : null,
            sportsJson,
            String(other_sports || '').trim(),
            String(titles || '').trim(),
            String(black_cap_event || '').trim(),
            String(black_cap_date || '').trim(),
            req.session.memberId
        ],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            db.get("SELECT * FROM members WHERE id = ?", [req.session.memberId], (err2, updated) => {
                if (err2) return res.status(500).json({ error: err2.message });
                res.json({ success: true, member: sanitizeMember(updated) });
            });
        }
    );
});

app.post('/api/members/black-cap-proof', requireMemberAuth, (req, res) => {
    memberUpload.single('proof')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo de imagem enviado.' });

        const fileUrl = `/uploads/members/${req.file.filename}`;
        db.run(
            "UPDATE members SET black_cap_proof = ?, updated_at = datetime('now', 'localtime') WHERE id = ?",
            [fileUrl, req.session.memberId],
            function(dbErr) {
                if (dbErr) return res.status(500).json({ error: dbErr.message });
                res.json({ success: true, black_cap_proof: fileUrl });
            }
        );
    });
});

app.post('/api/members/avatar', requireMemberAuth, (req, res) => {
    memberUpload.single('avatar')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada.' });

        const fileUrl = `/uploads/members/${req.file.filename}`;
        db.run(
            "UPDATE members SET avatar_url = ?, updated_at = datetime('now', 'localtime') WHERE id = ?",
            [fileUrl, req.session.memberId],
            function(dbErr) {
                if (dbErr) return res.status(500).json({ error: dbErr.message });
                res.json({ success: true, avatar_url: fileUrl });
            }
        );
    });
});

// Public endpoint: Tutubas do Mês (aniversariantes do mês atual)
app.get('/api/public/tutubas-do-mes', (req, res) => {
    const today = getBrazilDateParts();
    const monthNames = [
        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];

    db.all("SELECT id, full_name, birth_date, joined_month, joined_year, sports, other_sports, titles, black_cap_event, black_cap_proof, avatar_url FROM members", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });

        const birthdays = [];
        (rows || []).forEach(m => {
            if (!m.birth_date || !m.full_name) return;
            const match = String(m.birth_date).match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (!match) return;

            const bYear = parseInt(match[1], 10);
            const bMonth = parseInt(match[2], 10);
            const bDay = parseInt(match[3], 10);

            if (bMonth !== today.month) return;

            const age = today.year - bYear;

            // Tempo no grupo em anos e meses
            let timeInGroup = null;
            if (m.joined_year && m.joined_month) {
                let totalMonths = (today.year - parseInt(m.joined_year, 10)) * 12 + (today.month - parseInt(m.joined_month, 10));
                if (totalMonths < 0) totalMonths = 0;
                const yrs = Math.floor(totalMonths / 12);
                const mos = totalMonths % 12;

                const parts = [];
                if (yrs > 0) parts.push(`${yrs} ${yrs === 1 ? 'ano' : 'anos'}`);
                if (mos > 0 || yrs === 0) parts.push(`${mos} ${mos === 1 ? 'mês' : 'meses'}`);
                timeInGroup = {
                    years: yrs,
                    months: mos,
                    label: parts.join(' e ')
                };
            }

            let parsedSports = [];
            try {
                parsedSports = m.sports ? (typeof m.sports === 'string' ? JSON.parse(m.sports) : m.sports) : [];
                if (!Array.isArray(parsedSports)) parsedSports = [];
            } catch (e) {
                parsedSports = [];
            }

            birthdays.push({
                id: m.id,
                full_name: m.full_name,
                avatar_url: m.avatar_url || '',
                birthday_day: bDay,
                birthday_month: bMonth,
                time_in_group: timeInGroup,
                sports: parsedSports,
                other_sports: m.other_sports || '',
                titles: m.titles || '',
                has_black_cap: Boolean(m.black_cap_event && m.black_cap_proof)
            });
        });

        birthdays.sort((a, b) => a.birthday_day - b.birthday_day);

        res.json({
            month: today.month,
            month_name: monthNames[today.month - 1],
            year: today.year,
            total_members: (rows || []).length,
            birthdays
        });
    });
});

// Admin endpoints: Gestão de Membros Cadastrados
app.get('/api/admin/members', requireAuth, (req, res) => {
    const search = String(req.query.search || '').trim().toLowerCase();
    db.all("SELECT * FROM members", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        let list = (rows || []).map(sanitizeMember);
        if (search) {
            list = list.filter(m =>
                (m.full_name || '').toLowerCase().includes(search) ||
                (m.email || '').toLowerCase().includes(search) ||
                (m.username || '').toLowerCase().includes(search) ||
                (m.phone || '').toLowerCase().includes(search)
            );
        }
        list.sort((a, b) => {
            const nameA = (a.full_name || a.username || a.email || '').trim().toLowerCase();
            const nameB = (b.full_name || b.username || b.email || '').trim().toLowerCase();
            return nameA.localeCompare(nameB, 'pt-BR');
        });
        res.json(list);
    });
});

app.get('/api/admin/members/:id', requireAuth, (req, res) => {
    db.get("SELECT * FROM members WHERE id = ?", [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Membro não encontrado.' });
        res.json(sanitizeMember(row));
    });
});

app.delete('/api/admin/members/:id', requireAuth, (req, res) => {
    db.run("DELETE FROM members WHERE id = ?", [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(404).json({ error: 'Membro não encontrado.' });
        res.json({ deleted: true });
    });
});
process.on('uncaughtException',  (err)    => console.error('[CRASH] uncaughtException:', err));
process.on('unhandledRejection', (reason) => console.error('[CRASH] unhandledRejection:', reason));

// ─── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
    try {
        const { runAutoSyncIfPending } = require('./sync_production_db');
        runAutoSyncIfPending(db);
    } catch (e) {
        console.warn('Erro ao verificar auto sync:', e.message);
    }
});
