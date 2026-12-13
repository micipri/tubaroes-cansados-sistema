const API_URL = '/api';

// ── Mobile Sidebar ────────────────────────────────────────────
window.toggleSidebar = function() {
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    const btn     = document.getElementById('hamburger-btn');
    if (!sidebar) return;
    const isOpen = sidebar.classList.toggle('open');
    if (overlay) overlay.classList.toggle('active', isOpen);
    if (btn) btn.innerHTML = isOpen ? '<i class="ri-close-line"></i>' : '<i class="ri-menu-line"></i>';
};

window.closeSidebar = function() {
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    const btn     = document.getElementById('hamburger-btn');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
    if (btn) btn.innerHTML = '<i class="ri-menu-line"></i>';
};

// ── Global State ──────────────────────────────────────────────
let currentAthletes = [];
let videoStream = null;

// ── Auth Check on Load ────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
    document.querySelectorAll('.nav-links li').forEach(link => {
        link.addEventListener('click', () => { if (window.innerWidth <= 768) window.closeSidebar(); });
    });

    try {
        const res = await fetch('/auth/me', { credentials: 'include' });
        if (!res.ok) { window.location.href = '/admin/login.html'; return; }
        const me = await res.json();

        document.getElementById('user-info').textContent = `👤 ${me.username}`;

        // Show users tab only for master admin
        if (me.isMaster) {
            document.getElementById('nav-users').style.display = '';
        }

        // Logout button
        document.getElementById('btn-logout').addEventListener('click', async () => {
            await fetch('/auth/logout', { method: 'POST', credentials: 'include' });
            window.location.href = '/admin/login.html';
        });

        // Set default date in date inputs
        const today = new Date().toISOString().split('T')[0];
        document.querySelectorAll('input[type="date"]').forEach(el => el.value = today);

        // Init Dashboard
        loadDashboard();

        // Setup Event Listeners
        setupEventListeners();

    } catch (e) {
        window.location.href = '/admin/login.html';
    }
});

// Formatters
const formatCurrency = (val) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const formatCpf = (cpf) => {
    const clean = String(cpf || '').replace(/\D/g, '');
    if (clean.length !== 11) return cpf || '—';
    return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
};

const formatPhone = (phone) => {
    const clean = String(phone || '').replace(/\D/g, '');
    if (clean.length === 11) return clean.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
    if (clean.length === 10) return clean.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
    return phone || '—';
};

const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
        const [datePart, timePart] = dateStr.split(' ');
        const [y, m, d] = datePart.split('-');
        if (!y || !m || !d) return dateStr;
        return timePart ? `${d}/${m}/${y} ${timePart.slice(0, 5)}` : `${d}/${m}/${y}`;
    } catch {
        return dateStr;
    }
};

// ── Navigation ────────────────────────────────────────────────
document.querySelectorAll('.nav-links li').forEach(link => {
    link.addEventListener('click', () => {
        document.querySelectorAll('.nav-links li').forEach(l => l.classList.remove('active'));
        link.classList.add('active');
        document.getElementById('page-title').textContent = link.textContent.trim();
        document.querySelectorAll('.page-section').forEach(s => s.classList.add('hidden'));

        const target = link.getAttribute('data-target');
        const targetSection = document.getElementById(target);
        if (targetSection) {
            targetSection.classList.remove('hidden');
            loadSectionData(target);
        }
    });
});

function loadSectionData(section) {
    // Stop camera stream if moving away from checkin
    if (section !== 'checkin' && videoStream) {
        videoStream.getTracks().forEach(track => track.stop());
        videoStream = null;
    }

    if (section === 'dashboard') loadDashboard();
    else if (section === 'athletes') loadAthletes();
    else if (section === 'members') loadMembers();
    else if (section === 'checkin') loadCheckinStation();
    else if (section === 'assessorias') { loadAssessorias(); loadCoupons(); }
    else if (section === 'store') loadStoreProducts();
    else if (section === 'costs') loadCosts();
    else if (section === 'sponsors') loadSponsors();
    else if (section === 'users') loadUsers();
}

// ── Fetch Wrappers ────────────────────────────────────────────
async function fetchData(endpoint) {
    const res = await fetch(`${API_URL}/${endpoint}`, { credentials: 'include' });
    if (res.status === 401) { window.location.href = '/admin/login.html'; return null; }
    return res.json();
}

async function postData(endpoint, data) {
    const res = await fetch(`${API_URL}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data)
    });
    return res.json();
}

async function putData(endpoint, data) {
    const res = await fetch(`${API_URL}/${endpoint}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data)
    });
    return res.json();
}

async function deleteData(endpoint, id) {
    const res = await fetch(`${API_URL}/${endpoint}/${id}`, { method: 'DELETE', credentials: 'include' });
    return res.json();
}

// ═══════════════════════════════════════════════════════════════
// 1. DASHBOARD & FINANCEIRO INTEGRADO
// ═══════════════════════════════════════════════════════════════
async function loadDashboard() {
    const data = await fetchData('summary');
    if (!data) return;

    // Database Status Badge
    if (data.database_label) {
        const badge = document.getElementById('db-status-badge');
        const badgeText = document.getElementById('db-status-text');
        if (badge && badgeText) {
            badgeText.textContent = data.database_label;
            if (data.database_type === 'supabase') {
                badge.style.background = 'rgba(34, 197, 94, 0.15)';
                badge.style.borderColor = 'rgba(34, 197, 94, 0.4)';
                badge.style.color = '#4ade80';
            } else {
                badge.style.background = 'rgba(56, 189, 248, 0.12)';
                badge.style.borderColor = 'rgba(56, 189, 248, 0.3)';
                badge.style.color = '#38bdf8';
            }
        }
    }

    // Top Cards
    const elTotalAthletes = document.getElementById('stat-total-athletes-count');
    const elTotalAthletesSub = document.getElementById('stat-total-athletes-sub');
    if (elTotalAthletes) {
        elTotalAthletes.textContent = data.athletes ? data.athletes.total_count : 0;
    }
    if (elTotalAthletesSub && data.athletes) {
        elTotalAthletesSub.textContent = `${data.athletes.confirmed_count} confirmadas • ${data.athletes.pending_count} pendentes`;
    }

    document.getElementById('total-income').textContent = formatCurrency(data.total_income);

    const pixAmountEl = document.getElementById('stat-pix-amount');
    const pixCountEl = document.getElementById('stat-pix-count');
    if (pixAmountEl) pixAmountEl.textContent = formatCurrency(data.athletes ? data.athletes.pix_amount : 0);
    if (pixCountEl && data.athletes) {
        if (data.athletes.pix_pending_count > 0) {
            pixCountEl.textContent = `${data.athletes.pix_count} confirmado(s) • ${data.athletes.pix_pending_count} pendente(s)`;
        } else {
            pixCountEl.textContent = `${data.athletes.pix_count} atleta(s) confirmados`;
        }
    }

    const cardAmountEl = document.getElementById('stat-card-amount');
    const cardCountEl = document.getElementById('stat-card-count');
    if (cardAmountEl) cardAmountEl.textContent = formatCurrency(data.athletes ? data.athletes.card_amount : 0);
    if (cardCountEl && data.athletes) {
        if (data.athletes.card_pending_count > 0) {
            cardCountEl.textContent = `${data.athletes.card_count} confirmado(s) • ${data.athletes.card_pending_count} pendente(s)`;
        } else {
            cardCountEl.textContent = `${data.athletes.card_count} atleta(s) confirmados`;
        }
    }

    const totalBalance = data.total_balance || 0;
    const balanceEl = document.getElementById('total-balance');
    if (balanceEl) {
        balanceEl.textContent = formatCurrency(totalBalance);
        balanceEl.style.color = totalBalance >= 0 ? '#38bdf8' : '#ef4444';
    }

    // Secondary KPIs
    if (data.athletes) {
        const elPendingAmt = document.getElementById('stat-pending-amount');
        const elPendingCnt = document.getElementById('stat-pending-count');
        if (elPendingAmt) elPendingAmt.textContent = formatCurrency(data.athletes.pending_amount);
        if (elPendingCnt) elPendingCnt.textContent = `${data.athletes.pending_count} aguardando pagamento`;

        const elCheckinCnt = document.getElementById('stat-checkin-count');
        const elCheckinRatio = document.getElementById('stat-checkin-ratio');
        if (elCheckinCnt) elCheckinCnt.textContent = `${data.athletes.checkin_count} atletas`;
        const checkinRatio = data.athletes.confirmed_count > 0 
            ? Math.round((data.athletes.checkin_count / data.athletes.confirmed_count) * 100) 
            : 0;
        if (elCheckinRatio) elCheckinRatio.textContent = `${checkinRatio}% dos confirmados`;
    }

    const eventCostsVal = (data.expenses && data.expenses.event_costs) || (data.costs && data.costs.event_costs) || 0;
    const sponsorsVal = (data.income && data.income.sponsors) || (data.sponsors && data.sponsors.total_amount) || 0;

    const elTotalExpenses = document.getElementById('total-expenses');
    if (elTotalExpenses) elTotalExpenses.textContent = formatCurrency(data.total_expenses);

    const elCostsDetail = document.getElementById('stat-costs-detail');
    if (elCostsDetail) elCostsDetail.textContent = `${formatCurrency(eventCostsVal)} em despesas`;

    const elSponsorsAmount = document.getElementById('stat-sponsors-amount');
    if (elSponsorsAmount) elSponsorsAmount.textContent = formatCurrency(sponsorsVal);

    // Categories breakdown
    const catList = document.getElementById('categories-breakdown');
    if (catList) {
        catList.innerHTML = '';
        const categories = (data.athletes && data.athletes.categories) || {};
        const catKeys = Object.keys(categories);

        if (catKeys.length === 0) {
            catList.innerHTML = '<li style="color:var(--text-secondary); text-align:center;">Nenhuma inscrição realizada ainda.</li>';
        } else {
            catKeys.forEach(catName => {
                const item = categories[catName];
                const li = document.createElement('li');
                li.innerHTML = `
                    <div>
                        <strong>${catName}</strong><br>
                        <small style="color:var(--text-secondary);">${item.confirmed} confirmados de ${item.total} inscritos</small>
                    </div>
                    <strong style="color:var(--gold);">${formatCurrency(item.revenue)}</strong>
                `;
                catList.appendChild(li);
            });
        }
    }

    // General Summary
    if (data.athletes) {
        const elFbConfirmed = document.getElementById('fb-confirmed');
        const elFbPix = document.getElementById('fb-pix');
        const elFbCard = document.getElementById('fb-card');
        if (elFbConfirmed) elFbConfirmed.textContent = formatCurrency(data.athletes.confirmed_amount);
        if (elFbPix) elFbPix.textContent = formatCurrency(data.athletes.pix_amount);
        if (elFbCard) elFbCard.textContent = formatCurrency(data.athletes.card_amount);
    }
    const elFbSponsors = document.getElementById('fb-sponsors');
    if (elFbSponsors) elFbSponsors.textContent = formatCurrency(sponsorsVal);

    const elFbExpenses = document.getElementById('fb-expenses');
    if (elFbExpenses) elFbExpenses.textContent = `- ${formatCurrency(data.total_expenses)}`;

    const elFbBalance = document.getElementById('fb-balance');
    if (elFbBalance) elFbBalance.textContent = formatCurrency(data.total_balance);

    // Carregar Indicadores de Vagas (50 por prova)
    try {
        const vacRes = await fetch('/api/public/race-vacancies');
        if (vacRes.ok) {
            const vacData = await vacRes.json();
            if (vacData['2 km']) {
                const reg2k = vacData['2 km'].registered;
                const lim2k = vacData['2 km'].limit;
                const pct2k = Math.min(100, Math.round((reg2k / lim2k) * 100));
                const badge2k = document.getElementById('admin-vac-badge-2k');
                const bar2k = document.getElementById('admin-vac-bar-2k');
                const promoInfo2k = document.getElementById('admin-promo-info-2k');

                if (badge2k) {
                    badge2k.textContent = `${reg2k} / ${lim2k} vagas (${Math.max(0, lim2k - reg2k)} restantes)`;
                    if (reg2k >= lim2k) {
                        badge2k.style.background = 'rgba(239, 68, 68, 0.2)';
                        badge2k.style.color = '#f87171';
                        badge2k.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                        badge2k.textContent = `ESGOTADO (${reg2k}/${lim2k})`;
                    }
                }
                if (bar2k) {
                    bar2k.style.width = `${pct2k}%`;
                    if (reg2k >= lim2k) bar2k.style.background = '#ef4444';
                }
                if (promoInfo2k && vacData['2 km'].promo) {
                    const pr = vacData['2 km'].promo;
                    if (pr.is_sold_out) {
                        promoInfo2k.innerHTML = `<span style="color:#f87171;"><i class="ri-checkbox-circle-fill"></i> Lote Promo Esgotado (${pr.registered}/${pr.limit}) — Regulares Liberadas</span>`;
                    } else {
                        promoInfo2k.innerHTML = `<span style="color:#fbbf24;"><i class="ri-flashlight-fill"></i> Lote Promo Ativo: ${pr.registered}/${pr.limit} vagas (${pr.available} restantes)</span>`;
                    }
                }
            }
            if (vacData['elis_2k']) {
                const regElis = vacData['elis_2k'].registered;
                const limElis = vacData['elis_2k'].limit;
                const pctElis = Math.min(100, Math.round((regElis / limElis) * 100));
                const badgeElis = document.getElementById('admin-vac-badge-elis');
                const barElis = document.getElementById('admin-vac-bar-elis');

                if (badgeElis) {
                    badgeElis.textContent = `${regElis} / ${limElis} vagas (${Math.max(0, limElis - regElis)} restantes)`;
                    if (regElis >= limElis) {
                        badgeElis.style.background = 'rgba(239, 68, 68, 0.2)';
                        badgeElis.style.color = '#f87171';
                        badgeElis.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                        badgeElis.textContent = `ESGOTADO (${regElis}/${limElis})`;
                    }
                }
                if (barElis) {
                    barElis.style.width = `${pctElis}%`;
                    if (regElis >= limElis) barElis.style.background = '#ef4444';
                }
            }
            if (vacData['1 km']) {
                const reg1k = vacData['1 km'].registered;
                const lim1k = vacData['1 km'].limit;
                const pct1k = Math.min(100, Math.round((reg1k / lim1k) * 100));
                const badge1k = document.getElementById('admin-vac-badge-1k');
                const bar1k = document.getElementById('admin-vac-bar-1k');
                const promoInfo1k = document.getElementById('admin-promo-info-1k');

                if (badge1k) {
                    badge1k.textContent = `${reg1k} / ${lim1k} vagas (${Math.max(0, lim1k - reg1k)} restantes)`;
                    if (reg1k >= lim1k) {
                        badge1k.style.background = 'rgba(239, 68, 68, 0.2)';
                        badge1k.style.color = '#f87171';
                        badge1k.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                        badge1k.textContent = `ESGOTADO (${reg1k}/${lim1k})`;
                    }
                }
                if (bar1k) {
                    bar1k.style.width = `${pct1k}%`;
                    if (reg1k >= lim1k) bar1k.style.background = '#ef4444';
                }
                if (promoInfo1k && vacData['1 km'].promo) {
                    const pr = vacData['1 km'].promo;
                    if (pr.is_sold_out) {
                        promoInfo1k.innerHTML = `<span style="color:#f87171;"><i class="ri-checkbox-circle-fill"></i> Lote Promo Esgotado (${pr.registered}/${pr.limit}) — Regulares Liberadas</span>`;
                    } else {
                        promoInfo1k.innerHTML = `<span style="color:#fbbf24;"><i class="ri-flashlight-fill"></i> Lote Promo Ativo: ${pr.registered}/${pr.limit} vagas (${pr.available} restantes)</span>`;
                    }
                }
            }
            if (vacData['kids']) {
                const regKids = vacData['kids'].registered;
                const limKids = vacData['kids'].limit;
                const pctKids = Math.min(100, Math.round((regKids / limKids) * 100));
                const badgeKids = document.getElementById('admin-vac-badge-kids');
                const barKids = document.getElementById('admin-vac-bar-kids');

                if (badgeKids) {
                    badgeKids.textContent = `${regKids} / ${limKids} vagas (${Math.max(0, limKids - regKids)} restantes)`;
                    if (regKids >= limKids) {
                        badgeKids.style.background = 'rgba(239, 68, 68, 0.2)';
                        badgeKids.style.color = '#f87171';
                        badgeKids.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                        badgeKids.textContent = `ESGOTADO (${regKids}/${limKids})`;
                    }
                }
                if (barKids) {
                    barKids.style.width = `${pctKids}%`;
                    if (regKids >= limKids) barKids.style.background = '#ef4444';
                }
            }
        }
    } catch (e) {
        console.warn('Erro ao carregar dados de vagas:', e);
    }
}


