// ==UserScript==
// @name         DeepSeek Original + Gopath Email TurboCheck AutoClose v15.1 (Fix Silang Merah)
// @namespace    http://tampermonkey.net/
// @version      15.1
// @description  Bubble LiveChat dengan pengecekan email otomatis. Teks "Email telah di pakai" = SILANG MERAH, email tersedia = centang hijau. Membaca status asli situs dan auto-close tab.
// @match        https://agwl2.suksesbogil.com/*
// @match        https://my.livechatinc.com/*
// @match        https://app.chatgacor.com/*
// @match        https://gopath.id/link_linetogel/register*
// @match        https://www.gopath.id/link_linetogel/register*
// @match        https://gopath.id/register*
// @match        https://www.gopath.id/register*
// @match        https://line79047.com/register*
// @match        https://www.line79047.com/register*
// @match        https://line38602.com/register*
// @match        https://www.line38602.com/register*
// @match        https://*.line38602.com/register*
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        unsafeWindow
// @connect      agwl2.suksesbogil.com
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    /* =====================================================================
       ============ BAGIAN 1: SUKSESBOGIL — KONSTANTA & UTIL ============
       ===================================================================== */
    const REG_URL  = 'https://agwl2.suksesbogil.com/agentnewplayer.php';
    const LIST_URL = 'https://agwl2.suksesbogil.com/agentplayerlist.php';
    const OLD_LIST_URL = 'https://agwl2.suksesbogil.com/agentplayerlist_old.php';
    const LIST_PATHS = ['/agentplayerlist.php','/agentplayerlist_old.php'];
    const ORIGIN   = 'https://agwl2.suksesbogil.com';
    const BANKS = ['BCA','BRI','BNI','BSI','CIMB','MANDIRI','DANAMON','MAYBANK',
                   'BANK JAGO','SEABANK','DANA','OVO','LINK AJA','GOPAY'];

    const norm = s => String(s || '').replace(/\s+/g, ' ').trim();

    const DEFAULT_REFERRAL = '504rf';
    const passwordGroups = {
        upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
        lower: 'abcdefghijklmnopqrstuvwxyz',
        digits: '0123456789'
    };
    let selectedPasswordGroups = ['upper', 'lower', 'digits'];
    function generatePassword() {
        const groups = selectedPasswordGroups.map(key => passwordGroups[key]);
        if (!groups.length) throw new Error('Pilih minimal satu kelompok karakter.');
        const alphabet = groups.join('');
        const randomIndex = max => {
            const bytes = new Uint8Array(1);
            const limit = 256 - (256 % max);
            do { crypto.getRandomValues(bytes); } while (bytes[0] >= limit);
            return bytes[0] % max;
        };
        const chars = groups.map(group => group[randomIndex(group.length)]);
        while (chars.length < 10) chars.push(alphabet[randomIndex(alphabet.length)]);
        for (let i = chars.length - 1; i > 0; i--) {
            const j = randomIndex(i + 1);
            [chars[i], chars[j]] = [chars[j], chars[i]];
        }
        return chars.join('');
    }

    function registrationCopyText(data) {
        return 'User Id : ' + data.userid + '\n' +
            'Password : ' + data.password + '\n' +
            'Silahkan di coba login ya bosku. Terima Kasih\n' +
            'Note : Saran kami di simpan di memo anda.';
    }

    function adminRequest(url, method = 'GET', body = null) {
        const destination = new URL(url, LIST_URL);
        if (destination.origin !== ORIGIN || !LIST_PATHS.includes(destination.pathname)) {
            return Promise.reject(new Error('Tujuan pencarian tidak cocok dengan halaman daftar pemain.'));
        }
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('Izin Tampermonkey belum aktif.')); return;
            }
            GM_xmlhttpRequest({
                method, url: destination.href,
                anonymous: false,
                timeout: 20000,
                headers: method === 'POST' ? {'Content-Type':'application/x-www-form-urlencoded'} : {},
                ...(body === null ? {} : {data: body}),
                onload(response) {
                    const finalURL = new URL(response.finalUrl || destination.href, destination.href);
                    if (finalURL.origin !== ORIGIN || finalURL.pathname !== destination.pathname) {
                        reject(new Error('Sesi admin tidak aktif. Login admin sekali, lalu klik Cek Ulang.')); return;
                    }
                    if (response.status < 200 || response.status >= 300) {
                        reject(new Error('Admin mengembalikan HTTP ' + response.status + '.')); return;
                    }
                    const doc = new DOMParser().parseFromString(response.responseText || '', 'text/html');
                    if (doc.querySelector('input[type="password"],input[name="entered_login"],form[action*="login"]')) {
                        reject(new Error('Sesi admin tidak aktif.')); return;
                    }
                    resolve({doc, url:finalURL.href});
                },
                onerror() { reject(new Error('Request admin gagal. Periksa izin akses.')); },
                ontimeout() { reject(new Error('Pencarian melewati 20 detik.')); },
                onabort() { reject(new Error('Pencarian dibatalkan.')); }
            });
        });
    }

    function searchCheckbox(input, kind) {
        if (!input.form) return null;
        const all = [...input.form.querySelectorAll('input[type="checkbox"][name]')].filter(el => !el.disabled);
        const re = kind === 'uid' ? /user[_\s-]*(id|name)|userid|username/i : /rekening|no[_\s-]*rek|account[_\s-]*(no|number)/i;
        const named = all.filter(el => re.test([el.name,el.id,...[...(el.labels || [])].map(l => l.textContent)].join(' ')));
        if (named.length === 1) return named[0];
        const scope = input.closest('td') || input.parentElement;
        let nearby = all.filter(el => scope?.contains(el));
        if (!nearby.length) nearby = all.filter(el => input.closest('tr')?.contains(el));
        return nearby.length === 1 ? nearby[0] : null;
    }

    function searchField(doc, kind) {
        const inputs = [...doc.querySelectorAll('input[name]')].filter(el =>
            (!el.disabled || searchCheckbox(el,kind)) && ['text','search','tel','number','email'].includes(el.type) && el.form);
        const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const names = kind === 'uid'
            ? ['userid','username','user','iduser','searchuserid','searchusername','txtuserid','txtusername']
            : ['rekening','norek','norekening','nomorrekening','accountnumber','accountno','searchrekening','no_rek','no_rekening','rek'];
        const re = kind === 'uid' ? /user\s*id|user\s*name|id\s*user/i : /nomor\s*rekening|no\.?\s*rek|account\s*(number|no)|rekening/i;
        const exact = inputs.filter(el => names.includes(key(el.name)) || names.includes(key(el.id)));
        if (exact.length === 1) return {input:exact[0], selector:null};
        const labeled = inputs.filter(el => {
            const labels = [...(el.labels || [])].map(l => l.textContent);
            const prev = el.closest('td')?.previousElementSibling;
            return re.test([el.placeholder,el.getAttribute('aria-label'),...labels,prev?.textContent].join(' '));
        });
        if (labeled.length === 1) return {input:labeled[0], selector:null};
        for (const form of doc.forms) {
            const boxes = inputs.filter(el => el.form === form && /^(q|search|keyword|searchtext|searchvalue|searchkeyword|cari)$/i.test(key(el.name)));
            if (boxes.length !== 1) continue;
            const selectors = [...form.querySelectorAll('select[name]')].filter(el => !el.disabled);
            for (const selector of selectors) {
                const option = [...selector.options].find(o => !o.disabled &&
                    (names.includes(key(o.value)) || re.test(o.textContent)));
                if (option) return {input:boxes[0], selector, option};
            }
        }
        throw new Error('Kolom pencarian ' + (kind === 'uid' ? 'User ID' : 'rekening') + ' belum dikenali.');
    }

    function buildSearch(page, kind, value) {
        const {input, selector, option} = searchField(page.doc, kind);
        const form = input.form;
        const checkbox = searchCheckbox(input,kind);
        if (input.disabled && !checkbox) throw new Error('Filter pencarian tidak aktif.');
        if (checkbox) { checkbox.checked = true; input.disabled = false; }
        const buttons = [...form.querySelectorAll('button,input[type="submit"],input[type="button"]')].filter(el => !el.disabled);
        const submitter = buttons.find(el => /cari|search|filter|tampilkan/i.test(norm(el.textContent || el.value))) ||
            buttons.find(el => el.type === 'submit');
        const url = new URL(page.url);
        const method = (submitter?.getAttribute('formmethod') || form.getAttribute('method') || 'GET').toUpperCase();
        if (!['GET','POST'].includes(method)) throw new Error('Metode pencarian tidak didukung.');

        const params = new URLSearchParams();
        for (const el of form.elements) {
            if (!el.name || el.matches(':disabled') || ['submit','button','reset','file','image'].includes(el.type)) continue;
            if (el.type === 'checkbox' && el !== checkbox) continue;
            if (el.type === 'radio' && !el.checked) continue;
            if (el === input) { params.append(el.name,value); continue; }
            if (el === selector) { params.append(el.name,option.value); continue; }
            if (el.tagName === 'SELECT') {
                const blank = [...el.options].find(o => !o.disabled && (o.value === '' || /^(semua|all)$/i.test(norm(o.textContent))));
                const values = blank ? [blank] : [...el.selectedOptions].filter(o => !o.disabled);
                values.forEach(o => params.append(el.name,o.value)); continue;
            }
            params.append(el.name, ['text','search','tel','number','email','textarea'].includes(el.type) ? '' : el.value);
        }
        if (submitter?.name) params.append(submitter.name,submitter.value);
        if (method === 'GET') { url.search = params.toString(); return {url:url.href, method, body:null}; }
        return {url:url.href, method, body:params.toString()};
    }

    async function directCheck(kind, value) {
        if (kind === 'rek') return lookupAccountAt(LIST_URL,value);
        const page = await adminRequest(LIST_URL);
        const request = buildSearch(page, kind, value);
        const result = await adminRequest(request.url,request.method,request.body);
        return directReadResult(result.doc,kind,value, verifiedSearch(result.doc,kind,value)) || {state:'unknown',message:'Respon admin belum dikenali.'};
    }

    function extractChatAccounts(text) {
        const found = new Set();
        const normalized = String(text || '').replace(/\u00a0/g,' ');
        const re = /(?:nomor\s*rekening|no\.?\s*rekening|no\.?\s*rek\b|norek\b|rekening\b|account\s*(?:number|no\.?))\s*[:=\-]?\s*([0-9][0-9 .-]{3,35}[0-9])(?![0-9])/gi;
        for (const match of normalized.matchAll(re)) {
            const digits = match[1].replace(/[^0-9]/g,'');
            if (/^[0-9]{5,25}$/.test(digits)) found.add(digits);
        }
        return [...found];
    }

    let selectedAccount = null;
    document.addEventListener('selectionchange', () => {
        const selection = window.getSelection();
        const anchor = selection?.anchorNode?.parentElement;
        if (!selection || selection.isCollapsed || !anchor || anchor.closest('#suksesbogil-hub,nav,aside,[role="navigation"]')) return;
        const raw = selection.toString().trim();
        const digits = raw.replace(/[\s.\-\u200B-\u200D\uFEFF]/g,'');
        const numbers = /^[0-9]{5,25}$/.test(digits) ? [digits] : extractChatAccounts(raw);
        selectedAccount = numbers.length === 1 ? {number:numbers[0],route:location.href,time:Date.now()} : null;
    });

    function activeChatAccounts() {
        const visible = el => !el.closest('[hidden],[aria-hidden="true"]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
        const selected = window.getSelection();
        const anchor = selected?.anchorNode?.parentElement;
        if (selected && !selected.isCollapsed && anchor && !anchor.closest('#suksesbogil-hub') && !anchor.closest('nav,aside,[role="navigation"]')) {
            const candidates = extractChatAccounts(selected.toString());
            if (candidates.length) return candidates;
            const digits = selected.toString().trim().replace(/[\s.\-\u200B-\u200D\uFEFF]/g,'');
            if (/^[0-9]{5,25}$/.test(digits)) return [digits];
        }
        if (selectedAccount && selectedAccount.route === location.href && Date.now() - selectedAccount.time < 120000) return [selectedAccount.number];
        if (location.hostname === 'app.chatgacor.com') {
            const fromGacor = chatGacorActiveAccounts(visible);
            if (fromGacor.length) return fromGacor;
        }
        const selectors = '[role="log"],[data-testid*="message-list"],[data-testid*="messages-list"],[data-testid*="chat-messages"],[class*="MessageList"],[class*="messageList"],[class*="messagesList"],[aria-label="Chat messages"]';
        const candidates = [...document.querySelectorAll(selectors)].filter(visible).filter(el => !el.closest('#suksesbogil-hub,nav,aside,[role="navigation"]'));
        const roots = candidates.filter(el => !candidates.some(other => other !== el && other.contains(el)));
        if (roots.length !== 1) return [];
        return extractChatAccounts(roots[0].innerText);
    }

    function chatGacorActiveAccounts(visible) {
        const selectors = [
            '[role="log"]', '[aria-label*="messages" i]', '[aria-label*="conversation" i]',
            '[data-testid*="message-list" i]', '[data-testid*="chat-messages" i]',
            '[data-testid*="conversation" i]', '[data-test*="message-list" i]',
            '[class*="message-list" i]', '[class*="messages-list" i]',
            '[class*="messages-container" i]', '[class*="chat-messages" i]',
            '[class*="chat-history" i]', '[class*="conversation-messages" i]',
            '[class*="conversation-body" i]', '[class*="chat-body" i]'
        ];
        const skip = '#suksesbogil-hub,nav,aside,[role="navigation"],[role="menu"],[role="dialog"],form';
        const seen = new Set();
        const candidates = [];
        for (const selector of selectors) {
            for (const el of document.querySelectorAll(selector)) {
                if (seen.has(el) || !visible(el) || el.closest(skip)) continue;
                seen.add(el);
                const rect = el.getBoundingClientRect();
                if (rect.width < 170 || rect.height < 70 || rect.right <= innerWidth * 0.30) continue;
                const text = el.innerText || '';
                if (text.length < 5 || text.length > 120000) continue;
                const numbers = extractChatAccounts(text);
                if (!numbers.length) continue;
                const tag = [el.className,el.id,el.getAttribute('data-testid'),el.getAttribute('aria-label')].join(' ');
                const score = (/message|messages/i.test(tag) ? 4 : 0) +
                    (/chat|conversation/i.test(tag) ? 2 : 0) +
                    (rect.left > innerWidth * 0.30 ? 2 : 0) -
                    (rect.width > innerWidth * 0.9 ? 3 : 0) -
                    (text.length > 16000 ? 3 : 0);
                candidates.push({el,numbers,score,area:rect.width * rect.height});
            }
        }
        if (!candidates.length) return [];
        candidates.sort((a,b) => b.score - a.score || a.area - b.area);
        const best = candidates[0];
        const competitors = candidates.filter(c => c !== best && !best.el.contains(c.el) &&
            !c.el.contains(best.el) && c.score >= best.score);
        if (competitors.length) return [];
        return best.numbers;
    }

    function canonicalBank(text) {
        const clean = value => norm(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
        const aliases = {CIMBNIAGA:'CIMB',JAGO:'BANK JAGO',LINKAJA:'LINK AJA'};
        const value = clean(String(text || '').replace(/^(?:jenis bank|nama bank|bank)\s*[:=]\s*/i,''));
        return BANKS.find(bank => clean(bank) === value) || aliases[value] || aliases[value.replace(/^BANK/,'')] ||
            BANKS.find(bank => clean(bank) === value.replace(/^BANK/,'')) || '';
    }

    function cellLines(cell) {
        if (!cell) return [];
        const copy = cell.cloneNode(true);
        copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        copy.querySelectorAll('div,p,li,tr,td,span,b,strong,font').forEach(el => { el.prepend('\n'); el.append('\n'); });
        copy.querySelectorAll('script,style,button,input,select').forEach(el => el.remove());
        return copy.textContent.split(/\r?\n/).map(norm).filter(Boolean);
    }

    function columnTitle(cell) {
        const copy = cell.cloneNode(true);
        copy.querySelectorAll('input,select,textarea,button,script,style,.sort-icon,.sorting-icon,[aria-hidden="true"]').forEach(el => el.remove());
        return norm(copy.textContent).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    }

    function readAccountRecord(doc, number, verified) {
        const records = [];
        for (const table of doc.querySelectorAll('table')) {
            const rows = [...table.rows].filter(row => row.closest('table') === table);
            let header = -1, columns;
            for (let i = 0; i < rows.length; i++) {
                const titles = [...rows[i].cells].map(columnTitle);
                const uid = titles.findIndex(t => /^(user\s*id|userid|username|user\s*name|id\s*user|account|player)$/i.test(t));
                if (uid < 0) continue;
                columns = {
                    uid,
                    bank: titles.findIndex(t => /^(bank|jenis bank|nama bank|bank name|bank account|bank e wallet|bank ewallet|e wallet|ewallet|bank list)$/i.test(t)),
                    number: titles.findIndex(t => /^(rekening|nomor rekening|no\.?\s*rek(ening)?|norek|account\s*(number|no\.?)|account|no\.?\s*rek)$/i.test(t)),
                    holder: titles.findIndex(t => /^(nama rekening|nama rek|nama pemilik rekening|atas nama|nama pemilik|account name|nama bank account|pemilik)$/i.test(t))
                };
                if (columns.bank < 0 && columns.number < 0) continue;
                header = i; break;
            }
            if (header < 0) continue;

            for (const row of rows.slice(header + 1)) {
                const uidCell = row.cells[columns.uid];
                if (!uidCell || uidCell.colSpan !== 1) continue;

                const rawLines = cellLines(uidCell);
                let userid = '';
                if (rawLines.length > 0) {
                    userid = rawLines[0].split(/\s+/)[0].replace(/^(?:user\s*id|username|account)\s*[:=]\s*/i, '').trim();
                }
                if (!userid || !/^[A-Za-z0-9._-]{3,20}$/.test(userid) || /^(?:userid|username|edit|detail|delete|hapus|ubah|user|id)$/i.test(userid)) {
                    continue;
                }

                const bankCell = columns.bank >= 0 ? row.cells[columns.bank] : null;
                const bankText = bankCell ? norm(bankCell.textContent) : '';

                let bank = '', rekening = '', namarekening = '';

                if (bankText) {
                    const parts = bankText.split(/,/).map(norm);
                    if (parts.length >= 3) {
                        const maybeBank = canonicalBank(parts[0]);
                        const maybeRek = parts[parts.length - 1].replace(/[\s.\-\u200B-\u200D\uFEFF]/g, '');
                        const maybeName = parts.slice(1, -1).join(', ').trim();

                        if (maybeBank && /^[0-9]{5,25}$/.test(maybeRek) && maybeRek === number) {
                            bank = maybeBank;
                            rekening = maybeRek;
                            namarekening = maybeName;
                        }
                    }
                }

                if (!rekening) {
                    const allLines = [...row.cells].flatMap(cell => cellLines(cell));
                    const foundNumber = allLines.find(line => line.replace(/[^0-9]/g, '') === number);
                    if (foundNumber) {
                        rekening = number;
                        bank = allLines.map(canonicalBank).find(Boolean) || '';
                        namarekening = allLines.find(line =>
                            line !== foundNumber &&
                            line !== userid &&
                            !canonicalBank(line) &&
                            /^[A-Za-z\s.,'-]+$/.test(line) &&
                            !/^(user\s*id|username|no name)$/i.test(line)
                        ) || '';
                    }
                }

                if (rekening === number) {
                    records.push({ userid, rekening: number, bank, namarekening });
                }
            }
        }
        const unique = [...new Map(records.map(r => [JSON.stringify(r), r])).values()];
        unique.sort((a, b) => (b.bank.length + b.namarekening.length) - (a.bank.length + a.namarekening.length));
        return unique.length > 0 ? unique[0] : null;
    }

    async function lookupAccountAt(url, number) {
        const page = await adminRequest(url);
        const request = buildSearch(page, 'rek', number);
        const result = await adminRequest(request.url, request.method, request.body);
        const verified = verifiedSearch(result.doc, 'rek', number);
        const record = readAccountRecord(result.doc, number, verified);
        if (record) return { state: 'taken', message: 'NOMOR REKENING SUDAH TERDAFTAR', record };
        return directReadResult(result.doc, 'rek', number, verified) || { state: 'unknown', message: 'Hasil rekening belum dikenali.' };
    }

    async function lookupAccount(number, onProgress = () => {}) {
        onProgress('1/2 — Mencari data pemain di agentplayerlist_old.php…');
        let old;
        try { old = await lookupAccountAt(OLD_LIST_URL, number); }
        catch (error) { old = {state:'unknown', message:error.message}; }

        onProgress('2/2 — Memeriksa status rekening di agentplayerlist.php…');
        let main;
        try { main = await lookupAccountAt(LIST_URL, number); }
        catch (error) { main = {state:'unknown', message:error.message}; }

        if (main.state === 'taken') {
            return {
                state:'taken', source:'utama', record:main.record || null,
                message:'NOMOR REKENING SUDAH TERDAFTAR DI ADMIN UTAMA'
            };
        }
        if (old.state === 'taken') {
            return {
                state:'old', source:'lama', record:old.record || null,
                message: old.record
                    ? 'Data pemain ditemukan di daftar lama; rekening belum ada di admin utama.'
                    : 'Rekening ada di daftar lama, tetapi data pemain tidak dapat dibaca otomatis.'
            };
        }
        if (main.state === 'free') {
            return {
                state:'free', source:'utama', record:null,
                message:'NOMOR REKENING BELUM TERDAFTAR DI DAFTAR LAMA MAUPUN UTAMA'
            };
        }
        return {
            state:'unknown', source:'utama', record:null,
            message:main.message || old.message || 'Status rekening tidak dapat dipastikan.'
        };
    }

    function primaryAccountStatus(result) {
        return {state:result.state, source:result.source, message:result.message};
    }

    function verifiedSearch(doc, kind, value) {
        try {
            const {input,selector,option} = searchField(doc,kind);
            const cb = searchCheckbox(input,kind);
            return input.value.trim() === value && (!cb || cb.checked) && (!selector || selector.value === option.value);
        } catch { return false; }
    }

    function directReadResult(doc, kind, value, filterVerified = false) {
        const uidHeader = /^(user\s*id|userid|user\s*name|username|id\s*user)$/i;
        const rekHeader = /^(nomor\s*rekening|no\.?\s*rekening|rekening|norek|account\s*(number|no\.?)|bank\s*account|accountno|accountnumber|no\.?\s*rek)$/i;
        const empty = /^(no (data|records?)( available| found)?|no data available in table|no matching records found|tidak ada data( yang ditemukan)?|data (tidak ditemukan|kosong)|data not found|tidak ditemukan|tidak ada hasil|no results?( found)?)[.!]?$/i;
        const candidates = [];

        for (const table of doc.querySelectorAll('table')) {
            const rows = [...table.rows].filter(row => row.closest('table') === table);
            for (const header of rows) {
                const labels = [...header.cells].map(columnTitle);
                const uidIndex = labels.findIndex(t => uidHeader.test(t));
                const index = labels.findIndex(t => (kind === 'uid' ? uidHeader : rekHeader).test(t));
                const noIndex = labels.findIndex(t => /^no\.?$/i.test(t));
                const playerTable = uidIndex >= 0 && labels.some(t => /^(bank|jenis bank|nama bank|bank account|bank e wallet|bank ewallet|e wallet|ewallet|bank list)$/.test(t));
                if (index >= 0 || (kind === 'rek' && playerTable)) {
                    candidates.push({rows,header,index,uidIndex,noIndex,playerTable});
                    break;
                }
            }
        }

        const answer = state => ({state,message:(kind === 'uid' ? 'USER ID' : 'NOMOR REKENING') + (state === 'taken' ? ' TERDAFTAR' : ' BELUM TERDAFTAR')});
        const unknown = message => ({state:'unknown',message});

        if (candidates.length === 0) {
            const tables = [...doc.querySelectorAll('table')];
            const headers = tables.flatMap(table => [...table.rows].filter(row => row.querySelector('th') || [...row.cells].some(cell => /^(user id|userid|username|user name|id user)$/.test(columnTitle(cell)))).slice(0,2).map(row => [...row.cells].map(columnTitle).join(' | '))).slice(0,3);
            return unknown('Tabel hasil belum dikenali (0 cocok, '+tables.length+' tabel diterima). '+(headers.length ? 'Judul kolom: '+headers.join(' / ').slice(0,300) : 'Tidak ada judul kolom User ID yang terbaca.'));
        }

        for (const candidate of candidates) {
            const {rows,header,index,uidIndex,noIndex,playerTable} = candidate;
            const data = rows.slice(rows.indexOf(header)+1).filter(r => norm(r.textContent));
            const subtotal = r => /^(?:sub\s*)?total\s*:?$/i.test(norm(r.cells[0]?.textContent));
            const content = data.filter(r => !subtotal(r));
            const want = kind === 'uid' ? value.toLowerCase() : value;
            const matches = text => (kind === 'uid' ? norm(text).toLowerCase() : norm(text)) === want;

            if (index >= 0 && content.some(row => {
                const cell = row.cells[index];
                if (!cell || cell.colSpan !== 1) return false;
                if (matches(cell.textContent)) return true;
                if (kind !== 'uid') return false;
                const first = [...cell.childNodes].find(n => norm(n.textContent));
                return first && matches(first.textContent);
            })) return answer('taken');

            if (playerTable && filterVerified && kind === 'rek' && index < 0) {
                const embeddedNumber = content.some(row => [...row.cells].some(cell => {
                    const text = norm(cell.textContent).replace(/[\s.\-\u200B-\u200D\uFEFF]/g, '');
                    return text.includes(value);
                }));
                if (embeddedNumber) return answer('taken');
            }
        }

        if (filterVerified) return answer('free');
        return unknown('Filter belum terkonfirmasi di balasan admin. Klik Cek Ulang.');
    }

    function registrationRequest(url, method = 'GET', body = null) {
        const target = new URL(url, REG_URL);
        if (target.origin !== ORIGIN || target.pathname !== new URL(REG_URL).pathname) {
            return Promise.reject(new Error('Tujuan formulir Tambah Pemain berbeda; pendaftaran belum dikirim.'));
        }
        return new Promise((resolve,reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') { reject(new Error('Aktifkan izin Tampermonkey untuk admin.')); return; }
            GM_xmlhttpRequest({
                method,url:target.href,anonymous:false,timeout:30000,
                headers:method === 'POST' ? {'Content-Type':'application/x-www-form-urlencoded'} : {},
                ...(body === null ? {} : {data:body}),
                onload(r) {
                    const url = new URL(r.finalUrl || target.href,target.href);
                    if (url.origin !== ORIGIN) { reject(new Error('Balasan pendaftaran menuju situs lain.')); return; }
                    if (r.status < 200 || r.status >= 300) { reject(new Error('Admin mengembalikan HTTP '+r.status+'.')); return; }
                    const doc = new DOMParser().parseFromString(r.responseText || '', 'text/html');
                    if (/login|signin|logout/i.test(url.pathname) || doc.querySelector('input[name="entered_login"],form[action*="login"]')) {
                        reject(new Error('Sesi admin berakhir. Login admin lalu coba kembali.')); return;
                    }
                    resolve({doc,url:url.href});
                },
                onerror(){reject(new Error('Koneksi ke admin gagal.'));},
                ontimeout(){reject(new Error('Admin belum membalas dalam 30 detik.'));},
                onabort(){reject(new Error('Permintaan dibatalkan.'));}
            });
        });
    }

    function prepareRegistration(page,data) {
        const document = page.doc;
        const visible = el => {
            if (!el || el.disabled || el.type === 'hidden') return false;
            const view = el.ownerDocument.defaultView;
            for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
                const st = view && view.getComputedStyle(n);
                if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
            }
            return true;
        };
        const labelTexts = el => {
            const out = [];
            for (const l of (el.labels || [])) out.push(norm(l.textContent));
            const td = el.closest('td,th');
            if (td) {
                let prev = td.previousElementSibling;
                while (prev && !prev.querySelector('input,select,textarea')) {
                    const t = norm(prev.textContent);
                    if (t) { out.push(t); break; }
                    prev = prev.previousElementSibling;
                }
            }
            if (el.parentElement) {
                const copy = el.parentElement.cloneNode(true);
                copy.querySelectorAll('input,select,textarea,button').forEach(n => n.remove());
                const t = norm(copy.textContent);
                if (t) out.push(t);
            }
            return out.map(t => t.replace(/[:*]+$/g, '').trim()).filter(Boolean);
        };
        const setValue = (el, value) => {
            try { el.focus({ preventScroll: true }); } catch {}
            el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('keyup', { bubbles: true }));
            try { el.blur(); } catch {}
        };
        const FIELD_SELECTORS = {
            userid: ['input[name="userid"]','input[name="user_id"]','input[name="username"]','input[name="user"]'],
            password: ['input[name="password"]','input[name="pass"]','input[name="sandi"]','input[type="password"]'],
            email: ['input[name="email"]','input[name="email_address"]','input[name="emailaddress"]','input[type="email"]'],
            telepon: ['input[name="telepon"]','input[name="telp"]','input[name="telephone"]','input[name="phone"]',
                     'input[name="nohp"]','input[name="no_hp"]','input[name="nomorhp"]','input[name="handphone"]',
                     'input[name="notelp"]','input[name="hp"]','input[name="whatsapp"]','input[name="wa"]'],
            referral: ['input[name="referral"]','input[name="referal"]','input[name="ref"]',
                      'input[name="kode_referral"]','input[name="kodereferral"]','input[name="kode"]'],
            rekening: ['input[name="rekening"]','input[name="norek"]','input[name="no_rek"]',
                      'input[name="nomorrekening"]','input[name="nomor_rekening"]',
                      'input[name="accountnumber"]','input[name="account_number"]'],
            namarekening: ['input[name="namarekening"]','input[name="nama_rekening"]','input[name="atasnama"]',
                          'input[name="atas_nama"]','input[name="namapemilik"]','input[name="nama_pemilik"]',
                          'input[name="pemilik"]','input[name="accountname"]','input[name="account_name"]']
        };
        const BANK_SELECTORS = ['select[name="bank"]','select[name="namabank"]','select[name="nama_bank"]',
                               'select[name="bankname"]','select[name="bank_name"]','select[name="kodebank"]','select[name="kode_bank"]'];
        const LABELS = {
            userid: /^(user\s*id|userid|username|user\s*name|id\s*user)$/i,
            password: /^(password|pass|kata\s*sandi|sandi)$/i,
            email: /^(email|e-mail|alamat\s*email)$/i,
            telepon: /^(telepon|telp|telephone|phone|no\.?\s*(hp|telp|telepon|handphone)|nomor\s*(hp|telepon)|handphone|hp|whatsapp|wa)$/i,
            referral: /^(referral|referal|kode\s*referal|kode\s*referral|ref)$/i,
            rekening: /^(nomor\s*rekening|no\.?\s*rekening|rekening|norek|account\s*(number|no\.?))$/i,
            namarekening: /^(nama\s*rekening|atas\s*nama|nama\s*pemilik(\s*rekening)?|pemilik\s*rekening|account\s*name)$/i
        };
        function findField(key) {
            for (const sel of (FIELD_SELECTORS[key] || [])) {
                let list;
                try { list = [...document.querySelectorAll(sel)].filter(visible); } catch { continue; }
                if (list.length === 1) return list[0];
            }
            const allInputs = [...document.querySelectorAll(
                'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"])'
            )].filter(visible);
            const re = LABELS[key];
            if (re) {
                const byLabel = allInputs.filter(el => labelTexts(el).some(t => re.test(t)));
                if (byLabel.length === 1) return byLabel[0];
            }
            const nameRe = {
                userid: /user_?id|user_?name/i,
                password: /pass/i,
                email: /e-?mail/i,
                telepon: /phone|telp|telepon|handphone|\bhp\b|whatsapp|\bwa\b/i,
                referral: /referal|referral|kode_?ref/i,
                rekening: /^(rekening|norek|no_?rek|nomor_?rekening|account_?(number|no))$/i,
                namarekening: /nama_?rek|atas_?nama|account_?name|pemilik/i
            }[key];
            if (nameRe) {
                const byName = allInputs.filter(el => nameRe.test(norm(el.name || el.id || '')));
                if (byName.length === 1) return byName[0];
            }
            return null;
        }
        function setBank(el, name) {
            if (el.tagName !== 'SELECT') {
                if (el.tagName === 'INPUT') { setValue(el, name); return true; }
                return false;
            }
            const want = norm(name).toUpperCase();
            const flat = s => s.replace(/[^A-Z]/g, '');
            let best = -1, bestScore = 0;
            [...el.options].forEach((o, i) => {
                const t = norm(o.textContent).toUpperCase();
                const v = norm(o.value).toUpperCase();
                if (o.disabled || !o.value || (!t && !v)) return;
                let s = 0;
                if (t === want || v === want) s = 5;
                else if (flat(t) === flat(want)) s = 4;
                else {
                    const aliases = {'CIMB':['CIMB NIAGA'], 'BANK JAGO':['JAGO'], 'LINK AJA':['LINKAJA']};
                    const candidates = [want, ...(aliases[want] || [])].map(flat);
                    if (candidates.includes(flat(t.replace(/^BANK\s+/, ''))) || candidates.includes(flat(t))) s = 3;
                }
                if (s > bestScore) { bestScore = s; best = i; }
            });
            if (best < 0) return false;
            el.selectedIndex = best;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
        }
        const els = {};
        const missing = [];
        for (const key of ['userid','password','email','telepon','rekening','namarekening']) {
            const el = findField(key);
            if (!el) { missing.push(key); continue; }
            els[key] = el;
            setValue(el, key === 'password' ? String(data[key] || '') : String(data[key] || '').trim());
        }
        if (missing.length) {
            throw new Error('Kolom tidak ditemukan: ' + missing.join(', '));
        }
        const referralField = findField('referral');
        if (referralField && !data.referral) setValue(referralField, '');
        if (data.referral) {
            const ref = referralField;
            if (!ref) throw new Error('Kolom referral tidak ditemukan.');
            setValue(ref, String(data.referral).trim());
        }
        let bankEl = null;
        for (const sel of BANK_SELECTORS) {
            const list = [...document.querySelectorAll(sel)].filter(visible);
            if (list.length) { bankEl = list[0]; break; }
        }
        if (!bankEl) {
            bankEl = [...document.querySelectorAll('select')].filter(visible)
                .find(s => labelTexts(s).some(t => /^(bank|nama\s*bank)$/i.test(t)));
        }
        if (!bankEl) throw new Error('Pilihan bank tidak ditemukan.');
        if (!setBank(bankEl, data.bank)) throw new Error(`Bank "${data.bank}" tidak ada di form.`);
        const form = els.userid.form || els.userid.closest('form');
        if (!form) throw new Error('Formulir pendaftaran tidak ditemukan.');
        if (new Set(Object.values(els)).size !== Object.keys(els).length || Object.values(els).some(el => el.form !== form) || bankEl.form !== form) throw new Error('Pemetaan kolom tidak cocok. Periksa formulir admin.');
        for (const el of form.querySelectorAll('input[type="password"]')) {
            if (el !== els.password && /confirm|repeat|retype|konfirmasi|password2|pass2/i.test(el.name+' '+el.id)) el.value = data.password;
        }
        const buttons = [...form.querySelectorAll('button,input[type="submit"]')].filter(el => !el.disabled && el.type === 'submit');
        const matching = buttons.filter(el => /tambah|simpan|daftar|register|kirim|save|proses/i.test(norm(el.textContent || el.value)));
        const choices = matching.length ? matching : buttons;
        if (choices.length > 1) throw new Error('Tombol Tambah Pemain belum dapat dipilih secara pasti.');
        const button = choices[0];
        const url = new URL(button?.getAttribute('formaction') || form.getAttribute('action') || page.url,page.url);
        if (url.origin !== ORIGIN || url.pathname !== new URL(REG_URL).pathname) throw new Error('Alamat submit Tambah Pemain berbeda. Pendaftaran belum dikirim.');
        const method = (button?.getAttribute('formmethod') || form.getAttribute('method') || 'GET').toUpperCase();
        if (method !== 'POST') throw new Error('Form admin tidak memakai POST. Pendaftaran belum dikirim.');
        if (!form.checkValidity()) throw new Error('Ada kolom wajib admin yang belum lengkap.');
        const params = new URLSearchParams();
        for (const [key,value] of new FormData(form)) {
            if (typeof value !== 'string') { if (value.size) throw new Error('Form meminta unggahan file.'); continue; }
            params.append(key,value);
        }
        if (button?.name) params.append(button.name,button.value);
        return {url:url.href,method,body:params.toString()};
    }

    function registrationMessages(doc) {
        const messages = [...doc.querySelectorAll('[role="alert"],.alert,.success,.error,.notification')].map(el => norm(el.textContent));
        const copy = doc.body?.cloneNode(true);
        if (copy) {
            copy.querySelectorAll('script,style,form,table,nav,header,footer').forEach(el => el.remove());
            for (const line of (copy.innerText || copy.textContent || '').split(/\r?\n/).map(norm)) {
                if (line && line.length <= 400 && /(?:email|e-mail|user\s*id|rekening|pendaftaran|password|telepon|referral).{0,100}(?:(?:sudah|telah)\s+(?:terdaftar|digunakan|ada)|tidak valid|gagal|ditolak)|(?:gagal|invalid|error|ditolak)/i.test(line)) messages.push(line);
            }
        }
        for (const script of doc.querySelectorAll('script:not([src])')) {
            for (const match of script.textContent.matchAll(/\balert\s*\(\s*(['"])([^'"\r\n]{1,300})\1\s*\)/g)) messages.push(norm(match[2]));
        }
        if (!doc.querySelector('form,input,table')) {
            const text = norm(doc.body?.textContent);
            if (text && text.length < 400) messages.push(text);
        }
        return messages.filter(Boolean);
    }

    function classifyRegistration(messages) {
        const bad = /gagal|kesalahan|error|invalid|duplikat|duplicate|(?:sudah|telah) (ada|terdaftar|digunakan)|already (exists|registered|used)|ditolak|tidak berhasil|belum berhasil|unsuccessful|not successful/i;
        const good = /berhasil|sukses|successfully|\bsuccess\b|telah (di)?tambah|ditambahkan|\bregistered\b|\bsaved\b/i;
        const failure = messages.find(m => bad.test(m));
        if (failure) return {ok:false,message:failure.slice(0,220)};
        const success = messages.find(m => good.test(m));
        return success ? {ok:true,message:success.slice(0,220)} : {ok:null,message:'Admin sudah membalas, tetapi status pendaftaran belum dapat dipastikan.'};
    }

    function logDate(now = new Date()) {
        const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Jakarta',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(now);
        const get = type => parts.find(p => p.type === type).value;
        return get('day') + '-' + get('month') + '-' + get('year');
    }

    async function verifyRegistrationLog(data,date,onProgress = () => {},adminResult = null) {
        let last = 'Hasil pencarian belum tersedia.';
        let lastState = 'unknown';
        for (let attempt = 1; attempt <= 3; attempt++) {
            onProgress('Memeriksa User ID di daftar pemain '+attempt+'/3 · '+data.userid);
            try {
                const result = await directCheck('uid',data.userid);
                lastState = result.state;
                last = result.message;
                if (result.state === 'taken') {
                    if (adminResult?.ok === false) return {ok:false,date,message:'GAGAL DAFTAR — '+adminResult.message+' User ID '+data.userid+' ditemukan di daftar pemain; jangan daftarkan ulang.'};
                    return {ok:true,date,message:'DONE DAFTAR — User ID '+data.userid+' terkonfirmasi di agentplayerlist.php.'};
                }
            } catch(error) {lastState = 'unknown'; last = error.message;}
            if (attempt < 3) await new Promise(resolve => setTimeout(resolve,1500));
        }
        const reason = adminResult?.ok === false ? adminResult.message : '';
        if (lastState === 'free') return {ok:false,date,message:'GAGAL DAFTAR — User ID '+data.userid+' tidak ditemukan di agentplayerlist.php. '+(reason ? 'Keterangan admin: '+reason : 'Admin belum memberikan alasan penolakan yang dapat dibaca.')};
        return {ok:null,date,message:(reason ? 'Keterangan admin: '+reason+'. ' : '')+'Pendaftaran belum dapat dikonfirmasi. Pemeriksaan User ID gagal: '+last+' Klik Cek User ID tanpa mengirim pendaftaran ulang.',adminResult};
    }

    async function registerDirect(data,onProgress = () => {}) {
        const page = await registrationRequest(REG_URL);
        const request = prepareRegistration(page,data);
        const date = logDate();
        let adminResult = null;
        onProgress('Mengirim pendaftaran…');
        try {
            const response = await registrationRequest(request.url,request.method,request.body);
            adminResult = classifyRegistration(registrationMessages(response.doc));
        } catch(error) {
            onProgress('Balasan pendaftaran belum pasti. Memeriksa User ID…');
        }
        return verifyRegistrationLog(data,date,onProgress,adminResult);
    }

    /* =====================================================================
       ============ BAGIAN 2: ROUTER UTAMA ============
       ===================================================================== */
    const _host = location.hostname.toLowerCase();
    const _path = location.pathname;

    const adminPage = _host === 'agwl2.suksesbogil.com';
    const chatPage = _host === 'my.livechatinc.com' || _host === 'app.chatgacor.com';
    if (chatPage || adminPage) {
        if (window.top !== window.self || (adminPage && window.opener && window.name === 'suksesbogil-bridge')) return;
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', mountBubble, { once: true });
        } else {
            mountBubble();
        }
        return;
    }

    const isLinetogelHost =
        _host === 'gopath.id' || _host === 'www.gopath.id' ||
        _host === 'line38602.com' || _host === 'www.line38602.com' ||
        _host.endsWith('.line38602.com');
    const isPrefillDestination = (_host === 'line79047.com' || _host === 'www.line79047.com') && /^\/register\/?$/i.test(_path)
        && (new URLSearchParams(location.search).has('isi_email') || new URLSearchParams(location.hash.slice(1)).has('isi_email'));
    if (isPrefillDestination || (isLinetogelHost && /\/register/i.test(_path))) {
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', startGopathRegisterTools, { once: true });
        else startGopathRegisterTools();
        return;
    }

    /* =====================================================================
       FUNGSI UNTUK MENDETEKSI STATUS ASLI SITUS TARGET (v15.1 — diperbaiki)
       ---------------------------------------------------------------------
       Aturan hasil:
       - Ada teks "Email telah di pakai" / "telah dipakai" / "sudah
         terdaftar" / "already used" (di mana pun: toast, popup, atau
         di bawah kolom)  ->  SILANG MERAH (invalid).
       - Ada ikon/class centang situs (fa-check, is-valid, has-success)
         atau teks "tersedia / belum terdaftar / email valid"
         ->  CENTANG HIJAU (valid).
       Perbaikan utama vs v15.0:
       1. Pencocokan teks menghapus spasi dulu, jadi "telah di pakai",
          "telah dipakai", "Telah Di Pakai!" semuanya terdeteksi.
       2. Kata "valid" generik tidak lagi dianggap sukses — dulu teks
          "Email tidak valid" ikut dianggap hijau (substring "valid"),
          dan teks bantu statis memicu centang palsu.
       3. Ikon/class hanya dibaca di sekitar kolom email, bukan
          document.body.innerHTML penuh (dulu kata "check"/"cross" di
          bagian lain halaman membuat hasil saling menimpa).
       ================================================================ */
    function detectNativeStatus(field) {
        if (!field || !field.isConnected) return { state: 'pending', message: '' };

        const normLine = s => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        const flat = s => normLine(s).toLowerCase().replace(/[\s._\-]/g, '');

        // Frasa ERROR — diuji pada teks yang spasi/tanda bacanya dihapus.
        const ERROR_FLAT = new RegExp([
            '(?<!belum)(?:telah|sudah|pernah)di?(?:pakai|pake|gunakan)',
            '(?<!belum)(?:telah|sudah)terdaftar',
            '(?<!belum)terdaftarsebelumnya',
            '(?<!belum)terpakai',
            'email(?:sudah|telah)?ada',
            'emailganda',
            'duplicateemail',
            'emailduplicate',
            'already(?:used|taken|registered|exists|inuse)',
            'alreadybeentaken',
            'beentaken',
            'gunakanemail(?:yang)?lain',
            'notavailable',
            'tidaktersedia',
            'emailtidakvalid',
            'emailinvalid',
            'invalidemail'
        ].join('|'));

        const NEGATION_RE = /\btidak\b|\binvalid\b|\bgagal\b|\bsalah\b|\bbukan\b|\bmasukkan\b|\bformat\b|\bcontoh\b|gunakan\s+\S+\s+lain/i;
        const SUCCESS_WORD = /\b(?:tersedia|dapat\s*digunakan|bisa\s*digunakan|belum\s*terdaftar|belum\s*dipakai|belum\s*digunakan|belum\s*terpakai|available)\b/i;
        const isSuccessText = text => {
            const line = normLine(text);
            if (!line || line.length > 60 || NEGATION_RE.test(line)) return false;
            const low = line.toLowerCase();
            if (/\be-?mail\b/i.test(low)) return SUCCESS_WORD.test(low) || /^(?:e-?mail\s*)?valid\b/.test(low);
            return /^(?:tersedia|valid|available|ok|aman)\b[.!]*$/.test(low);
        };

        const classOf = el => (el.getAttribute && el.getAttribute('class')) || '';
        const CROSS_CLASS = /fa-(times|xmark|close|ban|exclamation)|icon[-_]?(cross|error|invalid)|silang/i;
        const CHECK_CLASS = /fa-(check|circle-check|checkmark)|icon[-_]?(check|success)/i;
        const CROSS_CHARS = ['\u00d7', '\u2715', '\u2716', '\u2717', '\u2718'];
        const CHECK_CHARS = ['\u2713', '\u2714', '\u2611'];

        // 1) Frasa error di seluruh halaman (toast/alert/pesan di bawah kolom)
        //    -> langsung SILANG MERAH dengan teks asli situs sebagai pesan.
        const bodyLines = String(document.body?.innerText || '').split(/\r?\n/).map(normLine).filter(Boolean);
        const errorLine = bodyLines.find(line =>
            line.length <= 120 && (/\be-?mail\b/i.test(line) || line.length <= 60) &&
            ERROR_FLAT.test(flat(line)));
        if (errorLine) return { state: 'invalid', message: errorLine };

        // 2) Sinyal di sekitar kolom email: class is-invalid/has-error, aria-invalid.
        const scope = field.closest('.form-group,.input-group,.form-field,.field,.form-floating,.mb-3,.mb-4,td,li')
            || field.parentElement;
        if (scope) {
            if (/is-invalid|has-error|error\b|invalid\b/i.test(classOf(field)) ||
                /has-error|form-error|error\b/i.test(classOf(scope)) ||
                field.getAttribute('aria-invalid') === 'true') {
                const feedback = [...scope.querySelectorAll('.invalid-feedback,.error,.help-block,.text-danger,.form-text')]
                    .map(el => normLine(el.textContent)).find(t => t && t.length > 1 && !/^\W+$/.test(t));
                return { state: 'invalid', message: feedback || 'Email tidak dapat dipakai (situs menandai silang).' };
            }
            const crossEl = [...scope.querySelectorAll('i,span,em,b,svg')]
                .find(el => CROSS_CLASS.test(classOf(el)));
            if (crossEl) {
                const near = normLine(crossEl.closest('div,span,td,li')?.textContent || '').slice(0, 100);
                return { state: 'invalid', message: near || 'Email telah di pakai (silang merah).' };
            }

            // 3) Sinyal sukses di sekitar kolom: teks/class/ikon centang.
            const goodFeedback = [...scope.querySelectorAll('.valid-feedback,.success,.help-block,.text-success,.form-text')]
                .map(el => normLine(el.textContent)).find(t => t && isSuccessText(t));
            if (goodFeedback) return { state: 'valid', message: goodFeedback };
            if (/is-valid|has-success|success\b|valid\b/i.test(classOf(field)) ||
                /has-success|form-success|success\b/i.test(classOf(scope))) {
                return { state: 'valid', message: 'Email tersedia (situs menandai centang).' };
            }
            const checkEl = [...scope.querySelectorAll('i,span,em,b,svg')]
                .find(el => CHECK_CLASS.test(classOf(el)));
            if (checkEl) return { state: 'valid', message: 'Email tersedia (ikon centang situs).' };

            // 4) Simbol ✕ / ✓ pada elemen kecil SETELAH kolom email.
            const afterField = el => !!(el.compareDocumentPosition &&
                (field.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
            const symbolEl = [...scope.querySelectorAll('i,span,b,em,strong,svg')]
                .filter(afterField)
                .find(el => {
                    const t = normLine(el.textContent);
                    return t.length === 1 && (CROSS_CHARS.includes(t) || CHECK_CHARS.includes(t));
                });
            if (symbolEl) {
                const sym = normLine(symbolEl.textContent);
                return CROSS_CHARS.includes(sym)
                    ? { state: 'invalid', message: 'Email telah di pakai (silang merah).' }
                    : { state: 'valid', message: 'Email tersedia (centang hijau).' };
            }
        }

        // 5) Frasa sukses di seluruh halaman (baris pendek, tanpa kata negasi).
        const successLine = bodyLines.find(isSuccessText);
        if (successLine) return { state: 'valid', message: successLine };

        return { state: 'pending', message: '' };
    }

    function startGopathRegisterTools() {
        if (window.top !== window.self) return;
        const token = new URLSearchParams(location.hash.slice(1)).get('isi_email')
            || new URLSearchParams(location.search).get('isi_email');
        if (!token) return;

        const key = 'gopath_form_prefill_' + token;
        const firstJob = GM_getValue(key, null);
        if (!firstJob || firstJob.token !== token || Date.now() >= firstJob.until) return;

        GM_setValue(key, { ...firstJob, connected: true });

        const selector = 'input#email[name="email"][type="email"]';
        function locateField(doc, seen = new Set()) {
            if (!doc || seen.has(doc)) return null;
            seen.add(doc);
            const field = [...doc.querySelectorAll(selector)].find(el =>
                !el.disabled && !el.readOnly && el.getClientRects().length);
            if (field) return field;
            for (const frame of doc.querySelectorAll('iframe')) {
                const nested = locateField(frame.contentDocument, seen);
                if (nested) return nested;
            }
            return null;
        }

        let observer = null;
        let pollTimer = null;
        let activeField = null;
        let hasReported = false;
        let hasClosed = false;

        // Laporkan hasil SEKALI ke bubble (via GM storage), lalu tutup tab.
        function report(state, message) {
            if (hasReported || !state || state === 'pending') return;
            const job = GM_getValue(key, null);
            if (!job || job.token !== token) return;
            hasReported = true;
            GM_setValue(key, { ...job, emailStatus: state, emailMessage: message || '' });
            if (!hasClosed) {
                hasClosed = true;
                setTimeout(() => {
                    try { if (observer) observer.disconnect(); } catch {}
                    clearInterval(pollTimer);
                    window.close();
                }, 600);
            }
        }

        function evaluate() {
            if (hasReported) return;
            if (!activeField || !activeField.isConnected) {
                const found = locateField(document);
                if (found) activeField = found;
            }
            if (!activeField) return;
            const statusObj = detectNativeStatus(activeField);
            report(statusObj.state, statusObj.message);
        }

        function startObserving(field) {
            activeField = field;
            if (observer) observer.disconnect();
            if (!document.body) return;
            observer = new MutationObserver(evaluate);
            observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
            evaluate(); // sebagian situs memvalidasi seketika setelah blur
            clearInterval(pollTimer);
            pollTimer = setInterval(() => {
                const job = GM_getValue(key, null);
                if (!job || job.token !== token || Date.now() >= job.until) {
                    clearInterval(pollTimer);
                    try { if (observer) observer.disconnect(); } catch {}
                    setTimeout(() => { try { window.close(); } catch {} }, 200);
                    return;
                }
                evaluate();
            }, 700);
            setTimeout(evaluate, 1500);
            setTimeout(evaluate, 3000);
        }

        function refill(field, job) {
            const view = field.ownerDocument.defaultView;
            const setter = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value').set;
            try { field.focus({ preventScroll: true }); } catch {}
            setter.call(field, job.email);
            // Kirim event lengkap agar framework (React/Vue/jQuery) mendeteksi perubahan
            field.dispatchEvent(new view.Event('input', { bubbles: true }));
            field.dispatchEvent(new view.Event('change', { bubbles: true }));
            field.dispatchEvent(new view.Event('focusout', { bubbles: true }));
            try { field.blur(); } catch {}
            startObserving(field);
        }

        let previousField = null;
        const fill = () => {
            const job = GM_getValue(key, null);
            if (!job || job.token !== token || Date.now() >= job.until) return true;

            const field = locateField(document);
            if (!field) return false;

            if (previousField !== field || field.value !== job.email) {
                previousField = field;
                refill(field, job);
                return false;
            }
            GM_setValue(key, { ...job, filled: true });
            return true;
        };

        if (!fill()) {
            const timer = setInterval(() => { if (fill()) clearInterval(timer); }, 250);
            setTimeout(() => { clearInterval(timer); }, 120000);
        }
    }

    /* =====================================================================
       ██ BUBBLE DI LIVECHAT (SUKSESBOGIL) + EMAIL CHECKER
       ===================================================================== */
    function mountBubble() {
        if (window.top !== window.self || document.getElementById('suksesbogil-hub')) return;

        const host = document.createElement('div');
        host.id = 'suksesbogil-hub';
        host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;font:13px/1.5 system-ui';
        const root = host.attachShadow({ mode: 'open' });

        root.innerHTML = `
        <style>
        *{box-sizing:border-box}
        :host{color-scheme:light}
        button,input,select,textarea{font:inherit}
        button{cursor:pointer;border:0;background:none;color:inherit}
        button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #0d9488;outline-offset:3px}
        button:disabled{cursor:not-allowed;opacity:.55}
        .panel{display:flex;flex-direction:column;width:min(470px,calc(100vw - 24px));height:min(740px,calc(100dvh - 24px));min-width:min(320px,calc(100vw - 24px));min-height:min(360px,calc(100dvh - 16px));max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);resize:both;overflow:hidden;border:1px solid #cbd8e3;border-radius:20px;background:#f3f6fa;color:#203449;box-shadow:0 24px 70px #102c4433,0 4px 16px #102c441a;font:13px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;container-type:inline-size}
        .panel[hidden],.launcher[hidden],.result-card[hidden],[hidden]{display:none!important}
        header{position:relative;isolation:isolate;display:flex;align-items:center;gap:12px;padding:18px;background:linear-gradient(115deg,#152d46,#164f61);color:#fff;flex:none;cursor:grab;touch-action:none;user-select:none;overflow:hidden;border-bottom:3px solid #5ee1c4}
        header:after{content:'';position:absolute;z-index:-1;width:180px;height:180px;border:1px solid #ffffff14;border-radius:50%;right:-40px;top:-115px;box-shadow:0 0 0 22px #ffffff06,0 0 0 44px #ffffff04;pointer-events:none}
        .brand{display:grid;place-items:center;flex:none;width:40px;height:40px;border:1px solid #a2f5e2;border-radius:12px;background:#a2f5e2;color:#124d4b}
        .brand svg{width:23px;height:23px}
        .title{flex:1;min-width:0}.eyebrow{display:block;color:#a9e9df;font-size:10px;letter-spacing:1.5px;font-weight:700;margin-bottom:3px}
        .title strong{display:block;font-size:20px;line-height:1.25;letter-spacing:-.4px}.title small{display:block;font-size:11px;color:#d6e5ef;margin-top:5px}
        .icon-btn{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:9px;background:#ffffff12;border:1px solid #ffffff30;color:inherit;font-size:21px}.icon-btn:hover{background:#ffffff28}
        .status{display:flex;align-items:center;gap:9px;padding:10px 18px;flex:none;border-bottom:1px solid #cce5db;background:#eaf7f0;color:#205b43;font-size:12px;line-height:1.5}
        .status-text{flex:1;min-width:0;overflow-wrap:anywhere}.dot{width:7px;height:7px;flex:none;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px #205b4310}
        .status[data-state=init]{color:#245782;background:#edf5ff;border-color:#d2e3f5}.status[data-state=warn]{color:#79500b;background:#fff6df;border-color:#eddbb1}.status[data-state=err]{color:#9c2945;background:#fff0f3;border-color:#efcad5}
        .status-btn{padding:6px 10px;border-radius:7px;background:#fff;border:1px solid currentColor;font-weight:700;flex:none}
        .regform{flex:1;min-height:0;overflow:auto;padding:16px;scrollbar-width:thin;scrollbar-color:#a7bacb #f3f6fa;scroll-padding-block:14px}
        .form-intro{display:none}
        .chat-import{margin:0 0 14px;padding:12px;border:1px solid #c5dfe7;border-radius:12px;background:#eaf4f8}
        .chat-import-top{display:flex;align-items:center;gap:11px}.chat-import-top button{padding:9px 11px;border-radius:8px;background:#165d70;color:#fff;font-size:12px;font-weight:700;flex:none}.chat-import-top button:hover{background:#104b5b}
        .chat-import-message{font-size:12px;color:#34566a;line-height:1.55;overflow-wrap:anywhere}.chat-import select{width:100%;margin-top:9px;padding:9px;background:#fff;border:1px solid #aabfcd;border-radius:8px;color:#203449;font-size:13px}
        .form-card{padding:15px;margin:0 0 14px;border:1px solid #dbe4ed;border-radius:14px;background:#fff;box-shadow:0 2px 5px #18354e04}
        .grid{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
        .grid>label,.userid-block label,.rekening-block label{display:grid;grid-template-columns:106px minmax(0,1fr);align-items:center;gap:10px;min-width:0}
        .span2{grid-column:1/-1}
        .section-title{grid-column:1/-1;display:flex;align-items:center;gap:9px;padding-bottom:12px;margin-bottom:2px;border-bottom:1px solid #e5ebf1}
        .step{display:grid;place-items:center;flex:none;width:30px;height:30px;border-radius:9px;background:#e3f5ef;color:#17614f;font-size:11px;font-weight:750}
        .bank-section .step{background:#eaf0fc;color:#365b9a}.section-title strong{display:block;font-size:14px;color:#203449}.section-title small{display:block;margin-top:1px;font-size:11px;color:#52677b}
        .lbl{display:block;margin:0;color:#374f65;font-size:12px;line-height:1.5;font-weight:650}.auto-badge{display:none}
        .field{position:relative;display:block;min-width:0}.field input,.field select{display:block;width:100%;min-width:0;height:42px;padding:10px 11px;border:1px solid #b8c8d6;border-radius:8px;background:#f9fbfd;color:#172f45;font-size:13px;transition:background .15s,border-color .15s,box-shadow .15s}
        .field input::placeholder{color:#61758a;opacity:1;font-size:12px}.field input:hover,.field select:hover{border-color:#7394aa;background:#fff}
        .field input:focus,.field select:focus{outline:none;border-color:#087f73;box-shadow:0 0 0 3px #0d948820;background:#fff}
        .field select{appearance:none;padding-right:30px;cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23374f65' stroke-width='2'%3E%3Cpath d='m7 10 5 5 5-5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 8px center;background-size:17px}
        .field select option,.field select optgroup{background:#fff;color:#203449}select[name=bank]{font-size:12px;font-weight:500}
        input[name=password]{padding-right:70px;letter-spacing:.3px;font-variant-numeric:tabular-nums}input[name=referral]{color:#22634e;background:#f0faf5;font-weight:650}
        input[name=rekening]{font-variant-numeric:tabular-nums}
        .eye,.regen{position:absolute;right:5px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:29px;height:30px;border-radius:6px;color:#47657b}.regen{right:36px;font-size:20px;color:#176b5b}.eye svg{width:17px;height:17px}
        .eye:hover,.regen:hover{background:#e0eee9}.eye[aria-pressed=true]{color:#14664f;background:#e0f3ea}
        .chip{display:none!important}

        /* CSS Area pesan email (v15.1: silang merah = email telah di pakai, centang hijau = tersedia) */
        .email-status-row {
            grid-column: 2;
            display: flex;
            align-items: center;
            gap: 8px;
            margin-top: -6px;
            margin-bottom: 4px;
            min-height: 20px;
        }
        .email-check-status {
            font-size: 11px;
            font-weight: 600;
            color: #8fa1b3;
            margin: 0;
        }
        .email-check-status[data-state=ok] { color: #39cc80; }
        .email-check-status[data-state=err] { color: #ff6c7b; }
        .email-check-status[data-state=waiting] { color: #e2c58d; }

        .field:has(#gopathEmailStatus){position:relative}
        .field input[name=email]{padding-right:34px!important}
        .field input[name=email][data-check=ok]{border-color:#39cc80!important;box-shadow:0 0 0 3px #39cc8026!important}
        .field input[name=email][data-check=err]{border-color:#ff6c7b!important;box-shadow:0 0 0 3px #ff6c7b26!important}
        #gopathEmailStatus{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-size:20px;font-weight:800;line-height:1}
        #gopathEmailStatus[data-state=ok]{color:#39cc80}
        #gopathEmailStatus[data-state=err]{color:#ff6c7b}
        #gopathEmailStatus[data-state=waiting]{color:#e2c58d}
        .email-open-btn { padding:4px 8px; border-radius:6px; background:#165d70; color:#fff; font-size:10px; font-weight:700; border:none; cursor:pointer; white-space:nowrap; }
        .email-open-btn:hover { background:#104b5b; }

        .userid-status{display:flex;align-items:flex-start;gap:8px;margin:8px 0 0 116px;padding:9px 10px;border:1px solid #c9d7e3;border-left-width:3px;border-radius:8px;background:#f0f5fa;color:#425e76}
        .uid-symbol{display:grid;place-items:center;flex:none;width:24px;height:24px;border-radius:50%;background:#dce7f0;color:#3a5871;font-size:16px;font-weight:750}
        .uid-title{display:block;font-size:11px;font-weight:750;line-height:1.5;overflow-wrap:anywhere}.uid-detail{display:block;font-size:11px;line-height:1.55;margin-top:2px;overflow-wrap:anywhere}
        .userid-status[data-state=idle] .uid-detail{display:none}
        .userid-status[data-state=ok]{background:#edf9f1;border-color:#86c8a2;color:#205d39}.userid-status[data-state=ok] .uid-symbol{background:#ccebd8;color:#205d39}
        .userid-status[data-state=err]{background:#fff0f3;border-color:#e3a1b2;color:#9c2945}.userid-status[data-state=err] .uid-symbol{background:#f8d8e1;color:#9c2945}
        .userid-status[data-state=warn]{background:#fff7e5;border-color:#ddbd73;color:#79500b}.userid-status[data-state=warn] .uid-symbol{background:#f5e5ba;color:#79500b}
        .userid-status[data-state=checking],.userid-status[data-state=old]{background:#edf5ff;border-color:#a0bfdf;color:#285984}
        .userid-status[data-state=checking] .uid-symbol,.userid-status[data-state=old] .uid-symbol{background:#d5e7f7;color:#285984}.userid-status[data-state=checking] .uid-symbol{animation:spin 1.2s linear infinite}
        @keyframes spin{to{transform:rotate(360deg)}}
        .summary{display:none}
        .actions{display:flex;flex-wrap:wrap;flex:none;gap:8px;padding:12px 16px;background:#fff;border-top:1px solid #dbe4ed;box-shadow:0 -4px 12px #20344905}
        .btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:43px;padding:10px 13px;border-radius:9px;font-size:12px;font-weight:700;transition:background .15s,box-shadow .15s,transform .15s}.btn:active{transform:translateY(1px)}.btn svg{width:15px;height:15px}.btn-ico{font-size:17px}
        .btn.ghost{background:#f4f7fb;border:1px solid #c5d3e0;color:#3a546c}.btn.ghost:hover{background:#e8eff6}
        .btn.ghost.danger{background:#fff6f7;border-color:#e6c6cf;color:#a02d4a}.btn.ghost.danger:hover{background:#ffe8ed;border-color:#ce92a3}
        .btn.primary{flex:1;min-width:110px;background:linear-gradient(110deg,#116d62,#087f73);color:#fff;font-size:14px;box-shadow:0 4px 10px #087f731f}.btn.primary:hover{background:#105e55;box-shadow:0 5px 14px #087f7333}
        .result-card{margin-top:12px;padding:13px;border:1px solid #a7d5b9;border-radius:12px;background:#edf8f1}.result-heading{display:flex;align-items:center;gap:8px;color:#205d39;font-size:12px;margin-bottom:10px}.result-heading strong{flex:1}.result-heading>.icon-btn{width:27px;height:27px;background:#d9eee1;border-color:#b9d9c5;color:#205d39;font-size:18px}
        .result-card textarea{display:block;width:100%;min-height:150px;resize:vertical;padding:11px;border:1px solid #b6d2c0;border-radius:8px;background:#fff;color:#244b37;font:12px/1.8 ui-monospace,monospace;overflow-wrap:anywhere}
        .result-tools{display:flex;align-items:center;gap:10px;margin-top:10px}.copy-result{padding:9px 13px;border-radius:8px;background:#216a49;color:#fff;font-size:12px;font-weight:700}.copy-result:hover{background:#185337}.copy-feedback{flex:1;font-size:11px;color:#3c6650}
        footer{display:flex;align-items:center;justify-content:center;gap:6px;flex:none;border-top:1px solid #e3eaf1;background:#f7f9fc;padding:8px 12px;font-size:10px;color:#536a7f;line-height:1.5}footer svg{width:12px;height:12px;flex:none;color:#367767}
        .launcher{position:relative;display:grid;place-items:center;width:58px;height:58px;border:1px solid #8ce4d0;border-radius:20px;background:linear-gradient(140deg,#1b4a61,#126f67);color:#fff;box-shadow:0 8px 24px #163d5940;cursor:grab;touch-action:none;user-select:none;transition:box-shadow .2s,transform .2s}
        .launcher:active{cursor:grabbing}.launcher:hover{box-shadow:0 12px 28px #163d5955}.launcher svg{width:27px;height:27px;pointer-events:none}.launcher .pulse{position:absolute;right:1px;top:1px;width:12px;height:12px;border:2px solid #fff;border-radius:50%;background:#77e8c1;pointer-events:none}
        .launcher .tip{position:absolute;right:70px;white-space:nowrap;padding:9px 12px;border-radius:10px;background:#183e54;color:#fff;font-size:12px;box-shadow:0 5px 16px #17384a26;opacity:0;pointer-events:none;transform:translateX(5px);transition:opacity .18s,transform .18s}.launcher:hover .tip,.launcher:focus-visible .tip{opacity:1;transform:translateX(0)}
        .transport{position:fixed;left:-10000px;top:0;width:1024px;height:768px;opacity:0;pointer-events:none;border:0}.transport iframe{width:100%;height:100%;border:0}
        .toasts{position:fixed;right:16px;bottom:100px;display:flex;flex-direction:column;gap:8px;z-index:2147483647;width:min(360px,calc(100vw - 32px));pointer-events:none}
        .toast{display:flex;align-items:flex-start;gap:10px;padding:13px;border:1px solid #c4d3e0;border-radius:12px;background:#fff;color:#29475e;box-shadow:0 10px 35px #123a4d26;font-size:12px;line-height:1.55;opacity:0;transform:translateY(10px);transition:opacity .2s,transform .2s;pointer-events:auto}.toast.show{opacity:1;transform:translateY(0)}
        .t-ico{display:grid;place-items:center;width:23px;height:23px;border-radius:7px;background:#e5eff8;color:#315f84;flex:none;font-weight:700}.t-msg{flex:1;overflow-wrap:anywhere}.toast-ok .t-ico{background:#d9f1e4;color:#216345}.toast-err .t-ico{background:#fbe2e8;color:#9c2945}.toast-warn .t-ico{background:#fff0cc;color:#79500b}
        @container(max-width:390px){.grid>label,.userid-block label,.rekening-block label{grid-template-columns:1fr;gap:5px}.userid-status{margin-left:0}.regform{padding:12px}.form-card{padding:12px}.title strong{font-size:18px}.chat-import-top{align-items:flex-start;flex-wrap:wrap}.email-status-row{grid-column:1/-1;margin-left:0}}
        @media(max-width:390px){.panel{border-radius:15px}header{padding:14px}.actions{padding:10px}.btn{padding:10px}.title small{font-size:10px}}
        @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}

        :host{color-scheme:dark}
        .panel{background:radial-gradient(ellipse at 100% 0%,#51417a45,transparent 55%),radial-gradient(ellipse at 0% 100%,#245b6a30,transparent 50%),#191a29;color:#eeeaf8;border-color:#57516f;box-shadow:0 25px 75px #10101c80,0 0 0 1px #c7b5ff0c,inset 0 1px 0 #ffffff12}
        header{background:linear-gradient(115deg,#29253f,#453660 65%,#33445d);border-bottom-color:#bca4ed}
        header:after{border-color:#d9caff25;box-shadow:0 0 0 23px #d9caff08,0 0 0 46px #d9caff05}
        .brand{background:linear-gradient(145deg,#e1d1ff,#b4c8f6);border-color:#e7ddff;color:#392956;box-shadow:0 4px 16px #0f0b2426}
        .eyebrow{color:#d9c7ff}.title small{color:#ddd6ec}.icon-btn{background:#ffffff0c;border-color:#ffffff24}.icon-btn:hover{background:#ffffff20}
        .status{background:#233b36;color:#bdebd8;border-color:#3f5c53}
        .status[data-state=init]{background:#26334a;color:#c3dafe;border-color:#445877}
        .status[data-state=warn]{background:#443923;color:#ffe2a5;border-color:#6a5837}
        .status[data-state=err]{background:#472c3a;color:#ffcad9;border-color:#704459}
        .status-btn{background:#d9c8fa;color:#35254b;border-color:#d9c8fa}
        .regform{background:radial-gradient(ellipse at 5% 20%,#8d6ccd16,transparent 50%),radial-gradient(ellipse at 95% 80%,#568daf12,transparent 55%);scrollbar-color:#625878 #1b1b2b}
        .chat-import{background:linear-gradient(120deg,#34304d,#29374a);border-color:#5a5578;box-shadow:inset 0 1px 0 #ffffff07}
        .chat-import-top button{background:#d6c3fa;color:#35224f;box-shadow:0 3px 10px #12101e26}.chat-import-top button:hover{background:#e5d7ff}.chat-import-message{color:#ded9ec}
        .chat-import select{background:#211f33;border-color:#6d6487;color:#f2edff}
        .form-card{background:linear-gradient(130deg,#2b293eeF,#242536f5);border-color:#49455e;box-shadow:0 5px 15px #0d0b171c,inset 0 1px 0 #ffffff05}
        .section-title{border-color:#464155}.section-title strong{color:#f1ebfc}.section-title small{color:#c2b9d2}
        .step{background:#493d64;color:#e5d5ff;border:1px solid #66527f}.bank-section .step{background:#34445e;color:#d2e0ff;border-color:#50678a}
        .lbl{color:#e2dbee}
        .field input,.field select{background:#1d1e30;color:#f7f2ff;border-color:#68607d;box-shadow:inset 0 1px 3px #00000012}
        .field input::placeholder{color:#b4aac4}.field input:hover,.field select:hover{background:#242237;border-color:#9684b5}
        .field input:focus,.field select:focus{background:#27233c;border-color:#ccb0ff;box-shadow:0 0 0 3px #c4a2ff20}
        .field select{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23daceed' stroke-width='2'%3E%3Cpath d='m7 10 5 5 5-5'/%3E%3C/svg%3E")}
        .field select option,.field select optgroup{background:#252337;color:#f2edff}
        input[name=referral]{background:#273731;color:#c1ecd6}
        .eye{color:#cbbfe0}.regen{color:#d5bcfa}.eye:hover,.regen:hover{background:#443653}.eye[aria-pressed=true]{background:#4b3d61;color:#efddff}
        button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline-color:#d2b7ff}
        .userid-status{background:#302d43;border-color:#625976;color:#ddd2ed}.uid-symbol{background:#49405d;color:#eadcff}
        .userid-status[data-state=ok]{background:#243c32;border-color:#609a7b;color:#c2f1d5}.userid-status[data-state=ok] .uid-symbol{background:#365f47;color:#d2ffe0}
        .userid-status[data-state=err]{background:#442a39;border-color:#b2738c;color:#ffd0df}.userid-status[data-state=err] .uid-symbol{background:#713e54;color:#ffe0e9}
        .userid-status[data-state=warn]{background:#403723;border-color:#a68b56;color:#ffe4ad}.userid-status[data-state=warn] .uid-symbol{background:#665231;color:#ffedc7}
        .userid-status[data-state=checking],.userid-status[data-state=old]{background:#29364b;border-color:#6e88af;color:#cee2ff}.userid-status[data-state=checking] .uid-symbol,.userid-status[data-state=old] .uid-symbol{background:#405674;color:#e3eeff}
        .actions{background:linear-gradient(100deg,#292538,#252739);border-color:#4b445e;box-shadow:0 -5px 18px #0a071b20}
        .btn.ghost{background:#373448;border-color:#69607d;color:#e9e1f4}.btn.ghost:hover{background:#484058}
        .btn.ghost.danger{background:#422b3c;border-color:#8b546f;color:#ffc7dc}.btn.ghost.danger:hover{background:#563349;border-color:#b67593}
        .btn.primary{background:linear-gradient(115deg,#d3b4fa,#b8baf2);color:#302044;box-shadow:0 4px 15px #b595ec25}.btn.primary:hover{background:linear-gradient(115deg,#e3caff,#cfcef9);box-shadow:0 5px 20px #b595ec35}
        .result-card{background:linear-gradient(130deg,#293e38,#273b3e);border-color:#5e8f79}.result-heading{color:#c4f0d7}.result-heading>.icon-btn{background:#3b574a;border-color:#64816e;color:#e0ffeb}
        .result-card textarea{background:#1b2b29;color:#dff7e9;border-color:#557668}.copy-result{background:#bce9ce;color:#204632}.copy-result:hover{background:#d2f7df}.copy-feedback{color:#c4dfcf}
        footer{background:#1c1b2b;border-color:#413b54;color:#c1b7d0}footer svg{color:#c0acd9}
        .launcher{width:62px;height:62px;border-radius:21px;background:radial-gradient(circle at 22% 15%,#e4c8ff45,transparent 48%),linear-gradient(140deg,#755799,#494874 65%,#34576b);border:1px solid #c5a9ee;color:#f7eeff;box-shadow:0 8px 25px #21153470,inset 0 1px 0 #f4deff55}
        .launcher:before{content:'';position:absolute;inset:5px;border:1px solid #e9d5ff25;border-radius:16px;pointer-events:none}.launcher:hover{box-shadow:0 12px 32px #68428d60,inset 0 1px 0 #ffffff50}
        .launcher .pulse{background:#b4eccf;border-color:#393149}.launcher .tip{background:#39304e;color:#f5eaff;border:1px solid #8f78ac}
        .toast{background:#302b43;color:#f3eafa;border-color:#726383;box-shadow:0 12px 35px #09071466}.t-ico{background:#49405f;color:#e7d6ff}.toast-ok .t-ico{background:#365642;color:#d0f5de}.toast-err .t-ico{background:#6c3c51;color:#ffdae7}.toast-warn .t-ico{background:#655131;color:#ffe6b5}

        .panel{width:min(540px,calc(100vw - 24px));height:min(790px,calc(100dvh - 24px));background:radial-gradient(ellipse at top right,#45657930,transparent 60%),#1c2935;border-color:#566775;font-size:15px}
        header{background:linear-gradient(115deg,#243645,#354c5d);border-bottom-color:#d5b77c;padding:19px 20px}
        .brand{background:linear-gradient(135deg,#efdbad,#cdb27b);color:#3d3524;border-color:#ead5a4}.eyebrow{color:#ecd6aa;font-size:11px}.title strong{font-size:23px}.title small{font-size:13px;color:#d9e3e9}
        .status{font-size:14px;padding:12px 20px}.status-btn{font-size:13px}
        .regform{padding:20px;background:radial-gradient(ellipse at top right,#71899a12,transparent 65%);scrollbar-color:#71818c #1c2935}
        .chat-import{background:#2a3d4b;border-color:#556c7c;padding:13px;margin-bottom:20px}.chat-import-top button{background:#e0c58e;color:#332c20;font-size:14px}.chat-import-top button:hover{background:#efd7a9}.chat-import-message{font-size:14px;color:#e0e9ef}.chat-import select{background:#202f3c;border-color:#718796;color:#f3f6fa;font-size:15px}
        .form-card{padding:0;margin:0;border:0;border-radius:0;background:none;box-shadow:none}
        .form-card+.form-card{margin-top:16px}
        .section-title{display:none}
        .grid{gap:16px}.grid>label,.userid-block label,.rekening-block label{grid-template-columns:128px minmax(0,1fr);gap:12px}
        .lbl{font-size:15px;line-height:1.5;color:#edf1f5;font-weight:600}
        .field input,.field select{height:48px;font-size:16px;background:#172531;color:#f5f7fa;border-color:#738592;border-radius:9px;padding-top:11px;padding-bottom:11px}
        .field input::placeholder{font-size:14px;color:#b7c5cf}.field input:hover,.field select:hover{background:#213341;border-color:#9eafb9}
        .field input:focus,.field select:focus{background:#243743;border-color:#e2c58d;box-shadow:0 0 0 3px #dfbf8325}
        .field select{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e1d4b7' stroke-width='2'%3E%3Cpath d='m7 10 5 5 5-5'/%3E%3C/svg%3E")}
        select[name=bank]{font-size:15px}.field select option,.field select optgroup{background:#223442;color:#f5f7fa}
        input[name=referral]{background:#30392f;color:#efe0ba}
        .eye{color:#d9dfdf}.regen{color:#ead09e;font-size:23px}.eye:hover,.regen:hover{background:#4b4c41}.eye[aria-pressed=true]{background:#4b4c41;color:#ffe6ae}
        .userid-status{margin-left:140px;padding:10px 11px;background:#2b3c4a;color:#dce6ed;border-color:#607686}.uid-symbol{background:#465b6b;color:#e7edf2;width:27px;height:27px;font-size:18px}.uid-title{font-size:13px}.uid-detail{font-size:13px}
        .actions{background:#263845;border-color:#506572;padding:15px 20px;gap:10px}.btn{font-size:15px;min-height:48px;padding:12px 15px}.btn.primary{font-size:17px;background:linear-gradient(110deg,#e5cca0,#ccae76);color:#30291e;box-shadow:0 4px 15px #d9bc7d18}.btn.primary:hover{background:linear-gradient(110deg,#f2ddb6,#dfc18a)}
        .btn.ghost{background:#334957;color:#edf3f6;border-color:#718491}.btn.ghost:hover{background:#415a69}
        .btn.ghost.danger{background:#49323b;color:#ffd3dc;border-color:#936473}.btn.ghost.danger:hover{background:#5d3c49}
        footer{background:#1d2b37;border-color:#475b69;color:#c3d0d9;font-size:12px;padding:10px 14px}
        .result-heading{font-size:15px}.result-card textarea{font-size:14px;min-height:180px}.copy-result{font-size:14px}.copy-feedback{font-size:13px}
        .launcher{background:radial-gradient(circle at 20% 10%,#ead5a535,transparent 55%),linear-gradient(135deg,#4a6270,#263b4a);border-color:#dbbe83;color:#f6dfb2;box-shadow:0 8px 25px #12202c70,inset 0 1px 0 #e7d4ab45}.launcher:before{border-color:#dcc49335}.launcher:hover{box-shadow:0 12px 32px #10273870}.launcher .pulse{border-color:#314453;background:#e4cc99}.launcher .tip{background:#2c404f;border-color:#9b8e72;color:#f9e8c5;font-size:14px}
        .toast{background:#293e4d;color:#f2f6f9;border-color:#708593;font-size:14px}.t-ico{background:#485b68;color:#f1dab0}
        button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline-color:#e5c78c}
        @container(max-width:440px){.grid>label,.userid-block label,.rekening-block label{grid-template-columns:1fr;gap:7px}.userid-status{margin-left:0}.regform{padding:16px}.title strong{font-size:21px}.chat-import-top{flex-wrap:wrap}.form-card{padding:0}.email-status-row{grid-column:1/-1;margin-left:0}}

        .panel{border-radius:24px;border:1px solid #8d815f;background:radial-gradient(ellipse at 100% 0%,#b89b6120,transparent 45%),linear-gradient(155deg,#1d2c3b,#152331 70%);box-shadow:0 28px 80px #07111b80,0 8px 24px #07111b40,inset 0 1px 0 #fce4b72b}
        header{padding:23px 22px 21px;gap:14px;background:radial-gradient(ellipse at 95% 0%,#bda26d28,transparent 65%),linear-gradient(115deg,#1d3043,#294252);border-bottom:1px solid #bba16d6b}
        header:after{width:240px;height:240px;right:-100px;top:-150px;border-color:#ebd39e25;box-shadow:0 0 0 22px #ebd39e09,0 0 0 44px #ebd39e05}
        .brand{width:47px;height:47px;border-radius:15px;background:linear-gradient(145deg,#f5e3b8,#bea16c);box-shadow:0 5px 16px #0003,inset 0 1px 0 #fff8}.brand svg{width:25px;height:25px}
        .eyebrow{letter-spacing:2px;font-size:10px;color:#e1c895;margin-bottom:5px}.title strong{font-weight:700;letter-spacing:-.5px;font-size:24px}.title small{color:#ccd8e2;margin-top:7px;font-size:13px}
        header>.icon-btn{width:34px;height:34px;background:#12243350;border-color:#c6d8e12b;border-radius:11px;color:#eee6d6}
        .status{padding:11px 22px;font-size:13px;line-height:1.6}.dot{width:6px;height:6px;box-shadow:0 0 0 4px #9bd5b712}
        .regform{padding:20px 22px;background-image:radial-gradient(circle at 1px 1px,#b8cbd20b 1px,transparent 0),radial-gradient(ellipse at 0% 100%,#486d7b16,transparent 60%);background-size:20px 20px,100% 100%;scrollbar-width:thin;scrollbar-color:#65798a transparent}
        .chat-import{position:relative;padding:14px;border-radius:13px;border-color:#7f8e944d;background:linear-gradient(120deg,#324857bb,#263c4dbb);box-shadow:inset 0 1px 0 #ffffff08,0 4px 12px #07111b12;margin-bottom:23px}
        .chat-import-top{gap:13px}.chat-import-top button{border:1px solid #f3dfb0a6;background:linear-gradient(135deg,#e9d5aa,#c5a873);padding:10px 13px;border-radius:9px;font-size:13px;box-shadow:0 3px 10px #08141c33;color:#332b1e}.chat-import-top button:hover{background:linear-gradient(135deg,#f6e5bf,#dac08d)}.chat-import-message{font-size:13px;line-height:1.65;color:#dde6ec}
        .grid{gap:15px}.form-card+.form-card{margin-top:15px}.lbl{font-size:15px;color:#e4ebef;letter-spacing:.05px;font-weight:550}
        .field input,.field select{height:49px;border-radius:11px;border-color:#536a7b;background-color:#142330;box-shadow:inset 0 2px 5px #050c141a,0 1px 0 #ffffff06;font-size:16px;padding-left:13px;transition:border-color .16s,background-color .16s,box-shadow .16s}
        .field input::placeholder{color:#a8b9c6;font-size:14px}.field input:hover,.field select:hover{background-color:#1b2e3d;border-color:#899da9}.field input:focus,.field select:focus{background-color:#1e3241;border-color:#e1c78f;box-shadow:0 0 0 3px #d7b97b20,inset 0 1px 3px #0001}
        input[name=referral]{background-color:#2c352f;color:#ecd7a8;border-color:#717b64}
        .userid-status{border-radius:10px;border-left-width:3px;padding:10px 12px;margin-top:9px;box-shadow:inset 0 1px 0 #ffffff06}.uid-title{font-size:13px;letter-spacing:.2px}.uid-detail{font-size:12px;line-height:1.65}
        .userid-status[data-state=idle]{background:#293d4b;color:#c8d7e1;border-color:#526b7c}.userid-status[data-state=idle] .uid-symbol{background:#3b5363;color:#dbe5ec}
        .eye,.regen{height:32px;width:30px;border-radius:8px}.eye svg{width:18px;height:18px}
        .actions{padding:16px 22px;background:linear-gradient(115deg,#253a49,#203240);border-top:1px solid #8a7a594d;box-shadow:0 -6px 22px #0b16211a;gap:10px}
        .btn{min-height:49px;border-radius:12px;font-size:14px;letter-spacing:.1px}.btn.primary{background:linear-gradient(115deg,#f0deb4,#d9bc83 60%,#c4a56c);border:1px solid #f3dfb4;color:#30291e;font-size:17px;box-shadow:0 5px 15px #0002,inset 0 1px 0 #fff6}.btn.primary:hover{background:linear-gradient(115deg,#f9eac9,#e5cd9a);box-shadow:0 6px 19px #d6b57c24}.btn.primary .btn-ico{font-size:21px}
        .btn.ghost{background:#2e4352;border-color:#627887;color:#e0e9ee}.btn.ghost:hover{background:#3b5363}.btn.ghost.danger{background:#41313b;border-color:#805767;color:#f2c4d1}.btn.ghost.danger:hover{background:#573b49}
        footer{background:#192b38;border-color:#4056656b;color:#b6c6d1;font-size:11px;padding:11px 16px;line-height:1.6}footer svg{color:#dcc28f;width:13px;height:13px}
        .result-card{border-radius:14px;padding:16px;background:linear-gradient(130deg,#29453b,#233c3d);box-shadow:0 5px 18px #0001}.result-card textarea{border-radius:10px;padding:13px}
        .launcher{width:66px;height:66px;border-radius:23px;background:radial-gradient(circle at 20% 5%,#e3c48c35,transparent 50%),linear-gradient(135deg,#3c5667,#192f40 70%);border:1px solid #d5b77e;color:#f3dcae;box-shadow:0 10px 28px #0a172760,inset 0 1px 0 #f6e1b75c,0 0 0 4px #d5b77e0b}.launcher:before{inset:6px;border-radius:17px;border-color:#ddc28d40}.launcher svg{width:29px;height:29px;filter:drop-shadow(0 2px 4px #0003)}.launcher:hover{box-shadow:0 14px 36px #0a172775,0 0 0 4px #d5b77e1a;transform:translateY(-2px)}.launcher .pulse{top:1px;right:1px;width:13px;height:13px;border-color:#253c4b;background:#eed39b}.launcher .tip{right:79px;border-radius:11px;border-color:#b9a374;color:#f3e1bb;background:#263d4d}
        @container(max-width:440px){header{padding:18px 16px;gap:10px}.title strong{font-size:21px}.title small{font-size:12px}.regform{padding:17px 16px}.actions{padding:14px 16px}.brand{width:40px;height:40px;border-radius:12px}.status{padding:10px 16px}.chat-import-top{flex-wrap:wrap}}

        .password-options{min-width:0;margin:0 0 2px 140px;padding:0;border:0}
        .password-options legend{padding:0;margin-bottom:9px;font-size:13px;font-weight:600;color:#d4dbe2}
        .password-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
        .password-choices label{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:9px 5px;border:1px solid #71808d;border-radius:11px;background:#263947;color:#d6e1e9;cursor:pointer;font-size:14px;font-weight:700;transition:background .15s,border-color .15s}
        .password-choices label:has(input:checked){background:linear-gradient(135deg,#653947,#492d39);border-color:#c66b82;color:#ffedf2}
        .password-choices label:hover{border-color:#e6a0b0}
        .password-choices input{width:15px;height:15px;margin:0;accent-color:#f25477;cursor:pointer;flex:none}
        .password-options small{display:block;margin-top:8px;color:#b9c8d3;font-size:11px;line-height:1.6}
        @container(max-width:440px){.password-options{margin-left:0}}
        /* v15.0 — MODE RINGKAS */
        .panel{width:min(386px,calc(100vw - 20px));height:min(560px,calc(100dvh - 20px));min-width:min(310px,calc(100vw - 20px));min-height:min(320px,calc(100dvh - 20px));border-radius:15px;font-size:12px}
        header{padding:10px 12px;gap:9px}
        header:after{width:150px;height:150px;right:-50px;top:-90px}
        .brand{width:32px;height:32px;border-radius:10px}
        .brand svg{width:19px;height:19px}
        .eyebrow{font-size:9px;letter-spacing:1px;margin-bottom:1px}
        .title strong{font-size:16px;letter-spacing:-.2px}
        .title small{font-size:10px;margin-top:2px}
        header>.icon-btn{width:27px;height:27px;border-radius:8px;font-size:17px}
        .status{padding:7px 12px;font-size:10.5px;gap:7px;line-height:1.4}
        .status-btn{font-size:10px;padding:4px 7px}
        .regform{padding:10px 12px;scroll-padding-block:8px}
        .chat-import{padding:8px 9px;margin-bottom:11px;border-radius:9px}
        .chat-import-top{gap:7px;flex-wrap:nowrap}
        .chat-import-top button{font-size:11px;padding:6px 8px;border-radius:7px}
        .chat-import-message{font-size:10.5px;line-height:1.4}
        .chat-import select{margin-top:6px;padding:6px;font-size:11px}
        .form-card+.form-card{margin-top:9px}
        .grid{gap:8px}
        .grid>label,.userid-block label,.rekening-block label{grid-template-columns:96px minmax(0,1fr);gap:8px}
        .lbl{font-size:11.5px;line-height:1.25}
        .field input,.field select{height:35px;font-size:12px;padding:6px 8px;border-radius:7px}
        .field input::placeholder{font-size:11px}
        select[name=bank]{font-size:11.5px}
        .eye,.regen{width:25px;height:25px;right:3px;border-radius:6px}
        .eye svg{width:15px;height:15px}
        .regen{right:29px;font-size:18px}
        input[name=password]{padding-right:58px}
        .email-status-row{margin-left:0;grid-column:1/-1;margin-top:-4px}
        .email-check-status{font-size:10px;padding:2px 0}
        .userid-status{margin:6px 0 0 104px;padding:6px 7px;border-radius:7px;gap:6px}
        .uid-symbol{width:20px;height:20px;font-size:13px}
        .uid-title{font-size:10.5px}.uid-detail{font-size:10px;line-height:1.35}
        .password-options{margin:0 0 2px 104px}
        .password-options legend{font-size:10.5px;margin-bottom:5px}
        .password-choices{gap:5px}
        .password-choices label{min-height:31px;padding:5px 2px;border-radius:7px;font-size:11px;gap:4px}
        .password-choices input{width:12px;height:12px}
        .password-options small{font-size:9.5px;margin-top:4px;line-height:1.4}
        .actions{padding:8px 10px;gap:6px}
        .btn{min-height:35px;padding:7px 9px;border-radius:8px;font-size:11px}
        .btn.primary{min-width:90px;font-size:12px}
        .btn.primary .btn-ico{font-size:15px}
        footer{padding:6px 8px;font-size:9px;line-height:1.3}
        .result-card{padding:9px;border-radius:9px;margin-top:8px}
        .result-heading{font-size:11px;margin-bottom:6px}
        .result-card textarea{min-height:95px;font-size:10.5px;padding:8px}
        .result-tools{gap:6px;margin-top:6px}
        .copy-result{font-size:11px;padding:7px 9px}
        .copy-feedback{font-size:10px}
        .launcher{width:47px;height:47px;border-radius:15px}
        .launcher:before{inset:4px;border-radius:11px}
        .launcher svg{width:23px;height:23px}
        .launcher .pulse{width:10px;height:10px}
        .launcher .tip{right:55px;font-size:11px;white-space:nowrap}
        .toasts{width:min(290px,calc(100vw - 24px))}
        .toast{font-size:11px;padding:8px 10px}
        @container(max-width:440px){
          header{padding:10px 12px;gap:9px}
          .title strong{font-size:16px}.title small{font-size:10px}
          .brand{width:32px;height:32px;border-radius:10px}
          .status{padding:7px 12px}.regform{padding:10px 12px}.actions{padding:8px 10px}
          .grid>label,.userid-block label,.rekening-block label{grid-template-columns:96px minmax(0,1fr);gap:8px}
          .userid-status{margin-left:104px}.password-options{margin-left:104px}
          .chat-import-top{flex-wrap:nowrap}
        }
        @container(max-width:355px){
          .grid>label,.userid-block label,.rekening-block label{grid-template-columns:1fr;gap:4px}
          .userid-status,.password-options,.email-check-status{margin-left:0}
          .chat-import-top{flex-wrap:wrap}
        }
        </style>

        <section class="panel" hidden aria-label="Formulir pendaftaran pemain">
            <header id="hdr">
                <span class="brand">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                        <circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M19 8v8m-4-4h8"/>
                    </svg>
                </span>
                <div class="title">
                    <span class="eyebrow">SUKSESBOGIL · LIVECHAT</span>
                    <strong>Daftar pemain</strong>
                    <small>Isi data → klik Daftar → salin hasil</small>
                </div>
                <button type="button" class="icon-btn" id="min" title="Kecilkan panel" aria-label="Kecilkan panel">×</button>
            </header>

            <div role="status" aria-live="polite" class="status" id="status" data-state="ok">
                <span class="dot"></span>
                <span class="status-text">Pencarian langsung siap • ketik User ID untuk memeriksa</span>
                <button type="button" class="status-btn" id="activateBtn" hidden>Aktifkan</button>
            </div>

            <form class="regform" id="regform" novalidate autocomplete="off">
                <div class="chat-import"><div class="chat-import-top"><button type="button" id="readChatAccount">Cari rekening</button><span id="chatImportMessage" class="chat-import-message" role="status" aria-live="polite">Buka bubble untuk mencari rekening dari chat aktif.</span></div><select id="chatAccountChoice" aria-label="Pilih rekening dari chat" hidden></select></div>
                <div class="form-intro"><strong>Formulir pendaftaran</strong><span>Password & referral otomatis</span></div>
                <div class="grid form-card">
                    <div class="section-title"><span class="step">01</span><div><strong>Data akun</strong><small>Identitas dan akses pemain baru</small></div></div>
                    <div class="span2 userid-block"><label>
                        <span class="lbl">User ID</span>
                        <span class="field">
                            <input name="userid" type="text" aria-describedby="useridStatus" required placeholder="huruf & angka, 3-20" spellcheck="false">
                            <span class="chip" data-chip="userid" hidden></span>
                        </span>
                    </label>
                        <div id="useridStatus" class="userid-status" data-state="idle" role="status" aria-live="polite" aria-atomic="true">
                            <span class="uid-symbol" aria-hidden="true">○</span>
                            <div><strong class="uid-title">BELUM DIPERIKSA</strong><span class="uid-detail">Ketik User ID untuk memeriksa ketersediaannya.</span></div>
                        </div>
                    </div>

                    <label>
                        <span class="lbl">Password <span class="auto-badge">Otomatis</span></span>
                        <span class="field">
                            <input name="password" type="password" required minlength="10" maxlength="10" pattern="[A-Za-z0-9]{10}" placeholder="10 karakter otomatis" autocomplete="new-password">
                            <button type="button" class="regen" id="generatePassword" aria-label="Buat password baru 10 karakter" title="Buat password baru">↻</button>
                            <button type="button" class="eye" id="eye" aria-label="Tampilkan password" aria-pressed="false">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/>
                                    <circle cx="12" cy="12" r="3"/>
                                </svg>
                            </button>
                        </span>
                    </label>

                    <fieldset class="password-options span2">
                        <legend>Karakter yang digunakan</legend>
                        <div class="password-choices">
                            <label><input type="checkbox" data-password-group="upper" checked><span>A-Z</span></label>
                            <label><input type="checkbox" data-password-group="lower" checked><span>a-z</span></label>
                            <label><input type="checkbox" data-password-group="digits" checked><span>0-9</span></label>
                        </div>
                        <small>10 karakter · centang pilihan, lalu klik ↻</small>
                    </fieldset>

                    <label>
                        <span class="lbl">Email</span>
                        <span class="field">
                            <input name="email" type="email" required placeholder="player@email.com">
                            <span id="gopathEmailStatus" aria-hidden="true"></span>
                        </span>
                    </label>
                    <!-- Area pesan email -->
                    <div class="email-status-row">
                        <div class="email-check-status" id="gopathEmailMessage" data-state="idle" role="status" aria-live="polite">Tempel email atau klik Buka formulir.</div>
                    </div>

                    <label>
                        <span class="lbl">Telepon</span>
                        <span class="field"><input name="telepon" type="tel" required placeholder="0812xxxxxxx"></span>
                    </label>

                    <label class="span2">
                        <span class="lbl">Referral <span class="auto-badge">Terisi otomatis</span></span>
                        <span class="field"><input name="referral" type="text" value="504rf" placeholder="504rf" spellcheck="false"></span>
                    </label>

                </div>
                <div class="grid form-card">
                    <div class="section-title bank-section"><span class="step">02</span><div><strong>Data rekening</strong><small>Bank atau dompet digital pemain</small></div></div>
                    <label class="span2">
                        <span class="lbl">Bank / E-wallet</span>
                        <span class="field">
                            <select name="bank" required aria-label="Pilih bank atau dompet digital">
                                <option value="">Pilih bank / e-wallet</option>
                                <optgroup label="Bank">${BANKS.slice(0,10).map(b => `<option value="${b}">${b}</option>`).join('')}</optgroup>
                                <optgroup label="Dompet digital">${BANKS.slice(10).map(b => `<option value="${b}">${b}</option>`).join('')}</optgroup>
                            </select>
                        </span>
                    </label>

                    <div class="span2 rekening-block"><label>
                        <span class="lbl">Nomor Rekening</span>
                        <span class="field">
                            <input name="rekening" type="text" inputmode="numeric" aria-describedby="rekeningStatus" required placeholder="hanya angka">
                            <span class="chip" data-chip="rekening" hidden></span>
                        </span>
                    </label>
                        <div id="rekeningStatus" class="userid-status" data-state="idle" role="status" aria-live="polite" aria-atomic="true">
                            <span class="uid-symbol" aria-hidden="true">○</span>
                            <div><strong class="uid-title">BELUM DIPERIKSA</strong><span class="uid-detail">Ketik nomor rekening untuk memeriksa ketersediaannya.</span></div>
                        </div>
                    </div>

                    <label class="span2">
                        <span class="lbl">Nama Rekening</span>
                        <span class="field"><input name="namarekening" type="text" required placeholder="sesuai buku tabungan"></span>
                    </label>
                </div>

                <div class="summary">
                    <div class="sum" data-sum="uid" data-state="idle">
                        <span class="sum-ico">○</span>
                        <span class="sum-text">User ID belum diperiksa</span>
                    </div>
                    <div class="sum" data-sum="rek" data-state="idle">
                        <span class="sum-ico">○</span>
                        <span class="sum-text">Rekening belum diperiksa</span>
                    </div>
                </div>

                <section class="result-card" id="registrationResult" hidden aria-label="Hasil pendaftaran terakhir yang berhasil">
                    <div class="result-heading"><span aria-hidden="true">✓</span><strong>Pendaftaran terakhir berhasil</strong><button type="button" class="icon-btn" id="dismissResult" aria-label="Hapus tampilan hasil">×</button></div>
                    <textarea id="registrationText" readonly aria-label="Pesan akun untuk disalin" spellcheck="false"></textarea>
                    <div class="result-tools"><button type="button" class="copy-result" id="copyResult">Salin hasil</button><span class="copy-feedback" id="copyFeedback" role="status" aria-live="polite">Pesan siap disalin.</span></div>
                </section>

            </form>
                <div class="actions">
                    <button type="button" class="btn ghost danger" id="clearForm" form="regform">Hapus</button>
                    <button type="button" class="btn ghost" id="checkRegistrationLog" form="regform" hidden>Cek User ID</button>
                    <button type="button" class="btn ghost" id="recheck" form="regform"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 6a8 8 0 0 1 13 3M5 15a8 8 0 0 0 13 3"/></svg>Cek Ulang</button>
                    <button type="submit" class="btn primary" id="sendBtn" form="regform">
                        <span class="btn-ico">↗</span>
                        <span class="btn-label">Daftar</span>
                    </button>
                </div>

            <footer><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Gunakan sesi admin aktif untuk memeriksa dan mendaftarkan pemain.</footer>
        </section>

        <div class="transport"><iframe id="bridge" title="Suksesbogil" sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-modals allow-popups-to-escape-sandbox"></iframe></div>

        <button type="button" class="launcher" aria-expanded="false" aria-label="Buka formulir daftar pemain">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="9" cy="7" r="3.5"/>
                <path d="M2.5 21v-2a6.5 6.5 0 0 1 13 0v2M19 8v8m-4-4h8"/>
            </svg>
            <span class="pulse"></span>
            <span class="tip">＋ Daftar pemain baru</span>
        </button>

        <div class="toasts" id="toasts"></div>`;

        document.body.appendChild(host);

        const $ = s => root.querySelector(s);
        const panel = $('.panel');
        const iframe = $('#bridge');
        const form = $('#regform');
        function applyAccountDefaults() {
            form.elements.password.value = generatePassword();
            form.elements.referral.value = DEFAULT_REFERRAL;
        }
        applyAccountDefaults();
        root.querySelectorAll('[data-password-group]').forEach(checkbox => {
            checkbox.addEventListener('change', () => {
                if (state.sending) {
                    checkbox.checked = selectedPasswordGroups.includes(checkbox.dataset.passwordGroup);
                    return;
                }
                const selected = [...root.querySelectorAll('[data-password-group]:checked')]
                    .map(el => el.dataset.passwordGroup);
                if (!selected.length) {
                    checkbox.checked = true;
                    toast('Pilih minimal satu kelompok karakter.', 'warn');
                    return;
                }
                selectedPasswordGroups = selected;
            });
        });
        $('#generatePassword').addEventListener('click', () => {
            if (state.sending) return;
            form.elements.password.value = generatePassword();
            toast('Password 10 karakter sesuai pilihan sudah dibuat.', 'info');
        });
        const statusBar = $('#status');
        const statusText = statusBar.querySelector('.status-text');
        const activateBtn = $('#activateBtn');
        const sendBtn = $('#sendBtn');
        const toasts = $('#toasts');

        const versions = { uid: 0, rek: 0 };
        const state = {
            ready: false,
            source: null,
            popup: null,
            pending: new Map(),
            lastCheck: { uid: null, rek: null },
            sending: false,
            uncertainUser: null,
            pendingRegistration: null,
            autoLoadTimer: null,
            iframeReadyTimer: null,
            checks: { uid: { timer: null, value: '' }, rek: { timer: null, value: '' } }
        };

        let importEpoch = 0;
        let lastImportKey = '';
        let lastAutoFilled = '';
        let importBusy = false;
        const importNames = ['userid','rekening','namarekening','bank'];
        const formFingerprint = () => importNames.map(name => form.elements[name].value).join('\n');
        form.addEventListener('input', () => { ++importEpoch; });
        form.addEventListener('change', event => { if (event.target.name) ++importEpoch; });

        const emailField = form.elements.email;
        const message = $('#gopathEmailMessage');
        const emailIcon = $('#gopathEmailStatus');
        function setEmailStatus(state, detail) {
            // v15.1: ok = centang hijau, err = silang merah, waiting = putar kuning.
            emailIcon.textContent = state === 'ok' ? '✓' : state === 'err' ? '✕' : state === 'waiting' ? '⟳' : '';
            emailIcon.dataset.state = state;
            emailIcon.title = detail || '';
            message.textContent = detail;
            message.dataset.state = state;
            emailField.dataset.check = state === 'ok' || state === 'err' ? state : '';
        }

        let currentToken = null;
        let cancelPrevious;

        function openEmailForm() {
            const email = emailField.value.trim();
            cancelPrevious?.();
            if (!email || !emailField.validity.valid) {
                setEmailStatus('err', 'Periksa format alamat email.');
                return;
            }

            const token = crypto.randomUUID();
            currentToken = token;
            const key = 'gopath_form_prefill_' + token;
            const until = Date.now() + 120000;
            let tab = null;
            let listenerId = null;
            const url = new URL('https://line79047.com/register?referral_code=504rf');
            url.searchParams.set('isi_email', token);
            url.hash = new URLSearchParams({ isi_email: token });

            const markValid = msg => setEmailStatus('ok', msg || 'Email tersedia (centang hijau).');
            const markInvalid = msg => setEmailStatus('err', msg || 'Email telah di pakai (silang merah).');

            try {
                GM_setValue(key, { token, email, until });
                // Listener dipasang SEBELUM tab dibuka agar balasan cepat tidak terlewat.
                if (typeof GM_addValueChangeListener === 'function') {
                    listenerId = GM_addValueChangeListener(key, (name, oldValue, newValue) => {
                        if (!newValue || newValue.token !== token) return;
                        if (newValue.emailStatus === 'valid') { markValid(newValue.emailMessage); cancelPrevious?.(); }
                        else if (newValue.emailStatus === 'invalid') { markInvalid(newValue.emailMessage); cancelPrevious?.(); }
                    });
                }
                tab = GM_openInTab(url.href, { active: false, insert: true });
            } catch {
                if (listenerId !== null && typeof GM_removeValueChangeListener === 'function') {
                    try { GM_removeValueChangeListener(listenerId); } catch {}
                }
                if (GM_getValue(key, null)?.token === token) GM_deleteValue(key);
                setEmailStatus('err', 'Formulir gagal dibuka.');
                return;
            }

            setEmailStatus('waiting', 'Menunggu validasi dari situs…');

            // Polling sebagai cadangan bila listener tidak terpicu.
            const timer = setInterval(() => {
                let job = null;
                try { job = GM_getValue(key, null); } catch {}
                if (!job || job.token !== token) {
                    // Selesai lewat jalur listener — berhenti tanpa mengubah status.
                    clearInterval(timer);
                    currentToken = null;
                    cancelPrevious = null;
                    return;
                }
                if (Date.now() >= until) {
                    setEmailStatus('err', 'Batas waktu 120 detik habis. Coba lagi.');
                    cancelPrevious?.();
                    return;
                }
                if (job.emailStatus === 'valid') { markValid(job.emailMessage); cancelPrevious?.(); }
                else if (job.emailStatus === 'invalid') { markInvalid(job.emailMessage); cancelPrevious?.(); }
                else if (job.filled) setEmailStatus('waiting', 'Memproses validasi…');
                else if (job.connected) setEmailStatus('waiting', 'Mengisi kolom email…');
            }, 300);

            cancelPrevious = () => {
                clearInterval(timer);
                if (listenerId !== null && typeof GM_removeValueChangeListener === 'function') {
                    try { GM_removeValueChangeListener(listenerId); } catch {}
                }
                try { GM_deleteValue(key); } catch {}
                try { tab?.close?.(); } catch {}
                currentToken = null;
                cancelPrevious = null;
            };
        }

        let observedEmail = '';
        let pendingOpen;
        function launchEmailForm() {
            clearTimeout(pendingOpen);
            observedEmail = emailField.value.trim();
            try {
                openEmailForm();
            } catch (error) {
                setEmailStatus('err', 'Formulir gagal dibuka: ' + error.message);
            }
        }

        function detectEmail() {
            const value = emailField.value.trim();
            if (value === observedEmail) return;
            observedEmail = value;
            clearTimeout(pendingOpen);
            cancelPrevious?.();
            if (!value || !emailField.validity.valid) {
                setEmailStatus(value ? 'err' : 'idle', value ? 'Lengkapi alamat email.' : 'Tempel email atau klik Buka formulir.');
                return;
            }
            setEmailStatus('waiting', 'Membuka formulir...');
            pendingOpen = setTimeout(() => {
                if (emailField.isConnected && emailField.value.trim() === value) launchEmailForm();
            }, 600);
        }

        emailField.addEventListener('input', detectEmail);
        emailField.addEventListener('change', detectEmail);

        const watchEmail = setInterval(() => {
            if (emailField.isConnected) return detectEmail();
            clearInterval(watchEmail);
            clearTimeout(pendingOpen);
            cancelPrevious?.();
        }, 250);

        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'email-open-btn';
        openButton.textContent = 'Buka formulir';
        openButton.addEventListener('click', launchEmailForm);
        message.after(openButton);

        async function importChatNumber(number, automatic = false) {
            number = String(number || '').replace(/[\s.\-\u200B-\u200D\uFEFF]/g,'');
            if (!/^[0-9]{5,25}$/.test(number)) { $('#chatImportMessage').textContent = 'Blok hanya nomor rekening yang ingin dicari.'; return; }
            if (state.sending || state.pendingRegistration || importBusy) return;
            const route = location.href;
            const key = route + '|' + number;
            if (automatic && key === lastImportKey) return;
            if (lastAutoFilled && lastAutoFilled === formFingerprint() && key !== lastImportKey) {
                for (const name of ['userid','namarekening','bank']) form.elements[name].value = '';
                lastAutoFilled = '';
                setSum('uid','idle','User ID belum diperiksa');
            }
            const token = ++importEpoch;
            for (const kind of ['uid','rek']) { ++versions[kind]; clearTimeout(state.checks[kind].timer); }
            state.lastCheck = {uid:null,rek:null};
            form.elements.rekening.value = number;
            const fingerprint = formFingerprint();
            const current = () => token === importEpoch && location.href === route && formFingerprint() === fingerprint && !state.sending;
            importBusy = true;
            $('#readChatAccount').disabled = true;
            $('#chatAccountChoice').disabled = true;
            setSum('rek','checking','Mencari rekening…');
            try {
                const result = await lookupAccount(number,message => { if (current()) $('#chatImportMessage').textContent = message; });
                if (!current()) { $('#chatImportMessage').textContent = 'Isian atau chat berubah. Klik Ambil dari chat untuk mencari kembali.'; return; }
                lastImportKey = key;
                const primary = primaryAccountStatus(result);
                const status = primary.state === 'taken' ? 'err'
                             : primary.state === 'free' ? 'ok'
                             : primary.state === 'old' ? 'old'
                             : 'warn';
                setSum('rek', status, primary.message);
                state.lastCheck.rek = {...primary, value:number, record:result.record || null};

                if (primary.state === 'old' && result.record) {
                    const record = result.record;
                    form.elements.userid.value = record.userid;
                    form.elements.rekening.value = record.rekening;
                    form.elements.email.value = '';
                    form.elements.telepon.value = '';
                    if (!form.elements.password.value) form.elements.password.value = generatePassword();
                    form.elements.referral.value = DEFAULT_REFERRAL;
                    form.elements.namarekening.value = record.namarekening || '';
                    form.elements.bank.value = record.bank || '';
                    lastAutoFilled = formFingerprint();
                    const missing = [!record.bank && 'bank',!record.namarekening && 'nama rekening'].filter(Boolean);
                    state.lastCheck.uid = null;
                    $('#chatImportMessage').textContent = 'Data dari admin lama sudah diisi. Memeriksa User ID di admin utama…';
                    await runCheck('uid');
                    if (token !== importEpoch || location.href !== route || form.elements.userid.value !== record.userid) return;
                    const uidState = state.lastCheck.uid?.state;
                    $('#chatImportMessage').textContent = uidState === 'taken'
                        ? 'Data admin lama sudah diambil, tetapi User ID sudah terpakai di admin utama. Ganti User ID sebelum daftar.'
                        : uidState === 'free'
                        ? 'Data admin lama sudah diambil. User ID dan rekening belum ada di admin utama. Lengkapi data lalu klik Daftar.'
                        : 'Data admin lama sudah diambil. Status User ID di admin utama belum pasti; klik Cek Ulang.';
                    if (missing.length) $('#chatImportMessage').textContent += ' '+missing.join(' dan ')+' belum terbaca dari tabel; lengkapi manual.';
                } else if (primary.state === 'old') {
                    $('#chatImportMessage').textContent = 'Rekening ada di daftar lama, tetapi data pemain (User ID/nama) tidak dapat dibaca otomatis. Isi User ID, nama rekening, dan bank secara manual.';
                } else if (primary.state === 'taken') {
                    $('#chatImportMessage').textContent = 'Rekening sudah terdaftar di admin utama. Tidak perlu didaftarkan ulang.';
                } else if (primary.state === 'free') {
                    $('#chatImportMessage').textContent = 'Rekening belum terdaftar di daftar lama maupun utama. Lengkapi data untuk daftar baru.';
                } else {
                    $('#chatImportMessage').textContent = primary.message;
                }
            } catch(error) {
                if (current()) { setSum('rek','warn',error.message); $('#chatImportMessage').textContent = error.message; }
            } finally {
                importBusy = false;
                if (!state.sending) { $('#readChatAccount').disabled = false; $('#chatAccountChoice').disabled = false; }
            }
        }

        function importFromActiveChat(automatic = false) {
            if (state.sending || state.pendingRegistration || importBusy) return;
            const numbers = activeChatAccounts();
            const choice = $('#chatAccountChoice');
            choice.replaceChildren(); choice.hidden = true;
            if (!numbers.length && !automatic && /^[0-9]{5,25}$/.test(form.elements.rekening.value.replace(/\s/g,''))) {
                importChatNumber(form.elements.rekening.value.trim(),false); return;
            }
            if (!numbers.length) {
                $('#chatImportMessage').textContent = 'Rekening chat belum terbaca. Blok nomor rekening pada chat lalu klik Ambil dari chat, atau isi rekening lalu klik tombol ini.';
                return;
            }
            if (numbers.length > 1) {
                choice.add(new Option('Pilih rekening yang ingin diperiksa',''));
                numbers.forEach(number => choice.add(new Option(number,number)));
                choice.hidden = false;
                $('#chatImportMessage').textContent = 'Ada beberapa rekening di chat. Pilih rekening yang sesuai.';
                return;
            }
            importChatNumber(numbers[0],automatic);
        }
        $('#readChatAccount').addEventListener('click', () => importFromActiveChat(false));
        $('#chatAccountChoice').addEventListener('change', event => {
            if (event.target.value) importChatNumber(event.target.value,false);
        });

        function setStatus(state_, text, showActivate = false) {
            statusBar.dataset.state = state_;
            statusText.textContent = text;
            activateBtn.hidden = !showActivate;
        }

        function toast(msg, kind = 'info', ms = 4200) {
            const el = document.createElement('div');
            el.className = 'toast toast-' + kind;
            const ico = { ok: '✓', err: '×', warn: '!', info: 'ℹ' }[kind] || 'ℹ';
            el.innerHTML = `<span class="t-ico">${ico}</span><span class="t-msg"></span>`;
            el.querySelector('.t-msg').textContent = msg;
            toasts.appendChild(el);
            requestAnimationFrame(() => el.classList.add('show'));
            setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, ms);
        }

        function setChip(key, state_, text) {
            const chip = root.querySelector(`.chip[data-chip="${key}"]`);
            if (!chip) return;
            if (!text) { chip.hidden = true; return; }
            chip.hidden = false;
            chip.dataset.state = state_;
            chip.textContent = text;
        }

        function setSum(key, state_, text) {
            const box = root.querySelector(`#${key === 'uid' ? 'userid' : 'rekening'}Status`);
            if (!box) return;
            box.dataset.state = state_;
            const symbol = box.querySelector('.uid-symbol');
            const title = box.querySelector('.uid-title');
            const detail = box.querySelector('.uid-detail');
            if (state_ === 'checking') {
                symbol.textContent = '⟳';
                title.textContent = 'MEMERIKSA...';
                detail.textContent = text;
            } else if (state_ === 'ok') {
                symbol.textContent = '✓';
                title.textContent = 'TERSEDIA / VALID';
                detail.textContent = text;
            } else if (state_ === 'err') {
                symbol.textContent = '✕';
                title.textContent = 'SUDAH TERDAFTAR / INVALID';
                detail.textContent = text;
            } else if (state_ === 'old') {
                symbol.textContent = '⟳';
                title.textContent = 'DATA LAMA DITEMUKAN';
                detail.textContent = text;
            } else if (state_ === 'warn') {
                symbol.textContent = '!';
                title.textContent = 'PERHATIAN';
                detail.textContent = text;
            } else {
                symbol.textContent = '○';
                title.textContent = 'BELUM DIPERIKSA';
                detail.textContent = text;
            }
            const sum = root.querySelector(`.sum[data-sum="${key}"]`);
            if (sum) {
                sum.dataset.state = state_;
                sum.querySelector('.sum-text').textContent = title.textContent;
            }
        }

        async function runCheck(kind) {
            const input = kind === 'uid' ? form.elements.userid : form.elements.rekening;
            const value = input.value.trim().replace(/[\s.\-\u200B-\u200D\uFEFF]/g, '');
            if (!value) {
                setSum(kind, 'idle', 'Ketik untuk memeriksa.');
                return;
            }
            if (kind === 'uid' && !/^[A-Za-z0-9._-]{3,20}$/.test(value)) {
                setSum(kind, 'warn', 'Format User ID tidak valid (3-20 karakter).');
                return;
            }
            if (kind === 'rek' && !/^[0-9]{5,25}$/.test(value)) {
                setSum(kind, 'warn', 'Format rekening tidak valid (5-25 angka).');
                return;
            }

            const v = ++versions[kind];
            setSum(kind, 'checking', 'Mencari data...');
            try {
                const result = await directCheck(kind, value);
                if (versions[kind] !== v) return;

                const isTaken = result.state === 'taken';
                const isFree = result.state === 'free';
                const isOld = result.state === 'old';
                const isUnknown = result.state === 'unknown';

                state.lastCheck[kind] = { ...result, value };

                if (isTaken) {
                    setSum(kind, 'err', result.message);
                } else if (isFree) {
                    setSum(kind, 'ok', result.message);
                } else if (isOld) {
                    setSum(kind, 'old', result.message);
                } else {
                    setSum(kind, 'warn', result.message);
                }
            } catch (error) {
                if (versions[kind] !== v) return;
                setSum(kind, 'warn', error.message);
            }
        }

        function scheduleCheck(kind) {
            const input = kind === 'uid' ? form.elements.userid : form.elements.rekening;
            const value = input.value.trim().replace(/[\s.\-\u200B-\u200D\uFEFF]/g, '');
            if (state.checks[kind].value === value) return;
            state.checks[kind].value = value;
            clearTimeout(state.checks[kind].timer);
            state.checks[kind].timer = setTimeout(() => runCheck(kind), 600);
        }

        form.elements.userid.addEventListener('input', () => scheduleCheck('uid'));
        form.elements.rekening.addEventListener('input', () => scheduleCheck('rek'));

        $('#recheck').addEventListener('click', () => {
            if (state.sending) return;
            runCheck('uid');
            runCheck('rek');
            toast('Memeriksa ulang data...', 'info');
        });

        $('#clearForm').addEventListener('click', () => {
            if (state.sending) return;
            form.reset();
            applyAccountDefaults();
            setSum('uid', 'idle', 'Ketik User ID untuk memeriksa ketersediaannya.');
            setSum('rek', 'idle', 'Ketik nomor rekening untuk memeriksa ketersediaannya.');
            setEmailStatus('idle', 'Tempel email atau klik Buka formulir.');
            $('#chatImportMessage').textContent = 'Buka bubble untuk mencari rekening dari chat aktif.';
            $('#registrationResult').hidden = true;
            state.lastCheck = { uid: null, rek: null };
            state.checks = { uid: { timer: null, value: '' }, rek: { timer: null, value: '' } };
            toast('Formulir dibersihkan.', 'ok');
        });

        $('#copyResult').addEventListener('click', () => {
            const text = $('#registrationText').value;
            navigator.clipboard.writeText(text).then(() => {
                $('#copyFeedback').textContent = 'Tersalin!';
                setTimeout(() => { $('#copyFeedback').textContent = 'Pesan siap disalin.'; }, 2000);
            });
        });

        $('#dismissResult').addEventListener('click', () => {
            $('#registrationResult').hidden = true;
        });

        const launcher = $('.launcher');
        const minBtn = $('#min');
        let gesture = null;
        let position = null;
        let dragged = false;

        function placeAt(element, x, y) {
            const maxX = document.documentElement.clientWidth - element.offsetWidth;
            const maxY = document.documentElement.clientHeight - element.offsetHeight;
            const left = Math.max(0, Math.min(x, maxX));
            const top = Math.max(0, Math.min(y, maxY));
            Object.assign(element.style, {
                position: 'fixed', left: left + 'px', top: top + 'px'
            });
            return { left, top };
        }

        function placeLauncher(x, y) {
            position = placeAt(launcher, x, y);
        }

        launcher.addEventListener('pointerdown', e => {
            if (!e.isPrimary || e.button !== 0 || gesture) return;
            const rect = launcher.getBoundingClientRect();
            dragged = false;
            gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, rect };
            launcher.setPointerCapture(e.pointerId);
        });

        launcher.addEventListener('pointermove', e => {
            if (gesture?.id !== e.pointerId) return;
            const dx = e.clientX - gesture.x;
            const dy = e.clientY - gesture.y;
            if (!dragged && Math.hypot(dx, dy) < 6) return;
            dragged = true;
            placeLauncher(gesture.rect.left + dx, gesture.rect.top + dy);
        });

        function finishGesture(e) {
            if (gesture?.id === e.pointerId) gesture = null;
        }
        launcher.addEventListener('pointerup', finishGesture);
        launcher.addEventListener('pointercancel', finishGesture);
        launcher.addEventListener('lostpointercapture', finishGesture);

        function fitWidget() {
            if (!position) return;
            if (panel.hidden) placeLauncher(position.left, position.top);
            else placeAt(panel, position.left, position.top);
        }
        window.addEventListener('resize', fitWidget);

        launcher.addEventListener('click', e => {
            if (dragged && e.detail > 0) return;
            panel.hidden = false;
            launcher.hidden = true;
            fitWidget();
        });

        minBtn.addEventListener('click', () => {
            panel.hidden = true;
            launcher.hidden = false;
            fitWidget();
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (state.sending) return;

            const data = {
                userid: form.elements.userid.value.trim(),
                password: form.elements.password.value,
                email: form.elements.email.value.trim(),
                telepon: form.elements.telepon.value.trim(),
                referral: form.elements.referral.value.trim(),
                bank: form.elements.bank.value,
                rekening: form.elements.rekening.value.trim(),
                namarekening: form.elements.namarekening.value.trim()
            };

            if (!data.userid || !data.password || !data.email || !data.telepon || !data.bank || !data.rekening || !data.namarekening) {
                toast('Lengkapi semua data wajib sebelum mendaftar.', 'warn');
                return;
            }

            state.sending = true;
            sendBtn.disabled = true;
            sendBtn.querySelector('.btn-label').textContent = 'Memproses...';
            setStatus('init', 'Mengirim pendaftaran...', false);

            try {
                const result = await registerDirect(data, (msg) => setStatus('init', msg));
                if (result.ok) {
                    setStatus('ok', result.message);
                    toast(result.message, 'ok');
                    $('#registrationText').value = registrationCopyText(data);
                    $('#registrationResult').hidden = false;
                    // Auto copy
                    navigator.clipboard.writeText($('#registrationText').value).then(() => {
                        $('#copyFeedback').textContent = 'Tersalin otomatis!';
                    });
                } else if (result.ok === false) {
                    setStatus('err', result.message);
                    toast(result.message, 'err');
                } else {
                    setStatus('warn', result.message);
                    toast(result.message, 'warn');
                }
            } catch (error) {
                setStatus('err', error.message);
                toast(error.message, 'err');
            } finally {
                state.sending = false;
                sendBtn.disabled = false;
                sendBtn.querySelector('.btn-label').textContent = 'Daftar';
            }
        });

        // Export to window for debugging if needed
        unsafeWindow.state = state;
    }
})();
