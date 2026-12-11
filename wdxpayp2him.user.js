// ==UserScript==
// @name         WD Monitor | Chatgacor x Zonamain x Leonpay x X-PAY
// @namespace    local.wd.monitor
// @version      2.6.0
// @description  Read-only withdrawal status lookup in authenticated browser tabs.
// @match        https://app.chatgacor.com/*
// @match        https://smbaz6.zonamain.com/transaksiwd*
// @match        https://apps.leonpayy.com/withdraw-transaction/b2c*
// @match        https://m2qris.com/staff/disburstment*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        unsafeWindow
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';
  const XPAY = location.hostname === 'm2qris.com';
  const XPAY_URL = 'https://m2qris.com/staff/disburstment';
  const ZONE = location.hostname === 'smbaz6.zonamain.com';
  const CHAT = location.hostname === 'app.chatgacor.com';
  const CHAT_ROUTE = /(?:^|\/)my-chats(?:\/|$)/i;
  const ZONE_URL = 'https://smbaz6.zonamain.com/transaksiwd';
  const KEY = 'wd-monitor-chat-job-v6';
  const POS = 'wd-monitor-chat-position-v4';
  const LEON = 'https://apps.leonpayy.com/withdraw-transaction/b2c';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => String(s ?? '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const low = s => norm(s).toLowerCase();
  const visible = e => !!e && !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const q = (s, root = document) => Array.from(root.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const jq = () => page.jQuery || page.$;
  const fail = s => { throw new Error(s); };
  const iso = (y,m,d) => `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  const today = () => {const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
  function nextDay(s) { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+1); return d.toISOString().slice(0,10); }
  const monthMap = {jan:1,feb:2,mar:3,apr:4,mei:5,may:5,jun:6,jul:7,agu:8,agt:8,aug:8,sep:9,okt:10,oct:10,nov:11,des:12,dec:12};
  function datesIn(s) {
    const out = [];
    for (const m of String(s ?? '').matchAll(/\b(\d{4})-(\d{2})-(\d{2})(?!\d)|\b(\d{1,2})[\s/-]+([a-zA-Z]+)[\s/-]+(\d{4})\b|\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g)) {
      if (m[1]) out.push(iso(m[1],m[2],m[3]));
      else if (m[4] && monthMap[m[5].toLowerCase().slice(0,3)]) out.push(iso(m[6],monthMap[m[5].toLowerCase().slice(0,3)],m[4]));
      else if (m[7]) out.push(iso(m[9],m[8],m[7]));
    }
    return out;
  }
  function setInput(el, value) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);
    for (const type of ['input','change']) el.dispatchEvent(new Event(type,{bubbles:true}));
  }
  function enter(el) {
    for (const type of ['keydown','keypress','keyup']) el.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
  }
  async function until(fn, ms=15000, message='Elemen belum ditemukan.') {
    const end = Date.now()+ms+(document.hidden?35000:0);
    while(Date.now()<end) { const v=fn(); if(v) return v; await sleep(150); }
    fail(message);
  }
  function inputs() { return q('input:not([type=hidden])').filter(e=>visible(e)&&!e.closest('#wd-monitor-host')); }
  function headers(table) {
    const head = table.tHead?.rows;
    return Array.from(head?.[head.length-1]?.cells || table.rows[0]?.cells || []).map(c=>low(c.textContent));
  }
  function col(h, ...names) { return h.findIndex(x=>names.some(n=>x===n)); }
  function tableRows(t) { return q('tbody tr',t).filter(r=>r.cells.length>1 && !r.querySelector('td.dataTables_empty,td.dt-empty')); }
  function cell(r,i) { return i<0?'':norm(r.cells[i]?.innerText ?? r.cells[i]?.textContent); }
  function zoneHeaderMap(h) {
    const key=x=>low(x).replace(/[^a-z0-9]/g,'');
    const idx=(...names)=>h.findIndex(x=>names.includes(key(x)));
    const m={ui:idx('userid','username'),pi:idx('provider'),ii:idx('ids','idtransaksi'),ti:idx('time','waktu','tanggal'),ai:idx('amount','nominal')};
    return Object.values(m).every(i=>i>=0)?m:null;
  }
  function zoneRows(t) {
    return Array.from(t.tBodies||[]).flatMap(b=>Array.from(b.rows||[])).filter(r=>r.cells.length>=5&&!r.matches('.child,.dtrg-group,.detail-row')&&!r.querySelector('td.dataTables_empty,td.dt-empty'));
  }
  function zoneMap(t) {
    const rows=zoneRows(t), n=rows[0]?.cells.length;
    const local=Array.from(t.tHead?.rows||[]).reverse();
    const wrap=t.closest('.dataTables_wrapper,.dt-container,.dataTables_scroll,.dt-scroll');
    const heads=[...local,...(wrap?q('thead tr',wrap):[])];
    for(const h of heads){
      const cells=Array.from(h.cells||[]);
      for(const c of [cells,cells.filter(visible)]){
        if(n&&c.length!==n)continue;
        const map=zoneHeaderMap(c.map(x=>x.textContent));if(map)return map;
      }
    }
    // Known screenshot layout, only when the row itself confirms the column structure.
    if(rows.some(r=>r.cells.length===9&&datesIn(cell(r,0)).length&&/\bOrder\s*:/i.test(cell(r,3))&&/\bWD\s*:/i.test(cell(r,3))&&/\bBank\s*:/i.test(cell(r,4))))return {ti:0,pi:2,ii:3,ui:5,ai:6};
    return null;
  }
  function zoneTable() {
    const candidates=q('table').filter(t=>visible(t)&&zoneMap(t)&&t.tBodies?.length);
    return candidates.sort((a,b)=>Number(zoneRows(b).length>0)-Number(zoneRows(a).length>0)||zoneRows(b).length-zoneRows(a).length)[0]||null;
  }
  function leonTable() { return q('table').find(t=>{const h=headers(t);return col(h,'status')>=0&&col(h,'external order id','transfer ref','transfer reference')>=0;}); }
  function dt(t) { try { const $=jq(); return $?.fn?.dataTable?.isDataTable(t) ? $(t).DataTable() : null; } catch {return null;} }
  function busy(t) { const root=t?.closest('.dataTables_wrapper,.dt-container') || document; return q('.dataTables_processing,.dt-processing,[aria-busy="true"],.blockUI,.loading-overlay',root).some(visible); }
  function signature(t) { return t ? norm(t.tBodies[0]?.textContent).slice(0,100000) : ''; }
  // Wait for observable redraw or an explicit no-change fallback only where permitted.
  async function redraw(getTable, action, {strict=false, timeout=45000}={}) {
    const old=getTable(), before=signature(old), api=old&&dt(old);
    let changed=false, sawBusy=false, drawn=false, stable='', since=Date.now();
    const onDraw=()=>{drawn=true;};
    try { api?.on('draw.dt.wdmon',onDraw); } catch {}
    const root=document.body;
    const obs=new MutationObserver(records=>{if(records.some(m=>{const t=getTable();const target=m.target.nodeType===1?m.target:m.target.parentElement;return !!(t&&(t.contains(target)&&target?.closest('tbody')||Array.from(m.addedNodes).some(n=>n.nodeType===1&&(n===t||n.contains(t)||t.contains(n)))));})) changed=true;});
    obs.observe(root,{subtree:true,childList:true,characterData:true});
    try {
      await action(); const started=Date.now();
      while(Date.now()-started<timeout) {
        const workerId=sessionStorage.getItem(ZONE?'wd-monitor-zone-worker':'wd-monitor-worker');
        if(workerId){const job=GM_getValue(KEY,null);if(!job||job.id!==workerId||job.state==='cancelled')fail('Pengecekan dihentikan.');}
        const t=getTable(), sig=signature(t), loading=busy(t);
        if(loading) sawBusy=true;
        if(t!==old||sig!==before) changed=true;
        if(sig!==stable||loading){stable=sig;since=Date.now();}
        if(t&&!loading&&Date.now()-since>500&&Date.now()-started>1000&&(changed||drawn||sawBusy||(!strict&&Date.now()-started>2500))) return {table:t,changed:changed||drawn||sawBusy};
        await sleep(160);
      }
      fail('Tabel belum mengonfirmasi pembaruan. Periksa koneksi, filter, atau sesi login lalu coba lagi.');
    } finally {obs.disconnect(); try{api?.off('draw.dt.wdmon',onDraw);}catch{}}
  }
  // Prefer the actual date control, not an arbitrary ancestor containing two dates.
  function zoneRange() {
    const els=q('input,button,[role=button],span,div,label,a').filter(e=>visible(e)&&!e.closest('#wd-monitor-host')&&!e.closest('.flatpickr-calendar,.air-datepicker,.daterangepicker,.litepicker,.dp__menu,.react-datepicker,.vc-container,.mx-datepicker-popup,.vdp-datepicker__calendar,.qs-datepicker-container'));
    const matches=els.map(e=>({e,s:norm(e.value||e.innerText||e.textContent)})).filter(x=>x.s.length<100&&datesIn(x.s).length===2);
    const rank=x=>(x.e.matches('input')?100:0)+(/tanggal/i.test(x.e.parentElement?.innerText||'')?25:0)-(x.s.length/100);
    return matches.sort((a,b)=>rank(b)-rank(a))[0]||null;
  }
  const dateMatch=(a,b)=>{const r=zoneRange();return !!r&&datesIn(r.s).join() === [a,b].join();};
  function dateCandidates(){const r=zoneRange()?.e;return [...new Set([r,r?.parentElement,r?.parentElement?.parentElement,...q('input,[id*=date i],[class*=daterange i],[class*=date-range i],[class*=datepicker i]')].filter(Boolean))];}
  async function waitZoneDate(a,b,ms=2200){try{await until(()=>dateMatch(a,b),ms);return true;}catch{return false;}}
  function calendarRoot(){
    const roots=q('.flatpickr-calendar,.air-datepicker,.daterangepicker,.litepicker,.dp__menu,.react-datepicker,.vc-container,.mx-datepicker-popup,.mx-calendar,.vdp-datepicker__calendar,.qs-datepicker-container,.datepicker-dropdown,.datepicker,.calendar,[class*=calendar i],[class*=datepicker i],[role=dialog]').filter(visible);
    return roots.find(e=>q('button,td,[role=gridcell],.flatpickr-day,.air-datepicker-cell,.day,.cell,.qs-num,[class*=day i]',e).filter(visible).length>=20)||null;
  }
  function calendarMonth(root){
    const heads=q('.flatpickr-current-month,.air-datepicker-nav--title,.month-name,.month-item-header,.calendar-header,.datepicker-switch,.react-datepicker__current-month,.vc-title,.dp__month_year_wrap,.month,.calendar-title,.mx-calendar-header,.vdp-datepicker__calendar header,.qs-month-year,[aria-live]',root).filter(visible);
    for(const e of [...heads,root]){
      const text=norm(e.innerText||e.textContent);const m=text.match(/\b(Januari|January|Februari|February|Maret|March|April|Mei|May|Juni|June|Juli|July|Agustus|August|September|Oktober|October|November|Desember|December)\s*[, ]*\s*(\d{4})\b/i);
      if(m)return Number(m[2])*12+monthMap[m[1].toLowerCase().slice(0,3)]-1;
    }
    const sel=root.querySelector('.flatpickr-monthDropdown-months'),year=root.querySelector('input.cur-year');
    if(sel&&year&&Number(year.value))return Number(year.value)*12+Number(sel.value);
    return null;
  }
  function calendarArrow(root,dir){
    const selector=dir<0?'.flatpickr-prev-month,.air-datepicker-nav--action[data-action=prev],.litepicker .button-previous-month,.button-previous-month,.react-datepicker__navigation--previous,.vc-arrow.is-left,.mx-btn-icon-left,.qs-arrow.qs-left,.prev,[data-action=prev],[aria-label*=previous i],[aria-label*=prev i],[aria-label*=sebelum i]':'.flatpickr-next-month,.air-datepicker-nav--action[data-action=next],.button-next-month,.react-datepicker__navigation--next,.vc-arrow.is-right,.mx-btn-icon-right,.qs-arrow.qs-right,.next,[data-action=next],[aria-label*=next i],[aria-label*=berikut i]';
    const known=q(selector,root).find(visible);if(known)return known;
    const symbols=dir<0?/^(‹|«|❮|←|<|chevron_left)$/i:/^(›|»|❯|→|>|chevron_right)$/i;
    const named=q('button,a,[role=button]',root).filter(e=>visible(e)&&!e.disabled).find(e=>symbols.test(norm(e.textContent))||new RegExp(dir<0?'prev|left|sebelum':'next|right|berikut','i').test([e.className,e.getAttribute('title'),e.getAttribute('aria-label'),e.innerHTML.slice(0,500)].join(' ')));
    return named||null;
  }
  function dayCell(root,date){
    const [y,m,d]=date.split('-').map(Number);
    const cells=q('td,button,[role=gridcell],.flatpickr-day,.air-datepicker-cell,.day,.day-item,.vc-day-content,.dp__cell_inner,.cell,.qs-num,[data-date],[class*=day i]',root).filter(e=>visible(e)&&!e.disabled&&!e.closest('[aria-disabled=true],.disabled,.flatpickr-disabled,.prevMonthDay,.nextMonthDay,.-other-month-,.off,.old,.new,.outside,.is-outside,.dp__cell_offset,.not-current-month,.qs-outside-current-month,.prev-month,.next-month'));
    for(const e of cells){
      const attr=e.getAttribute('data-date')||e.getAttribute('datetime')||e.getAttribute('aria-label')||e.getAttribute('title')||'';
      if(datesIn(attr).includes(date))return e;
      const label=attr.match(/\b([a-zA-Z]+)\s+(\d{1,2}),?\s+(\d{4})\b/);if(label&&monthMap[label[1].toLowerCase().slice(0,3)]===m&&Number(label[2])===d&&Number(label[3])===y)return e;
      if(e.hasAttribute('data-year')&&e.hasAttribute('data-month')&&e.hasAttribute('data-date')&&Number(e.dataset.year)===y&&Number(e.dataset.month)===m-1&&Number(e.dataset.date)===d)return e;
      if(e.dateObj instanceof Date&&e.dateObj.getFullYear()===y&&e.dateObj.getMonth()===m-1&&e.dateObj.getDate()===d)return e;
    }
    if(calendarMonth(root)!==y*12+m-1)return null;
    const same=cells.filter(e=>norm(e.innerText||e.textContent)===String(d));
    const leaves=same.filter(e=>!same.some(c=>c!==e&&e.contains(c)));
    return leaves.length===1?leaves[0]:null;
  }
  async function clickZoneDay(date){
    let root=calendarRoot();
    if(!root){const r=zoneRange()?.e;if(!r)return false;r.click();await sleep(350);root=calendarRoot();}
    if(!root)return false;
    const [y,m]=date.split('-').map(Number),wanted=y*12+m-1;
    for(let i=0;i<48;i++){
      root=calendarRoot();if(!root)return false;
      const cell=dayCell(root,date);if(cell){cell.click();await sleep(250);return true;}
      const current=calendarMonth(root);if(current===null||current===wanted)return false;
      const arrow=calendarArrow(root,wanted<current?-1:1);if(!arrow)return false;arrow.click();await sleep(180);
      if(calendarMonth(calendarRoot()||root)===current)return false;
    }return false;
  }
  async function applyZoneDates(start,end) {
    if(dateMatch(start,end))return;
    const $=jq();
    // Use public widget APIs where present. Verify the real display after each attempt.
    for(const el of dateCandidates()){
      try{
        const fp=el._flatpickr||el.previousElementSibling?._flatpickr;
        if(fp&&fp.config?.mode==='range'){
          fp.setDate([start,end],true,'Y-m-d');fp.close?.();
          if(await waitZoneDate(start,end))return;
        }
        const dr=$&&$(el).data('daterangepicker');
        if(dr?.setStartDate&&dr?.setEndDate&&page.moment){
          dr.setStartDate(page.moment(start,'YYYY-MM-DD'));dr.setEndDate(page.moment(end,'YYYY-MM-DD').endOf('day'));
          if(typeof dr.clickApply==='function')dr.clickApply();else{dr.updateElement?.();$(el).trigger('apply.daterangepicker',[dr]);}
          if(await waitZoneDate(start,end))return;
        }
        const air=el.airDatepicker||el.datepicker||($&&$(el).data('datepicker'));
        if(air?.selectDate&& (air.opts?.range||air.options?.range)){
          air.clear?.();await air.selectDate([new Date(start+'T00:00:00'),new Date(end+'T00:00:00')]);air.hide?.();
          if(await waitZoneDate(start,end))return;
        }
        const lp=el._litepicker||el.litepicker;
        if(lp?.setDateRange){lp.setDateRange(start,end);lp.hide?.();if(await waitZoneDate(start,end))return;}
      }catch(e){console.debug('[WD Monitor] Kalender API:',e.message);}
    }
    // Fallback: operate actual visible calendar controls without changing display text by force.
    try{
      if(await clickZoneDay(start)){
        if(!dateMatch(start,end))await clickZoneDay(end);
        const root=calendarRoot();const apply=root&&q('button,a,[role=button]',root).find(e=>visible(e)&&/^(apply|terapkan|pilih|ok|simpan)$/i.test(norm(e.innerText||e.textContent)));
        if(apply)apply.click();
        if(await waitZoneDate(start,end,3500))return;
      }
    }catch(e){console.debug('[WD Monitor] Kalender visual:',e.message);}
    const actual=zoneRange()?.s||'belum terbaca';
    fail('Tanggal Zonamain belum sesuai. Target: '+start+' s/d '+end+'; terbaca: '+actual+'. Buka kalender Tanggal asli, pilih tanggal mulai dan akhir (klik tanggal sama dua kali bila perlu), lalu tekan LANJUTKAN.');
  }
  function wdRefs(raw) {
    const clean=String(raw??'').replace(/[\u200B-\u200D\u2060\uFEFF]/g,'').replace(/\u00AD/g,'');
    const out=[];
    // Read only the content of WD:; do not treat Order or IDN as a WD reference.
    for(const part of clean.matchAll(/\bWD\s*:\s*([\s\S]*?)(?=\b(?:Order|IDN|WD|Status)\s*:|$)/gi)){
      for(const m of part[1].matchAll(/\bb2c\s*-\s*[a-z0-9]+(?:\s*-\s*[a-z0-9]+)+/gi))out.push(m[0].replace(/\s+/g,''));
    }
    return [...new Set(out)];
  }
  function refsFrom(r,index) {
    const c=r.cells[index];if(!c)return [];
    return [...new Set([...wdRefs(c.innerText),...wdRefs(c.textContent)])];
  }
  function sameUser(c,user){
    if(!c)return false;
    const wanted=low(user);
    const values=[c.innerText,c.textContent];
    // Allow a separate icon or label in the User ID cell, not a partial ID.
    for(const e of c.querySelectorAll('a,span,b,strong,[data-user-id]'))values.push(e.innerText,e.textContent,e.getAttribute('data-user-id'));
    return values.some(v=>low(v).replace(/^user\s*id\s*:\s*/i,'')===wanted);
  }
  function litOrder(raw) {
    const m=String(raw??'').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g,'').match(/\bOrder\s*:\s*(LIT\s*-\s*[0-9a-f]{8}\s*-\s*[0-9a-f]{4}\s*-\s*[0-9a-f]{4}\s*-\s*[0-9a-f]{4}\s*-\s*[0-9a-f]{12})(?![0-9a-z-])/i);
    return m?m[1].replace(/\s+/g,''):'';
  }
  const providerMode=p=>low(p).replace(/[^a-z0-9]/g,'');
  const selectedRefs=(r,mode)=>providerMode(r.provider)===mode?(mode==='xpay'?(r.lit?[r.lit]:[]):r.refs||[]):[];
  const modeLabel=mode=>mode==='xpay'?'X-PAY':'V2MIH';
  function extractZone(t,user) {
    const m=zoneMap(t);if(!m)fail('Struktur kolom Zonamain belum dikenali. Tidak aman menyimpulkan User ID tidak ada.');
    return zoneRows(t).filter(r=>sameUser(r.cells[m.ui],user)).map(r=>({time:cell(r,m.ti),provider:cell(r,m.pi),amount:cell(r,m.ai),refs:refsFrom(r,m.ii),order:norm(r.cells[m.ii]?.innerText||r.cells[m.ii]?.textContent).match(/\bOrder\s*:\s*([a-z0-9-]+)/i)?.[1]||'',lit:litOrder(r.cells[m.ii]?.innerText)||litOrder(r.cells[m.ii]?.textContent)}));
  }
  function zoneEmpty(t){
    return q('tbody td',t).some(c=>c.matches('.dataTables_empty,.dt-empty')||c.colSpan>1&&/no (matching records|data available|records found)|tidak ada (data|transaksi)|data tidak ditemukan/i.test(norm(c.textContent)));
  }
  function nextBtn(t) {
    const root=t.closest('.dataTables_wrapper,.dt-container')||t.parentElement?.parentElement||document;
    return q('a,button',root).find(e=>visible(e)&&(e.matches('.paginate_button.next,.dt-paging-button.next,[rel=next],[aria-label="Next"],[data-dt-idx="next"]')||/^(next|berikutnya|›|»|>)$/i.test(norm(e.textContent)))&&!e.disabled&&!e.closest('.disabled,[aria-disabled="true"]'));
  }
  async function getZoneRows(user,start,end,report) {
    await until(zoneTable,15000,'Tabel List Data Transaksi tidak ditemukan.');
    await applyZoneDates(start,end);
    await until(()=>zoneTable()&&!busy(zoneTable()),20000,'Tabel Zonamain masih memuat tanggal.');
    await sleep(700);
    if(!dateMatch(start,end))fail('Tanggal Zonamain berubah kembali. Atur kalender asli lalu tekan LANJUTKAN.');
    const field=await until(()=>(inputs().find(e=>/cari transaksi/i.test(e.placeholder))||inputs().find(e=>e.type==='search'&&e.closest('.dataTables_wrapper,.dt-container')?.contains(zoneTable()))),15000,'Kolom Cari transaksi disini tidak ditemukan.');
    let t=zoneTable();
    // Avoid double requests (DataTables API plus input event) and wait for a stable result.
    for(let attempt=1;attempt<=3;attempt++){
      report('Zonamain • menunggu hasil User ID ('+attempt+'/3)');
      const f=inputs().find(e=>/cari transaksi/i.test(e.placeholder))||field;
      const api=dt(t), same=low(f.value)===low(user);
      const result=await redraw(zoneTable,async()=>{
        if(api){f.value=user;api.search(user).draw();}
        else {setInput(f,user);enter(f);}
      },{strict:!same});
      t=result.table;
      await sleep(800);
      try{t=await until(()=>{const z=zoneTable();return z&&!busy(z)&&(extractZone(z,user).length||zoneEmpty(z))&&z;},6500,'Menunggu hasil pencarian yang cocok.');break;}
      catch(e){t=zoneTable();if(!t)throw e;if(attempt===3)break;}
    }
    const found=[], seenPages=new Set(); let pageNo=0, exactCount=0, badDate=0, scanned=0, emptyConfirmed=false;
    while(true) {
      report('Membaca hasil Zonamain • halaman '+(++pageNo));
      const sig=signature(t); if(seenPages.has(sig)) fail('Pagination tidak berpindah; pencarian dihentikan agar tidak membaca data ganda.'); seenPages.add(sig);
      if(!dateMatch(start,end))fail('Tanggal berubah saat pencarian. Atur kembali rentang tanggal.');
      scanned+=zoneRows(t).length;emptyConfirmed=emptyConfirmed||zoneEmpty(t);
      const exact=extractZone(t,user);exactCount+=exact.length;
      for(const r of exact){const d=datesIn(r.time)[0];if(!d||d<start||d>end){badDate++;continue;}found.push(r);}
      report('Zonamain • '+exactCount+' baris User ID cocok; '+found.length+' dalam rentang tanggal; '+found.flatMap(r=>r.refs).length+' WD terbaca.');
      const d=dt(t), info=d?.page.info();
      if(info && info.page+1>=info.pages)break;
      const btn=nextBtn(t);
      if(!info&&!btn)break;
      if(pageNo>=100)fail('Lebih dari 100 halaman hasil. Persempit rentang tanggal.');
      t=(await redraw(zoneTable,()=>{if(info)d.page('next').draw('page');else btn.click();},{strict:true})).table;
    }
    if(!found.length){
      if(exactCount&&badDate)fail('User ID ditemukan ('+exactCount+' baris), tetapi kolom Time tidak cocok dengan tanggal pilihan atau tidak terbaca.');
      if(!emptyConfirmed)fail('Belum bisa mengonfirmasi hasil User ID. '+scanned+' baris tabel terbaca, namun tidak ada kecocokan persis pada kolom User ID. Periksa hasil asli lalu tekan LANJUTKAN.');
    }
    return [...new Map(found.map(r=>[JSON.stringify(r),r])).values()];
  }
  function leonDateFields() {
    const ins=inputs();
    const candidates=ins.filter(e=>e._flatpickr||e.matches('[type=date],[type=datetime-local]')||/^\d{4}-\d{2}-\d{2}(?:\s|T|$)/.test(e.value)||/date|tanggal|start.?time|end.?time/i.test([e.placeholder,e.name,e.id].join(' ')));
    return candidates.length>=2?candidates.slice(0,2):null;
  }
  function setLeonDate(e,s) {
    const value=s+' 00:00';
    const fp=e._flatpickr||e.previousElementSibling?._flatpickr||e.nextElementSibling?._flatpickr;
    if(fp) {fp.setDate(value,true,'Y-m-d H:i');return;}
    try { const $=jq(); const p=$&&($(e).data('DateTimePicker')||$(e).data('datetimepicker'));if(p&&typeof p.date==='function'&&page.moment){p.date(page.moment(value,'YYYY-MM-DD HH:mm'));return;}}catch{}
    if(e.readOnly)fail('Input tanggal Leonpay hanya dapat diatur lewat kalender asli.');
    setInput(e,e.type==='date'?s:e.type==='datetime-local'?s+'T00:00':value);e.dispatchEvent(new Event('blur',{bubbles:true}));
  }
  function matchesLeonDate(e,s) {return datesIn(e.value)[0]===s&&(!/\d{2}:\d{2}/.test(e.value)||/00:00/.test(e.value));}
  async function leonDates(start,end) {
    // End is exclusive midnight of following day, to cover the full selected end date.
    const stop=nextDay(end), pair=await until(leonDateFields,20000,'Input tanggal Leonpay tidak ditemukan.');
    try { if(!matchesLeonDate(pair[0],start))setLeonDate(pair[0],start);if(!matchesLeonDate(pair[1],stop))setLeonDate(pair[1],stop); }catch{}
    await sleep(300);
    if(!matchesLeonDate(pair[0],start)||!matchesLeonDate(pair[1],stop))fail('Atur tanggal Leonpay secara manual: '+start+' 00:00 sampai '+stop+' 00:00, lalu gunakan tombol LANJUTKAN pada panel Leonpay.');
  }
  function transferField() {return inputs().find(e=>/^transfer\s*ref(?:erence)?$/i.test(norm(e.placeholder)))||inputs().find(e=>/transfer.?ref/i.test(e.name||e.id));}
  function searchButton(field) {
    const root=field.closest('form')||document;
    return q('button,input[type=submit]',root).find(e=>visible(e)&&/^search$/i.test(norm(e.innerText||e.value||e.textContent)));
  }
  function exactRefIn(s,ref) { const text=String(s||'').toLowerCase().replace(/-\s+/g,'-').replace(/\s+-/g,'-'); const wanted=ref.toLowerCase(); const i=text.indexOf(wanted); return i>=0&&!/[a-z0-9-]/.test(text[i-1]||'')&&!/[a-z0-9-]/.test(text[i+wanted.length]||''); }
  function statusOf(t,ref,order) {
    const h=headers(t), si=col(h,'status'), ri=col(h,'transfer ref','transfer reference','transfer ref.');
    const matches=tableRows(t).filter(r=>ri>=0?exactRefIn(r.cells[ri]?.innerText||r.cells[ri]?.textContent,ref):Array.from(r.cells).some(c=>exactRefIn(c.innerText||c.textContent,ref)));
    const oi=col(h,'external order id');
    const exact=matches.length?matches:order&&oi>=0&&ri<0?tableRows(t).filter(r=>low(cell(r,oi))===low(order)&&!Array.from(r.cells).some(c=>/\bb2c-[a-z0-9]/i.test(c.innerText||c.textContent||''))):[];
    const states=[...new Set(exact.map(r=>cell(r,si).toUpperCase()).filter(v=>['PENDING','APPROVED','REJECTED'].includes(v)))];
    return states.length===1?states[0]:states.length>1?'KONFLIK STATUS':null;
  }
  async function lookupLeon(ref,order,start,end) {
    await leonDates(start,end);
    const field=await until(transferField,15000,'Kolom Transfer Ref tidak ditemukan.');
    const table=await until(leonTable,15000,'Tabel status transaksi Leonpay tidak ditemukan.');
    const result=await redraw(leonTable,async()=>{
      setInput(field,ref);
      const btn=searchButton(field);
      if(btn)btn.click();else enter(field);
    },{strict:true});
    if(low(transferField()?.value)!==low(ref))fail('Filter Transfer Ref tidak sesuai setelah Search.');
    const pair=leonDateFields();if(!pair||!matchesLeonDate(pair[0],start)||!matchesLeonDate(pair[1],nextDay(end)))fail('Tanggal Leonpay berubah setelah Search.');
    let t=result.table, checked=new Set(), n=0;
    while(t) {
      const status=statusOf(t,ref,order);if(status)return {status,note:'Transfer Ref atau External Order ID cocok dengan transaksi Zonamain.'};
      const sig=signature(t);if(checked.has(sig)||++n>50)break;checked.add(sig);
      const d=dt(t),info=d?.page.info(),btn=nextBtn(t);
      if(info?info.page+1>=info.pages:!btn)break;
      t=(await redraw(leonTable,()=>{if(info)d.page('next').draw('page');else btn.click();},{strict:true})).table;
    }
    return {status:'BELUM TERVERIFIKASI',note:'Transfer Ref tidak dapat dicocokkan persis pada tabel Leonpay. Periksa hasil pencarian asli.'};
  }
  // X-PAY: exact Order LIT lookup. No payout, approval, or export actions.
  function xpayTable(){return q('table').find(t=>visible(t)&&col(headers(t),'ref','reference')>=0&&col(headers(t),'status')>=0);}
  function xpaySearch(){return inputs().find(e=>/^search(?:\.{3}|…)?$/i.test(norm(e.placeholder)))||inputs().find(e=>e.type==='search');}
  function xpayDateFields(){
    const candidates=inputs().filter(e=>e!==xpaySearch());
    const identify=(e,which)=>{
      const labels=Array.from(e.labels||[]).map(l=>l.textContent).join(' ');
      const names=[e.name,e.id,e.getAttribute('aria-label'),e.placeholder,labels,e.closest('mat-form-field,.mat-mdc-form-field,.form-group')?.textContent].join(' ');
      if(new RegExp(which==='start'?'date[ _-]*start|start[ _-]*date|tanggal mulai':'date[ _-]*end|end[ _-]*date|tanggal akhir','i').test(names))return true;
      let p=e.parentElement;for(let i=0;p&&i<3;i++,p=p.parentElement){const txt=norm(p.innerText||p.textContent);if(txt.length<90&&p.querySelectorAll('input').length===1&&new RegExp('date '+which,'i').test(txt))return true;}return false;
    };
    const a=candidates.find(e=>identify(e,'start')),b=candidates.find(e=>identify(e,'end'));
    if(a&&b&&a!==b)return [a,b];
    const dates=candidates.filter(e=>e.type==='date'||datesIn(e.value).length===1||e.hasAttribute('matdatepicker')||/date/i.test(e.name||e.id));
    return dates.length===2?dates:null;
  }
  const xpayDateMatch=(e,d)=>!!e&&datesIn(e.value).length===1&&datesIn(e.value)[0]===d;
  function xpCalendar(){return q('mat-calendar,.mat-calendar,.mat-datepicker-content,.mat-mdc-datepicker-content').find(e=>visible(e)&&q('.mat-calendar-body-cell,[role=gridcell]',e).length>=20)||calendarRoot();}
  async function xpayPick(field,date){
    if(xpayDateMatch(field,date))return;
    if(field.type==='date'){setInput(field,date);field.blur();await sleep(250);return;}
    // Use real Material calendar controls where available, even for readonly inputs.
    const wrap=field.closest('mat-form-field,.mat-mdc-form-field')||field.parentElement?.parentElement;
    const toggle=wrap&&q('mat-datepicker-toggle button,button[aria-label*="calendar" i],button[aria-label*="datepicker" i]',wrap).find(visible);
    (toggle||field).click();await sleep(400);
    let root=xpCalendar();
    if(root){
      const [y,m,d]=date.split('-').map(Number), target=y*12+m-1;
      for(let i=0;i<60;i++){
        root=xpCalendar();if(!root)break;
        const period=root.querySelector('.mat-calendar-period-button');
        const current=calendarMonth(period||root);
        if(current===target){
          let day=q('.mat-calendar-body-cell,button[aria-label],[role=gridcell]',root).filter(e=>visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.closest('.mat-calendar-body-disabled')).find(e=>{
            const label=e.getAttribute('aria-label')||'';const isoDate=datesIn(label)[0];if(isoDate===date)return true;
            const match=label.match(/([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i);return match&&monthMap[match[1].toLowerCase().slice(0,3)]===m&&+match[2]===d&&+match[3]===y;
          });
          if(!day){const choices=q('.mat-calendar-body-cell',root).filter(e=>visible(e)&&!e.disabled&&!e.closest('.mat-calendar-body-disabled')&&norm(e.textContent)===String(d));if(choices.length===1)day=choices[0];}
          day=day||dayCell(root,date);if(day){(day.querySelector('button')||day).click();await sleep(350);return;}
          break;
        }
        if(current===null)break;
        const dir=current>target?-1:1;const btn=root.querySelector(dir<0?'.mat-calendar-previous-button':'.mat-calendar-next-button')||calendarArrow(root,dir);
        if(!btn||btn.disabled)break;btn.click();await sleep(180);
      }
      // Do not type over an open or unrecognized picker.
      fail('Kalender X-PAY belum dapat memilih '+date+'. Atur tanggal asli secara manual, lalu tekan LANJUTKAN.');
    }
    if(!field.readOnly){const [y,m,d]=date.split('-');field.focus();setInput(field,`${d}-${m}-${y}`);field.blur();await sleep(300);}
  }
  async function xpayDates(start,end){
    let pair=await until(xpayDateFields,15000,'Date Start / Date End X-PAY tidak ditemukan. Pastikan sudah login dan halaman Disbursement terbuka.');
    // Avoid temporarily inverting the range when moving to a later date.
    const existingEnd=datesIn(pair[1].value)[0];
    const sequence=existingEnd&&start>existingEnd?[[1,end],[0,start]]:[[0,start],[1,end]];
    for(const [i,d] of sequence){pair=xpayDateFields()||pair;await xpayPick(pair[i],d);}
    pair=xpayDateFields();if(!pair||!xpayDateMatch(pair[0],start)||!xpayDateMatch(pair[1],end))fail('Tanggal X-PAY belum sesuai. Atur Date Start '+start+' dan Date End '+end+' secara manual, lalu tekan LANJUTKAN.');
  }
  function xpayFilterButton(field){
    let root=field.parentElement;
    for(let i=0;root&&i<5;i++,root=root.parentElement){
      const btn=q('button,[role=button]',root).find(e=>{
        if(!visible(e)||e.disabled)return false;
        const hints=[e.getAttribute('aria-label'),e.getAttribute('title'),e.getAttribute('mattooltip'),e.textContent,e.querySelector('svg')?.getAttribute('data-icon')];
        return hints.some(h=>/^(?:search|cari|filter|apply filter|filter_list|filter_alt|sort|tune|search transactions|filter data)$/i.test(norm(h)));
      });if(btn)return btn;
      if(root===document.body)break;
    }return null;
  }
  const xpayStatus=raw=>({ '':'PENDING',SUCCESS:'APPROVED',APPROVED:'APPROVED',PENDING:'PENDING',FAILED:'REJECTED','FAILED-REFUND':'REJECTED',REJECTED:'REJECTED'})[norm(raw).toUpperCase().replace(/\s*-\s*/g,'-')]||null;
  function xpayResult(t,ref,start,end){
    const h=headers(t),ri=col(h,'ref','reference'),si=col(h,'status'),di=col(h,'date','datetime');
    if(ri<0||si<0||di<0)return null;
    const exact=tableRows(t).filter(r=>r.cells.length===h.length&&r.cells[si]&&low(cell(r,ri))===low(ref)&&datesIn(cell(r,di)).some(d=>d>=start&&d<=end));
    if(!exact.length)return null;
    const raw=[...new Set(exact.map(r=>norm(cell(r,si)).toUpperCase()))];
    if(raw.length!==1)return {status:'KONFLIK STATUS',note:'Beberapa status berbeda pada Ref X-PAY yang sama.'};
    const status=xpayStatus(raw[0]);const explanation=raw[0]===''?' • Status kosong = WD pending.':/^FAILED\s*-\s*REFUND$/.test(raw[0])?' • Withdraw gagal (failed-refund).':'';return {status:status||'BELUM TERVERIFIKASI',note:'X-PAY • Status asli: '+(raw[0]||'kosong')+' • Ref cocok persis.'+explanation};
  }
  async function lookupXpay(ref,start,end){
    await xpayDates(start,end);
    const field=await until(xpaySearch,15000,'Kolom Search X-PAY belum ditemukan.');
    await until(xpayTable,15000,'Tabel Ref dan Status X-PAY belum ditemukan.');
    let outcome;try{outcome=await redraw(xpayTable,async()=>{setInput(field,ref);const btn=xpayFilterButton(field);if(btn)btn.click();else enter(field);},{strict:true});}catch(e){fail('X-PAY belum mengonfirmasi pembaruan tabel. Buka tab M2QRIS, cari Ref '+ref+' menggunakan tombol filter di kanan Search, lalu tekan LANJUTKAN.');}
    const pair=xpayDateFields();if(!pair||!xpayDateMatch(pair[0],start)||!xpayDateMatch(pair[1],end)||low(xpaySearch()?.value)!==low(ref))fail('Tanggal atau Search X-PAY berubah setelah pencarian.');
    let t=outcome.table;const seen=new Set();
    for(let i=0;t&&i<50;i++){
      const result=xpayResult(t,ref,start,end);if(result)return result;
      const sig=signature(t);if(seen.has(sig))break;seen.add(sig);
      const btn=nextBtn(t);if(!btn)break;t=(await redraw(xpayTable,()=>btn.click(),{strict:true})).table;
    }
    return {status:'BELUM TERVERIFIKASI',note:'Ref LIT belum ditemukan persis pada tabel X-PAY untuk tanggal ini.'};
  }
  // Cross-tab state is stored locally by Tampermonkey; no external service is used.
  const readJob=()=>GM_getValue(KEY,null);
  function updateJob(id, patch) {const j=readJob();if(!j||j.id!==id||j.state==='cancelled')fail('Pengecekan dihentikan.');const n={...j,...patch,updated:Date.now()};GM_setValue(KEY,n);return n;}
  function makeWorkerPanel(label='LEONPAY') {
    const el=document.createElement('div');el.style.cssText='position:fixed;right:20px;bottom:20px;z-index:2147483647;width:310px;background:#101a31;color:#fff;padding:16px;border-radius:16px;box-shadow:0 10px 45px #0005;font:13px system-ui';
    el.innerHTML='<b style="font-size:15px">WD MONITOR • '+label+'</b><p data-msg style="line-height:1.5;white-space:pre-wrap"></p><button data-run style="background:#7868ff;color:white;border:0;border-radius:8px;padding:10px 14px;cursor:pointer">LANJUTKAN</button>';
    document.body.append(el);return {msg:s=>el.querySelector('[data-msg]').textContent=s,btn:el.querySelector('[data-run]'),show:()=>{el.style.display='block';},hide:()=>{el.style.display='none';}};
  }
  function orderFor(j,ref){const matches=(j.rows||[]).filter(r=>r.refs?.includes(ref)&&r.refs.length===1&&r.order);const unique=[...new Set(matches.map(r=>r.order))];return unique.length===1?unique[0]:'';}
  async function worker() {
    const token=new URLSearchParams(location.hash.slice(1)).get('wd-monitor');
    if(token)sessionStorage.setItem('wd-monitor-worker',token);
    const id=token||sessionStorage.getItem('wd-monitor-worker');if(!id)return;
    const panel=makeWorkerPanel(XPAY?'X-PAY':'LEONPAY');panel.hide();let running=false;
    async function run() {
      if(running)return;running=true;panel.btn.disabled=true;
      try {
        let j=readJob();if(!j||j.id!==id||(j.mode==='xpay')!==XPAY||!['leonQueued','running','paused'].includes(j.state)) {sessionStorage.removeItem('wd-monitor-worker');panel.hide();return;}
        const wasPaused=j.state==='paused';
        panel.msg('Menyiapkan tanggal pencarian…');
        await (XPAY?xpayDates(j.start,j.end):leonDates(j.start,j.end));
        j=updateJob(id,{state:'running',message:(XPAY?'X-PAY':'Leonpay')+' siap.'});
        if(XPAY&&wasPaused&&j.retryRef){const ref=j.retryRef;const t=xpayTable(),pair=xpayDateFields();const found=t&&pair&&xpayDateMatch(pair[0],j.start)&&xpayDateMatch(pair[1],j.end)&&low(xpaySearch()?.value)===low(ref)&&!busy(t)?xpayResult(t,ref,j.start,j.end):null;if(found)j=updateJob(id,{retryRef:null,inFlight:null,results:{...j.results,[ref]:found}});}
        // If Search caused a real page navigation, read the new table without resubmitting endlessly.
        if(j.inFlight && !Object.prototype.hasOwnProperty.call(j.results,j.inFlight)) {
          const ref=j.inFlight;const t=await until(XPAY?xpayTable:leonTable,15000,'Tabel hasil provider belum ditemukan.');
          const order=orderFor(j,ref);
          if(low((XPAY?xpaySearch():transferField())?.value)!==low(ref))fail('Filter referensi belum terkonfirmasi setelah halaman dimuat ulang. Periksa tab provider.');
          const status=XPAY?xpayResult(t,ref,j.start,j.end)?.status:statusOf(t,ref,order);
          j=updateJob(id,{inFlight:null,results:{...j.results,[ref]:status?(XPAY?xpayResult(t,ref,j.start,j.end):{status,note:'Referensi transaksi cocok setelah halaman dimuat ulang.'}):{status:'BELUM TERVERIFIKASI',note:'Transfer Ref tidak terlihat pada tabel setelah halaman dimuat ulang.'}}});
        }
        for(const ref of j.refs) {
          j=readJob();if(!j||j.id!==id||j.state==='cancelled')return;
          if(Object.prototype.hasOwnProperty.call(j.results,ref))continue;
          const i=Object.keys(j.results).length+1;
          const msg=`Memeriksa ${i}/${j.refs.length}\n${ref}`;panel.msg(msg);updateJob(id,{message:msg,inFlight:ref});
          let result;
          try {result=XPAY?await lookupXpay(ref,j.start,j.end):await lookupLeon(ref,orderFor(j,ref),j.start,j.end);} catch(e) {if(XPAY){updateJob(id,{inFlight:null,retryRef:ref});throw e;}result={status:'GAGAL CEK',note:e.message};}
          j=readJob();if(!j||j.id!==id||j.state==='cancelled')return;
          updateJob(id,{inFlight:null,retryRef:null,results:{...j.results,[ref]:result}});await sleep(400);
        }
        updateJob(id,{state:'done',message:'Pengecekan selesai.'});sessionStorage.removeItem('wd-monitor-worker');panel.hide();
      }catch(e){panel.show();panel.msg(e.message);try{updateJob(id,{state:'paused',message:e.message});}catch{}}
      finally{running=false;panel.btn.disabled=false;}
    }
    panel.btn.onclick=run;run();
  }
  async function zoneWorker() {
    const token=new URLSearchParams(location.hash.slice(1)).get('wd-monitor');
    if(token)sessionStorage.setItem('wd-monitor-zone-worker',token);
    const id=token||sessionStorage.getItem('wd-monitor-zone-worker');if(!id)return;
    const initial=readJob();if(!initial||initial.id!==id||!['zoneQueued','zoneRunning','zonePaused'].includes(initial.state)){sessionStorage.removeItem('wd-monitor-zone-worker');return;}
    const panel=makeWorkerPanel('ZONAMAIN');panel.hide();let running=false;
    async function run(){
      if(running)return;running=true;panel.btn.disabled=true;panel.hide();
      try{
        let j=readJob();if(!j||j.id!==id||!['zoneQueued','zoneRunning','zonePaused'].includes(j.state))return;
        updateJob(id,{state:'zoneRunning',message:'Mengatur tanggal Zonamain: '+j.start+' s/d '+j.end+'…'});
        const rows=await getZoneRows(j.user,j.start,j.end,msg=>updateJob(id,{message:msg}));
        const mode=j.mode||'v2mih';
        const filtered=rows.filter(r=>providerMode(r.provider)===mode);
        const refs=[...new Set(filtered.flatMap(r=>selectedRefs(r,mode)))];
        if(!refs.length){sessionStorage.removeItem('wd-monitor-zone-worker');updateJob(id,{rows:filtered,refs,state:'done',message:rows.length?'User ID ditemukan, tetapi tidak ada referensi valid untuk '+modeLabel(mode)+'.':'Zonamain menampilkan hasil kosong untuk User ID dan tanggal tersebut.'});return;}
        updateJob(id,{rows:filtered,refs,state:'leonQueued',message:'Ditemukan '+refs.length+' referensi '+modeLabel(mode)+'. Membuka '+(mode==='xpay'?'M2QRIS':'Leonpay')+'…'});
        sessionStorage.removeItem('wd-monitor-zone-worker');
      }catch(e){
        const j=readJob();if(j?.id===id&&j.state!=='cancelled'){panel.show();panel.msg(e.message+'\nSetelah diperbaiki, tekan LANJUTKAN.');updateJob(id,{state:'zonePaused',message:e.message+'\nBuka tab Zonamain dan tekan LANJUTKAN setelah diperbaiki.'});}
      }finally{running=false;panel.btn.disabled=false;}
    }
    panel.btn.onclick=run;run();
  }
  // M2QRIS auto refresh: pause throughout the X-PAY job, including manual recovery.
  const xpayJobActive = j => !!j && j.mode==='xpay' && !['done','cancelled'].includes(j.state);
  function installXpayRefresh(){
    const host=document.createElement('div');
    host.style.cssText='all:initial;position:fixed;bottom:16px;left:16px;z-index:2147483645;pointer-events:none;';
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=`<style>:host{font:12px/1.4 system-ui,sans-serif}.pill{display:flex;gap:10px;align-items:center;padding:9px 13px;color:#e8fcff;background:linear-gradient(145deg,#164963,#082337);border:1px solid #5bd7e9;border-radius:13px;box-shadow:inset 0 1px 0 #baf7ff66,0 3px 0 #021321,0 7px 20px #0005}.orb{width:9px;height:9px;border-radius:50%;background:#47ffb0;box-shadow:0 0 10px #47ffb0}.pause .orb{background:#ffd458;box-shadow:0 0 10px #ffd458}strong{display:block;font-size:11px;letter-spacing:.8px}small{display:block;font-size:10px;color:#b7e9f5;margin-top:2px}</style><div class="pill"><span class="orb"></span><div><strong> X-PAY • AUTO REFRESH</strong><small id="state"></small></div></div>`;
    document.body.append(host);
    const pill=root.querySelector('.pill'),label=root.querySelector('#state');
    let active=xpayJobActive(readJob()),due=Date.now()+60000,reloading=false;
    let manualUntil=0;
    // Also avoid interrupting a person editing a filter or a visible calendar.
    for(const event of ['input','change','pointerdown'])document.addEventListener(event,e=>{
      if(!e.isTrusted)return;
      if(e.target?.closest?.('input,select,textarea,.mat-datepicker-content,.mat-calendar,[role="dialog"]')||e.type!=='pointerdown')manualUntil=Date.now()+15000;
    },true);
    function manualBusy(){return Date.now()<manualUntil||!!document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"]')||q('.mat-datepicker-content,.mat-calendar,[role="dialog"]').some(visible)||busy(xpayTable());}
    function refresh(){
      if(reloading||xpayJobActive(readJob())||manualBusy())return;
      reloading=true;label.textContent='Memuat ulang halaman…';
      // A completed worker becomes an idle refresh tab; discard its old job token.
      sessionStorage.removeItem('wd-monitor-worker');
      if(new URLSearchParams(location.hash.slice(1)).has('wd-monitor'))history.replaceState(history.state,'',location.pathname+location.search);
      location.reload();
    }
    function tick(){
      if(reloading)return;
      const now=Date.now(),next=xpayJobActive(readJob());
      if(active&&!next)due=now;
      active=next;
      const editing=!active&&manualBusy();
      pill.classList.toggle('pause',active||editing);
      if(active){label.textContent='DIJEDA • Pencarian X-PAY aktif';return;}
      if(editing){label.textContent='DIJEDA • Filter / halaman sedang digunakan';return;}
      const seconds=Math.max(0,Math.ceil((due-now)/1000));
      label.textContent='AKTIF • Refresh '+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
      if(seconds===0)refresh();
    }
    GM_addValueChangeListener(KEY,()=>{const was=active;const next=xpayJobActive(readJob());if(was&&!next){due=Date.now();active=false;setTimeout(tick,500);}else tick();});
    setInterval(tick,1000);document.addEventListener('visibilitychange',tick);tick();
  }
  if(ZONE){zoneWorker();return;}
  if(XPAY){installXpayRefresh();worker();return;}
  if(!CHAT){worker();return;}
  let chatHost = null;
  function mountChat(){
  if(chatHost) return chatHost;
  if(!document.body) return null;
  const host=document.createElement('div');host.id='wd-monitor-host';
  // Keep the overlay independent of the SPA's layout and global CSS.
  host.style.cssText='all:initial;position:fixed!important;z-index:2147483647!important;right:12px;bottom:14px;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;width:max-content!important;height:max-content!important;max-width:100vw!important;font:13px/1.45 system-ui,sans-serif;color:#e9efff;';
  document.body.append(host);
  const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=`<style>
:host{all:initial;position:fixed;z-index:2147483646;font:13px/1.45 'Segoe UI',system-ui,sans-serif;color:#eef6ff;color-scheme:dark}
*{box-sizing:border-box}button,input{font:inherit}button{cursor:pointer;transition:transform .16s,box-shadow .16s,filter .16s}button:disabled{opacity:.45;cursor:not-allowed}button:focus-visible,input:focus-visible{outline:2px solid #6de6ff;outline-offset:2px}button:not(:disabled):active{transform:translateY(2px)}
#bubble{display:flex;align-items:center;gap:11px;border:1px solid #6ccfff80;border-radius:20px;background:radial-gradient(ellipse at 0 0,#246aab 0%,transparent 65%),linear-gradient(145deg,#173d69,#111f3e);color:#fff;padding:8px 14px 8px 8px;box-shadow:inset 0 1px 0 #ffffff38,0 4px 0 #0a1b35,0 12px 28px #102b5966;touch-action:none;user-select:none;text-align:left}#bubble:hover{filter:brightness(1.15);transform:translateY(-2px)}#bubble .bubbletext{display:flex;flex-direction:column;gap:4px;line-height:1.15}#bubble strong{font-size:13px;letter-spacing:.8px}#bubble small{font-size:10px;color:#a8dcff}#bubble i{width:8px;height:8px;background:#67f4c2;border-radius:50%;box-shadow:0 0 0 4px #67f4c21a,0 0 12px #67f4c2;margin-left:5px}
.mark{display:grid;place-items:center;flex:none;width:42px;height:42px;border-radius:14px;background:linear-gradient(145deg,#e2fbff 0%,#7ee5ff 37%,#2584f5 100%);color:#092d58;border:1px solid #c9f8ff;box-shadow:inset 0 1px 0 #fff,0 3px 0 #1455a3,0 6px 14px #06182c66}.mark svg{width:24px;height:24px;display:block}
#panel{display:none;position:relative;width:min(356px,calc(100vw - 16px));max-height:min(820px,calc(100vh - 18px));overflow:auto;overscroll-behavior:contain;background:radial-gradient(ellipse at 95% 5%,#213f6d 0%,transparent 45%),linear-gradient(155deg,#13243f,#0b1428 70%);border:1px solid #4a78a9;border-radius:25px;box-shadow:inset 0 1px 0 #ffffff30,0 5px 0 #071326,0 24px 60px #071a4355;color:#eef6ff;scrollbar-width:thin;scrollbar-color:#38658d #101c32}#panel.open{display:block}#bubble.hide{display:none}
header{position:sticky;top:0;z-index:3;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:14px 12px;background:radial-gradient(ellipse at 85% -35%,#56caff 0%,transparent 65%),linear-gradient(115deg,#143d84,#235aaa 56%,#244b84);border-bottom:1px solid #70beff77;box-shadow:0 6px 16px #05112955;border-radius:24px 24px 0 0;touch-action:none;user-select:none;cursor:move}.headbrand{display:flex;align-items:center;gap:11px;min-width:0}header strong{display:block;color:#fff;font-size:17px;font-weight:720;letter-spacing:-.4px;line-height:1.18}header small{display:block;color:#b8e8ff;font-size:9px;font-weight:700;letter-spacing:1.8px;margin-top:5px}#close{width:30px;height:30px;flex:none;border:1px solid #ffffff45;background:#ffffff16;color:#fff;border-radius:11px;font-size:23px;line-height:1;box-shadow:inset 0 1px 0 #ffffff22,0 2px 0 #173766}#close:hover{background:#ffffff33}
main{padding:10px}.formbox{padding:11px 11px 13px;border:1px solid #365475;border-radius:17px;background:linear-gradient(145deg,#223957a8,#142740);box-shadow:inset 0 1px 0 #ffffff13,0 4px 0 #0a172d,0 8px 16px #05102333}.sectionlabel{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:10px;font-weight:750;letter-spacing:1px;color:#a9c8ec;margin:0 0 8px}.sectionlabel em{display:flex;align-items:center;gap:5px;font-size:9px;letter-spacing:.25px;font-style:normal;color:#91f5d0;font-weight:650;background:#0a3440;border:1px solid #3b8b8266;border-radius:20px;padding:3px 7px}.sectionlabel em:before{content:'';width:6px;height:6px;background:#67f4c2;border-radius:50%;box-shadow:0 0 7px #67f4c2}
label{display:block;font-size:10px;font-weight:650;letter-spacing:.4px;color:#b0c9e5;margin:8px 0 4px}input{width:100%;min-width:0;padding:9px 10px;border:1px solid #395979;border-radius:10px;background:#0c1b31;color:#f5faff;outline:0;box-shadow:inset 0 2px 5px #0005;line-height:1.4;color-scheme:dark}input::placeholder{color:#8ba7c8}input:focus{border-color:#65d7ff;box-shadow:0 0 0 3px #51baff24}input[type=date]{font-size:12px;padding:8px 6px}input[type=date]::-webkit-calendar-picker-indicator{opacity:.85;cursor:pointer}
.pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}.actions{display:flex;gap:8px;margin-top:10px}.shortcuts{margin-top:7px}.shortcuts .mini{flex:1}.primary,.secondary,.mini{display:flex;align-items:center;justify-content:center;gap:7px;border-radius:11px;font-weight:750;border:1px solid #42658b;padding:9px 10px}.primary{flex:1;font-size:12px;letter-spacing:.45px;color:#071f40;border-color:#a0efff;background:linear-gradient(165deg,#b3f4ff 0%,#6cdaff 36%,#49a5fa 100%);box-shadow:inset 0 1px 0 #e6fcff,0 4px 0 #185ba6,0 7px 16px #2895f33d}.primary:not(:disabled):hover{filter:brightness(1.1)}.secondary,.mini{color:#c9def6;background:linear-gradient(160deg,#304b6b,#20364f);box-shadow:inset 0 1px 0 #ffffff17,0 2px 0 #0b1b31}.secondary{font-size:11px;min-width:55px}.mini{font-size:11px;padding:5px 8px;font-weight:600}.mini:not(:disabled):hover,.secondary:not(:disabled):hover{border-color:#80d3ff;color:#fff}.primary svg,.mini svg{width:15px;height:15px;flex:none}
.activity{margin:14px 0 13px;padding:10px 11px;background:#0b192d99;border:1px solid #29415f;border-radius:12px}.activity .sectionlabel{margin-bottom:0}#message{font-size:11px;color:#d0e5fc;padding:4px 0 7px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.4}#progress{height:5px!important;background:#071225!important;margin-bottom:0!important;box-shadow:inset 0 1px 2px #000}#bar{background:linear-gradient(90deg,#4e91ff,#6ce4ff,#6af3bc)!important;box-shadow:0 0 9px #6ce4ff77}
.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:6px 0 14px}.stats div{position:relative;overflow:hidden;padding:9px 2px 8px;border:1px solid #4c7bac;border-radius:14px;text-align:center;font-size:9px;font-weight:750;letter-spacing:.25px;color:#addaff;background:radial-gradient(ellipse at 50% 0%,#438ed657,transparent 80%),linear-gradient(145deg,#244c7f,#142f56);box-shadow:inset 0 1px 0 #ffffff20,0 3px 0 #0b1930}.stats b{display:block;font-size:27px;line-height:1.16;color:#d5f1ff;letter-spacing:-.8px;font-weight:720;font-variant-numeric:tabular-nums;margin-bottom:3px}.stats div:nth-child(2){background:radial-gradient(ellipse at 50% 0%,#caa95233,transparent 80%),linear-gradient(145deg,#4b3c24,#292a2e);border-color:#8d713f;color:#f8d78c}.stats div:nth-child(2) b{color:#ffdc78}.stats div:nth-child(3){background:radial-gradient(ellipse at 50% 0%,#42bc9a33,transparent 80%),linear-gradient(145deg,#1b4f4b,#153137);border-color:#397c6e;color:#a5eed5}.stats div:nth-child(3) b{color:#7df2be}
.resultshead{margin:12px 0 9px}.resultshead:after{content:'';flex:1;height:1px;margin-left:7px;background:linear-gradient(90deg,#547da4,transparent)}#results:empty:after{content:'Hasil transaksi akan tampil di sini.';display:block;text-align:center;font-size:11px;color:#a3bedb;padding:15px 10px;border:1px dashed #3e5b7b;border-radius:12px}
.item{position:relative;padding:10px;margin-bottom:9px;border:1px solid #456487;border-radius:15px;background:radial-gradient(ellipse at 100% 0%,#386e9b26,transparent 70%),linear-gradient(150deg,#243c59,#182b45);box-shadow:inset 0 1px 0 #ffffff16,0 3px 0 #08162c,0 6px 12px #05102344}.itemtop{display:flex;justify-content:space-between;align-items:center;gap:7px}.itemtop span{font-size:10px;font-weight:750;color:#b8e8ff;letter-spacing:.6px;background:#2b5277;border:1px solid #4c7da2;padding:3px 7px;border-radius:7px}.itemtop b{font-size:20px;font-weight:720;letter-spacing:-.65px;color:#f5faff;font-variant-numeric:tabular-nums}.meta{font-size:11px;color:#aac3df;margin-top:3px;font-variant-numeric:tabular-nums}.ref{font:10px/1.45 ui-monospace,Consolas,monospace;color:#c8dff7;overflow-wrap:anywhere;user-select:text;margin:6px 0 7px;padding:7px 8px;border-radius:9px;border:1px solid #314c6b;background:#0e2037}.ref:before{content:'TRANSFER REF';display:block;font:650 9px/1.5 'Segoe UI',sans-serif;letter-spacing:.65px;color:#8eadce;margin-bottom:2px}
.status{display:flex;align-items:center;justify-content:center;gap:7px;padding:7px 10px;border-radius:11px;font-size:11px;font-weight:800;letter-spacing:.7px;border:1px solid #456484;background:#263c54;color:#c9d9ec;box-shadow:inset 0 1px 0 #ffffff18,0 6px 14px #00000020}.status:before{content:'';width:8px;height:8px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor}.pending{color:#ffe59a;background:linear-gradient(180deg,#6d5420 0%,#4a3715 52%,#2f2412 100%);border-color:#ffbf3a;box-shadow:inset 0 1px 0 #fff0c1,0 0 0 1px #8e6a22,0 8px 16px #ffbf3a1f}.approved{color:#cffff1;background:linear-gradient(180deg,#167a61 0%,#0f5c49 54%,#0a3b30 100%);border-color:#2de39b;box-shadow:inset 0 1px 0 #dffff6,0 0 0 1px #1b8c68,0 8px 16px #22d59b20}.rejected{color:#ffd5de;background:linear-gradient(180deg,#a83d61 0%,#842b4d 54%,#571a33 100%);border-color:#ff6f91;box-shadow:inset 0 1px 0 #ffe9ef,0 0 0 1px #bd496f,0 8px 16px #ff6f9124}.note{font-size:11px;color:#b3c9e2;line-height:1.5;margin-top:7px;overflow-wrap:anywhere}.line{border-top:1px solid #36516f;margin:7px 0}.foot{font-size:10px;color:#9fb8d5;text-align:center;line-height:1.5;margin-top:10px;padding:8px 0 1px;border-top:1px solid #314660}@media(prefers-reduced-motion:reduce){*{transition:none!important}}

/* Crystal Luxe — layered glass, luminous rims, and dimensional status tiles */
#panel{width:min(292px,calc(100vw - 12px));max-height:min(820px,calc(100vh - 10px));background:radial-gradient(ellipse at 108% 8%,#075f77 0%,transparent 41%),radial-gradient(ellipse at -10% 85%,#123d72 0%,transparent 45%),linear-gradient(145deg,#06253f,#041a2c 70%);border-color:#57cce5;box-shadow:inset 0 1px 0 #b4fbff55,0 0 0 1px #032238,0 6px 0 #021422,0 15px 48px #0008,0 0 20px #00d9ff24;scrollbar-color:#329fb8 #062237}
header{isolation:isolate;overflow:hidden;padding:16px 13px;background:radial-gradient(ellipse at 85% -30%,#0edbe6 0%,transparent 46%),linear-gradient(135deg,#154d79 0%,#08345a 43%,#05263b 100%);border-bottom:1px solid #66efff;box-shadow:0 3px 16px #00d9ff38}header:before{content:'';position:absolute;z-index:-1;pointer-events:none;width:240px;height:95px;right:-45px;top:-51px;border-radius:0 0 60% 60%;border-bottom:2px solid #60f6ff;background:linear-gradient(160deg,#09a3b255,#00d6e915);box-shadow:0 5px 22px #00e5ff99;transform:rotate(-24deg)}header strong{font-size:18px;font-weight:800;text-shadow:0 2px 4px #001726}header small{color:#8af2ff;letter-spacing:1.65px}.mark{background:linear-gradient(145deg,#fff 0%,#c0f9ff 18%,#19d6f1 47%,#0873c8 88%);border-color:#aefbff;box-shadow:inset 0 1px 2px white,0 3px 0 #006a9b,0 0 15px #00dbff88;color:#033154}#close{background:linear-gradient(#36758d,#0c354e);border-color:#91ddea;box-shadow:inset 0 1px 0 #d5ffff66,0 3px 5px #00121d;}
#bubble{background:radial-gradient(ellipse at 3% 0%,#1a90c0,transparent 70%),linear-gradient(145deg,#0a3659,#052134);border-color:#76efff;box-shadow:inset 0 1px 0 #d0ffff77,0 4px 0 #032137,0 8px 25px #001a3b66,0 0 16px #00ddff38}#bubble small{color:#98f4ff}
main{padding:10px}.formbox,.activity{position:relative;isolation:isolate;overflow:hidden;border:1px solid #65d4e5;border-radius:18px;background:radial-gradient(ellipse at 12% -15%,#2387a6a8,transparent 65%),linear-gradient(150deg,#0d3955,#072337 72%);box-shadow:inset 0 1px 0 #c5ffff88,inset 0 -1px 5px #07c5df33,0 5px 0 #031727,0 0 15px #00c8e721}.formbox{padding:12px}.formbox:after,.activity:after{content:'';position:absolute;z-index:-1;pointer-events:none;inset:0;background:linear-gradient(142deg,#a8edff19 0%,#8eeaff0d 25%,transparent 25%,transparent 72%,#0c99b71c 72%)}.formbox:before{content:'';position:absolute;bottom:0;right:0;width:100px;height:1px;background:#fff2b0;box-shadow:0 0 9px 2px #ffcb63;pointer-events:none}.sectionlabel{font-size:11px;font-weight:800;letter-spacing:.45px;color:#f3fbff;text-shadow:0 1px 3px #001c30;gap:6px}.sectionlabel .section-icon{width:15px;height:15px;color:#9eecff;flex:none;filter:drop-shadow(0 1px 2px #001923)}.sectionlabel .labeltext{display:flex;align-items:center;gap:6px}.sectionlabel em{font-size:9px;color:#dbfff1;border-color:#35e6b1;background:linear-gradient(145deg,#126e60,#063631);box-shadow:inset 0 1px 0 #a3ffde55,0 0 8px #00ea9c44;padding:4px 8px}.sectionlabel em:before{background:#52ffab;box-shadow:0 0 8px #00ff99}
label{color:#e7f7ff;font-weight:750;font-size:10px;letter-spacing:.25px}label svg{width:12px;height:12px;vertical-align:-2px;margin-right:4px;color:#8ce9ff}input{background:linear-gradient(165deg,#041c31,#082c42);border-color:#5097b4;box-shadow:inset 0 2px 5px #0007,inset 0 1px 0 #a5e8ff22,0 1px 0 #b3edff22;color:#fff;border-radius:12px}#uid{border-color:#69e9fc;box-shadow:inset 0 1px 8px #001a2b,0 0 0 1px #13c9e438,0 0 10px #00ddff45}input:focus{border-color:#a1ffff;box-shadow:0 0 0 2px #24d9ef30,0 0 14px #00cfff66}input::placeholder{color:#b1d2e5}.primary{border-radius:15px;background:linear-gradient(153deg,#f2ffff 0%,#86f6ff 13%,#00d6f4 41%,#087de9 79%,#1b51d8 100%);color:#04254b;border:1px solid #a7faff;box-shadow:inset 0 2px 1px #fff,inset 0 -2px 2px #8bf8ff,0 4px 0 #066bab,0 0 13px #00d9ff66;min-height:40px;font-size:12px;text-shadow:0 1px 0 #b3f5ff55}.mini,.secondary{background:linear-gradient(180deg,#316b85,#123a55 62%,#092d45);border-color:#6cb1c7;box-shadow:inset 0 1px 0 #b2ebff66,0 3px 0 #031d2e;color:#e8f7ff;border-radius:11px}.secondary{min-width:65px}.secondary svg{width:13px;height:13px}.secondary:disabled{opacity:.58}.activity{margin:14px 0;padding:11px}#message{color:#e9f7ff;font-size:11px}#progress{height:7px!important;border:1px solid #3e9db4;background:#031624!important}#bar{border-radius:8px;background:linear-gradient(90deg,#0088ff,#00dbff 44%,#00f9a0 90%,#d0ffe4)!important;box-shadow:inset 0 1px 1px #ffffffb0,0 0 10px #12ffc6!important}
.stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0 14px}.stats div,.stats div:nth-child(n){--light:#a2f5ff;--rim:#47d8ff;--mid:#006cca;--deep:#052b60;--glow:#008dff55;position:relative;isolation:isolate;overflow:hidden;min-width:0;padding:10px 5px 9px;border-radius:17px;border:1px solid var(--rim);background:radial-gradient(ellipse at 0% 0%,var(--rim),transparent 45%),radial-gradient(ellipse at 102% 112%,var(--rim),transparent 48%),linear-gradient(145deg,var(--mid),var(--deep) 65%);box-shadow:inset 0 1px 1px var(--light),inset 0 -2px 4px var(--rim),0 4px 0 var(--deep),0 6px 13px var(--glow);color:var(--light);font-size:10px;letter-spacing:.3px}.stats div:before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(136deg,#ffffff38 0%,#ffffff12 24%,transparent 24%,transparent 73%,#ffffff16 73%);pointer-events:none}.stats div:nth-child(2){--light:#fff2b4;--rim:#ffdc65;--mid:#a67314;--deep:#4c310b;--glow:#ffc43e44}.stats div:nth-child(3){--light:#c2ffe9;--rim:#27f4bd;--mid:#008f71;--deep:#034337;--glow:#00ed9b44}.stats div:nth-child(4){--light:#ffe5e9;--rim:#ff647e;--mid:#c52b49;--deep:#59122d;--glow:#ff315c44}.stats .stat-icon{display:block;width:23px;height:23px;margin:0 auto 3px;color:var(--light);filter:drop-shadow(0 2px 1px var(--deep)) drop-shadow(0 0 5px var(--rim))}.stats div b,.stats div:nth-child(n) b{color:var(--light);font-size:25px;font-weight:850;line-height:1.05;text-shadow:0 2px 2px var(--deep);margin:3px 0 5px}.stats .stat-label{display:inline-block;padding:3px 8px;max-width:100%;border:1px solid var(--rim);border-radius:20px;color:var(--light);background:linear-gradient(180deg,#ffffff20,#00000020);box-shadow:inset 0 1px 0 #ffffff33,0 2px 4px var(--deep);font-weight:800;white-space:nowrap}
.item{background:linear-gradient(145deg,#104360,#092739);border-color:#4185a0;box-shadow:inset 0 1px 0 #a5e9ff30,0 3px 0 #041a29,0 5px 12px #001c3266}.itemtop b{color:#f4fcff;text-shadow:0 2px 2px #001d2e}.ref{background:#062035;border-color:#2c5971}.status{min-height:30px;letter-spacing:.8px;font-weight:850;border-radius:11px;text-shadow:0 1px 1px #0007}.status.pending,.status.approved,.status.rejected{--edge:#ffcf54;--shine:#fff0aa;--upper:#a97113;--lower:#513209;--halo:#ffcf543d;color:var(--shine);background:linear-gradient(155deg,#ffffff35 0%,transparent 27%),radial-gradient(ellipse at 100% 100%,var(--upper),transparent 60%),linear-gradient(180deg,var(--upper),var(--lower));border-color:var(--edge);box-shadow:inset 0 1px 0 var(--shine),inset 0 -1px 3px var(--edge),0 2px 0 var(--lower),0 0 10px var(--halo)}.status.approved{--edge:#32ffb9;--shine:#d2ffed;--upper:#008b65;--lower:#034631;--halo:#00ffad38}.status.rejected{--edge:#ff6b80;--shine:#ffe1e6;--upper:#c32d4a;--lower:#63132b;--halo:#ff496044}.status.pending:before,.status.approved:before,.status.rejected:before{width:13px;height:13px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:var(--shine);color:var(--lower);box-shadow:0 0 6px var(--edge);font-size:10px;font-weight:900;line-height:1}.status.pending:before{content:'◷'}.status.approved:before{content:'✓'}.status.rejected:before{content:'×'}
#clear{width:100%;display:flex;align-items:center;justify-content:center;gap:7px;margin:10px 0 0;padding:8px 9px;color:#cbf5ff;background:linear-gradient(180deg,#205975,#10344c);border:1px solid #67b4cd;border-radius:11px;font-size:11px;font-weight:750;box-shadow:inset 0 1px 0 #b9f5ff55,0 3px 0 #041b2c}#clear:hover{filter:brightness(1.2)}#clear svg{width:14px;height:14px}.resultshead:after{background:linear-gradient(90deg,#50d6e6,transparent)}.foot{color:#90bdd0;border-top-color:#265168}

/* Full-card crystal colors, including reference, provider, amount and status. */
.tone-approved{--tone-edge:#3affb1;--tone-light:#e3fff0;--tone-mid:#078d51;--tone-deep:#033b24;--tone-dark:#052e20;--tone-glow:#00e98342}
.tone-pending{--tone-edge:#ffda58;--tone-light:#fff5c5;--tone-mid:#ac760b;--tone-deep:#523500;--tone-dark:#392600;--tone-glow:#ffc22945}
.tone-rejected{--tone-edge:#ff6377;--tone-light:#ffe7e9;--tone-mid:#bf2842;--tone-deep:#630e24;--tone-dark:#410b19;--tone-glow:#ff385047}
.item.tone-approved,.item.tone-pending,.item.tone-rejected,.refgroup.tone-approved,.refgroup.tone-pending,.refgroup.tone-rejected{isolation:isolate;overflow:hidden;position:relative;color:var(--tone-light);border:1px solid var(--tone-edge);background:radial-gradient(ellipse at 0% -12%,var(--tone-edge),transparent 48%),radial-gradient(ellipse at 108% 110%,var(--tone-mid),transparent 45%),linear-gradient(150deg,var(--tone-mid),var(--tone-deep) 55%,var(--tone-dark));box-shadow:inset 0 1px 1px var(--tone-light),inset 0 -2px 5px var(--tone-edge),0 4px 0 var(--tone-dark),0 7px 16px var(--tone-glow)}
.item[class*="tone-"]:before,.refgroup[class*="tone-"]:before{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(142deg,#ffffff26 0%,#ffffff0a 25%,transparent 25%,transparent 76%,#ffffff12 76%)}
.item[class*="tone-"] .itemtop span{background:linear-gradient(180deg,var(--tone-mid),var(--tone-deep));border-color:var(--tone-edge);color:var(--tone-light);text-shadow:0 1px 2px var(--tone-dark)}
.item[class*="tone-"] .itemtop b{color:#fff;text-shadow:0 2px 3px var(--tone-dark)}
.item[class*="tone-"] .meta,.item[class*="tone-"] .note,.refgroup[class*="tone-"] .note{color:var(--tone-light);text-shadow:0 1px 2px var(--tone-dark)}
.item[class*="tone-"] .ref,.refgroup[class*="tone-"] .ref{color:var(--tone-light);border-color:var(--tone-edge);background:linear-gradient(150deg,var(--tone-dark),var(--tone-deep));box-shadow:inset 0 1px 4px #0005}
.item[class*="tone-"] .ref:before,.refgroup[class*="tone-"] .ref:before{color:var(--tone-light)}
.item[class*="tone-"] .line,.refgroup[class*="tone-"] .line{border-color:var(--tone-edge);opacity:.6}
.item[class*="tone-"] .status,.refgroup[class*="tone-"] .status{color:var(--tone-light);border-color:var(--tone-edge);background:linear-gradient(165deg,#ffffff24,transparent 35%),linear-gradient(180deg,var(--tone-mid),var(--tone-deep));box-shadow:inset 0 1px 0 var(--tone-light),0 2px 0 var(--tone-dark),0 0 10px var(--tone-glow)}
.refgroup{margin-top:8px}.refgroup[class*="tone-"]{padding:9px;border-radius:12px;margin-bottom:10px}.refgroup[class*="tone-"] .line{display:none}
#clear{margin:0 0 12px;min-height:34px;background:linear-gradient(165deg,#347a95,#123e58 63%,#09283e);border-color:#82e7f6;box-shadow:inset 0 1px 0 #d3faff77,0 3px 0 #021726,0 0 9px #16c9ed22}

.provider-menu{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:0 0 12px}.provider-menu button{padding:10px 5px;border:1px solid #427b9b;border-radius:12px;background:linear-gradient(155deg,#164564,#092439);color:#a9d9ee;box-shadow:inset 0 1px 0 #b3f8ff44,0 3px 0 #031727;text-align:center;font-weight:800;letter-spacing:.5px}.provider-menu small{display:block;font-size:9px;font-weight:600;letter-spacing:.3px;margin-top:3px}.provider-menu button[aria-pressed="true"]{color:#052b44;border-color:#d2ffff;background:linear-gradient(150deg,#c5ffff,#38d7f7 45%,#328bf0);box-shadow:inset 0 1px 0 #fff,0 3px 0 #07579a,0 0 13px #38d7f755}.ref.order-ref:before{content:'ORDER LIT / REF'}

.provider-menu{gap:8px;margin:0 0 10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.provider-menu button{position:relative;min-width:0;min-height:58px;padding:6px 6px 5px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border-radius:12px;background:linear-gradient(155deg,#143b56,#061e30 78%);border:1px solid #3f7896;box-shadow:inset 0 1px 0 #c0efff44,0 3px 0 #021728,0 6px 12px #0004;overflow:hidden}
.provider-menu .provider-logo{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:center;gap:5px;width:100%;max-width:122px;height:29px;border-radius:10px;overflow:hidden;pointer-events:none;background:radial-gradient(ellipse at 12% 0%,#2189da 0%,transparent 64%),linear-gradient(145deg,#123f85,#07193c 56%,#0868ba);border:1px solid #4dbaef;box-shadow:inset 0 1px 2px #ddffff8a,inset 0 -2px 5px #11b7ff5e,0 3px 7px #00132d;color:#fff;line-height:1;letter-spacing:.45px;font-size:14px;font-weight:850;text-shadow:0 2px 2px #0009}
.provider-menu .provider-logo:before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(140deg,#b9fbff5c,transparent 34%,transparent 63%,#4bddff80 92%);pointer-events:none}
.provider-menu .provider-logo svg{width:16px;height:16px;flex:none;filter:drop-shadow(0 1px 2px #001b35)}
.provider-menu .provider-logo.gold{color:#ffe36b;text-shadow:0 1px 0 #986200,0 0 8px #ffd54566}
.provider-menu small{font-size:8px;margin:0;color:#a0cadd;line-height:1.1;font-weight:650;letter-spacing:.7px}
.provider-menu button[aria-pressed="true"]{color:#c9ffff;background:radial-gradient(ellipse at 50% 0%,#1768a0,#0b324f 80%);border-color:#9bf6ff;box-shadow:inset 0 1px 0 #d7ffffb0,0 3px 0 #07538e,0 0 10px #38d7f755}
.provider-menu button[aria-pressed="true"] .provider-logo{border-color:#a7f9ff;box-shadow:inset 0 1px 2px #ddffff9a,inset 0 -2px 5px #11b7ff5e,0 0 8px #17d3ff44}
.provider-menu button[aria-pressed="true"] small{color:#d7f8ff}.provider-menu button:not(:disabled):hover{filter:brightness(1.13)}
</style><button id="bubble" aria-label="Buka Withdraw Monitor"><span class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M3 7h16a2 2 0 0 1 2 2v2h-5a2 2 0 0 0 0 4h5"/><path d="M16 13h.01"/></svg></span><span class="bubbletext"><strong>WD MONITOR</strong><small>Background mode</small></span><i></i></button><section id="panel"><header id="drag"><div class="headbrand"><span class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M3 7h16a2 2 0 0 1 2 2v2h-5a2 2 0 0 0 0 4h5"/><path d="M16 13h.01"/></svg></span><div><strong>Withdraw Monitor</strong><small>V2.6 · CRYSTAL COMPACT</small></div></div><button id="close" title="Tutup" aria-label="Tutup">−</button></header><main>
  <button id="clear" type="button" title="Reset User ID, tanggal, hasil dan progres"><svg class="" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V3h8v3m3 0-1 15H6L5 6m5 4v7m4-7v7"/></svg> BERSIHKAN SEMUA</button>
  <div class="provider-menu" role="group" aria-label="Pilih provider"><button id="mode-v2mih" type="button" aria-pressed="true" aria-label="V2MIH - Leonpay"><span class="provider-logo gold"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3H4v5m11-5h5v5M4 16v5h5m11-5v5h-5"/><path d="M8 8h3v3H8zm5 5h3v3h-3z" stroke-width="1.4"/></svg><span>V2MIH</span></span><small>LEONPAY</small></button><button id="mode-xpay" type="button" aria-pressed="false" aria-label="X-PAY - M2QRIS"><span class="provider-logo"><span>X-PAY</span></span><small>M2QRIS</small></button></div>
  <div class="formbox"><div class="sectionlabel"><span class="labeltext"><svg class="section-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><span id="search-title">PENCARIAN V2MIH</span></span> <em>BACKGROUND</em></div>
  <label for="uid"><svg class="" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>USER ID</label><input id="uid" placeholder="Tempel User ID di sini" autocomplete="off" spellcheck="false">
  <div class="pair"><div><label for="start"><svg class="" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>TANGGAL MULAI</label><input id="start" type="date"></div><div><label for="end"><svg class="" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>TANGGAL AKHIR</label><input id="end" type="date"></div></div>
  <div class="actions shortcuts"><button class="mini" id="today">Hari ini</button><button class="mini" id="yesterday">Kemarin</button></div>
  <div class="actions"><button class="primary" id="check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg> CEK WITHDRAW</button><button class="secondary" id="stop" disabled><svg class="" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg> Stop</button></div></div>
  <div class="activity"><div class="sectionlabel"><span class="labeltext"><svg class="section-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 5 9 5 9-5"/></svg>PROGRES PENGECEKAN</span></div><div id="message" role="status" aria-live="polite">Masukkan User ID dan pilih tanggal transaksi.</div><div id="progress" style="height:5px;background:#ffffff15;border-radius:8px;overflow:hidden;margin-bottom:8px"><div id="bar" style="height:100%;width:0%;background:linear-gradient(90deg,#8070ff,#57e3ad);transition:width .2s"></div></div></div>
  <div class="sectionlabel"><span class="labeltext"><svg class="section-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20v-6m5 6V8m5 12V3m5 17V11" stroke-width="3"/></svg>RINGKASAN TRANSAKSI</span></div><div class="stats"><div><svg class="stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v5c0 4 16 4 16 0V5M4 10v5c0 4 16 4 16 0v-5M4 15v4c0 4 16 4 16 0v-4"/></svg><b id="total">0</b><span id="total-label" class="stat-label">WD V2MIH</span></div><div><svg class="stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12M6 21h12M7 3v4c0 3 5 5 5 5s5-2 5-5V3M7 21v-4c0-3 5-5 5-5s5 2 5 5v4"/></svg><b id="pending">0</b><span class="stat-label">PENDING</span></div><div><svg class="stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l8 4v6c0 5-8 10-8 10S4 17 4 12V6l8-4z"/><path d="m8 12 3 3 5-6"/></svg><b id="approved">0</b><span class="stat-label">APPROVED</span></div><div><svg class="stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/></svg><b id="rejected">0</b><span class="stat-label">REJECTED</span></div></div>
  <div class="sectionlabel resultshead"><span class="labeltext"><svg class="section-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8"/></svg>DETAIL WITHDRAW</span></div><div id="results"></div><div class="foot">Hanya baca data • Tidak melakukan approve atau transfer.</div></main></section>`;
  const $s=id=>shadow.getElementById(id), bubble=$s('bubble'),panel=$s('panel');
  let rows=[],jobId=null,zoneTab=null,workerTab=null,idleXpayTab=null,leonOpened=false,mode='v2mih';
  function setMode(m){mode=m==='xpay'?'xpay':'v2mih';for(const k of ['v2mih','xpay'])$s('mode-'+k).setAttribute('aria-pressed',String(mode===k));$s('total-label').textContent='WD '+modeLabel(mode);$s('search-title').textContent='PENCARIAN '+modeLabel(mode);$s('mode-xpay').title='M2QRIS • Refresh otomatis 60 detik saat idle';}
  for(const k of ['v2mih','xpay'])$s('mode-'+k).onclick=()=>{if(jobId||mode===k)return;setMode(k);rows=[];render(null);$s('bar').style.width='0%';report('Mode '+modeLabel(mode)+' siap. Masukkan User ID dan pilih tanggal.');};
  function report(s){$s('message').textContent=s;}
  function day(s){$s('start').value=s;$s('end').value=s;}
  day(today());
  $s('today').onclick=()=>day(today());$s('yesterday').onclick=()=>{const d=new Date(today()+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);day(d.toISOString().slice(0,10));};
  function place(x,y){if(!Number.isFinite(x)||!Number.isFinite(y))return;const r=host.getBoundingClientRect();host.style.left=Math.max(4,Math.min(x,innerWidth-r.width-4))+'px';host.style.top=Math.max(4,Math.min(y,innerHeight-r.height-4))+'px';host.style.right='auto';host.style.bottom='auto';}
  function clamp(){const r=host.getBoundingClientRect();place(r.left,r.top);}
  try{const p=JSON.parse(localStorage.getItem(POS));if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))place(p.x,p.y);}catch{}
  let moved=false;
  function draggable(el){let start=null;el.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('#close'))return;moved=false;const r=host.getBoundingClientRect();start={x:e.clientX,y:e.clientY,left:r.left,top:r.top};el.setPointerCapture(e.pointerId);});el.addEventListener('pointermove',e=>{if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.hypot(dx,dy)>4)moved=true;if(moved)place(start.left+dx,start.top+dy);});const end=()=>{if(start&&moved){const r=host.getBoundingClientRect();try{localStorage.setItem(POS,JSON.stringify({x:r.left,y:r.top}));}catch{}}start=null;};el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);}
  draggable(bubble);draggable($s('drag'));bubble.onclick=()=>{if(moved){moved=false;return;}bubble.classList.add('hide');panel.classList.add('open');clamp();$s('uid').focus();};$s('close').onclick=()=>{panel.classList.remove('open');bubble.classList.remove('hide');clamp();};window.addEventListener('resize',clamp);
  function render(j){
    const result=j?.results||{}, refs=[...new Set(rows.flatMap(r=>selectedRefs(r,mode)))];
    $s('total').textContent=refs.length;$s('pending').textContent=Object.values(result).filter(x=>x.status==='PENDING').length;$s('approved').textContent=Object.values(result).filter(x=>x.status==='APPROVED').length;$s('rejected').textContent=Object.values(result).filter(x=>x.status==='REJECTED').length;
    $s('results').innerHTML=rows.map(r=>{
      const eligible=providerMode(r.provider)===mode, rowRefs=selectedRefs(r,mode);
      const verified=['PENDING','APPROVED','REJECTED'];
      const states=eligible?rowRefs.map(ref=>result[ref]?.status||'MENUNGGU CEK'):[];
      const uniform=states.length>0&&verified.includes(states[0])&&states.every(v=>v===states[0]);
      const tone=uniform?' tone-'+states[0].toLowerCase():'';
      const detail=eligible&&rowRefs.length?rowRefs.map(ref=>{
        const data=result[ref],status=data?.status||'MENUNGGU CEK',cls=verified.includes(status)?status.toLowerCase():'';
        const groupTone=!uniform&&cls?' tone-'+cls:'';
        return `<div class="refgroup${groupTone}"><div class="line"></div><div class="ref${mode==='xpay'?' order-ref':''}">${esc(ref)}</div><span class="status ${cls}">${esc(status)}</span>${data?.note?`<div class="note">${esc(data.note)}</div>`:''}</div>`;
      }).join(''):`<div class="note">${eligible?(mode==='xpay'?'Order LIT kosong atau tidak valid • tidak dikirim ke M2QRIS.':'WD kosong / tidak memiliki b2c • tidak dikirim ke Leonpay.'):'Provider tidak sesuai dengan menu aktif.'}</div>`;
      return `<article class="item${tone}"><div class="itemtop"><span>${esc(r.provider)}</span><b>${esc(r.amount)}</b></div><div class="meta">${esc(r.time)}</div>${detail}</article>`;
    }).join('');
  }
  function controls(active){$s('check').disabled=active;$s('stop').disabled=!active;for(const k of ['uid','start','end','today','yesterday','mode-v2mih','mode-xpay'])$s(k).disabled=active;}
  function onJob(j){
    if(!j||j.id!==jobId)return;
    rows=j.rows||[];render(j);report(j.message||'Menunggu pencarian…');
    const n=Object.keys(j.results||{}).length,total=j.refs?.length||0;
    $s('bar').style.width=(j.state==='done'?100:total?35+Math.round(65*n/total):j.state==='zoneRunning'?15:5)+'%';
    if(Date.now()-(j.updated||j.created)>120000&&!['done','cancelled','paused','zonePaused'].includes(j.state))report((j.message||'Menunggu…')+'\nBelum ada pembaruan selama 2 menit. Periksa apakah tab latar belakang meminta login atau dibekukan browser.');
    if(j.state==='leonQueued'&&!leonOpened){
      leonOpened=true;
      try{if(j.mode==='xpay'&&idleXpayTab){try{idleXpayTab.close?.();}catch{}idleXpayTab=null;}workerTab=GM_openInTab((j.mode==='xpay'?XPAY_URL:LEON)+'#wd-monitor='+encodeURIComponent(j.id),{active:false,insert:true,setParent:true});}
      catch(e){leonOpened=false;report('Gagal membuka tab provider: '+e.message+'. Tekan Stop dan coba lagi.');}
    }
    if(['done','cancelled'].includes(j.state)){
      controls(false);
      if(j.state==='done'&&j.mode==='xpay'&&workerTab){idleXpayTab=workerTab;workerTab=null;}
      if(j.state==='done'&&j.refs.length&&Object.keys(j.results).length===j.refs.length&&Object.values(j.results).every(x=>['PENDING','APPROVED','REJECTED'].includes(x.status))){for(const tab of [zoneTab,workerTab])try{tab?.close?.();}catch{}}
      if(j.state==='done'&&j.refs.length){const count=Object.keys(j.results).length,verified=Object.values(j.results).filter(x=>['PENDING','APPROVED','REJECTED'].includes(x.status)).length;report('Selesai • '+count+'/'+j.refs.length+' percobaan cek; '+verified+' status terverifikasi.'+(verified<count?'\nSebagian belum terverifikasi. Periksa kembali referensi terkait.':'')+(j.mode==='xpay'?'\nM2QRIS • Auto refresh kembali aktif.':''));}
      jobId=null;GM_deleteValue(KEY);
    }
  }
  GM_addValueChangeListener(KEY,(_k,_old,j)=>onJob(j));
  $s('stop').onclick=()=>{
    if(jobId){const j=readJob();const id=jobId;jobId=null;if(j?.id===id){GM_setValue(KEY,{...j,state:'cancelled',message:'Pengecekan dihentikan.'});GM_deleteValue(KEY);}}
    for(const tab of [zoneTab,workerTab])if(tab?.close)try{tab.close();}catch{}
    controls(false);report('Pengecekan dihentikan.');
  };
  $s('clear').onclick=()=>{
    if(jobId){$s('stop').onclick();}
    else {for(const tab of [zoneTab,workerTab])if(tab?.close)try{tab.close();}catch{}}
    rows=[];zoneTab=null;workerTab=null;leonOpened=false;
    $s('uid').value='';day(today());render(null);controls(false);
    $s('bar').style.width='0%';report('Semua hasil dibersihkan. Masukkan User ID baru.');
    panel.scrollTop=0;$s('uid').focus();
  };
  function start(){
    if(jobId)return;const user=$s('uid').value.trim(),a=$s('start').value,b=$s('end').value;
    if(!user||!a||!b||a>b){report('Isi User ID dan rentang tanggal yang benar.');return;}
    const other=readJob();if(other&&!['done','cancelled'].includes(other.state)&&Date.now()-other.created<3600000){report('Ada pengecekan aktif. Selesaikan di tab Chatgacor asal, atau muat ulang tab tersebut untuk melanjutkan.');return;}
    controls(true);rows=[];render(null);$s('bar').style.width='0%';leonOpened=false;zoneTab=null;workerTab=null;
    const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);jobId=id;
    try{
      GM_setValue(KEY,{id,user,mode,start:a,end:b,rows:[],refs:[],results:{},state:'zoneQueued',created:Date.now(),owner:owner,updated:Date.now(),message:'Zonamain • membuka tab latar belakang… Pastikan kedua situs sudah login.'});
      zoneTab=GM_openInTab(ZONE_URL+'#wd-monitor='+encodeURIComponent(id),{active:false,insert:true,setParent:true});
      report('Zonamain • mengatur tanggal dan mencari User ID di latar belakang…');
    }catch(e){jobId=null;GM_deleteValue(KEY);controls(false);report(e.message);}
  }
  const owner=sessionStorage.getItem('wd-monitor-chat-owner')||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  sessionStorage.setItem('wd-monitor-chat-owner',owner);
  const existing=readJob();
  if(existing?.owner===owner&&!['done','cancelled'].includes(existing.state)&&Date.now()-existing.created<3600000){
    jobId=existing.id;setMode(existing.mode);$s('uid').value=existing.user;$s('start').value=existing.start;$s('end').value=existing.end;controls(true);onJob(existing);
  }
  const poll=setInterval(()=>{if(jobId)onJob(readJob());},1500);
  $s('check').onclick=start;$s('uid').addEventListener('keydown',e=>{if(e.key==='Enter')start();});
  chatHost=host;
  return host;
  }
  // SPA entry may be /, /app/3, a chat list, or a different chat ID.
  // The userscript is injected on the whole Chatgacor host, but the bubble
  // is only visible on chat pages. Workers on the other hosts are unchanged.
  let lastMountError = '';
  function syncChat(){
    if(!document.body)return;
    const allowed = CHAT_ROUTE.test(location.pathname) || CHAT_ROUTE.test(location.hash.split('?')[0]);
    if(!allowed){if(chatHost)chatHost.style.setProperty('display','none','important');return;}
    try {
      const h=chatHost||mountChat();
      if(!h)return;
      if(!h.isConnected)document.body.append(h);
      h.style.setProperty('display','block','important');
      lastMountError='';
    } catch(e) {
      const message=String(e?.message||e);
      if(message!==lastMountError)console.error('[WD Monitor V2.6] Bubble gagal dibuat:',e);
      lastMountError=message;
      if(!chatHost)document.getElementById('wd-monitor-host')?.remove();
    }
  }
  syncChat();setInterval(syncChat,500);
  window.addEventListener('popstate',syncChat);
  window.addEventListener('hashchange',syncChat);
  window.addEventListener('pageshow',syncChat);
})();
