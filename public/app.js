/* БізнесПортал — фронтенд (vanilla JS, без залежностей) */
(function () {
  'use strict';

  var state = { settings: null, appState: null, accessCode: localStorage.getItem('accessCode') || '' };

  // ---------- helpers ----------
  function $(sel) { return document.querySelector(sel); }
  function $all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtMoney(n) {
    var v = Number(n || 0).toFixed(2).split('.');
    return v[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + v[1] + ' грн';
  }
  function api(path, options) {
    options = options || {};
    options.headers = options.headers || {};
    options.headers['Content-Type'] = 'application/json';
    if (state.accessCode) options.headers['x-access-code'] = state.accessCode;
    return fetch(path, options).then(function (res) {
      if (res.status === 401) { showLogin(true); throw new Error('Потрібен код доступу'); }
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error || ('Помилка ' + res.status));
        return data;
      });
    });
  }
  function printUrl(u) {
    return state.accessCode ? u + '?code=' + encodeURIComponent(state.accessCode) : u;
  }

  // ---------- login ----------
  function showLogin(withError) {
    $('#login-overlay').classList.remove('hidden');
    if (withError && state.accessCode) $('#login-error').textContent = 'Невірний код доступу';
  }
  $('#login-btn').addEventListener('click', tryLogin);
  $('#login-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryLogin(); });
  function tryLogin() {
    state.accessCode = $('#login-code').value.trim();
    localStorage.setItem('accessCode', state.accessCode);
    $('#login-error').textContent = '';
    init();
  }

  // ---------- navigation ----------
  function showView(name) {
    $all('.view').forEach(function (v) { v.classList.remove('active'); });
    $all('.nav-link').forEach(function (l) { l.classList.toggle('active', l.dataset.view === name); });
    var el = $('#view-' + name);
    if (!el) { name = 'dashboard'; el = $('#view-dashboard'); }
    el.classList.add('active');
    if (name === 'dashboard') loadDashboard();
    if (name === 'crm') loadCrm();
    if (name === 'documents') loadDocuments();
    if (name === 'payroll') loadPayroll();
    if (name === 'integrations') loadIntegrations();
  }
  window.addEventListener('hashchange', function () { showView(location.hash.slice(1) || 'dashboard'); });

  // ---------- dashboard ----------
  function loadDashboard() {
    Promise.all([
      api('/api/companies'), api('/api/employees'), api('/api/documents'), api('/api/payroll'),
    ]).then(function (r) {
      var companies = r[0], employees = r[1], docs = r[2], payroll = r[3];
      var invoices = docs.filter(function (d) { return d.type === 'invoice'; });
      var sum = invoices.reduce(function (a, d) { return a + (d.total || 0); }, 0);
      $('#dash-stats').innerHTML =
        stat(companies.length, 'контрагентів у CRM') +
        stat(employees.length, 'працівників') +
        stat(docs.length, 'документів (рахунки + акти)') +
        stat(fmtMoney(sum), 'виставлено рахунків на суму');
      $('#dash-docs').innerHTML = docsTable(docs.slice(0, 6)) || '<div class="empty-state">Документів поки немає — створіть перший через AI-агента або вкладку «Документи»</div>';
    }).catch(function () {});
  }
  function stat(num, lbl) {
    return '<div class="stat"><div class="num">' + esc(num) + '</div><div class="lbl">' + esc(lbl) + '</div></div>';
  }

  // ---------- chat ----------
  var chatHistory = [];
  $('#chat-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = $('#chat-input');
    var text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendChat(text);
  });
  $all('#chat-suggestions .chip').forEach(function (chip) {
    chip.addEventListener('click', function () { sendChat(chip.textContent); });
  });
  function addMsg(role, html) {
    var div = document.createElement('div');
    div.className = 'msg ' + role;
    div.innerHTML = '<div class="msg-body">' + html + '</div>';
    $('#chat-log').appendChild(div);
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
    return div;
  }
  function linkify(text) {
    var safe = esc(text);
    return safe.replace(/(\/print\/(?:doc|payroll)\/[\w-]+)/g, function (m) {
      return '<a href="' + printUrl(m) + '" target="_blank">' + m + ' ↗</a>';
    });
  }
  function sendChat(text) {
    addMsg('user', esc(text));
    chatHistory.push({ role: 'user', content: text });
    var typing = addMsg('agent', '<span class="typing">Агент працює…</span>');
    $('#chat-send').disabled = true;
    api('/api/agent/chat', { method: 'POST', body: JSON.stringify({ messages: chatHistory }) })
      .then(function (res) {
        chatHistory.push({ role: 'assistant', content: res.reply });
        var html = linkify(res.reply);
        if (res.steps && res.steps.length) {
          html += '<div class="steps">' + res.steps.map(function (s) {
            return '<div class="step ' + (s.ok ? 'ok' : 'fail') + '">' + esc(s.tool) +
              (s.ok ? '' : ' — ' + esc(s.error || 'помилка')) + '</div>';
          }).join('') + '</div>';
        }
        typing.querySelector('.msg-body').innerHTML = html;
      })
      .catch(function (e) {
        typing.querySelector('.msg-body').innerHTML = '⚠️ ' + esc(e.message);
      })
      .finally(function () {
        $('#chat-send').disabled = false;
        $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
      });
  }

  // ---------- CRM ----------
  $all('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      $all('.tab').forEach(function (x) { x.classList.remove('active'); });
      t.classList.add('active');
      $all('.tab-content').forEach(function (c) { c.classList.add('hidden'); });
      $('#tab-' + t.dataset.tab).classList.remove('hidden');
    });
  });
  var searchTimer = null;
  $('#company-search').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCompanies, 300);
  });
  function loadCrm() { loadCompanies(); loadEmployees(); loadProducts(); }
  function loadCompanies() {
    var q = $('#company-search').value.trim();
    api('/api/companies' + (q ? '?query=' + encodeURIComponent(q) : '')).then(function (list) {
      $('#companies-table').innerHTML = list.length
        ? '<table class="data"><tr><th>Назва</th><th>ЄДРПОУ</th><th>Контакти</th><th>Нотатки</th></tr>' +
          list.map(function (c) {
            return '<tr><td><b>' + esc(c.name) + '</b></td><td>' + esc(c.edrpou || '—') + '</td><td>' +
              esc(c.email || '') + (c.phone ? '<br>' + esc(c.phone) : '') + '</td><td>' + esc(c.notes || '') + '</td></tr>';
          }).join('') + '</table>'
        : '<div class="empty-state">Нічого не знайдено</div>';
    }).catch(function () {});
  }
  function loadEmployees() {
    api('/api/employees').then(function (list) {
      $('#employees-table').innerHTML = list.length
        ? '<table class="data"><tr><th>ПІБ</th><th>Посада</th><th class="r">Оклад</th><th>IBAN</th></tr>' +
          list.map(function (e) {
            return '<tr><td><b>' + esc(e.name) + '</b></td><td>' + esc(e.position || '—') + '</td><td class="r">' +
              fmtMoney(e.salary) + '</td><td>' + esc(e.iban || '—') + '</td></tr>';
          }).join('') + '</table>'
        : '<div class="empty-state">Працівників немає</div>';
    }).catch(function () {});
  }
  function loadProducts() {
    api('/api/products').then(function (list) {
      $('#products-table').innerHTML = list.length
        ? '<table class="data"><tr><th>Назва</th><th>Од.</th><th class="r">Ціна</th></tr>' +
          list.map(function (p) {
            return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.unit || '—') + '</td><td class="r">' + fmtMoney(p.price) + '</td></tr>';
          }).join('') + '</table>'
        : '<div class="empty-state">Прайс порожній</div>';
    }).catch(function () {});
  }
  $('#company-add-btn').addEventListener('click', function () {
    openModal('Новий контрагент', [
      { f: 'name', ph: 'Назва компанії *' }, { f: 'edrpou', ph: 'ЄДРПОУ' }, { f: 'iban', ph: 'IBAN' },
      { f: 'bank', ph: 'Банк' }, { f: 'address', ph: 'Адреса' }, { f: 'director', ph: 'Керівник' },
      { f: 'email', ph: 'Email' }, { f: 'phone', ph: 'Телефон' }, { f: 'notes', ph: 'Нотатки' },
    ], function (data) {
      if (!data.name) return Promise.reject(new Error('Вкажіть назву'));
      return api('/api/companies', { method: 'POST', body: JSON.stringify(data) }).then(loadCompanies);
    });
  });
  $('#employee-add-btn').addEventListener('click', function () {
    openModal('Новий працівник', [
      { f: 'name', ph: 'ПІБ *' }, { f: 'position', ph: 'Посада' }, { f: 'salary', ph: 'Оклад, грн *' },
      { f: 'iban', ph: 'IBAN для виплат' }, { f: 'taxId', ph: 'РНОКПП' },
    ], function (data) {
      if (!data.name || !Number(data.salary)) return Promise.reject(new Error('Вкажіть ПІБ та оклад'));
      return api('/api/employees', { method: 'POST', body: JSON.stringify(data) }).then(loadEmployees);
    });
  });

  // ---------- documents ----------
  $('#doc-filter').addEventListener('change', loadDocuments);
  function loadDocuments() {
    var type = $('#doc-filter').value;
    api('/api/documents' + (type ? '?type=' + type : '')).then(function (docs) {
      $('#documents-table').innerHTML = docsTable(docs) ||
        '<div class="empty-state">Документів немає. Натисніть «+ Новий рахунок» або попросіть AI-агента.</div>';
    }).catch(function () {});
  }
  function docsTable(docs) {
    if (!docs.length) return '';
    return '<table class="data"><tr><th>Номер</th><th>Тип</th><th>Дата</th><th>Контрагент</th><th class="r">Сума</th><th></th></tr>' +
      docs.map(function (d) {
        return '<tr><td><b>' + esc(d.number) + '</b></td><td>' + (d.type === 'invoice' ? 'Рахунок' : 'Акт') + '</td><td>' +
          esc(d.date) + '</td><td>' + esc(d.buyer && d.buyer.name || '') + '</td><td class="r">' + fmtMoney(d.total) +
          '</td><td><a href="' + printUrl('/print/doc/' + d.id) + '" target="_blank">Друк ↗</a></td></tr>';
      }).join('') + '</table>';
  }
  $('#doc-new-invoice').addEventListener('click', function () { openDocModal('invoice'); });
  $('#doc-new-act').addEventListener('click', function () { openDocModal('act'); });

  function openDocModal(type) {
    Promise.all([api('/api/companies'), api('/api/products')]).then(function (r) {
      var companies = r[0], products = r[1];
      var title = type === 'invoice' ? 'Новий рахунок-фактура' : 'Новий акт виконаних робіт';
      var card = $('#modal-card');
      card.innerHTML = '<h3>' + title + '</h3><div class="form-col">' +
        '<select id="m-buyer">' + companies.map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
        }).join('') + '</select>' +
        '<input id="m-date" type="date" value="' + new Date().toISOString().slice(0, 10) + '">' +
        '<div class="items-editor" id="m-items"></div>' +
        '<button class="btn" id="m-add-item">+ Додати позицію</button>' +
        '<div class="toolbar"><button class="btn primary" id="m-save">Створити документ</button>' +
        '<button class="btn" id="m-cancel">Скасувати</button><span id="m-error" class="muted"></span></div></div>';
      $('#modal').classList.remove('hidden');
      function addItemRow() {
        var row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = '<select class="i-name">' + products.map(function (p) {
            return '<option value="' + esc(p.name) + '" data-price="' + p.price + '" data-unit="' + esc(p.unit) + '">' + esc(p.name) + '</option>';
          }).join('') + '<option value="__custom">— інша позиція —</option></select>' +
          '<input class="i-qty" type="number" value="1" min="0.01" step="0.01">' +
          '<input class="i-price" type="number" placeholder="Ціна" step="0.01">' +
          '<button type="button" title="Видалити">✕</button>';
        var sel = row.querySelector('.i-name');
        var priceInput = row.querySelector('.i-price');
        function syncPrice() {
          var opt = sel.selectedOptions[0];
          if (opt && opt.dataset.price) priceInput.value = opt.dataset.price;
          if (sel.value === '__custom') {
            var inp = document.createElement('input');
            inp.className = 'i-name';
            inp.placeholder = 'Назва позиції';
            row.replaceChild(inp, sel);
            priceInput.value = '';
          }
        }
        sel.addEventListener('change', syncPrice);
        syncPrice();
        row.querySelector('button').addEventListener('click', function () { row.remove(); });
        $('#m-items').appendChild(row);
      }
      addItemRow();
      $('#m-add-item').addEventListener('click', addItemRow);
      $('#m-cancel').addEventListener('click', closeModal);
      $('#m-save').addEventListener('click', function () {
        var items = $all('#m-items .item-row').map(function (row) {
          var nameEl = row.querySelector('.i-name');
          var name = nameEl.tagName === 'SELECT' ? nameEl.value : nameEl.value.trim();
          var unitOpt = nameEl.tagName === 'SELECT' && nameEl.selectedOptions[0];
          return {
            name: name,
            qty: Number(row.querySelector('.i-qty').value) || 1,
            price: Number(row.querySelector('.i-price').value) || 0,
            unit: (unitOpt && unitOpt.dataset.unit) || 'послуга',
          };
        }).filter(function (i) { return i.name && i.name !== '__custom'; });
        if (!items.length) { $('#m-error').textContent = 'Додайте хоча б одну позицію'; return; }
        api('/api/documents/' + type, {
          method: 'POST',
          body: JSON.stringify({ buyerId: $('#m-buyer').value, date: $('#m-date').value, items: items }),
        }).then(function (doc) {
          closeModal();
          loadDocuments();
          window.open(printUrl('/print/doc/' + doc.id), '_blank');
        }).catch(function (e) { $('#m-error').textContent = e.message; });
      });
    });
  }

  // ---------- payroll ----------
  $('#payroll-run').addEventListener('click', function () {
    var period = $('#payroll-period').value.trim();
    if (!period) { $('#payroll-period').focus(); return; }
    api('/api/payroll', { method: 'POST', body: JSON.stringify({ period: period }) })
      .then(function (batch) {
        loadPayroll();
        window.open(printUrl('/print/payroll/' + batch.id), '_blank');
      })
      .catch(function (e) { alert(e.message); });
  });
  function loadPayroll() {
    if (!$('#payroll-period').value) {
      var months = ['січень','лютий','березень','квітень','травень','червень','липень','серпень','вересень','жовтень','листопад','грудень'];
      var now = new Date();
      $('#payroll-period').value = months[now.getMonth()] + ' ' + now.getFullYear();
    }
    api('/api/payroll').then(function (list) {
      $('#payroll-table').innerHTML = list.length
        ? '<table class="data"><tr><th>Період</th><th class="r">Нараховано</th><th class="r">До виплати</th><th class="r">Податки (ПДФО+ВЗ+ЄСВ)</th><th class="r">Платіжок</th><th></th></tr>' +
          list.map(function (b) {
            var taxes = (b.totals.pdfo + b.totals.vz + b.totals.esv);
            return '<tr><td><b>' + esc(b.period) + '</b></td><td class="r">' + fmtMoney(b.totals.gross) +
              '</td><td class="r">' + fmtMoney(b.totals.net) + '</td><td class="r">' + fmtMoney(taxes) +
              '</td><td class="r">' + b.payments.length + '</td><td><a href="' + printUrl('/print/payroll/' + b.id) +
              '" target="_blank">Відомість ↗</a></td></tr>';
          }).join('') + '</table>'
        : '<div class="empty-state">Відомостей ще немає. Вкажіть період і натисніть «Сформувати».</div>';
    }).catch(function () {});
  }

  // ---------- integrations ----------
  function loadIntegrations() {
    api('/api/settings').then(function (s) {
      state.settings = s;
      $all('input[name="mode"]').forEach(function (r) { r.checked = (r.value === s.mode); });
      $('#rest-baseUrl').value = s.rest.baseUrl || '';
      $('#rest-apiToken').value = s.rest.apiToken || '';
      $('#odata-baseUrl').value = s.odata1c.baseUrl || '';
      $('#odata-username').value = s.odata1c.username || '';
      $('#odata-password').value = s.odata1c.password || '';
      $('#ai-model').value = s.aiModel || '';
      syncConfigBlocks();
    });
    api('/api/state').then(function (st) {
      state.appState = st;
      var c = st.myCompany || {};
      $all('#mycompany-form input').forEach(function (inp) { inp.value = c[inp.dataset.f] || ''; });
      updateBadges();
    });
  }
  function syncConfigBlocks() {
    var mode = (document.querySelector('input[name="mode"]:checked') || {}).value || 'demo';
    $('#rest-config').classList.toggle('hidden', mode !== 'rest');
    $('#odata-config').classList.toggle('hidden', mode !== 'odata1c');
  }
  $all('input[name="mode"]').forEach(function (r) { r.addEventListener('change', syncConfigBlocks); });
  function collectSettings() {
    return {
      mode: (document.querySelector('input[name="mode"]:checked') || {}).value || 'demo',
      rest: { baseUrl: $('#rest-baseUrl').value.trim(), apiToken: $('#rest-apiToken').value.trim() },
      odata1c: {
        baseUrl: $('#odata-baseUrl').value.trim(),
        username: $('#odata-username').value.trim(),
        password: $('#odata-password').value,
      },
      aiModel: $('#ai-model').value.trim(),
    };
  }
  $('#integration-save').addEventListener('click', function () {
    api('/api/settings', { method: 'PUT', body: JSON.stringify(collectSettings()) })
      .then(function () { $('#integration-status').textContent = '✔ Збережено'; updateBadgesFromSettings(); })
      .catch(function (e) { $('#integration-status').textContent = '✖ ' + e.message; });
  });
  $('#integration-test').addEventListener('click', function () {
    $('#integration-status').textContent = 'Перевіряю…';
    api('/api/integration/test', { method: 'POST', body: JSON.stringify(collectSettings()) })
      .then(function (r) {
        $('#integration-status').textContent = r.ok
          ? '✔ Зʼєднання працює, знайдено контрагентів: ' + r.companiesFound
          : '✖ ' + (r.error || 'не вдалося підключитися');
      })
      .catch(function (e) { $('#integration-status').textContent = '✖ ' + e.message; });
  });
  $('#mycompany-save').addEventListener('click', function () {
    var patch = {};
    $all('#mycompany-form input').forEach(function (inp) { patch[inp.dataset.f] = inp.value.trim(); });
    api('/api/my-company', { method: 'PUT', body: JSON.stringify(patch) })
      .then(function () { $('#mycompany-status').textContent = '✔ Збережено'; })
      .catch(function (e) { $('#mycompany-status').textContent = '✖ ' + e.message; });
  });
  $('#demo-reset').addEventListener('click', function () {
    if (!confirm('Скинути всі дані до початкових демо-даних?')) return;
    api('/api/demo/reset', { method: 'POST' }).then(function () {
      alert('Демо-дані відновлено');
      loadDashboard();
    });
  });
  function updateBadges() {
    var st = state.appState || {};
    var modeNames = { demo: 'демо-режим', rest: 'CRM: REST API', odata1c: 'CRM: 1С OData' };
    $('#mode-badge').textContent = modeNames[st.mode] || st.mode || '';
    var llm = st.llm || {};
    $('#llm-badge').textContent = llm.provider === 'none' ? '⚠ LLM не налаштовано' : ('LLM: ' + (llm.model || llm.provider));
    $('#dash-company').textContent = st.myCompany ? st.myCompany.name : '';
  }
  function updateBadgesFromSettings() {
    api('/api/state').then(function (st) { state.appState = st; updateBadges(); });
  }

  // ---------- modal generic ----------
  function openModal(title, fields, onSave) {
    var card = $('#modal-card');
    card.innerHTML = '<h3>' + esc(title) + '</h3><div class="form-col">' +
      fields.map(function (f) { return '<input data-f="' + f.f + '" placeholder="' + esc(f.ph) + '">'; }).join('') +
      '<div class="toolbar"><button class="btn primary" id="m-save">Зберегти</button>' +
      '<button class="btn" id="m-cancel">Скасувати</button><span id="m-error" class="muted"></span></div></div>';
    $('#modal').classList.remove('hidden');
    $('#m-cancel').addEventListener('click', closeModal);
    $('#m-save').addEventListener('click', function () {
      var data = {};
      $all('#modal-card input').forEach(function (inp) { data[inp.dataset.f] = inp.value.trim(); });
      onSave(data).then(closeModal).catch(function (e) { $('#m-error').textContent = e.message; });
    });
  }
  function closeModal() { $('#modal').classList.add('hidden'); }
  $('#modal').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeModal(); });

  // ---------- init ----------
  function init() {
    api('/api/state').then(function (st) {
      state.appState = st;
      $('#login-overlay').classList.add('hidden');
      updateBadges();
      showView(location.hash.slice(1) || 'dashboard');
    }).catch(function () { /* login overlay вже показано */ });
  }
  init();
})();