// ═══════════════════════════════════════════════════════════════
// 2. GESTÃO DE ATLETAS INSCRITOS
// ═══════════════════════════════════════════════════════════════
async function loadAthletes() {
    const search = document.getElementById('athletes-search').value.trim();
    const status = document.getElementById('filter-athlete-status').value;
    const checkin = document.getElementById('filter-athlete-checkin').value;

    let query = `athletes?search=${encodeURIComponent(search)}&status=${status}&checkin=${checkin}`;
    const athletes = await fetchData(query);
    if (!athletes) return;

    currentAthletes = athletes;
    document.getElementById('athletes-count-total').textContent = athletes.length;

    const tbody = document.getElementById('table-athletes');
    tbody.innerHTML = '';

    if (athletes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum atleta encontrado com os filtros atuais.</td></tr>`;
        return;
    }

    athletes.forEach(a => {
        const tr = document.createElement('tr');
        
        // Status Badge
        const isConfirmed = a.payment_status === 'Confirmado';
        const statusBadge = isConfirmed
            ? `<span class="badge-status confirmed"><i class="ri-checkbox-circle-fill"></i> ${a.payment_method || 'Pago'}</span>`
            : `<span class="badge-status pending"><i class="ri-time-line"></i> Pendente</span>`;

        // Checkin Badge
        const checkinBadge = a.checkin_status === 1
            ? `<span class="badge-checkin-ok"><i class="ri-check-line"></i> Realizado</span>`
            : `<span class="badge-checkin-no">Não</span>`;

        tr.innerHTML = `
            <td>#${a.id}</td>
            <td>
                <button type="button" class="athlete-name-btn" onclick="openAthleteModal(${a.id})" title="Clique para abrir todos os dados e confirmar pagamento">
                    <i class="ri-eye-line"></i> <span>${a.name}</span>
                </button>
            </td>
            <td>${formatCpf(a.cpf)}</td>
            <td>
                <div>${a.category}</div>
                ${(a.team_name || a.assessoria_name) ? `<small style="color:#38bdf8;">Equipe: <strong>${escapeHtml(a.team_name || a.assessoria_name)}</strong></small>` : `<small style="color:var(--text-secondary);">Sem equipe definida</small>`}
            </td>
            <td><strong style="color: #fbbf24;">${a.tshirt_size || '—'}</strong></td>
            <td><strong>${formatCurrency(a.price)}</strong></td>
            <td>${statusBadge}</td>
            <td>${checkinBadge}</td>
            <td>
                <div style="display:flex; gap: 6px;">
                    <button type="button" class="btn btn-primary" onclick="openAthleteModal(${a.id})" style="padding: 4px 8px; font-size: 0.8rem;" title="Ver ficha e opções de pagamento">
                        <i class="ri-folder-user-line"></i> Ficha
                    </button>
                    <button type="button" class="btn" onclick="openAthleteEmailModal(${a.id})" style="background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.4); color: #38bdf8; padding: 4px 8px; font-size: 0.8rem;" title="Responder por E-mail">
                        <i class="ri-mail-send-line"></i>
                    </button>
                    <button type="button" class="btn-icon btn-danger" onclick="deleteAthleteHandler(${a.id})" title="Excluir atleta">
                        <i class="ri-delete-bin-line"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// Open Athlete Full View & Payment Confirmation Modal
async function openAthleteModal(athleteId) {
    const a = await fetchData(`athletes/${athleteId}`);
    if (!a) return;

    const isConfirmed = a.payment_status === 'Confirmado';

    let storeItems = [];
    try {
        if (a.store_items) {
            storeItems = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
        }
    } catch (e) {
        storeItems = [];
    }

    const totalToPay = (parseFloat(a.total_amount) > 0 ? parseFloat(a.total_amount) : (parseFloat(a.price) || 0));

    const modalHTML = `
        <div class="athlete-modal-container">
            <div class="athlete-modal-header">
                <div>
                    <h2 style="font-size: 1.4rem; color: #fff; margin-bottom: 2px;">${a.name}</h2>
                    <span style="font-size: 0.85rem; color: var(--text-secondary);">ID #${a.id} • Inscrito em ${formatDate(a.created_at)}</span>
                </div>
                <div>
                    ${isConfirmed 
                        ? `<span class="badge-status confirmed" style="font-size:0.9rem; padding: 6px 14px;"><i class="ri-checkbox-circle-fill"></i> PAGO VIA ${a.payment_method ? a.payment_method.toUpperCase() : 'CONFIRMADO'}</span>`
                        : `<span class="badge-status pending" style="font-size:0.9rem; padding: 6px 14px;"><i class="ri-time-line"></i> PAGAMENTO PENDENTE</span>`
                    }
                </div>
            </div>

            <div class="athlete-info-grid">
                <div class="info-field">
                    <label>CPF</label>
                    <div class="val">${formatCpf(a.cpf)}</div>
                </div>
                <div class="info-field">
                    <label>WhatsApp / Celular</label>
                    <div class="val">
                        <a href="https://wa.me/55${String(a.phone).replace(/\D/g, '')}" target="_blank" style="color: #34d399; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                            <i class="ri-whatsapp-line"></i> ${formatPhone(a.phone)}
                        </a>
                    </div>
                </div>
                <div class="info-field">
                    <label>E-mail</label>
                    <div class="val">${a.email}</div>
                </div>
                <div class="info-field">
                    <label>Nascimento / Gênero</label>
                    <div class="val">${formatDate(a.birth_date)} (${a.gender || 'Não informado'})</div>
                </div>
                <div class="info-field">
                    <label>Modalidade de Prova</label>
                    <div class="val" style="color: #38bdf8;">${a.category}</div>
                </div>
                <div class="info-field">
                    <label>Tamanho da Camisa</label>
                    <div class="val" style="color: var(--gold); font-size: 1.05rem;">${a.tshirt_size || '—'}</div>
                </div>
                ${a.assessoria_name ? `
                <div class="info-field">
                    <label>Assessoria Esportiva</label>
                    <div class="val">${a.assessoria_name} ${a.coupon_code ? `(Cupom: <strong>${a.coupon_code}</strong>)` : ''}</div>
                </div>` : ''}
                <div class="info-field" style="grid-column: 1 / -1; background: rgba(56, 189, 248, 0.08); padding: 12px; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.25);">
                    <label style="color: #38bdf8;"><i class="ri-team-line"></i> Equipe do Atleta (Editável)</label>
                    <div style="display: flex; gap: 8px; margin-top: 6px; align-items: center; flex-wrap: wrap;">
                        <input type="text" id="athlete-team-input" value="${escapeHtml(a.team_name || a.assessoria_name || '')}" placeholder="Digite o nome da equipe (ex: Tubarões Cansados, Avulso...)" style="flex: 1; min-width: 200px; padding: 8px 12px; border-radius: 6px; background: rgba(0,0,0,0.4); border: 1px solid rgba(255,255,255,0.2); color: #fff; font-size: 0.92rem;">
                        <button type="button" class="btn btn-primary" onclick="saveAthleteTeamHandler(${a.id}, this)" style="padding: 8px 16px; font-size: 0.85rem; white-space: nowrap;">
                            <i class="ri-save-line"></i> Salvar Equipe
                        </button>
                    </div>
                </div>
                ${a.responsible_name ? `
                <div class="info-field" style="grid-column: 1 / -1; background: rgba(245, 158, 11, 0.08); padding: 12px; border-radius: 8px; border: 1px solid rgba(245, 158, 11, 0.25);">
                    <label style="color: var(--gold);"><i class="ri-parent-fill"></i> Responsável Legal (Atleta Menor / Kids)</label>
                    <div class="val" style="margin-top: 4px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; font-size: 0.9rem;">
                        <div><strong>Nome:</strong> ${escapeHtml(a.responsible_name)}</div>
                        <div><strong>CPF:</strong> ${formatCpf(a.responsible_cpf)}</div>
                        <div><strong>WhatsApp:</strong> ${formatPhone(a.responsible_phone)}</div>
                        <div><strong>E-mail:</strong> ${escapeHtml(a.responsible_email || '—')}</div>
                        <div><strong>Nascimento:</strong> ${formatDate(a.responsible_birth)}</div>
                    </div>
                </div>` : ''}
                <div class="info-field">
                    <label>Valor Inscrição / Total</label>
                    <div class="val" style="color: var(--gold); font-size: 1.25rem; font-weight: 800;">${formatCurrency(totalToPay)}</div>
                    ${parseFloat(a.store_amount) > 0 ? `<small style="color: var(--text-secondary); font-size: 0.78rem;">(Inscrição: ${formatCurrency(a.price)} + Loja: ${formatCurrency(a.store_amount)})</small>` : ''}
                </div>
                <div class="info-field">
                    <label>Contato de Emergência</label>
                    <div class="val">${a.emergency_contact_name || '—'} ${a.emergency_contact_phone ? `(${formatPhone(a.emergency_contact_phone)})` : ''}</div>
                </div>
                <div class="info-field">
                    <label>Check-in da Prova</label>
                    <div class="val">${a.checkin_status === 1 ? `<span style="color:#38bdf8;">✓ Realizado (${formatDate(a.checkin_date)})</span>` : 'Pendente (kit ainda não retirado)'}</div>
                </div>
                ${storeItems && storeItems.length > 0 ? `
                <div class="info-field" style="grid-column: 1 / -1; background: rgba(2, 132, 199, 0.08); padding: 12px; border-radius: 8px; border: 1px solid rgba(2, 132, 199, 0.25);">
                    <label style="color: #38bdf8;"><i class="ri-shopping-bag-3-fill"></i> Produtos Extras Comprados na Loja (${storeItems.length})</label>
                    <div class="val" style="margin-top: 6px; display: flex; flex-direction: column; gap: 4px;">
                        ${storeItems.map(it => `
                            <div style="display: flex; justify-content: space-between; font-size: 0.9rem;">
                                <span>• <strong>${it.quantity}x</strong> ${it.name}</span>
                                <span style="color: var(--gold);">${formatCurrency(it.subtotal || (it.unit_price * it.quantity))}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>` : ''}
                ${a.medical_notes ? `
                <div class="info-field" style="grid-column: 1 / -1;">
                    <label>Observações Médicas / Alergias</label>
                    <div class="val" style="color: #fca5a5; font-size: 0.9rem;">${a.medical_notes}</div>
                </div>` : ''}
            </div>

            <!-- PAYMENT CONFIRMATION SECTION -->
            <div style="margin-top: 5px;">
                ${!isConfirmed ? `
                    <div class="payment-action-box">
                        <h4 style="color: #fbbf24; font-size: 1.1rem; margin-bottom: 6px;">
                            <i class="ri-secure-payment-line"></i> Confirmar Pagamento do Atleta
                        </h4>
                        <p style="color: var(--text-secondary); font-size: 0.88rem; margin-bottom: 1rem;">
                            Ao confirmar o pagamento, a inscrição será validada e o valor total de <strong>${formatCurrency(totalToPay)}</strong> será contabilizado imediatamente no financeiro do evento.
                        </p>
                        <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
                            <button type="button" class="btn btn-pix" onclick="confirmPaymentHandler(${a.id}, 'Pix', ${totalToPay})" style="padding: 12px 28px; font-size: 1rem; font-weight: 800; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff;">
                                <i class="ri-checkbox-circle-fill"></i> Confirmar Pagamento PIX (${formatCurrency(totalToPay)})
                            </button>
                            <button type="button" class="btn" onclick="openAthleteEmailModal(${a.id})" style="padding: 12px 24px; font-size: 1rem; font-weight: 800; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); color: #fff; border: 1px solid #38bdf8; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 15px rgba(2, 132, 199, 0.35);">
                                <i class="ri-mail-send-line" style="font-size: 1.2rem;"></i> Responder por E-mail
                            </button>
                        </div>
                    </div>
                ` : `
                    <div class="payment-confirmed-box">
                        <div style="display: flex; align-items: center; justify-content: center; gap: 8px; color: #34d399; font-weight: 800; font-size: 1.1rem; margin-bottom: 4px;">
                            <i class="ri-checkbox-circle-fill" style="font-size: 1.4rem;"></i> Pagamento Confirmado via ${a.payment_method ? a.payment_method.toUpperCase() : 'SISTEMA'}
                        </div>
                        <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 12px;">
                            Confirmado em ${formatDate(a.payment_date)} ${a.confirmed_by ? `por <strong>${a.confirmed_by}</strong>` : ''} • Total: <strong>${formatCurrency(totalToPay)}</strong>.
                        </p>
                        <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
                            <button type="button" class="btn" onclick="openAthleteEmailModal(${a.id})" style="padding: 10px 22px; font-size: 0.95rem; font-weight: 800; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); color: #fff; border: 1px solid #38bdf8; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 15px rgba(2, 132, 199, 0.35);">
                                <i class="ri-mail-send-line" style="font-size: 1.15rem;"></i> Responder por E-mail
                            </button>
                            <button type="button" class="btn" onclick="cancelPaymentHandler(${a.id})" style="background: rgba(239,68,68,0.15); border: 1px solid rgba(239,68,68,0.3); color: #f87171; padding: 8px 16px; border-radius: 8px; font-size: 0.85rem;">
                                <i class="ri-close-circle-line"></i> Reverter para Pendente
                            </button>
                            <button type="button" class="btn btn-primary" onclick="goToAthleteCheckin(${a.id})" style="padding: 8px 18px; font-size: 0.85rem;">
                                <i class="ri-qr-scan-line"></i> Fazer Check-in Agora
                            </button>
                        </div>
                    </div>
                `}
            </div>
        </div>
    `;

    createModal(`Ficha da Inscrição #${a.id}`, modalHTML, null, false);
}

// Save Athlete Team Name Action
window.saveAthleteTeamHandler = async function(athleteId, btn) {
    const input = document.getElementById('athlete-team-input');
    if (!input) return;
    const teamName = input.value.trim();
    const origText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Salvando...';

    try {
        const res = await putData(`athletes/${athleteId}`, { team_name: teamName });
        if (res.error) {
            alert('Erro ao salvar equipe: ' + res.error);
            btn.innerHTML = origText;
            btn.disabled = false;
            return;
        }
        btn.innerHTML = '✓ Salvo!';
        btn.style.background = '#10b981';
        loadAthletes();
        setTimeout(() => {
            btn.innerHTML = origText;
            btn.style.background = '';
            btn.disabled = false;
        }, 1800);
    } catch (err) {
        alert('Erro ao salvar equipe: ' + err.message);
        btn.innerHTML = origText;
        btn.disabled = false;
    }
};

// Confirm Payment Action
window.confirmPaymentHandler = async function(athleteId, method, price) {
    if (!confirm(`Confirma o recebimento de ${formatCurrency(price)} via ${method} para este atleta?`)) return;

    try {
        const res = await putData(`athletes/${athleteId}/confirm-payment`, {
            payment_method: method,
            price: price
        });

        if (res.error) {
            alert(`Erro: ${res.error}`);
            return;
        }

        // Close modal
        closeActiveModal();

        // Refresh views
        loadAthletes();
        loadDashboard();

        alert(`✓ Pagamento via ${method} confirmado com sucesso! Valor contabilizado no Financeiro.`);
        if (confirm(`Deseja abrir a janela para responder ao atleta por e-mail agora?`)) {
            openAthleteEmailModal(athleteId);
        }
    } catch (err) {
        alert('Erro ao confirmar pagamento: ' + err.message);
    }
};

// Cancel Payment Action
window.cancelPaymentHandler = async function(athleteId) {
    if (!confirm('Deseja realmente reverter este pagamento para Pendente? O valor será removido do total financeiro arrecadado.')) return;

    try {
        await putData(`athletes/${athleteId}/cancel-payment`, {});
        closeActiveModal();
        loadAthletes();
        loadDashboard();
    } catch (err) {
        alert('Erro ao cancelar pagamento: ' + err.message);
    }
};

// Delete Athlete Action
window.deleteAthleteHandler = async function(athleteId) {
    if (!confirm('Tem certeza de que deseja excluir permanentemente a inscrição deste atleta?')) return;

    try {
        await deleteData('athletes', athleteId);
        loadAthletes();
        loadDashboard();
    } catch (err) {
        alert('Erro ao excluir: ' + err.message);
    }
};

// Go to check-in
window.goToAthleteCheckin = function(athleteId) {
    closeActiveModal();
    // Switch to check-in tab
    const tabCheckin = document.querySelector('.nav-links li[data-target="checkin"]');
    if (tabCheckin) tabCheckin.click();

    setTimeout(() => {
        selectAthleteForCheckin(athleteId);
    }, 200);
};

// ═══════════════════════════════════════════════════════════════
// RESPONDER POR E-MAIL AO ATLETA (CONFIRMAÇÃO DE INSCRIÇÃO)
// ═══════════════════════════════════════════════════════════════

function buildAthleteEmailText(a) {
    const totalToPay = (parseFloat(a.total_amount) > 0 ? parseFloat(a.total_amount) : (parseFloat(a.price) || 0));

    let storeItems = [];
    try {
        if (a.store_items) {
            storeItems = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
        }
    } catch (e) {
        storeItems = [];
    }

    let storeSection = '';
    if (storeItems && storeItems.length > 0) {
        storeSection = '\nITENS EXTRAS ADQUIRIDOS NA LOJA:\n' + storeItems.map(it => `• ${it.quantity}x ${it.name} - ${formatCurrency(it.subtotal || (it.unit_price * it.quantity))}`).join('\n') + '\n';
    }

    let assessoriaLine = a.assessoria_name ? `• Assessoria Esportiva: ${a.assessoria_name}${a.coupon_code ? ` (Cupom: ${a.coupon_code})` : ''}\n` : '';
    let respLines = a.responsible_name ? `• Responsável Legal: ${a.responsible_name} (CPF: ${formatCpf(a.responsible_cpf)}, WhatsApp: ${formatPhone(a.responsible_phone)})\n` : '';
    let medLines = a.medical_notes ? `• Observações Médicas / Alergias: ${a.medical_notes}\n` : '';

    return `Olá, ${a.name}! 🦈

Temos a alegria de informar que a sua inscrição para a INVASÃO VIX - 10 ANOS DOS TUBARÕES CANSADOS está CONFIRMADA com sucesso!

Agradecemos imensamente pela sua participação e por celebrar conosco esta marca histórica de 10 anos de superação, união e paixão pelas águas abertas. Estamos preparando um evento inesquecível!

Confira abaixo o resumo completo da sua inscrição:
==================================================
DADOS DA PROVA & PAGAMENTO:
• Prova / Modalidade: ${a.category}
• Tamanho da Camisa Oficial: ${a.tshirt_size || '—'}
• Valor Total Pago: ${formatCurrency(totalToPay)}${parseFloat(a.store_amount) > 0 ? ` (Inscrição: ${formatCurrency(a.price)} + Produtos Loja: ${formatCurrency(a.store_amount)})` : ''}
• Forma de Pagamento: ${a.payment_method ? a.payment_method.toUpperCase() : 'PIX'}
• Status: INSCRIÇÃO E PAGAMENTO CONFIRMADOS ✓
${storeSection}
DADOS CADASTRAIS FORNECIDOS:
• Nome Completo: ${a.name}
• CPF: ${formatCpf(a.cpf)}
• Data de Nascimento: ${formatDate(a.birth_date)} (${a.gender || 'Gênero não informado'})
• Telefone / WhatsApp: ${formatPhone(a.phone)}
• E-mail: ${a.email}
${assessoriaLine}${respLines}• Contato de Emergência: ${a.emergency_contact_name || 'Não informado'} ${a.emergency_contact_phone ? `(${formatPhone(a.emergency_contact_phone)})` : ''}
${medLines}==================================================

INFORMAÇÕES IMPORTANTES DO EVENTO:
• Local do Evento: Perto da Guarderia (o ponto de encontro exato e detalhes técnicos serão divulgados nos canais oficiais mais próximo ao evento).
• Retirada do Kit: Em breve divulgaremos no grupo e em nossas redes sociais a data, horários e local exato para a entrega dos kits (camisa oficial, touca de silicone dos 10 anos e número de prova).

Se tiver qualquer dúvida ou necessitar de alguma alteração, fique à vontade para responder diretamente a este e-mail ou falar comigo no WhatsApp: (27) 99299-0002.

Nos vemos na água! 🌊🦈🔥

Com carinho,
Michel Cipriano Macedo Alves
Tubarões Cansados - Natação em Águas Abertas
https://www.tubaroescansados.com.br`;
}

// Modal popup in-page para responder por e-mail
window.openAthleteEmailModal = async function(athleteId) {
    const a = await fetchData(`athletes/${athleteId}`);
    if (!a) {
        alert('Erro ao carregar dados do atleta.');
        return;
    }

    const emailSubject = `Inscrição Confirmada - Invasão VIX 10 Anos | Tubarões Cansados`;
    const emailBody = buildAthleteEmailText(a);

    // Remove any previous email modal if exists
    const existing = document.getElementById('athlete-email-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'athlete-email-modal-overlay';
    overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 10001;
        background: rgba(0,0,0,0.85); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; padding: 1rem;
    `;

    overlay.innerHTML = `
        <div style="
            background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.3);
            border-radius: 16px; padding: 1.75rem; width: 100%; max-width: 760px;
            box-shadow: 0 25px 60px rgba(0,0,0,0.85); max-height: 92vh; overflow-y: auto;
            position: relative; animation: modalIn .2s ease;
        ">
            <!-- Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.25rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.75rem;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <i class="ri-mail-send-fill" style="color: #38bdf8; font-size: 1.4rem;"></i>
                        <h3 style="margin: 0; color: #fff; font-size: 1.25rem;">Responder por E-mail</h3>
                    </div>
                    <div style="font-size: 0.85rem; color: var(--text-secondary); margin-top: 4px;">
                        Atleta: <strong style="color: #fbbf24;">${escapeHtml(a.name)}</strong> (Inscrição #${a.id})
                    </div>
                </div>
                <button type="button" id="email-modal-close-btn" style="background: none; border: none; color: rgba(255,255,255,0.6); font-size: 1.8rem; cursor: pointer; line-height: 1; padding: 0 4px;">&times;</button>
            </div>

            <!-- Destinatário e Assunto com botões de cópia -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 1rem;">
                <!-- E-mail Destinatário -->
                <div>
                    <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #38bdf8; margin-bottom: 4px; text-transform: uppercase;">
                        <i class="ri-at-line"></i> Endereço de E-mail do Atleta:
                    </label>
                    <div style="display: flex; gap: 6px;">
                        <input type="text" id="athlete-email-address-input" readonly value="${escapeHtml(a.email)}" style="flex: 1; background: #0b1329; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; color: #fff; font-size: 0.88rem; outline: none;" onclick="this.select()">
                        <button type="button" id="btn-copy-athlete-email" class="btn" style="background: rgba(56, 189, 248, 0.2); border: 1px solid rgba(56, 189, 248, 0.5); color: #38bdf8; padding: 8px 12px; border-radius: 6px; font-size: 0.82rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 4px; white-space: nowrap;">
                            <i class="ri-file-copy-line"></i> Copiar
                        </button>
                    </div>
                </div>

                <!-- Assunto -->
                <div>
                    <label style="display: block; font-size: 0.8rem; font-weight: 700; color: var(--gold); margin-bottom: 4px; text-transform: uppercase;">
                        <i class="ri-chat-smile-2-line"></i> Assunto do E-mail:
                    </label>
                    <div style="display: flex; gap: 6px;">
                        <input type="text" id="athlete-email-subject-input" readonly value="${escapeHtml(emailSubject)}" style="flex: 1; background: #0b1329; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; color: #fff; font-size: 0.88rem; outline: none;" onclick="this.select()">
                        <button type="button" id="btn-copy-athlete-subject" class="btn" style="background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.5); color: #fbbf24; padding: 8px 12px; border-radius: 6px; font-size: 0.82rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 4px; white-space: nowrap;">
                            <i class="ri-file-copy-line"></i> Copiar
                        </button>
                    </div>
                </div>
            </div>

            <!-- Mensagem Pré-Formatada -->
            <div style="margin-bottom: 1.25rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <label style="font-size: 0.82rem; font-weight: 700; color: #e2e8f0; text-transform: uppercase;">
                        <i class="ri-file-text-line"></i> Mensagem Pré-Formatada de Confirmação:
                    </label>
                    <span style="font-size: 0.78rem; color: var(--text-secondary);">Você pode editar o texto abaixo antes de copiar, se desejar</span>
                </div>
                <textarea id="athlete-email-body-textarea" style="
                    width: 100%; height: 320px; background: #060b18; color: #f8fafc;
                    border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; padding: 14px;
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                    font-size: 0.9rem; line-height: 1.6; resize: vertical; outline: none; box-sizing: border-box;
                ">${escapeHtml(emailBody)}</textarea>
            </div>

            <!-- Barra de Ações -->
            <div style="display: flex; gap: 10px; justify-content: space-between; align-items: center; flex-wrap: wrap; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 1rem;">
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <!-- Botão Copiar Mensagem Completa -->
                    <button type="button" id="btn-copy-full-email-message" class="btn" style="
                        background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
                        color: #000; font-weight: 800; font-size: 0.92rem; padding: 10px 22px;
                        border-radius: 8px; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
                        box-shadow: 0 4px 15px rgba(245, 158, 11, 0.35); transition: transform 0.2s;
                    ">
                        <i class="ri-file-copy-fill" style="font-size: 1.15rem;"></i>
                        <span>Copiar Mensagem Completa</span>
                    </button>

                    <!-- Botão Abrir no Cliente de E-mail (mailto) -->
                    <a id="btn-open-mailto-client" href="mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}" target="_blank" class="btn" style="
                        background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.4);
                        color: #38bdf8; font-weight: 700; font-size: 0.88rem; padding: 10px 18px;
                        border-radius: 8px; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
                    ">
                        <i class="ri-mail-open-line"></i> Abrir no Aplicativo de E-mail
                    </a>

                    <!-- Botão Abrir em Nova Janela -->
                    <button type="button" id="btn-open-separate-window" class="btn" style="
                        background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.2);
                        color: #cbd5e1; font-weight: 600; font-size: 0.85rem; padding: 10px 14px;
                        border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
                    ">
                        <i class="ri-external-link-line"></i> Abrir em Janela Separada
                    </button>
                </div>

                <button type="button" id="btn-close-email-modal-footer" class="btn" style="
                    background: rgba(255, 255, 255, 0.1); color: #fff; padding: 9px 18px;
                    border-radius: 8px; border: none; cursor: pointer; font-size: 0.88rem;
                ">Fechar</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Event listeners
    const closeModal = () => overlay.remove();
    document.getElementById('email-modal-close-btn').onclick = closeModal;
    document.getElementById('btn-close-email-modal-footer').onclick = closeModal;

    // Copiar E-mail
    document.getElementById('btn-copy-athlete-email').onclick = function() {
        const input = document.getElementById('athlete-email-address-input');
        navigator.clipboard.writeText(input.value).then(() => {
            const orig = this.innerHTML;
            this.innerHTML = '<i class="ri-check-line"></i> Copiado!';
            this.style.background = '#10b981';
            this.style.color = '#fff';
            setTimeout(() => {
                this.innerHTML = orig;
                this.style.background = 'rgba(56, 189, 248, 0.2)';
                this.style.color = '#38bdf8';
            }, 2000);
        });
    };

    // Copiar Assunto
    document.getElementById('btn-copy-athlete-subject').onclick = function() {
        const input = document.getElementById('athlete-email-subject-input');
        navigator.clipboard.writeText(input.value).then(() => {
            const orig = this.innerHTML;
            this.innerHTML = '<i class="ri-check-line"></i> Copiado!';
            this.style.background = '#10b981';
            this.style.color = '#fff';
            setTimeout(() => {
                this.innerHTML = orig;
                this.style.background = 'rgba(245, 158, 11, 0.2)';
                this.style.color = '#fbbf24';
            }, 2000);
        });
    };

    // Copiar Mensagem Completa
    document.getElementById('btn-copy-full-email-message').onclick = function() {
        const textarea = document.getElementById('athlete-email-body-textarea');
        navigator.clipboard.writeText(textarea.value).then(() => {
            const orig = this.innerHTML;
            this.innerHTML = '<i class="ri-check-double-line"></i> <span>✓ Mensagem Copiada com Sucesso!</span>';
            this.style.background = '#10b981';
            this.style.color = '#fff';
            setTimeout(() => {
                this.innerHTML = orig;
                this.style.background = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)';
                this.style.color = '#000';
            }, 2500);
        });
    };

    // Atualizar link mailto se usuário alterar textarea
    document.getElementById('athlete-email-body-textarea').oninput = function() {
        const updatedBody = this.value;
        const mailtoLink = document.getElementById('btn-open-mailto-client');
        if (mailtoLink) {
            mailtoLink.href = `mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(updatedBody)}`;
        }
    };

    // Abrir em Janela Separada
    document.getElementById('btn-open-separate-window').onclick = function() {
        const textarea = document.getElementById('athlete-email-body-textarea');
        const currentBody = textarea ? textarea.value : emailBody;
        openStandaloneEmailWindow(a, emailSubject, currentBody);
    };
};

// Abrir em Janela Popup do Navegador (Standalone Window)
window.openStandaloneEmailWindow = function(a, subject, body) {
    const popupWidth = 840;
    const popupHeight = 780;
    const left = Math.max(0, (window.screen.width - popupWidth) / 2);
    const top = Math.max(0, (window.screen.height - popupHeight) / 2);

    const win = window.open('', '_blank', `width=${popupWidth},height=${popupHeight},left=${left},top=${top},scrollbars=yes,resizable=yes`);
    if (!win) {
        alert('A janela popup foi bloqueada pelo navegador. Permita popups para este site.');
        return;
    }

    const htmlContent = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>E-mail de Confirmação - ${escapeHtml(a.name)}</title>
    <link href="https://cdn.jsdelivr.net/npm/remixicon@3.5.0/fonts/remixicon.css" rel="stylesheet">
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0f1d; color: #f1f5f9; padding: 24px; margin: 0; }
        .card { background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 12px; padding: 20px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
        h2 { margin-top: 0; color: #fff; font-size: 1.3rem; }
        .row { display: flex; gap: 12px; margin-bottom: 14px; }
        .field { flex: 1; }
        label { display: block; font-size: 0.8rem; font-weight: 700; color: #94a3b8; text-transform: uppercase; margin-bottom: 4px; }
        input { width: 100%; box-sizing: border-box; background: #060b18; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; padding: 8px 10px; color: #fff; font-size: 0.9rem; }
        textarea { width: 100%; box-sizing: border-box; height: 380px; background: #060b18; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; padding: 12px; color: #fff; font-size: 0.9rem; line-height: 1.6; resize: vertical; }
        .btn { padding: 9px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; border: none; font-size: 0.9rem; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
        .btn-gold { background: #f59e0b; color: #000; }
        .btn-sky { background: rgba(56,189,248,0.2); border: 1px solid rgba(56,189,248,0.5); color: #38bdf8; }
        .btn-copy-mini { background: #1e293b; border: 1px solid rgba(255,255,255,0.2); color: #fff; font-size: 0.8rem; padding: 6px 12px; cursor: pointer; border-radius: 6px; margin-top: 4px; }
    </style>
</head>
<body>
    <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 12px; margin-bottom: 16px;">
            <h2>✉️ E-mail de Confirmação - ${escapeHtml(a.name)}</h2>
            <span style="font-size: 0.85rem; color: #94a3b8;">Inscrição #${a.id}</span>
        </div>
        <div class="row">
            <div class="field">
                <label>E-mail do Atleta:</label>
                <input type="text" id="pop-email" value="${escapeHtml(a.email)}" readonly>
                <button type="button" class="btn-copy-mini" onclick="navigator.clipboard.writeText(document.getElementById('pop-email').value); alert('E-mail copiado!');">📋 Copiar E-mail</button>
            </div>
            <div class="field">
                <label>Assunto:</label>
                <input type="text" id="pop-subject" value="${escapeHtml(subject)}" readonly>
                <button type="button" class="btn-copy-mini" onclick="navigator.clipboard.writeText(document.getElementById('pop-subject').value); alert('Assunto copiado!');">📋 Copiar Assunto</button>
            </div>
        </div>
        <div style="margin-bottom: 16px;">
            <label>Mensagem Formatada:</label>
            <textarea id="pop-body">${escapeHtml(body)}</textarea>
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-gold" onclick="navigator.clipboard.writeText(document.getElementById('pop-body').value); alert('✓ Mensagem completa copiada!');">📋 Copiar Mensagem Completa</button>
            <a id="pop-mailto" href="mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}" class="btn btn-sky" target="_blank">✉️ Abrir no seu E-mail</a>
            <button type="button" class="btn" style="background: rgba(255,255,255,0.1); color:#fff;" onclick="window.close()">Fechar Janela</button>
        </div>
    </div>
</body>
</html>`;

    win.document.open();
    win.document.write(htmlContent);
    win.document.close();
};


// ═══════════════════════════════════════════════════════════════
// 3. CHECK-IN INTEGRADO DOS ATLETAS
// ═══════════════════════════════════════════════════════════════
async function loadCheckinStation() {
    const summary = await fetchData('summary');
    if (summary && summary.athletes) {
        document.getElementById('ci-total').textContent = summary.athletes.total_count;
        document.getElementById('ci-confirmed').textContent = summary.athletes.confirmed_count;
        document.getElementById('ci-done').textContent = summary.athletes.checkin_count;
        const pendingCount = Math.max(0, summary.athletes.confirmed_count - summary.athletes.checkin_count);
        document.getElementById('ci-pending').textContent = pendingCount;
        const badgePending = document.getElementById('badge-pending-kits-count');
        if (badgePending) badgePending.textContent = pendingCount;
    }

    loadCheckinTable();
}

async function loadCheckinTable() {
    const checkedAthletes = await fetchData('athletes?checkin=1');
    if (!checkedAthletes) return;

    document.getElementById('count-checkedin-table').textContent = checkedAthletes.length;
    const tbody = document.getElementById('table-checkins-history');
    tbody.innerHTML = '';

    if (checkedAthletes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum check-in realizado ainda hoje.</td></tr>`;
        return;
    }

    checkedAthletes.forEach(a => {
        let storeItems = [];
        try {
            if (a.store_items) {
                storeItems = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
            }
        } catch (e) {
            storeItems = [];
        }

        const storeItemsHTML = storeItems && storeItems.length > 0
            ? storeItems.map(it => `<span style="background: rgba(2, 132, 199, 0.25); color: #38bdf8; font-size: 0.78rem; padding: 2px 7px; border-radius: 4px; display: inline-block; margin: 1px 2px; border: 1px solid rgba(2, 132, 199, 0.45);"><strong>${it.quantity || 1}x</strong> ${escapeHtml(it.name)}</span>`).join(' ')
            : `<span style="color: var(--text-secondary); font-size: 0.8rem;">—</span>`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${a.id}</td>
            <td><strong>${escapeHtml(a.name)}</strong></td>
            <td>${formatCpf(a.cpf)}</td>
            <td>${escapeHtml(a.category)}</td>
            <td><span class="badge-status" style="background: rgba(2, 132, 199, 0.2); color:#38bdf8;">${escapeHtml(a.tshirt_size || 'M')}</span></td>
            <td>${storeItemsHTML}</td>
            <td>${escapeHtml(a.kit_retrieved_by || 'Próprio atleta')}</td>
            <td>${formatDate(a.checkin_date)}</td>
            <td>
                <button type="button" class="btn" onclick="undoCheckinHandler(${a.id})" style="padding: 4px 8px; font-size: 0.75rem; background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3);">
                    Desfazer
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// Live Search for Checkin
const checkinInput = document.getElementById('checkin-quick-search');
const suggestionsBox = document.getElementById('checkin-suggestions');

checkinInput.addEventListener('input', async (e) => {
    const term = e.target.value.trim();
    if (term.length < 2) {
        suggestionsBox.style.display = 'none';
        return;
    }

    const athletes = await fetchData(`athletes?search=${encodeURIComponent(term)}`);
    if (!athletes || athletes.length === 0) {
        suggestionsBox.innerHTML = '<div style="padding: 12px; color: var(--text-secondary); text-align: center;">Nenhum atleta encontrado</div>';
        suggestionsBox.style.display = 'block';
        return;
    }

    suggestionsBox.innerHTML = '';
    athletes.slice(0, 8).forEach(a => {
        const item = document.createElement('div');
        item.style.cssText = 'padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,0.08); cursor: pointer; display: flex; justify-content: space-between; align-items: center;';
        item.innerHTML = `
            <div>
                <strong style="color: #fff;">${a.name}</strong> <span style="font-size:0.85rem; color:var(--text-secondary);">(${formatCpf(a.cpf)})</span>
                <div style="font-size: 0.8rem; color: #38bdf8;">${a.category} • Camisa: ${a.tshirt_size || 'M'}</div>
            </div>
            <div>
                ${a.payment_status === 'Confirmado' 
                    ? `<span class="badge-status confirmed" style="font-size:0.75rem;">Pago (${a.payment_method})</span>`
                    : `<span class="badge-status pending" style="font-size:0.75rem;">Pendente</span>`
                }
                ${a.checkin_status === 1 ? `<span class="badge-checkin-ok" style="margin-left: 5px;">Check-in OK</span>` : ''}
            </div>
        `;
        item.onmouseenter = () => item.style.background = 'rgba(2, 132, 199, 0.15)';
        item.onmouseleave = () => item.style.background = 'transparent';
        item.onclick = () => {
            suggestionsBox.style.display = 'none';
            checkinInput.value = '';
            selectAthleteForCheckin(a.id);
        };
        suggestionsBox.appendChild(item);
    });
    suggestionsBox.style.display = 'block';
});

// Select Athlete into the Checkin Workspace
async function selectAthleteForCheckin(athleteId) {
    const a = await fetchData(`athletes/${athleteId}`);
    if (!a) return;

    const workspace = document.getElementById('checkin-workspace');
    workspace.style.display = 'block';

    const isConfirmed = a.payment_status === 'Confirmado';
    const isChecked = a.checkin_status === 1;

    let storeItems = [];
    try {
        if (a.store_items) {
            storeItems = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
        }
    } catch (e) {
        storeItems = [];
    }

    const isKids = (a.category_id && a.category_id.toLowerCase() === 'kids') ||
                   (a.category && a.category.toLowerCase().includes('kids')) ||
                   a.tshirt_size === 'Kids';

    const totalStoreItemsCount = storeItems.reduce((acc, it) => acc + (parseInt(it.quantity, 10) || 1), 0);

    workspace.innerHTML = `
        <div style="background: rgba(0,0,0,0.3); border-radius: 12px; padding: 1.5rem; border: 1px solid var(--border-glass);">
            
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px; margin-bottom: 1.25rem;">
                <div>
                    <h2 style="font-size: 1.4rem; color: #fff; margin-bottom: 4px;">${escapeHtml(a.name)}</h2>
                    <span style="font-size: 0.9rem; color: var(--text-secondary);">CPF: ${formatCpf(a.cpf)} • Tel: ${formatPhone(a.phone)}</span>
                    <div style="margin-top: 6px; font-weight: 700; color: #38bdf8;">${escapeHtml(a.category)}</div>
                </div>
                <div style="text-align: right;">
                    ${isConfirmed
                        ? `<span class="badge-status confirmed" style="font-size:0.95rem; padding: 6px 14px;"><i class="ri-checkbox-circle-fill"></i> PAGO VIA ${a.payment_method || 'PIX/CARTÃO'}</span>`
                        : `<span class="badge-status pending" style="font-size:0.95rem; padding: 6px 14px;"><i class="ri-alert-line"></i> PAGAMENTO PENDENTE</span>`
                    }
                    ${isChecked ? `<div style="margin-top: 6px;"><span class="badge-checkin-ok" style="font-size:0.85rem;"><i class="ri-check-double-line"></i> Kit Já Retirado (${formatDate(a.checkin_date)})</span></div>` : ''}
                </div>
            </div>

            ${!isConfirmed ? `
                <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 10px; padding: 1rem; margin-bottom: 1.25rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div>
                        <strong style="color: #fca5a5;"><i class="ri-alert-fill"></i> Atenção: Inscrição com pagamento pendente!</strong>
                        <p style="font-size: 0.85rem; color: #cbd5e1; margin-top: 2px;">Confirme o pagamento de ${formatCurrency(a.total_amount || a.price)} agora para liberar a entrega do kit:</p>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button type="button" class="btn btn-pix" onclick="confirmPaymentHandler(${a.id}, 'Pix', ${a.total_amount || a.price})" style="padding: 8px 16px; font-size: 0.88rem; font-weight: 700; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff;">
                            <i class="ri-checkbox-circle-fill"></i> Confirmar PIX
                        </button>
                    </div>
                </div>
            ` : ''}

            <!-- Store Items Purchased Section -->
            <div style="margin-bottom: 1.5rem;">
                ${storeItems && storeItems.length > 0 ? `
                    <div style="background: linear-gradient(135deg, rgba(2, 132, 199, 0.22) 0%, rgba(3, 105, 161, 0.28) 100%); border: 2px solid #0284c7; border-radius: 12px; padding: 1.25rem; box-shadow: 0 4px 20px rgba(2, 132, 199, 0.25);">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                            <h4 style="margin: 0; color: #38bdf8; font-size: 1.05rem; display: flex; align-items: center; gap: 8px;">
                                <i class="ri-shopping-bag-3-fill" style="font-size: 1.3rem; color: #38bdf8;"></i>
                                ITENS DA LOJA PARA ENTREGAR AO ATLETA (${totalStoreItemsCount} ${totalStoreItemsCount === 1 ? 'item' : 'itens'})
                            </h4>
                            <span style="background: #0284c7; color: #fff; padding: 4px 12px; border-radius: 20px; font-size: 0.82rem; font-weight: 700;">
                                Total Loja: ${formatCurrency(a.store_amount || 0)}
                            </span>
                        </div>
                        <p style="font-size: 0.88rem; color: #e0f2fe; margin-bottom: 12px;">
                            <i class="ri-alert-fill" style="color: #fbbf24;"></i> <strong>Atenção equipe do check-in:</strong> Este atleta comprou os itens adicionais abaixo na loja no momento da inscrição. Separe e entregue ao atleta junto com o kit:
                        </p>
                        <div style="display: flex; flex-direction: column; gap: 8px;">
                            ${storeItems.map(item => `
                                <div style="background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 8px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                                    <div style="display: flex; align-items: center; gap: 12px;">
                                        <span style="background: linear-gradient(135deg, #0284c7, #0369a1); color: #fff; font-weight: 800; font-size: 1rem; min-width: 38px; height: 38px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 2px 6px rgba(0,0,0,0.3);">
                                            ${item.quantity || 1}x
                                        </span>
                                        <div>
                                            <div style="color: #fff; font-weight: 700; font-size: 0.95rem;">${escapeHtml(item.name)}</div>
                                            <div style="color: #94a3b8; font-size: 0.82rem;">Produto oficial Tubarões Cansados</div>
                                        </div>
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 14px;">
                                        <span style="color: var(--gold); font-weight: 700; font-size: 0.95rem;">
                                            ${formatCurrency(item.subtotal || ((item.price || item.unit_price || 0) * (item.quantity || 1)))}
                                        </span>
                                        <span style="background: rgba(34, 197, 94, 0.15); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.3); font-size: 0.8rem; padding: 4px 10px; border-radius: 6px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;">
                                            <i class="ri-check-line"></i> Entregar item
                                        </span>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : `
                    <div style="background: rgba(255, 255, 255, 0.03); border: 1px dashed rgba(255, 255, 255, 0.15); border-radius: 10px; padding: 1rem 1.25rem; display: flex; align-items: center; gap: 12px;">
                        <i class="ri-shopping-bag-line" style="font-size: 1.4rem; color: #64748b;"></i>
                        <div>
                            <strong style="color: #cbd5e1; font-size: 0.9rem; display: block;">Nenhum produto extra da loja foi adquirido</strong>
                            <span style="color: var(--text-secondary); font-size: 0.82rem;">Entregar apenas o Kit padrão de prova deste atleta.</span>
                        </div>
                    </div>
                `}
            </div>

            <!-- Check-in Form Inputs -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; margin-bottom: 1.5rem;">
                
                <div>
                    <label style="font-size: 0.85rem; color: var(--text-secondary); display: block; margin-bottom: 6px;">Tamanho da Camisa do Kit</label>
                    ${isKids ? `
                        <div style="padding: 10px 12px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; color: #fbbf24; font-size: 0.88rem;">
                            <i class="ri-information-line"></i> <strong>Kit Kids (Sem Camisa)</strong> — Sacochila, touca, medalha e brindes
                        </div>
                        <input type="hidden" id="ci-tshirt" value="Kids">
                    ` : `
                        <select id="ci-tshirt" style="width: 100%; padding: 10px; border-radius: 8px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                            <option value="M" ${a.tshirt_size === 'M' ? 'selected' : ''}>Tamanho M (Oficial)</option>
                            <option value="G" ${a.tshirt_size === 'G' ? 'selected' : ''}>Tamanho G (Oficial)</option>
                            <option value="XG" ${a.tshirt_size === 'XG' ? 'selected' : ''}>Tamanho XG (Oficial)</option>
                            <option value="P" ${a.tshirt_size === 'P' || a.tshirt_size === 'Tradicional P' ? 'selected' : ''}>Tamanho P</option>
                            <option value="GG" ${a.tshirt_size === 'GG' || a.tshirt_size === 'Tradicional GG' ? 'selected' : ''}>Tamanho GG</option>
                        </select>
                    `}
                </div>

                <div>
                    <label style="font-size: 0.85rem; color: var(--text-secondary); display: block; margin-bottom: 6px;">Kit Retirado Por</label>
                    <input type="text" id="ci-retrieved-by" value="${escapeHtml(a.kit_retrieved_by || (isKids && a.responsible_name ? a.responsible_name + ' (Responsável)' : 'Próprio atleta'))}" placeholder="Nome de quem está retirando" style="width: 100%; padding: 10px; border-radius: 8px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                </div>

            </div>

            <!-- Complete Checkin Button -->
            <div style="display: flex; gap: 12px; justify-content: flex-end;">
                <button type="button" class="btn" onclick="document.getElementById('checkin-workspace').style.display='none'" style="background: rgba(255,255,255,0.08); color: #fff; padding: 12px 20px;">
                    Cancelar
                </button>
                <button type="button" class="btn btn-primary" id="btn-save-checkin" onclick="submitCheckin(${a.id})" style="padding: 12px 28px; font-size: 1rem; font-weight: 800; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);">
                    <i class="ri-checkbox-circle-fill"></i> ${isChecked ? 'Atualizar Check-in' : 'Concluir Check-in & Entregar Kit'}
                </button>
            </div>

        </div>
    `;

    workspace.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

window.submitCheckin = async function(athleteId) {
    const tshirtEl = document.getElementById('ci-tshirt');
    const retrievedByEl = document.getElementById('ci-retrieved-by');

    const tshirt = tshirtEl ? tshirtEl.value : 'M';
    const retrievedBy = retrievedByEl ? retrievedByEl.value.trim() : 'Próprio atleta';

    const btn = document.getElementById('btn-save-checkin');
    btn.disabled = true;
    btn.innerHTML = `<i class="ri-loader-4-line ri-spin"></i> Salvando Check-in...`;

    try {
        const res = await putData(`athletes/${athleteId}/checkin`, {
            tshirt_size: tshirt,
            kit_retrieved_by: retrievedBy
        });

        if (res.error) {
            alert(`Erro: ${res.error}`);
            return;
        }

        document.getElementById('checkin-workspace').style.display = 'none';

        alert('✓ Check-in e entrega de kit registrados com sucesso!');
        loadCheckinStation();
        loadDashboard();

    } catch (e) {
        alert('Erro ao registrar check-in: ' + e.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="ri-checkbox-circle-fill"></i> Concluir Check-in`;
    }
};

window.undoCheckinHandler = async function(athleteId) {
    if (!confirm('Deseja realmente desfazer o check-in deste atleta?')) return;
    try {
        await putData(`athletes/${athleteId}/undo-checkin`, {});
        loadCheckinStation();
        loadDashboard();
    } catch (e) {
        alert('Erro: ' + e.message);
    }
};

// ═══════════════════════════════════════════════════════════════
// MODAL: ATLETAS QUE FALTAM RETIRAR KIT
// ═══════════════════════════════════════════════════════════════
let pendingKitsData = [];
let currentPendingFilter = 'all';

window.openPendingKitsModal = async function() {
    // Buscar todos os atletas que ainda não fizeram check-in
    const athletes = await fetchData('athletes?checkin=0');
    if (!athletes) {
        alert('Erro ao carregar lista de atletas pendentes de kit.');
        return;
    }

    pendingKitsData = athletes;
    currentPendingFilter = 'all';

    const confirmedCount = athletes.filter(a => a.payment_status === 'Confirmado').length;
    const pendingPaymentCount = athletes.filter(a => a.payment_status !== 'Confirmado').length;
    const withStoreCount = athletes.filter(a => {
        try {
            const items = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
            return items && items.length > 0;
        } catch (e) {
            return false;
        }
    }).length;

    const bodyHTML = `
        <div style="display: flex; flex-direction: column; gap: 1rem;">
            <!-- Top Controls -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; background: rgba(255,255,255,0.03); padding: 12px 16px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08);">
                <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                    <button type="button" id="pending-filter-all" class="btn" onclick="filterPendingKits('all')" style="padding: 6px 12px; font-size: 0.82rem; background: #0284c7; color: #fff; font-weight: 700; border-radius: 6px;">
                        Todos (${athletes.length})
                    </button>
                    <button type="button" id="pending-filter-confirmed" class="btn" onclick="filterPendingKits('confirmed')" style="padding: 6px 12px; font-size: 0.82rem; background: rgba(255,255,255,0.08); color: #4ade80; border-radius: 6px;">
                        ✓ Pagos (${confirmedCount})
                    </button>
                    <button type="button" id="pending-filter-pending" class="btn" onclick="filterPendingKits('pending')" style="padding: 6px 12px; font-size: 0.82rem; background: rgba(255,255,255,0.08); color: #f87171; border-radius: 6px;">
                        ⚠️ Pagamento Pendente (${pendingPaymentCount})
                    </button>
                    <button type="button" id="pending-filter-store" class="btn" onclick="filterPendingKits('store')" style="padding: 6px 12px; font-size: 0.82rem; background: rgba(255,255,255,0.08); color: #38bdf8; border-radius: 6px;">
                        🛍️ Com Produtos Loja (${withStoreCount})
                    </button>
                </div>
                <div>
                    <button type="button" class="btn btn-secondary" onclick="exportPendingKitsXLSX()" style="padding: 6px 14px; font-size: 0.85rem; display: inline-flex; align-items: center; gap: 6px;">
                        <i class="ri-file-excel-2-line"></i> Exportar Excel
                    </button>
                </div>
            </div>

            <!-- Search Field -->
            <div>
                <input type="text" id="pending-kits-search" class="search-athlete-input" placeholder="🔍 Filtrar por Nome, CPF, Telefone ou Modalidade..." oninput="filterPendingKitsBySearch(this.value)" style="margin: 0; width: 100%;">
            </div>

            <!-- Table Container -->
            <div style="max-height: 520px; overflow-y: auto; border: 1px solid rgba(255,255,255,0.1); border-radius: 10px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.88rem; text-align: left;">
                    <thead style="position: sticky; top: 0; background: #1e293b; z-index: 2; border-bottom: 2px solid rgba(255,255,255,0.15);">
                        <tr>
                            <th style="padding: 10px 12px;">ID</th>
                            <th style="padding: 10px 12px;">Atleta</th>
                            <th style="padding: 10px 12px;">Prova</th>
                            <th style="padding: 10px 12px;">Camisa Kit</th>
                            <th style="padding: 10px 12px;">Produtos Loja</th>
                            <th style="padding: 10px 12px;">Pagamento</th>
                            <th style="padding: 10px 12px; text-align: center;">Ação</th>
                        </tr>
                    </thead>
                    <tbody id="table-pending-kits-body">
                        <!-- Populated dynamically -->
                    </tbody>
                </table>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; color: var(--text-secondary); padding: 4px 8px;">
                <span id="pending-kits-filtered-count">Mostrando ${athletes.length} de ${athletes.length} atletas</span>
                <span>💡 Clique em <strong>"Entregar Kit"</strong> para abrir diretamente a ficha de check-in.</span>
            </div>
        </div>
    `;

    createModal(
        `<span style="display: flex; align-items: center; gap: 8px;"><i class="ri-user-search-line" style="color: #fbbf24;"></i> Atletas que Faltam Retirar o Kit (${athletes.length})</span>`,
        bodyHTML,
        null,
        false,
        '1050px'
    );

    renderPendingKitsTable(athletes);
};

window.filterPendingKits = function(filter) {
    currentPendingFilter = filter;
    ['all', 'confirmed', 'pending', 'store'].forEach(f => {
        const btn = document.getElementById(`pending-filter-${f}`);
        if (!btn) return;
        if (f === filter) {
            btn.style.background = '#0284c7';
            btn.style.color = '#fff';
            btn.style.fontWeight = '700';
        } else {
            btn.style.background = 'rgba(255,255,255,0.08)';
            btn.style.color = f === 'confirmed' ? '#4ade80' : f === 'pending' ? '#f87171' : f === 'store' ? '#38bdf8' : 'var(--text-secondary)';
            btn.style.fontWeight = 'normal';
        }
    });

    const searchVal = document.getElementById('pending-kits-search') ? document.getElementById('pending-kits-search').value.toLowerCase().trim() : '';
    applyPendingKitsFilters(searchVal);
};

window.filterPendingKitsBySearch = function(searchTerm) {
    applyPendingKitsFilters(searchTerm.toLowerCase().trim());
};

function applyPendingKitsFilters(searchTerm) {
    if (!pendingKitsData) return;

    const filtered = pendingKitsData.filter(a => {
        // Payment filter
        if (currentPendingFilter === 'confirmed' && a.payment_status !== 'Confirmado') return false;
        if (currentPendingFilter === 'pending' && a.payment_status === 'Confirmado') return false;
        if (currentPendingFilter === 'store') {
            try {
                const items = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
                if (!items || items.length === 0) return false;
            } catch (e) {
                return false;
            }
        }

        // Search term
        if (searchTerm) {
            const name = (a.name || '').toLowerCase();
            const cpf = (a.cpf || '').replace(/\D/g, '');
            const phone = (a.phone || '').replace(/\D/g, '');
            const cat = (a.category || '').toLowerCase();
            const cleanSearch = searchTerm.replace(/\D/g, '');

            const matchText = name.includes(searchTerm) || cat.includes(searchTerm);
            const matchDigits = cleanSearch && (cpf.includes(cleanSearch) || phone.includes(cleanSearch));
            return matchText || matchDigits;
        }

        return true;
    });

    renderPendingKitsTable(filtered);
}

function renderPendingKitsTable(athletes) {
    const tbody = document.getElementById('table-pending-kits-body');
    const counter = document.getElementById('pending-kits-filtered-count');
    if (!tbody) return;

    if (counter) {
        counter.textContent = `Mostrando ${athletes.length} de ${pendingKitsData.length} atletas`;
    }

    if (athletes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">Nenhum atleta encontrado para os filtros selecionados.</td></tr>`;
        return;
    }

    tbody.innerHTML = '';
    athletes.forEach(a => {
        let storeItems = [];
        try {
            if (a.store_items) {
                storeItems = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
            }
        } catch (e) {
            storeItems = [];
        }

        const isConfirmed = a.payment_status === 'Confirmado';
        const isKids = (a.category_id && a.category_id.toLowerCase() === 'kids') ||
                       (a.category && a.category.toLowerCase().includes('kids')) ||
                       a.tshirt_size === 'Kids';

        const storeItemsHTML = storeItems && storeItems.length > 0
            ? storeItems.map(it => `
                <div style="background: rgba(2, 132, 199, 0.25); color: #38bdf8; border: 1px solid rgba(2, 132, 199, 0.45); border-radius: 4px; padding: 2px 6px; font-size: 0.78rem; margin-bottom: 2px; white-space: nowrap;">
                    <strong>${it.quantity || 1}x</strong> ${escapeHtml(it.name)}
                </div>
            `).join('')
            : `<span style="color: var(--text-secondary); font-size: 0.8rem;">Nenhum</span>`;

        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid rgba(255,255,255,0.06)';
        tr.innerHTML = `
            <td style="padding: 10px 12px; color: var(--text-secondary);">#${a.id}</td>
            <td style="padding: 10px 12px;">
                <div style="font-weight: 700; color: #fff;">${escapeHtml(a.name)}</div>
                <div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 2px;">
                    CPF: ${formatCpf(a.cpf)} • <a href="https://wa.me/55${String(a.phone).replace(/\D/g, '')}" target="_blank" style="color: #34d399; text-decoration: none;"><i class="ri-whatsapp-line"></i> ${formatPhone(a.phone)}</a>
                </div>
            </td>
            <td style="padding: 10px 12px; color: #38bdf8; font-weight: 600;">${escapeHtml(a.category)}</td>
            <td style="padding: 10px 12px;">
                ${isKids 
                    ? `<span style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; padding: 2px 8px; border-radius: 4px; font-size: 0.78rem; font-weight: 600;">Kit Kids (Sem Camisa)</span>`
                    : `<span class="badge-status" style="background: rgba(2, 132, 199, 0.2); color:#38bdf8;">${escapeHtml(a.tshirt_size || 'M')}</span>`
                }
            </td>
            <td style="padding: 10px 12px;">${storeItemsHTML}</td>
            <td style="padding: 10px 12px;">
                ${isConfirmed
                    ? `<span class="badge-status confirmed" style="font-size: 0.78rem;">Pago (${a.payment_method || 'PIX/Cartão'})</span>`
                    : `<span class="badge-status pending" style="font-size: 0.78rem;">Pendente (${formatCurrency(a.total_amount || a.price)})</span>`
                }
            </td>
            <td style="padding: 10px 12px; text-align: center;">
                <button type="button" class="btn btn-primary" onclick="startCheckinFromPendingModal(${a.id})" style="padding: 6px 12px; font-size: 0.8rem; font-weight: 700; background: linear-gradient(135deg, #0284c7, #0369a1); white-space: nowrap;">
                    <i class="ri-qr-scan-line"></i> Entregar Kit
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

window.startCheckinFromPendingModal = function(athleteId) {
    closeActiveModal();
    selectAthleteForCheckin(athleteId);
};

window.exportPendingKitsXLSX = function() {
    if (!pendingKitsData || pendingKitsData.length === 0) {
        alert('Não há atletas na lista de pendentes para exportar.');
        return;
    }

    const headers = [
        'ID', 'Nome Completo', 'CPF', 'Telefone', 'E-mail',
        'Modalidade', 'Tamanho Camisa', 'Itens da Loja Comprados',
        'Status Pagamento', 'Forma Pagamento', 'Valor Total (R$)',
        'Responsável Legal (Kids)'
    ];

    const dataRows = pendingKitsData.map(a => {
        let storeItemsText = 'Nenhum';
        try {
            if (a.store_items) {
                const items = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : a.store_items;
                if (items && items.length > 0) {
                    storeItemsText = items.map(it => `${it.quantity || 1}x ${it.name}`).join('; ');
                }
            }
        } catch (e) {}

        const isKids = (a.category_id && a.category_id.toLowerCase() === 'kids') ||
                       (a.category && a.category.toLowerCase().includes('kids')) ||
                       a.tshirt_size === 'Kids';

        return [
            a.id,
            a.name,
            formatCpf(a.cpf),
            formatPhone(a.phone),
            a.email,
            a.category,
            isKids ? 'Kit Kids (Sem Camisa)' : (a.tshirt_size || 'M'),
            storeItemsText,
            a.payment_status,
            a.payment_method || '',
            a.total_amount || a.price || 0,
            a.responsible_name ? `${a.responsible_name} (${formatPhone(a.responsible_phone || '')})` : ''
        ];
    });

    const wsData = [headers, ...dataRows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Faltam_Retirar_Kit');
    XLSX.writeFile(wb, `Faltam_Retirar_Kit_Tubaroes_${new Date().toISOString().split('T')[0]}.xlsx`);
};

// Fallback if needed
window.viewPhotoModal = function(url, athleteName) {
    const html = `
        <div style="text-align: center;">
            <img src="${url}" style="max-width: 100%; border-radius: 12px; border: 2px solid rgba(255,255,255,0.15);">
            <div style="margin-top: 10px; color: var(--text-secondary); font-size: 0.9rem;">Foto de comprovação: ${athleteName}</div>
        </div>
    `;
    createModal(`Comprovante de Check-in`, html, null, false);
};


// ═══════════════════════════════════════════════════════════════
// 4. CUSTOS DO EVENTO
// ═══════════════════════════════════════════════════════════════
async function loadCosts() {
    const data = await fetchData('costs/event');
    const tbody = document.getElementById('table-event-costs');
    tbody.innerHTML = '';

    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 2rem; color:var(--text-secondary);">Nenhuma despesa cadastrada ainda.</td></tr>`;
        return;
    }

    data.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${item.id}</td>
            <td><strong>${item.description}</strong></td>
            <td style="color: #f87171;">${formatCurrency(item.amount)}</td>
            <td>${formatDate(item.date)}</td>
            <td>
                <button type="button" class="btn-icon btn-danger" onclick="deleteCostHandler(${item.id})">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

document.getElementById('form-event-cost').addEventListener('submit', async (e) => {
    e.preventDefault();
    await postData('costs/event', {
        description: document.getElementById('ecost-desc').value.trim(),
        amount: parseFloat(document.getElementById('ecost-amount').value),
        date: document.getElementById('ecost-date').value
    });
    e.target.reset();
    document.getElementById('ecost-date').value = new Date().toISOString().split('T')[0];
    loadCosts();
    loadDashboard();
});

window.deleteCostHandler = async function(id) {
    if (!confirm('Deseja excluir esta despesa?')) return;
    await deleteData('costs/event', id);
    loadCosts();
    loadDashboard();
};


// ═══════════════════════════════════════════════════════════════
// 5. PATROCÍNIOS
// ═══════════════════════════════════════════════════════════════
async function loadSponsors() {
    const data = await fetchData('sponsors');
    const tbody = document.getElementById('table-sponsors');
    tbody.innerHTML = '';

    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 2rem; color:var(--text-secondary);">Nenhum patrocínio cadastrado.</td></tr>`;
        return;
    }

    data.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${item.id}</td>
            <td><strong>${item.name}</strong></td>
            <td style="color: #38bdf8;">${formatCurrency(item.amount)}</td>
            <td>${formatDate(item.date)}</td>
            <td>
                <button type="button" class="btn-icon btn-danger" onclick="deleteSponsorHandler(${item.id})">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

document.getElementById('form-sponsor').addEventListener('submit', async (e) => {
    e.preventDefault();
    await postData('sponsors', {
        name: document.getElementById('sponsor-name').value.trim(),
        amount: parseFloat(document.getElementById('sponsor-amount').value),
        date: document.getElementById('sponsor-date').value
    });
    e.target.reset();
    document.getElementById('sponsor-date').value = new Date().toISOString().split('T')[0];
    loadSponsors();
    loadDashboard();
});

window.deleteSponsorHandler = async function(id) {
    if (!confirm('Deseja excluir este patrocínio?')) return;
    await deleteData('sponsors', id);
    loadSponsors();
    loadDashboard();
};


// ═══════════════════════════════════════════════════════════════
// 6. USUÁRIOS (Master Only)
// ═══════════════════════════════════════════════════════════════
async function loadUsers() {
    const data = await fetchData('users');
    const tbody = document.getElementById('table-users');
    tbody.innerHTML = '';

    if (!data) return;

    data.forEach(u => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${u.id}</td>
            <td><strong>${u.username}</strong></td>
            <td>${u.is_master ? '<span class="badge-status confirmed">Master</span>' : '<span class="badge-status">Organizador</span>'}</td>
            <td>${formatDate(u.created_at)}</td>
            <td>
                ${!u.is_master ? `
                    <button type="button" class="btn-icon btn-danger" onclick="deleteUserHandler(${u.id})">
                        <i class="ri-delete-bin-line"></i>
                    </button>
                ` : '<span style="color:var(--text-secondary); font-size:0.8rem;">Protegido</span>'}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

document.getElementById('form-user').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('new-username').value.trim();
    const password = document.getElementById('new-password').value.trim();

    const res = await postData('users', { username, password });
    if (res.error) {
        alert(res.error);
        return;
    }
    e.target.reset();
    loadUsers();
});

window.deleteUserHandler = async function(id) {
    if (!confirm('Deseja excluir este usuário organizador?')) return;
    await deleteData('users', id);
    loadUsers();
};


// ═══════════════════════════════════════════════════════════════
// MODAL SYSTEM & UTILITIES
// ═══════════════════════════════════════════════════════════════
function createModal(title, bodyHTML, onConfirm, showSaveBtn = true, maxWidth = '680px') {
    closeActiveModal();

    const overlay = document.createElement('div');
    overlay.id = 'active-modal-overlay';
    overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 9999;
        background: rgba(0,0,0,0.8); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; padding: 1rem;
    `;

    overlay.innerHTML = `
        <div style="
            background: #0f172a; border: 1px solid rgba(255,255,255,0.15);
            border-radius: 16px; padding: 2rem; width: 100%; max-width: ${maxWidth};
            box-shadow: 0 25px 60px rgba(0,0,0,0.7); max-height: 90vh; overflow-y: auto;
            position: relative; animation: modalIn .2s ease;
        ">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 1rem;">
                <h3 style="margin: 0; color: #fff; font-size: 1.25rem;">${title}</h3>
                <button id="modal-close-x" style="background: none; border: none; color: rgba(255,255,255,0.5); font-size: 1.6rem; cursor: pointer; line-height: 1;">×</button>
            </div>
            <div class="modal-body-content">
                ${bodyHTML}
            </div>
            <div style="display: flex; gap: 0.75rem; margin-top: 1.5rem; justify-content: flex-end; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 1rem;">
                <button id="modal-btn-cancel" class="btn" style="background: rgba(255,255,255,0.08); color: #fff; padding: 8px 18px; border-radius: 8px;">Fechar</button>
                ${showSaveBtn ? `<button id="modal-btn-confirm" class="btn btn-primary" style="padding: 8px 22px;">Salvar</button>` : ''}
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const close = () => closeActiveModal();
    document.getElementById('modal-close-x').onclick = close;
    document.getElementById('modal-btn-cancel').onclick = close;

    if (showSaveBtn && onConfirm) {
        document.getElementById('modal-btn-confirm').onclick = async () => {
            await onConfirm();
            close();
        };
    }
}

function closeActiveModal() {
    const existing = document.getElementById('active-modal-overlay');
    if (existing) existing.remove();
}

// Export Athletes to XLSX (with automatic fetch + CSV fallback)
window.exportAthletesXLSX = async function exportAthletesXLSX() {
    let athletesToExport = currentAthletes;
    if (!athletesToExport || athletesToExport.length === 0) {
        const fetched = await fetchData('athletes');
        if (fetched && fetched.length > 0) {
            athletesToExport = fetched;
        }
    }

    if (!athletesToExport || athletesToExport.length === 0) {
        alert('Não há atletas inscritos para exportar.');
        return;
    }

    const headers = [
        'ID', 'Nome Completo', 'CPF', 'E-mail', 'Telefone',
        'Data Nascimento', 'Gênero', 'Modalidade', 'Distância',
        'Valor Inscrição (R$)', 'Valor Loja (R$)', 'Valor Total (R$)',
        'Status Pagamento', 'Forma Pagamento', 'Data Pagamento',
        'Confirmado Por', 'Tamanho Camisa', 'Equipe', 'Assessoria', 'Cupom',
        'Itens Loja', 'Responsável Nome', 'Responsável CPF', 'Responsável Tel', 'Responsável Email', 'Responsável Nasc',
        'Contato Emergência Nome', 'Contato Emergência Tel',
        'Check-in Realizado', 'Data Check-in', 'Nº Touca', 'Retirado Por'
    ];

    const dataRows = athletesToExport.map(a => {
        let storeDesc = '';
        try {
            const items = typeof a.store_items === 'string' ? JSON.parse(a.store_items) : (a.store_items || []);
            if (Array.isArray(items) && items.length > 0) {
                storeDesc = items.map(it => `${it.quantity || 1}x ${it.name}`).join('; ');
            }
        } catch (e) { storeDesc = ''; }

        const totalPay = (parseFloat(a.total_amount) > 0 ? parseFloat(a.total_amount) : (parseFloat(a.price) || 0));

        return [
            a.id,
            a.name || '',
            formatCpf(a.cpf),
            a.email || '',
            formatPhone(a.phone),
            a.birth_date || '',
            a.gender || '',
            a.category || '',
            a.distance || '2 km',
            parseFloat(a.price) || 0,
            parseFloat(a.store_amount) || 0,
            totalPay,
            a.payment_status || '',
            a.payment_method || '',
            a.payment_date || '',
            a.confirmed_by || '',
            a.tshirt_size || '',
            a.team_name || a.assessoria_name || '',
            a.assessoria_name || '',
            a.coupon_code || '',
            storeDesc,
            a.responsible_name || '',
            a.responsible_cpf ? formatCpf(a.responsible_cpf) : '',
            a.responsible_phone ? formatPhone(a.responsible_phone) : '',
            a.responsible_email || '',
            a.responsible_birth || '',
            a.emergency_contact_name || '',
            a.emergency_contact_phone || '',
            a.checkin_status === 1 ? 'Sim' : 'Não',
            a.checkin_date || '',
            a.cap_number || '',
            a.kit_retrieved_by || ''
        ];
    });

    const dateStr = new Date().toISOString().split('T')[0];

    try {
        if (typeof XLSX === 'undefined' || !XLSX.utils) {
            throw new Error('Biblioteca XLSX não carregada.');
        }
        const wsData = [headers, ...dataRows];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Inscritos');
        XLSX.writeFile(wb, `Inscritos_Tubaroes_${dateStr}.xlsx`);
    } catch (err) {
        console.warn('Fallback para CSV devido a erro no XLSX:', err);
        const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const csvContent = '\uFEFF' + [headers, ...dataRows]
            .map(row => row.map(csvEscape).join(';'))
            .join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Inscritos_Tubaroes_${dateStr}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
};

// Setup Event Listeners
function setupEventListeners() {
    document.getElementById('athletes-search').addEventListener('input', () => loadAthletes());
    document.getElementById('filter-athlete-status').addEventListener('change', () => loadAthletes());
    document.getElementById('filter-athlete-checkin').addEventListener('change', () => loadAthletes());

    const membersSearch = document.getElementById('members-search');
    if (membersSearch) {
        membersSearch.addEventListener('input', () => loadMembers());
    }

    document.getElementById('btn-new-athlete-manual').addEventListener('click', () => {
        openManualAthleteModal();
    });

    // Assessorias & Cupons Listeners
    setupAssessoriasListeners();

    // Loja Listeners
    setupStoreListeners();
}

// Manual Athlete Registration (Admin action)
function openManualAthleteModal() {
    const html = `
        <div style="display: flex; flex-direction: column; gap: 12px;">
            <div>
                <label style="font-size: 0.8rem; color: var(--text-secondary);">Nome Completo *</label>
                <input type="text" id="man-name" placeholder="Nome do Atleta" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div>
                    <label style="font-size: 0.8rem; color: var(--text-secondary);">CPF *</label>
                    <input type="text" id="man-cpf" placeholder="000.000.000-00" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                </div>
                <div>
                    <label style="font-size: 0.8rem; color: var(--text-secondary);">Telefone / WhatsApp *</label>
                    <input type="text" id="man-phone" placeholder="(00) 00000-0000" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                </div>
            </div>
            <div>
                <label style="font-size: 0.8rem; color: var(--text-secondary);">E-mail *</label>
                <input type="email" id="man-email" placeholder="atleta@email.com" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div>
                    <label style="font-size: 0.8rem; color: var(--text-secondary);">Modalidade *</label>
                    <select id="man-category" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                        <optgroup label="Percurso 2 km">
                            <option value="adulto_2k">Travessia Adultos (2 km) - R$ 149</option>
                            <option value="adulto_assessoria_2k">Travessia Assessorias (2 km, com cupom) - R$ 119</option>
                            <option value="promocional_2k">Promocional de Largada (2 km) - R$ 99</option>
                            <option value="pcd_2k">Travessia PCD (2 km) - R$ 79</option>
                        </optgroup>
                        <optgroup label="Percurso 1 km">
                            <option value="adulto_1k">Travessia Adultos (1 km) - R$ 149</option>
                            <option value="adulto_assessoria_1k">Travessia Assessorias (1 km, com cupom) - R$ 119</option>
                            <option value="promocional_1k">Promocional de Largada (1 km) - R$ 99</option>
                            <option value="pcd_1k">Travessia PCD (1 km) - R$ 79</option>
                        </optgroup>
                        <optgroup label="Infantil">
                            <option value="kids">Travessia Kids - R$ 79</option>
                        </optgroup>
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.8rem; color: var(--text-secondary);">Camisa (M, G ou XG) *</label>
                    <select id="man-tshirt" style="width: 100%; padding: 8px; border-radius: 6px; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.15);">
                        <option value="M" selected>M</option>
                        <option value="G">G</option>
                        <option value="XG">XG</option>
                    </select>
                </div>
            </div>
        </div>
    `;

    createModal('Cadastrar Atleta Manualmente', html, async () => {
        const name = document.getElementById('man-name').value.trim();
        const cpf = document.getElementById('man-cpf').value.replace(/\D/g, '');
        const phone = document.getElementById('man-phone').value.trim();
        const email = document.getElementById('man-email').value.trim();
        const category_id = document.getElementById('man-category').value;
        const tshirt_size = document.getElementById('man-tshirt').value;

        if (!name || !cpf || !phone || !email) {
            alert('Preencha os campos obrigatórios');
            return;
        }

        const res = await postData('public/register-athlete', {
            name, cpf, phone, email, category_id, tshirt_size,
            emergency_contact_name: 'Organizador',
            emergency_contact_phone: phone
        });

        if (res.error) {
            alert('Erro: ' + res.error);
            return;
        }

        loadAthletes();
        loadDashboard();
        alert('Atleta cadastrado com sucesso!');
    });
}


// ═══════════════════════════════════════════════════════════════
// 7. ASSESSORIAS & CUPONS DE DESCONTO
// ═══════════════════════════════════════════════════════════════

// Carregar Assessorias
async function loadAssessorias() {
    const data = await fetchData('assessorias');
    const tbody = document.getElementById('table-assessorias');
    const select = document.getElementById('coupon-assessoria-select');
    const countEl = document.getElementById('ass-count-total');

    if (!data || !tbody) return;

    if (countEl) countEl.textContent = data.length;

    // Atualiza Select no formulário de criação de cupom
    if (select) {
        const prevVal = select.value;
        select.innerHTML = '<option value="" disabled selected>Selecione a Assessoria *</option>';
        data.forEach(a => {
            const opt = document.createElement('option');
            opt.value = a.id;
            opt.textContent = a.name;
            if (String(a.id) === String(prevVal)) opt.selected = true;
            select.appendChild(opt);
        });
    }

    tbody.innerHTML = '';
    if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhuma assessoria cadastrada até o momento.</td></tr>`;
        return;
    }

    data.forEach(a => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${a.id}</td>
            <td><strong>${a.name}</strong></td>
            <td>${a.responsible_name || '—'}</td>
            <td>${formatPhone(a.phone)}</td>
            <td><span class="badge" style="background: rgba(2, 132, 199, 0.15); color: #38bdf8; font-weight: 700; padding: 4px 10px; border-radius: 99px;">${a.coupons_count || 0} cupom(ns)</span></td>
            <td><span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; font-weight: 700; padding: 4px 10px; border-radius: 99px;">${a.athletes_count || 0} atleta(s)</span></td>
            <td>
                <button type="button" class="btn-icon btn-danger" onclick="deleteAssessoriaHandler(${a.id}, '${escapeHtml(a.name)}')" title="Excluir assessoria">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// Carregar Cupons
async function loadCoupons() {
    const data = await fetchData('coupons');
    const tbody = document.getElementById('table-coupons');
    const countEl = document.getElementById('coupons-count-total');

    if (!data || !tbody) return;

    if (countEl) countEl.textContent = data.length;

    tbody.innerHTML = '';
    if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum cupom ativo no momento.</td></tr>`;
        return;
    }

    data.forEach(c => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>
                <code style="font-size:1.05rem; font-weight:800; color:var(--gold); background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.3); padding:4px 10px; border-radius:6px; letter-spacing:0.06em; font-family:monospace;">
                    ${c.code}
                </code>
            </td>
            <td><strong>${c.assessoria_name}</strong></td>
            <td><span style="color: #34d399; font-weight: 700;">R$ 119,00</span></td>
            <td><span class="badge-status" style="background: rgba(255, 255, 255, 0.08); font-size:0.85rem;">${c.uses_count || 0} atleta(s)</span></td>
            <td>${formatDate(c.created_at)}</td>
            <td>
                <button type="button" class="btn-icon btn-danger" onclick="deleteCouponHandler(${c.id}, '${c.code}')" title="Excluir cupom">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// Excluir Assessoria
window.deleteAssessoriaHandler = async function(id, name) {
    if (!confirm(`Tem certeza de que deseja excluir a assessoria "${name}"? Todos os cupons vinculados a ela também serão removidos.`)) return;

    try {
        await deleteData('assessorias', id);
        loadAssessorias();
        loadCoupons();
    } catch (err) {
        alert('Erro ao excluir assessoria: ' + err.message);
    }
};

// Excluir Cupom
window.deleteCouponHandler = async function(id, code) {
    if (!confirm(`Deseja realmente desativar e excluir o cupom "${code}"?`)) return;

    try {
        await deleteData('coupons', id);
        loadCoupons();
        loadAssessorias();
    } catch (err) {
        alert('Erro ao excluir cupom: ' + err.message);
    }
};

function setupAssessoriasListeners() {
    const formAssessoria = document.getElementById('form-assessoria');
    if (formAssessoria) {
        formAssessoria.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('ass-name').value.trim();
            const responsible_name = document.getElementById('ass-resp').value.trim();
            const phone = document.getElementById('ass-phone').value.trim();
            const email = document.getElementById('ass-email').value.trim();

            if (!name) {
                alert('Informe o nome da assessoria.');
                return;
            }

            const res = await postData('assessorias', { name, responsible_name, phone, email });
            if (res.error) {
                alert('Erro: ' + res.error);
                return;
            }

            formAssessoria.reset();
            loadAssessorias();
            alert('Assessoria cadastrada com sucesso!');
        });
    }

    const formCoupon = document.getElementById('form-coupon');
    const inputCouponCode = document.getElementById('coupon-code-input');

    if (inputCouponCode) {
        inputCouponCode.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
        });
    }

    // Botão Gerar Código de Cupom com 5 letras e 2 números
    const btnGenCode = document.getElementById('btn-generate-code');
    if (btnGenCode) {
        btnGenCode.addEventListener('click', () => {
            const select = document.getElementById('coupon-assessoria-select');
            let base = 'TUBAS';

            if (select && select.value) {
                const optText = select.options[select.selectedIndex].text;
                const clean = optText
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^A-Za-z]/g, '')
                    .toUpperCase();

                if (clean.length >= 5) {
                    base = clean.slice(0, 5);
                } else if (clean.length > 0) {
                    base = (clean + 'TUBAS').slice(0, 5);
                }
            }

            // Garante 5 letras maiúsculas
            base = (base.replace(/[^A-Z]/g, '') + 'TUBAS').slice(0, 5);
            // 2 números de 01 a 99
            const num = String(Math.floor(Math.random() * 90) + 10);
            const generated = base + num;

            if (inputCouponCode) {
                inputCouponCode.value = generated;
            }
        });
    }

    if (formCoupon) {
        formCoupon.addEventListener('submit', async (e) => {
            e.preventDefault();
            const assessoria_id = document.getElementById('coupon-assessoria-select').value;
            const code = inputCouponCode ? inputCouponCode.value.trim().toUpperCase() : '';

            if (!assessoria_id) {
                alert('Selecione uma assessoria para vincular o cupom.');
                return;
            }

            if (!/^[A-Z]{5}[0-9]{2}$/.test(code)) {
                alert('Formato inválido! O cupom deve conter exatamente 5 letras seguidas de 2 números (Exemplo: TUBAS01).');
                return;
            }

            const res = await postData('coupons', { assessoria_id, code });
            if (res.error) {
                alert('Erro: ' + res.error);
                return;
            }

            if (inputCouponCode) inputCouponCode.value = '';
            loadCoupons();
            loadAssessorias();
            alert(`Cupom ${code} criado com sucesso para o valor de R$ 119,00!`);
        });
    }
}


// ═══════════════════════════════════════════════════════════════
// 8. LOJA & ESTOQUE INTEGRADO
// ═══════════════════════════════════════════════════════════════

// Carregar Produtos da Loja
async function loadStoreProducts() {
    const data = await fetchData('store_products');
    const tbody = document.getElementById('table-store-products');
    const countEl = document.getElementById('prod-count-total');

    if (!data || !tbody) return;

    if (countEl) countEl.textContent = data.length;

    tbody.innerHTML = '';
    if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum produto cadastrado na loja.</td></tr>`;
        return;
    }

    data.forEach(p => {
        const isSystemShirt = p.is_system === 1 || p.tshirt_size || (p.name && p.name.includes('Camisa Oficial do Evento'));
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${p.id}</td>
            <td>
                <strong>${escapeHtml(p.name)}</strong>
                ${isSystemShirt ? `<br><small style="color:#38bdf8; font-weight:700;"><i class="ri-shirt-line"></i> Item Fixo do Kit Atleta (${p.tshirt_size ? 'Tam ' + p.tshirt_size : 'Inscrições'})</small>` : ''}
            </td>
            <td>
                <div style="display:inline-flex; align-items:center; gap:8px;">
                    <button type="button" class="btn" style="padding:2px 8px; font-size:0.85rem;" onclick="quickAdjustStock(${p.id}, -1)" title="Diminuir 1">-</button>
                    <span style="font-weight:800; font-size:1.05rem; min-width:36px; text-align:center; color:${p.stock > 0 ? '#38bdf8' : '#f87171'}; cursor:pointer; text-decoration:underline dashed;" onclick="setExactStock(${p.id}, '${escapeHtml(p.name)}', ${p.stock})" title="Clique para alterar a quantidade">${p.stock}</span>
                    <button type="button" class="btn" style="padding:2px 8px; font-size:0.85rem;" onclick="quickAdjustStock(${p.id}, 1)" title="Aumentar 1">+</button>
                    <button type="button" class="btn" style="padding:2px 6px; font-size:0.75rem; background:rgba(255,255,255,0.08);" onclick="setExactStock(${p.id}, '${escapeHtml(p.name)}', ${p.stock})" title="Definir quantidade exata"><i class="ri-edit-line"></i></button>
                </div>
            </td>
            <td><strong style="color:var(--gold); font-size:1.05rem;">${formatCurrency(p.sell_price)}</strong></td>
            <td>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-size:0.85rem;" title="Marque para este item aparecer para compra no checkout da inscrição">
                    <input type="checkbox" ${p.show_in_checkout ? 'checked' : ''} onchange="toggleProductCheckout(${p.id}, this.checked)" style="width:18px; height:18px; cursor:pointer;">
                    <span style="font-weight:700; color:${p.show_in_checkout ? '#34d399' : 'var(--text-muted)'};">${p.show_in_checkout ? 'Sim (Visível)' : 'Não (Oculto)'}</span>
                </label>
            </td>
            <td>
                ${isSystemShirt ? `
                    <span title="Item fixo do kit atleta vinculado às inscrições. Não pode ser excluído do estoque." style="display:inline-flex; align-items:center; gap:4px; font-size:0.75rem; color:#38bdf8; background:rgba(56,189,248,0.12); padding:5px 10px; border-radius:6px; font-weight:700; border:1px solid rgba(56,189,248,0.25);">
                        <i class="ri-lock-line"></i> Item do Kit (Fixo)
                    </span>
                ` : `
                    <button type="button" class="btn-icon btn-danger" onclick="deleteProductHandler(${p.id}, '${escapeHtml(p.name)}')" title="Excluir produto">
                        <i class="ri-delete-bin-line"></i>
                    </button>
                `}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// Alternar visibilidade no checkout da inscrição
window.toggleProductCheckout = async function(id, isChecked) {
    try {
        await putData(`store_products/${id}`, { show_in_checkout: isChecked ? 1 : 0 });
        loadStoreProducts();
    } catch (err) {
        alert('Erro ao atualizar visibilidade: ' + err.message);
    }
};

// Definir quantidade exata de estoque (para o organizador corrigir facilmente)
window.setExactStock = async function(id, name, currentStock) {
    const input = prompt(`Definir estoque exato para:\n"${name}"\n\nQuantidade atual: ${currentStock}\nDigite o novo valor do estoque:`, currentStock);
    if (input === null) return;
    const val = parseInt(input.trim(), 10);
    if (isNaN(val) || val < 0) {
        alert('Por favor, informe uma quantidade válida (número inteiro igual ou maior que zero).');
        return;
    }
    try {
        await putData(`store_products/${id}`, { stock: val });
        loadStoreProducts();
    } catch (err) {
        alert('Erro ao atualizar estoque: ' + err.message);
    }
};

// Ajuste rápido de estoque (+1 / -1)
window.quickAdjustStock = async function(id, delta) {
    try {
        await putData(`store_products/${id}/stock`, { stock: delta });
        loadStoreProducts();
    } catch (err) {
        alert('Erro ao ajustar estoque: ' + err.message);
    }
};

// Excluir Produto
window.deleteProductHandler = async function(id, name) {
    if (!confirm(`Deseja realmente excluir o produto "${name}" da loja?`)) return;

    try {
        await deleteData('store_products', id);
        loadStoreProducts();
    } catch (err) {
        alert('Erro ao excluir produto: ' + err.message);
    }
};

function setupStoreListeners() {
    const formProduct = document.getElementById('form-product');
    if (formProduct) {
        formProduct.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('prod-name').value.trim();
            const stock = parseInt(document.getElementById('prod-stock').value, 10);
            const sell_price = parseFloat(document.getElementById('prod-price').value);

            if (!name || isNaN(stock) || isNaN(sell_price)) {
                alert('Preencha todos os campos do produto corretamente.');
                return;
            }

            const show_in_checkout = document.getElementById('prod-checkout') ? (document.getElementById('prod-checkout').checked ? 1 : 0) : 1;

            const res = await postData('store_products', {
                name,
                stock: Math.max(0, stock),
                cost_price: 0,
                sell_price: Math.max(0, sell_price),
                show_in_checkout
            });

            if (res.error) {
                alert('Erro: ' + res.error);
                return;
            }

            formProduct.reset();
            loadStoreProducts();
            alert('Produto cadastrado com sucesso!');
        });
    }
}

function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/'/g, '&#39;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// ═══════════════════════════════════════════════════════════════
// GESTÃO DE MEMBROS CADASTRADOS (PERFIS TUTUBAS)
// ═══════════════════════════════════════════════════════════════
const MEMBER_MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function calcMemberTimeInGroup(joinedMonth, joinedYear) {
    if (!joinedMonth || !joinedYear) return 'Não informado';
    const now = new Date();
    let totalMonths = (now.getFullYear() - parseInt(joinedYear, 10)) * 12 + ((now.getMonth() + 1) - parseInt(joinedMonth, 10));
    if (totalMonths < 0) totalMonths = 0;
    const yrs = Math.floor(totalMonths / 12);
    const mos = totalMonths % 12;
    const parts = [];
    if (yrs > 0) parts.push(`${yrs} ${yrs === 1 ? 'ano' : 'anos'}`);
    if (mos > 0 || yrs === 0) parts.push(`${mos} ${mos === 1 ? 'mês' : 'meses'}`);
    return `${MEMBER_MONTH_NAMES[joinedMonth - 1] || joinedMonth}/${joinedYear} (${parts.join(' e ')})`;
}

function calcMemberAge(birthDate) {
    if (!birthDate) return null;
    const m = String(birthDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const bY = parseInt(m[1], 10), bM = parseInt(m[2], 10), bD = parseInt(m[3], 10);
    const now = new Date();
    let age = now.getFullYear() - bY;
    if ((now.getMonth() + 1) < bM || ((now.getMonth() + 1) === bM && now.getDate() < bD)) age--;
    return age > 0 && age < 120 ? age : null;
}

async function loadMembers() {
    const searchEl = document.getElementById('members-search');
    const search = searchEl ? searchEl.value.trim() : '';
    const members = await fetchData(`admin/members?search=${encodeURIComponent(search)}`);
    if (!members) return;

    const countEl = document.getElementById('members-count-total');
    if (countEl) countEl.textContent = members.length;

    const tbody = document.getElementById('table-members');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (members.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum membro cadastrado encontrado.</td></tr>`;
        return;
    }

    members.forEach(m => {
        const displayName = m.full_name || m.username || m.email;
        const initial = escapeHtml(String(displayName).trim().charAt(0).toUpperCase());
        const avatarCell = m.avatar_url
            ? `<img src="${escapeHtml(m.avatar_url)}" alt="${escapeHtml(displayName)}" style="width: 36px; height: 36px; border-radius: 50%; object-fit: cover; border: 2px solid var(--gold); flex-shrink: 0;">`
            : `<div style="width: 36px; height: 36px; border-radius: 50%; background: rgba(245, 158, 11, 0.2); border: 2px solid var(--gold); display: flex; align-items: center; justify-content: center; font-weight: 800; color: var(--gold-light); flex-shrink: 0;">${initial}</div>`;

        const joinedLabel = (m.joined_month && m.joined_year)
            ? `${MEMBER_MONTH_NAMES[m.joined_month - 1] || m.joined_month}/${m.joined_year}`
            : '—';

        const hasBlackCap = Boolean(m.black_cap_event || m.black_cap_proof);
        const blackCapBadge = hasBlackCap
            ? `<span class="badge-status" style="background: #000; color: #fbbf24; border: 1px solid #fbbf24;">🖤 ${m.black_cap_proof ? 'Com Comprovante' : 'Registrado'}</span>`
            : `<span style="color: var(--text-secondary); font-size: 0.85rem;">—</span>`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>
                <div style="display: flex; align-items: center; gap: 10px;">
                    ${avatarCell}
                    <div>
                        <div style="font-weight: 700; color: #fff;">${escapeHtml(displayName)}</div>
                        ${m.username ? `<small style="color: var(--text-secondary);">@${escapeHtml(m.username)}</small>` : ''}
                    </div>
                </div>
            </td>
            <td>
                <div style="font-size: 0.88rem; color: #e2e8f0;">${escapeHtml(m.email)}</div>
                <small style="color: #38bdf8;">${m.auth_provider === 'google' ? 'Google' : (m.auth_provider === 'both' ? 'Google + Senha' : 'Usuário/Senha')}</small>
            </td>
            <td>${m.phone ? formatPhone(m.phone) : '—'}</td>
            <td>${escapeHtml(joinedLabel)}</td>
            <td>${blackCapBadge}</td>
            <td>
                <div style="display: flex; gap: 6px;">
                    <button type="button" class="btn btn-primary" onclick="openMemberModal(${m.id})" style="padding: 5px 12px; font-size: 0.82rem; display: inline-flex; align-items: center; gap: 5px;">
                        <i class="ri-eye-line"></i> Visualizar Ficha
                    </button>
                    <button type="button" class="btn-icon btn-danger" onclick="deleteMemberHandler(${m.id}, '${escapeHtml(displayName)}')" title="Excluir membro">
                        <i class="ri-delete-bin-line"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

window.openMemberModal = async function(memberId) {
    const m = await fetchData(`admin/members/${memberId}`);
    if (!m || m.error) {
        alert('Erro ao carregar ficha do membro.');
        return;
    }

    const displayName = m.full_name || m.username || m.email;
    const initial = escapeHtml(String(displayName).trim().charAt(0).toUpperCase());
    const avatarHtml = m.avatar_url
        ? `<a href="${escapeHtml(m.avatar_url)}" target="_blank" title="Abrir foto em tamanho original"><img src="${escapeHtml(m.avatar_url)}" alt="${escapeHtml(displayName)}" style="width: 84px; height: 84px; border-radius: 50%; object-fit: cover; border: 3px solid var(--gold); cursor: pointer;"></a>`
        : `<div style="width: 84px; height: 84px; border-radius: 50%; background: rgba(245, 158, 11, 0.2); border: 3px solid var(--gold); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 2rem; color: var(--gold-light);">${initial}</div>`;

    const age = calcMemberAge(m.birth_date);
    const sportsList = ['Natação em Águas Abertas', ...(Array.isArray(m.sports) ? m.sports : [])];
    if (m.other_sports) sportsList.push(m.other_sports);

    const modalHTML = `
        <div class="athlete-modal-container">
            <div class="athlete-modal-header" style="align-items: center; gap: 1rem;">
                <div style="display: flex; align-items: center; gap: 14px;">
                    ${avatarHtml}
                    <div>
                        <h2 style="font-size: 1.4rem; color: #fff; margin-bottom: 4px;">${escapeHtml(displayName)}</h2>
                        <div style="font-size: 0.85rem; color: var(--text-secondary);">
                            Membro #${m.id} • @${escapeHtml(m.username || 'membro')} • Cadastrado em ${formatDate(m.created_at)}
                        </div>
                        <div style="margin-top: 6px; display: flex; gap: 6px; flex-wrap: wrap;">
                            <span class="badge-status" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35);">
                                Acesso: ${m.auth_provider === 'google' ? 'Google' : (m.auth_provider === 'both' ? 'Google + Senha' : 'Usuário e Senha')}
                            </span>
                            ${m.black_cap_event && m.black_cap_proof ? `<span class="badge-status" style="background: #000; color: #fbbf24; border: 1px solid #fbbf24;">🖤 Desafio Touca Preta</span>` : ''}
                        </div>
                    </div>
                </div>
            </div>

            <div class="athlete-info-grid">
                <div class="info-field">
                    <label>E-mail</label>
                    <div class="val">${escapeHtml(m.email)}</div>
                </div>
                <div class="info-field">
                    <label>WhatsApp / Telefone</label>
                    <div class="val">
                        ${m.phone ? `<a href="https://wa.me/55${String(m.phone).replace(/\D/g, '')}" target="_blank" style="color: #34d399; text-decoration: none;"><i class="ri-whatsapp-line"></i> ${formatPhone(m.phone)}</a>` : '—'}
                    </div>
                </div>
                <div class="info-field">
                    <label>Data de Nascimento</label>
                    <div class="val">${m.birth_date ? `${formatDate(m.birth_date)}${age ? ` (${age} anos)` : ''}` : '—'}</div>
                </div>
                <div class="info-field">
                    <label>Ingresso nos Tubarões (WhatsApp)</label>
                    <div class="val" style="color: var(--gold-light);">${escapeHtml(calcMemberTimeInGroup(m.joined_month, m.joined_year))}</div>
                </div>
                <div class="info-field" style="grid-column: 1 / -1;">
                    <label>Endereço Completo</label>
                    <div class="val">${escapeHtml(m.address || 'Não informado')}</div>
                </div>

                <div class="info-field" style="grid-column: 1 / -1;">
                    <label>Esportes Praticados</label>
                    <div class="val" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px;">
                        ${sportsList.map(s => `<span style="background: rgba(56, 189, 248, 0.14); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); padding: 4px 10px; border-radius: 99px; font-size: 0.82rem; font-weight: 700;">${escapeHtml(s)}</span>`).join('')}
                    </div>
                </div>

                <div class="info-field" style="grid-column: 1 / -1;">
                    <label>Títulos e Conquistas</label>
                    <div class="val" style="white-space: pre-wrap; font-size: 0.92rem; color: #e2e8f0;">${escapeHtml(m.titles || 'Nenhum título informado ainda.')}</div>
                </div>

                <div class="info-field" style="grid-column: 1 / -1; background: rgba(0, 0, 0, 0.45); padding: 14px; border-radius: 10px; border: 1px solid rgba(245, 158, 11, 0.35);">
                    <label style="color: var(--gold-light);"><i class="ri-award-fill"></i> Desafio Touca Preta (10 km+)</label>
                    <div style="margin-top: 8px; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; font-size: 0.92rem;">
                        <div><strong>Prova Oficial:</strong> ${escapeHtml(m.black_cap_event || 'Não informada')}</div>
                        <div><strong>Data da Prova:</strong> ${m.black_cap_date ? formatDate(m.black_cap_date) : '—'}</div>
                    </div>
                    ${m.black_cap_proof ? `
                        <div style="margin-top: 12px;">
                            <div style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 6px;">Foto do Comprovante Anexado:</div>
                            <a href="${escapeHtml(m.black_cap_proof)}" target="_blank" style="display: inline-block;">
                                <img src="${escapeHtml(m.black_cap_proof)}" alt="Comprovante Touca Preta" style="max-width: 100%; max-height: 280px; border-radius: 10px; border: 2px solid var(--gold); object-fit: contain; background: #000;">
                            </a>
                            <div style="margin-top: 6px;">
                                <a href="${escapeHtml(m.black_cap_proof)}" target="_blank" style="color: #38bdf8; font-size: 0.85rem; text-decoration: none; font-weight: 700;">
                                    <i class="ri-external-link-line"></i> Abrir Comprovante em Nova Aba
                                </a>
                            </div>
                        </div>
                    ` : `<div style="margin-top: 8px; font-size: 0.85rem; color: var(--text-secondary);">Nenhuma foto de comprovante anexada ainda.</div>`}
                </div>
            </div>
        </div>
    `;

    createModal(`Ficha do Membro — ${escapeHtml(displayName)}`, modalHTML, null, false, '760px');
};

window.deleteMemberHandler = async function(memberId, name) {
    if (!confirm(`Deseja excluir permanentemente o perfil do membro "${name}"?`)) return;
    try {
        const res = await fetch(`${API_URL}/admin/members/${memberId}`, { method: 'DELETE', credentials: 'include' });
        if (!res.ok) {
            const err = await res.json();
            alert('Erro ao excluir: ' + (err.error || 'Falha desconhecida'));
            return;
        }
        loadMembers();
    } catch (e) {
        alert('Erro ao excluir membro: ' + e.message);
    }
};

