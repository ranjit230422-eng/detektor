// ==UserScript==
// @name         LiveChat - ChatGacor Bubble Notification
// @namespace    local.livechat.chatgacor
// @version      3.0.1
// @description  Bubble premium draggable, auto clear per chat selesai
// @match        https://my.livechatinc.com/*
// @match        https://app.chatgacor.com/app/3/*
// @match        https://agwl2.idnpaito.com/agentplayerlist_old.php*
// @match        https://agwl2.idnpaito.com//agentplayerlist_old.php*
// @match        https://agwl2.idnpaito.com/agentplayerlist.php*
// @match        https://agwl2.idnpaito.com//agentplayerlist.php*
// @match        https://agwl2.idnpaito.com/agentnewplayer.php*
// @match        https://agwl2.idnpaito.com//agentnewplayer.php*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
    'use strict';

    const LIVE = 'https://my.livechatinc.com/chats';
    const KEY = 'lc_cg_notification_v3';
    const source = location.hostname === 'my.livechatinc.com';
    const getState = () => GM_getValue(KEY, { chats: [], closed: [] });
    const log = (...args) => console.info('[LC → CG]', ...args);
    const chatKey = (chatId, threadId) => JSON.stringify([chatId, threadId]);
    function sendNotification(chatId, threadId, test = false) {
        if (!chatId || !threadId) return;
        const key = chatKey(chatId, threadId);
        const state = getState();
        if (state.chats.some(c => c.key === key) || state.closed.includes(key)) return;
        state.chats.push({ key, chatId, threadId, time: Date.now(), read: false, test });
        GM_setValue(KEY, state);
        log('Sinyal notifikasi dikirim.');
    }
    function finishChat(chatId, threadId) {
        if (!chatId) return;
        const state = getState();
        const removed = state.chats.filter(c => c.chatId === chatId && (!threadId || c.threadId === threadId));
        const closed = new Set(state.closed);
        if (threadId) closed.add(chatKey(chatId, threadId));
        removed.forEach(c => closed.add(c.key));
        state.closed = [...closed].slice(-2000);
        state.chats = state.chats.filter(c => !removed.some(r => r.key === c.key));
        if (removed.length || threadId) GM_setValue(KEY, state);
        if (removed.length) log('Chat selesai, notifikasi dibersihkan.');
    }
    function markRead() {
        const state = getState();
        state.chats = state.chats.map(c => ({ ...c, read: true }));
        GM_setValue(KEY, state);
    }

    // 1. LIVECHAT: pantau chat baru dan konfirmasi chat selesai.
    if (source) {
        const NativeWS = unsafeWindow.WebSocket;
        let socketFound = false;

        GM_registerMenuCommand('Tes kirim notifikasi ke ChatGacor', () => {
            const id = 'test-' + Date.now() + '-' + Math.random().toString(36).slice(2);
            sendNotification(id, 'test', true);
        });
        GM_registerMenuCommand('Tes selesaikan 1 chat simulasi', () => {
            const test = getState().chats.find(c => c.test);
            if (test) finishChat(test.chatId, test.threadId);
            else alert('Belum ada chat simulasi. Kirim tes notifikasi dahulu.');
        });
        GM_registerMenuCommand('Cek deteksi LiveChat', () => {
            alert(socketFound
                ? 'Koneksi RTM LiveChat terdeteksi.'
                : 'Koneksi RTM belum terdeteksi. Refresh halaman LiveChat.');
        });

        function inspect(packet) {
            if (!packet || packet.type !== 'push') return;
            const payload = packet.payload || {};
            if (packet.action === 'incoming_chat') {
                if (!/^\/chats(?:\/|$)/.test(location.pathname)) return;
                const chat = payload.chat;
                if (chat?.thread?.active === false) return;
                sendNotification(chat?.id, chat?.thread?.id);
            } else if (packet.action === 'chat_deactivated' || packet.action === 'thread_deleted') {
                if (payload.chat_id && payload.thread_id) finishChat(payload.chat_id, payload.thread_id);
            } else if (packet.action === 'chat_deleted') {
                finishChat(payload.chat_id);
            }
        }

        if (!NativeWS) return;
        try {
            unsafeWindow.WebSocket = new Proxy(NativeWS, {
                construct(Target, args, NewTarget) {
                    const ws = Reflect.construct(Target, args, NewTarget);
                    let url;
                    try { url = new URL(String(args[0]), location.href); }
                    catch { return ws; }
                    // Jangan memantau WebSocket website lain.
                    if (!/(^|\.)livechatinc\.com$/i.test(url.hostname) ||
                        !/\/agent\/rtm\/ws\/?$/i.test(url.pathname)) return ws;
                    socketFound = true;
                    log('Koneksi RTM LiveChat terdeteksi.');
                    ws.addEventListener('message', async (event) => {
                        try {
                            let data = event.data;
                            if (typeof data !== 'string') {
                                if (typeof data?.text === 'function') data = await data.text();
                                else data = new TextDecoder().decode(data);
                            }
                            const packet = JSON.parse(data);
                            if (Array.isArray(packet)) packet.forEach(inspect);
                            else inspect(packet);
                        } catch { /* Abaikan paket yang tidak dikenali. */ }
                    });
                    return ws;
                }
            });
            log('Pemantau LiveChat siap.');
        } catch (err) {
            console.warn('[LC → CG] Pemantau gagal dipasang.', err);
        }
        return;
    }

    // 2. CHATGACOR: bubble premium, drag & drop, posisi tersimpan.
    const POS = 'lc_cg_bubble_position_v2';
    let render = () => {};
    let resetPosition = () => {};
    let active = false;
    GM_addValueChangeListener(KEY, () => render(true));
    GM_registerMenuCommand('Reset posisi bubble ChatGacor', () => resetPosition());

    function mount() {
        if (active) return;
        active = true;
        const host = document.createElement('div');
        host.id = 'lc-cg-bridge';
        const root = host.attachShadow({ mode: 'open' });
        root.innerHTML = `
        <style>
            :host { all: initial; position: fixed; left: 0; top: 0;
                z-index: 2147483647; width: 66px; height: 66px;
                font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                color-scheme: dark; }
            * { box-sizing: border-box; }
            [hidden] { display: none !important; }
            button, a { font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
            button:focus-visible, a:focus-visible { outline: 2px solid #6ee7b7; outline-offset: 4px; }
            #bubble { position: relative; display: grid; place-items: center;
                width: 66px; height: 66px; padding: 0; border: 1px solid #86efac90;
                border-radius: 23px; background: linear-gradient(145deg,#37e6ac 0%,#0e9c78 52%,#075f53 100%);
                color: #fff; box-shadow: 0 10px 28px #031d1eb0, 0 0 0 5px #10b98122,
                inset 0 1px 0 #ffffff70; touch-action: none; user-select: none;
                cursor: grab; transition: filter .18s, box-shadow .18s; }
            #bubble:hover { filter: brightness(1.13); }
            #bubble.dragging { cursor: grabbing; filter: brightness(1.12); animation: none !important; }
            #bubble.unread:not(.dragging) { animation: pulse 2s infinite; }
            #bubble > svg { filter: drop-shadow(0 2px 2px #064e3b80); }
            #badge { position: absolute; top: -8px; right: -8px;
                min-width: 29px; height: 29px; padding: 0 6px; border: 2px solid #fff;
                border-radius: 20px; background: linear-gradient(145deg,#ff657e,#e11d48);
                color: #fff; font: 800 12px/1 Inter, Arial, sans-serif;
                display: grid; place-items: center; box-shadow: 0 4px 12px #e11d4860; }
            .grip { position: absolute; bottom: 5px; left: 50%; transform: translateX(-50%);
                display: flex; gap: 3px; opacity: .75; pointer-events: none; }
            .grip i { width: 3px; height: 3px; background: #fff; border-radius: 50%; }
            #hint { position: absolute; pointer-events: none; left: 50%; top: -36px;
                transform: translateX(-50%); background: #0d1825; color: #e2e8f0;
                white-space: nowrap; font-size: 10px; padding: 6px 9px; border-radius: 7px;
                opacity: 0; transition: opacity .15s; box-shadow: 0 3px 10px #0004; }
            #bubble:hover #hint { opacity: 1; }
            #bubble.dragging #hint, #bubble.unread #hint { opacity: 0; }
            #panel { position: absolute; width: 342px; overflow: auto; overscroll-behavior: contain;
                background: linear-gradient(155deg,#162732 0%,#0e1825 46%,#0c1420 100%);
                color: #f8fafc; border: 1px solid #36504d; border-radius: 22px;
                box-shadow: 0 20px 65px #0009, inset 0 1px 0 #ffffff0e;
                animation: appear .22s ease-out; scrollbar-width: thin; }
            #panel::before { content: ''; display: block; height: 3px;
                background: linear-gradient(90deg,#0d9488,#6ee7b7,#0d9488); }
            .inside { padding: 17px; }
            header { display: flex; align-items: center; gap: 11px; }
            .symbol { background: linear-gradient(145deg,#164e46,#123b35); color: #6ee7b7;
                border: 1px solid #2c7563; border-radius: 14px; width: 43px; height: 43px;
                flex: 0 0 43px; display: grid; place-items: center; }
            .heading { flex: 1; min-width: 0; }
            .eyebrow { color: #82a6a4; font-size: 10px; font-weight: 750; letter-spacing: 1.2px; }
            .brand { display: block; font-size: 16px; font-weight: 750; margin-top: 3px; }
            #close { border: 1px solid #344350; background: #192734; color: #b9cad5;
                border-radius: 10px; width: 30px; height: 30px; font-size: 20px; line-height: 1; }
            .status { display: flex; align-items: center; gap: 7px; font-size: 11px; color: #9db4bb;
                padding: 13px 0 11px; }
            .dot { width: 7px; height: 7px; border-radius: 50%; background: #34d399;
                box-shadow: 0 0 9px #34d39988; }
            .notice { position: relative; display: flex; gap: 12px; align-items: center; padding: 14px;
                background: #0b1823; border: 1px solid #29423f; border-radius: 15px; }
            .notice.has-new { border-color: #267763; background: linear-gradient(120deg,#133a32,#10222c); }
            .countbox { flex: 0 0 57px; height: 57px; display: grid; place-content: center; text-align: center;
                background: #1b3838; border: 1px solid #365d55; border-radius: 13px; color: #b5f6df; }
            #count { font-size: 25px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
            .countbox small { margin-top: 4px; font-size: 9px; letter-spacing: .8px; font-weight: 700; }
            .details { min-width: 0; }
            #heading { font-size: 14px; font-weight: 750; display: block; }
            #message { color: #a8bec7; font-size: 12px; line-height: 1.45; margin: 5px 0 0; }
            #time { color: #82a29f; font-size: 11px; margin: 10px 2px 14px; min-height: 14px; }
            #open { display: flex; justify-content: center; align-items: center; gap: 8px;
                padding: 12px; border-radius: 11px; background: linear-gradient(110deg,#52e4ac,#1eb88e);
                color: #052e26; text-decoration: none; font-size: 13px; font-weight: 800;
                box-shadow: 0 4px 14px #10b98122; }
            #open:hover { filter: brightness(1.1); }
            #clear { width: 100%; margin-top: 9px; padding: 10px; border: 1px solid #344350;
                border-radius: 11px; background: #182531; color: #c7d5df; font-size: 12px; font-weight: 650; }
            #clear:disabled { opacity: .45; cursor: default; }
            #clear:not(:disabled):hover, #close:hover { background: #294050; }
            footer { border-top: 1px solid #273843; margin-top: 15px; padding-top: 11px;
                display: flex; justify-content: space-between; align-items: center; gap: 8px; color: #8ca4ad; font-size: 10px; }
            #reset { border: 0; background: transparent; color: #72d5b6; font-size: 10px; padding: 3px 0; }
            @keyframes pulse { 0%,100% { box-shadow: 0 10px 28px #031d1e90,0 0 0 4px #34d39938; }
                55% { box-shadow: 0 10px 28px #031d1e90,0 0 0 12px #34d39900; } }
            @keyframes appear { from { opacity: 0; transform: translateY(5px); }
                to { opacity: 1; transform: translateY(0); } }
            @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
        </style>
        <section id="panel" hidden aria-label="Notifikasi LiveChat">
            <div class="inside">
                <header>
                    <div class="symbol"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></div>
                    <div class="heading"><div class="eyebrow">NOTIFICATION CENTER</div><span class="brand">LiveChat Connect V3</span></div>
                    <button id="close" aria-label="Tutup panel">×</button>
                </header>
                <div class="status"><span class="dot"></span>Penerima notifikasi siap</div>
                <div class="notice" id="notice" role="status" aria-live="polite">
                    <div class="countbox"><span id="count">0</span><small>BARU</small></div>
                    <div class="details"><strong id="heading">Menunggu chat baru</strong><p id="message"></p></div>
                </div>
                <div id="time"></div>
                <a id="open" href="${LIVE}" target="_blank" rel="noopener">Buka LiveChat <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 17 17 7M7 7h10v10"/></svg></a>
                <button id="clear">Tandai semua sudah dibaca</button>
                <footer><span>Auto Clear · Tahan &amp; geser</span><button id="reset">Reset posisi</button></footer>
            </div>
        </section>
        <button id="bubble" aria-label="Notifikasi LiveChat" aria-expanded="false">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.5 11a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.5-.7L3 20l1.3-5.2A8.5 8.5 0 1 1 20.5 11Z"/>
                <path d="M8 9h8M8 13h5"/><path d="m19 3 2-2M22 6h1"/>
            </svg>
            <span class="grip" aria-hidden="true"><i></i><i></i><i></i></span>
            <span id="hint" aria-hidden="true">Klik atau geser</span>
            <span id="badge" hidden>0</span>
        </button>`;
        const $ = id => root.getElementById(id);
        const panel = $('panel');
        const bubble = $('bubble');
        const onPage = () => {
            if (location.hostname === 'app.chatgacor.com') {
                return /^\/app\/3\/my-chats(?:\/|$)/.test(location.pathname);
            }
            if (location.hostname === 'agwl2.idnpaito.com') {
                return /^\/+(?:agentplayerlist_old|agentplayerlist|agentnewplayer)\.php$/i.test(location.pathname);
            }
            return false;
        };
        const SIZE = 66, MARGIN = 12, GAP = 13;
        const viewport = () => ({ w: document.documentElement.clientWidth || innerWidth,
            h: document.documentElement.clientHeight || innerHeight });
        const clamp = (v, min, max) => Math.max(min, Math.min(v, Math.max(min, max)));
        let x = 0, y = 0, drag = null, suppressClick = false;
        const defaultPosition = () => { const { w, h } = viewport(); return { x: w - SIZE - 24, y: h - SIZE - 24 }; };
        const saved = GM_getValue(POS, null);
        const original = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : defaultPosition();

        // Panel otomatis mencari ruang kosong: atas, bawah, samping, atau overlay.
        function placePanel() {
            if (panel.hidden || !onPage()) return;
            const { w, h } = viewport();
            const pw = Math.min(342, Math.max(1, w - 2 * MARGIN));
            panel.style.width = `${pw}px`;
            panel.style.maxHeight = `${Math.max(1, h - 2 * MARGIN)}px`;
            const ph = Math.min(panel.scrollHeight + 2, Math.max(1, h - 2 * MARGIN));
            let left = clamp(x + SIZE - pw, MARGIN, w - MARGIN - pw);
            let top;
            if (y - GAP - MARGIN >= ph) top = y - GAP - ph;
            else if (h - MARGIN - y - SIZE - GAP >= ph) top = y + SIZE + GAP;
            else if (x - GAP - MARGIN >= pw || w - MARGIN - x - SIZE - GAP >= pw) {
                left = x - GAP - MARGIN >= pw ? x - GAP - pw : x + SIZE + GAP;
                top = clamp(y + SIZE - ph, MARGIN, h - MARGIN - ph);
            } else {
                // Layar kecil: panel di atas bubble, dengan scroll internal.
                const above = y - GAP - MARGIN;
                const below = h - MARGIN - y - SIZE - GAP;
                const room = Math.max(above, below);
                if (room >= 125) {
                    panel.style.maxHeight = `${room}px`;
                    top = above >= below ? y - GAP - Math.min(ph, room) : y + SIZE + GAP;
                } else {
                    top = MARGIN;
                }
            }
            panel.style.left = `${left - x}px`;
            panel.style.top = `${top - y}px`;
        }
        function position(nx, ny) {
            const { w, h } = viewport();
            x = clamp(nx, MARGIN, w - SIZE - MARGIN);
            y = clamp(ny, MARGIN, h - SIZE - MARGIN);
            host.style.left = `${x}px`;
            host.style.top = `${y}px`;
            placePanel();
        }
        function savePosition() { GM_setValue(POS, { x, y }); }
        function setPanel(open) {
            panel.hidden = !open;
            bubble.setAttribute('aria-expanded', String(open));
            // Panel ditampilkan di atas bubble jika harus overlay di layar kecil.
            panel.style.zIndex = open ? '2' : '';
            if (open) placePanel();
        }
        resetPosition = () => { const p = defaultPosition(); position(p.x, p.y); GM_setValue(POS, null); };
        position(original.x, original.y);

        // Pointer Events mendukung mouse, stylus, dan layar sentuh.
        bubble.addEventListener('pointerdown', e => {
            if (!e.isPrimary || e.button !== 0 || drag) return;
            suppressClick = false;
            drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x, y, moved: false };
            bubble.setPointerCapture(e.pointerId);
        });
        bubble.addEventListener('pointermove', e => {
            if (!drag || drag.id !== e.pointerId) return;
            const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
            if (!drag.moved && Math.hypot(dx, dy) < 5) return;
            if (!drag.moved) { drag.moved = true; bubble.classList.add('dragging'); }
            position(drag.x + dx, drag.y + dy);
            e.preventDefault();
        });
        function finishDrag(e) {
            if (!drag || drag.id !== e.pointerId) return;
            const moved = drag.moved;
            drag = null;
            bubble.classList.remove('dragging');
            if (moved) { savePosition(); suppressClick = true; }
            if (bubble.hasPointerCapture(e.pointerId)) bubble.releasePointerCapture(e.pointerId);
        }
        bubble.addEventListener('pointerup', finishDrag);
        bubble.addEventListener('pointercancel', finishDrag);
        bubble.addEventListener('lostpointercapture', finishDrag);
        bubble.addEventListener('click', e => {
            if (suppressClick && e.detail !== 0) { suppressClick = false; return; }
            suppressClick = false;
            setPanel(panel.hidden);
            render();
        });
        // Aksesibilitas: Alt + tombol panah untuk menggeser tanpa mouse.
        bubble.addEventListener('keydown', e => {
            const offsets = { ArrowLeft: [-16,0], ArrowRight: [16,0], ArrowUp: [0,-16], ArrowDown: [0,16] };
            if (e.altKey && offsets[e.key]) { e.preventDefault(); const [dx,dy] = offsets[e.key]; position(x+dx,y+dy); savePosition(); }
        });
        root.addEventListener('keydown', e => { if (e.key === 'Escape') { setPanel(false); bubble.focus(); } });
        window.addEventListener('resize', () => position(x,y));

        let lastCount = -1, lastTime = -1, lastKeys = new Set();
        render = (pop = false) => {
            const state = getState();
            const unread = state.chats.filter(c => !c.read);
            const count = unread.length;
            const time = unread.reduce((max, c) => Math.max(max, c.time), 0);
            const hasNew = unread.some(c => !lastKeys.has(c.key));
            const hadUnread = lastCount > 0;
            lastKeys = new Set(unread.map(c => c.key));
            const visible = onPage();
            host.style.display = visible ? '' : 'none';
            if (count !== lastCount || time !== lastTime) {
                lastCount = count; lastTime = time;
                $('badge').hidden = count === 0;
                $('badge').textContent = count > 99 ? '99+' : String(count);
                $('count').textContent = count > 99 ? '99+' : String(count);
                bubble.classList.toggle('unread', count > 0);
                $('notice').classList.toggle('has-new', count > 0);
                $('heading').textContent = count ? 'Chat baru masuk!' : 'Menunggu chat baru';
                $('message').textContent = count ? `Ada ${count} notifikasi chat baru dari LiveChat.` : 'Belum ada notifikasi baru dari LiveChat.';
                $('time').textContent = count && time ? `Terakhir masuk: ${new Date(time).toLocaleString('id-ID')}` : 'Notifikasi akan muncul di sini.';
                $('clear').disabled = !count;
            }
            if (hadUnread && !count) setPanel(false);
            else if (pop && count && hasNew && visible) setPanel(true);
            else if (!panel.hidden && visible && !drag) placePanel();
        };
        $('close').onclick = () => setPanel(false);
        $('reset').onclick = resetPosition;
        $('clear').onclick = () => { markRead(); setPanel(false); render(); };
        document.documentElement.appendChild(host);
        render(true);
        setInterval(() => {
            if (!host.isConnected) document.documentElement.appendChild(host);
            render();
        }, 1000);
        log('Bubble premium ChatGacor siap.');
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
    } else mount();
})();
