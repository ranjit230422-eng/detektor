// ==UserScript==
// @name         ChatGacor · Cek Bank Withdraw
// @namespace    local.chatgacor.withdraw
// @version      14.0.0
// @description  Refresh dashboard agen, buka Transaksi Baru > Withdraw, cari Bank Asal dan siapkan PK gangguan dan offline.
// @match        https://app.chatgacor.com/*
// @match        https://agwl2.suksesbogil.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @run-at       document-idle
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  const origin = 'https://agwl2.suksesbogil.com';
  const queue = origin + '/index.php';
  const active = origin + '/agen_activebank.php';
  const clean = s => String(s || '').trim().replace(/\s+/g, ' ');
  const key = s => clean(s).toLowerCase().replace(/[\s_:-]/g, '');
  const fail = message => { throw new Error(message); };

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const timing = Object.freeze({poll:150, menuPause:100, queueStable:350, queueMin:700, statusStable:300, emptyStable:5000, emptyMin:12000});
  const prefix = 'cg-bank-v14:';
  const jobKey = token => prefix + token;
  function job(token) {
    const value = GM_getValue(jobKey(token), null);
    return value && value.until > Date.now() ? value : null;
  }
  function update(token, changes) {
    const previous = job(token);
    if (!previous) return false;
    GM_setValue(jobKey(token), {...previous, ...changes});
    return true;
  }
  function visible(el) { return !!el?.getClientRects().length && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden'; }
  const cellText = c => c?.innerText || c?.textContent || '';
  const normId = v => clean(String(v ?? '').replace(/[\u200B-\u200D\uFEFF]/g,'')).toLowerCase();
  function header(v) {
    const k = key(v).replace(/[^\p{L}\p{N}]/gu,'');
    if (['userid','username','iduser','playerid','memberid','idplayer','idmember','loginid','user','player','member'].includes(k)) return 'id';
    if (['bankasal','asalbank','sourcebank','bankorigin'].includes(k)) return 'bank';
    return '';
  }
  // Expand rowspan and colspan so Bank Asal is read from the correct column.
  function* tableRows(table) {
    let carry = [];
    for (const row of table.rows) {
      const cells = [...row.cells], grid = [], next = [];
      for (let i=0;i<carry.length;i++) if(carry[i]?.remaining>0) {
        grid[i]=carry[i].cell;
        if(carry[i].remaining>1)next[i]={cell:carry[i].cell,remaining:carry[i].remaining-1};
      }
      let pos=0;
      for (const cell of cells) {
        const width=cell.colSpan||1;
        while(Array.from({length:width},(_,i)=>grid[pos+i]).some(Boolean))pos++;
        for(let i=0;i<width;i++,pos++) {
          grid[pos]=cell;
          if(cell.rowSpan>1)next[pos]={cell,remaining:cell.rowSpan-1};
        }
      }
      carry=next;
      if(visible(row) && !cells.some(c=>c.querySelector('table')))yield {row,cells,grid};
    }
  }
  function matchesId(cell, target) {
    if (!cell) return false;
    const equal = v => normId(v).replace(/^(?:user\s*id|username|id\s*user)\s*:\s*/,'') === target;
    const values=[cellText(cell),cell.textContent,cell.dataset.userid,cell.dataset.userId,...cellText(cell).split(/\r?\n/)];
    for(const el of cell.querySelectorAll('a,span,strong,b,code,input,[data-userid],[data-user-id]')){
      values.push(cellText(el),el.dataset.userid,el.dataset.userId,el.getAttribute('value'));
    }
    return values.some(equal);
  }
  function bankName(raw) {
    const parts=String(raw||'').split(',');
    if(parts.length<2)return '';
    const name=clean(parts[0]).replace(/^bank asal\s*:\s*/i,'').toUpperCase();
    return /^[\p{L}\p{N}][\p{L}\p{N} ._&()/-]{0,59}$/u.test(name) && !/^(BANK ASAL|NULL|NONE|N\/A|TIDAK ADA)$/i.test(name)?name:'';
  }
  function queueBank(id,page=document) {
    const target=normId(id), banks=new Set();
    let recognized=false, found=0, empty=0;
    for(const table of page.querySelectorAll('table')){
      if(!visible(table))continue;
      let uid=-1, bank=-1;
      for(const {row,cells,grid} of tableRows(table)){
        const h=Array.from(grid,c=>header(cellText(c)));
        if(h.includes('id') && h.includes('bank')){uid=h.indexOf('id');bank=h.indexOf('bank');recognized=true;continue;}
        const labeled=role=>cells.find(c=>[c.dataset.title,c.dataset.label,c.getAttribute('data-column'),c.getAttribute('aria-label')].some(v=>header(v)===role));
        const idCell=labeled('id')||grid[uid], bankCell=labeled('bank')||grid[bank];
        if(!idCell||!bankCell||idCell===bankCell)continue;
        recognized=true;
        if(!matchesId(idCell,target) && normId(row.dataset.userid||row.dataset.userId)!==target)continue;
        found++;
        const value=bankName(cellText(bankCell));
        if(value)banks.add(value);else empty++;
      }
    }
    if(banks.size>1)return {recognized,found,issue:'UserId memiliki beberapa Bank Asal berbeda dalam antrean. Periksa transaksi secara manual.'};
    if(banks.size===1 && !empty)return {recognized,found,bank:[...banks][0]};
    if(found)return {recognized,found,issue:'UserId ada di antrean, tetapi Bank Asal belum dapat dibaca secara lengkap.'};
    return {recognized,found,issue:recognized?'UserId tidak ditemukan pada halaman antrean yang terbaca.':'Kolom UserId dan Bank Asal belum ditemukan pada halaman antrean.'};
  }
  function makePK(bank,state) {
    if(state==='Gangguan') return `Mohon maaf bosku, untuk saat ini layanan bank ${bank} sedang mengalami gangguan, untuk Penarikan Dana anda akan kami proses apabila bank telah normal kembali ya bossku, Terima kasih`;
    if(state!=='Offline') return '';
    if(/^(?:BANK)?MANDIRI$/i.test(String(bank).replace(/[^\p{L}\p{N}]/gu,''))) return 'Mohon maaf bosku, untuk saat ini BANK MANDIRI telah OFFLINE mulai pukul 23:00 WIB - 03:00 WIB Setiap hari. Withdraw anda akan kami proses apabila bank telah kembali online ya bosku. Terima kasih';
    return `Mohon maaf bosku, untuk saat ini layanan bank ${bank} sedang Offline, untuk Penarikan Dana anda akan kami proses apabila bank telah Online kembali ya bossku, Terima kasih`;
  }
  // Read the main page and same-origin, visible embedded frames. No login or
  // transaction controls are touched; only the two navigation labels are clicked.
  function documents(root=document) {
    const out=[], seen=new Set();
    function visit(doc){
      if(!doc || seen.has(doc))return;
      seen.add(doc);out.push(doc);
      for(const frame of doc.querySelectorAll('iframe,frame')){
        try{if(visible(frame) && frame.contentDocument)visit(frame.contentDocument);}catch{}
      }
    }
    visit(root);return out;
  }
  function menuLabel(v){
    return clean(v).replace(/^[\s▸▾▼►▶+]+/u,'')
      .replace(/\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\]|\s+\d+)\s*$/u,'')
      .replace(/[▸▾▼►▶+]+$/u,'').trim().toLowerCase();
  }
  function menuControl(name,docs=documents()){
    const wanted=name.toLowerCase(), choices=new Map();
    const selector='a,button,[role=button],[role=tab],[onclick],[aria-controls],input[type=button],summary';
    for(const doc of docs){
      for(const el of doc.querySelectorAll(selector)){
        if(!visible(el) || el.disabled || el.getAttribute('aria-disabled')==='true')continue;
        const labels=[cellText(el),el.value,el.getAttribute('aria-label'),el.title];
        // Some menus append a count as a separate span without a space.
        if(!labels.some(v=>menuLabel(v)===wanted)){
          // Only clone a plausible menu candidate with a counter.
          if(!labels.some(v=>clean(v).toLowerCase().includes(wanted)))continue;
          const noBadge=el.cloneNode(true);
          for(const badge of noBadge.querySelectorAll('.badge,.counter,.count,.label,[data-count]'))badge.remove();
          if(menuLabel(noBadge.textContent)!==wanted)continue;
        }
        if(el.tagName==='A'){
          const href=el.getAttribute('href');
          if(href && !href.startsWith('#') && !/^javascript:/i.test(href)){
            let url;try{url=new URL(href,doc.baseURI);}catch{continue;}
            if(url.origin!==origin)continue;
          }
        }
        let score=2;
        if(el.matches('a,button,[role=button],[role=tab]'))score+=3;
        if(el.closest('nav,aside,.sidebar,.menu,[role=navigation]'))score+=2;
        if(el.matches('a[href*="agen_playermoneyx"]') && wanted==='withdraw'){
          const u=new URL(el.href,doc.baseURI);
          if(u.searchParams.get('action')==='2')score+=4;
          else continue;
        }
        choices.set(el,score);
      }
    }
    // Some older dashboards use a clickable list item instead of a link.
    if(!choices.size)for(const doc of docs)for(const el of doc.querySelectorAll('li,span,div,td')){
      if(!visible(el) || el.children.length>2 || menuLabel(cellText(el))!==wanted)continue;
      if(el.closest('table') && !el.closest('nav,.menu,.sidebar,[role=navigation]'))continue;
      const clickable=el.closest(selector) || (el.ownerDocument.defaultView.getComputedStyle(el).cursor==='pointer'?el:null);
      if(clickable && visible(clickable))choices.set(clickable,1);
    }
    const ordered=[...choices].sort((a,b)=>b[1]-a[1]);
    if(!ordered.length)return {issue:'Menu '+name+' belum ditemukan.'};
    const best=ordered.filter(x=>x[1]===ordered[0][1]);
    if(best.length!==1)return {issue:'Ada beberapa menu '+name+'; tujuan belum dapat dipastikan.'};
    return {el:best[0][0]};
  }
  function clickMenu(el){
    // Keep navigation inside the worker tab, while preserving named-frame links.
    if(el.tagName==='A' && el.target.toLowerCase()==='_blank')el.target='_self';
    el.click();
  }
  function queueAcross(id,docs){
    const eligible=docs.filter(doc=>{
      const url=new URL(doc.URL);
      return url.origin===origin && (url.pathname!=='/agen_playermoneyx.php' || url.searchParams.get('action')==='2');
    });
    const results=eligible.map(doc=>queueBank(id,doc));
    const found=results.filter(r=>r.found);
    const names=new Set(found.map(r=>r.bank).filter(Boolean));
    if(names.size>1 || found.some(r=>!r.bank))return {recognized:true,found:found.length,issue:found.find(r=>!r.bank)?.issue||'Ada beberapa Bank Asal berbeda. Periksa antrean secara manual.'};
    if(names.size===1)return {recognized:true,found:found.length,bank:[...names][0]};
    const recognized=results.some(r=>r.recognized);
    return {recognized,found:0,issue:recognized?'UserId tidak ditemukan pada halaman antrean Withdraw yang terbaca.':'Menunggu tabel UserId dan Bank Asal pada antrean Withdraw.'};
  }
  async function worker(token) {
    const start=Date.now();
    let lastError='Halaman agen belum siap.', stable='', stableSince=0, clickedTab=false, stageSeen='', stageSince=Date.now();
    while(Date.now()-start<90000){
      const j=job(token);if(!j||j.done)return;
      if(stageSeen!==j.stage){stageSeen=j.stage;stageSince=Date.now();stable='';stableSince=0;}
      if(j.stage==='refresh'){
        if(location.pathname!=='/index.php')fail('Dashboard index.php tidak terbuka. Pastikan panel agen sudah login.');
        // Persist the next stage BEFORE reloading: exactly one explicit refresh.
        if(update(token,{stage:'menu-new',note:'Refresh dashboard · Menunggu menu Transaksi Baru…'}))location.reload();
        return;
      }
      const docs=documents();
      const busy=docs.some(doc=>[...doc.querySelectorAll('[aria-busy=true],.dataTables_processing')].some(visible));
      if(j.stage==='menu-new' || j.stage==='menu-withdraw'){
        const isNew=j.stage==='menu-new';
        const name=isNew?'Transaksi Baru':'Withdraw';
        const result=menuControl(name,docs);
        lastError=result.issue||'Menunggu menu '+name+' siap…';
        if(result.el && !busy){
          const next=isNew?'menu-withdraw':'queue';
          const note=isNew?'Transaksi Baru diklik · Mencari menu Withdraw…':'Withdraw diklik · Membaca antrean UserId dan Bank Asal…';
          if(!update(token,{stage:next,note}))return;
          clickMenu(result.el);
          await delay(timing.menuPause);continue;
        }
      }else if(j.stage==='queue'){
        const r=queueAcross(j.id,docs);
        lastError=r.issue||'Menunggu tabel antrean stabil…';
        const stamp=r.bank?'bank:'+r.bank:r.recognized?'no:'+r.issue:'';
        if(busy || !stamp){stable='';stableSince=0;}
        else if(stamp!==stable){stable=stamp;stableSince=Date.now();}
        else if(r.bank && Date.now()-stableSince>=timing.queueStable && Date.now()-stageSince>=timing.queueMin){
          if(update(token,{stage:'withdraw',bank:r.bank,note:'UserId ditemukan di antrean\nBank Asal: '+r.bank+'\nMembuka Active Bank · Withdraw…'}))location.assign(active+'#cek-bank='+token);
          return;
        }else if(!r.bank && Date.now()-stableSince>=timing.emptyStable && Date.now()-stageSince>=timing.emptyMin){
          update(token,{done:true,note:r.issue});return;
        }
      }else if(j.stage==='withdraw'){
        if(location.pathname!=='/agen_activebank.php')fail('Halaman Active Bank tidak terbuka. Periksa sesi agen.');
        try{
          const r=withdraw(document,j.bank);
          const stamp=r.state+r.detail;
          if(busy){stable='';stableSince=0;}
          else if(stamp!==stable){stable=stamp;stableSince=Date.now();}
          else if(Date.now()-stableSince>=timing.statusStable){
            update(token,{done:true,state:r.state,detail:r.detail,pk:makePK(j.bank,r.state),note:'UserId ditemukan di antrean\n'+j.bank+' · '+r.state+'\n'+r.detail});return;
          }
        }catch(e){lastError=e.message;stable='';stableSince=0;}
        if(!clickedTab && !stable){
          const tabs=[...document.querySelectorAll('[role=tab],a[data-toggle=tab],a[data-bs-toggle=tab],a[href^="#"]')].filter(el=>visible(el)&&section(el.textContent)==='withdraw');
          if(tabs.length===1){clickedTab=true;tabs[0].click();}
        }
      }else fail('Tahap pencarian tidak dikenali.');
      const labels={'menu-new':'Dashboard direfresh · Transaksi Baru','menu-withdraw':'Transaksi Baru · Menunggu Withdraw','queue':'Withdraw · Mencari UserId dalam antrean'};
      const note=(j.bank?'Bank Asal: '+j.bank+'\nMemeriksa Active Bank · Withdraw…':labels[j.stage]||'Membuka dashboard agen…')+'\n'+lastError;
      if(j.note!==note)update(token,{note});
      await delay(timing.poll);
    }
    fail(lastError+' Waktu pemeriksaan habis.');
  }
  const section = s => {
    const m = clean(s).match(/^(?:(?:status|bank|daftar bank)\s+)?(withdraw(?:al)?|deposit)(?:\s+bank)?\s*:?$/i);
    return m ? (m[1].toLowerCase().startsWith('withdraw') ? 'withdraw' : 'deposit') : '';
  };
  function flag(cell) {
    if (!cell) return null;
    const parse = v => {const k = key(v); return ['on','1','true'].includes(k) ? true : ['off','0','false'].includes(k) ? false : null;};
    const box = cell.querySelector('input[type=checkbox]');
    const radio = cell.querySelector('input[type=radio]:checked');
    const option = cell.querySelector('select')?.selectedOptions[0];
    const control = cell.querySelector('[aria-checked],[aria-pressed]');
    if (box) return box.checked;
    if (radio || option) {
      const el = radio || option;
      for (const value of [el.textContent,...Array.from(el.labels || [],l=>l.textContent),el.value]) {const p=parse(value); if (p!==null) return p;}
      return null;
    }
    if (control) {const p=parse(control.getAttribute('aria-checked') ?? control.getAttribute('aria-pressed')); if (p!==null) return p;}
    for (const value of [cell.innerText,cell.textContent,cell.dataset.state,cell.dataset.status]) {const p=parse(value); if (p!==null) return p;}
    const found = new Set();
    for (const el of cell.querySelectorAll('img,button,input[type=button],span,a,[title],[aria-label],[data-state],[data-status]')) {
      if (!visible(el)) continue;
      const imageName = el.getAttribute('src')?.split(/[?#]/)[0].split('/').pop()?.replace(/\.[a-z0-9]+$/i,'');
      for (const value of [el.innerText,el.value,el.getAttribute('alt'),el.title,el.getAttribute('aria-label'),el.dataset.state,el.dataset.status,imageName]) {const p=parse(value); if (p!==null) found.add(p);}
    }
    return found.size===1 ? [...found][0] : null;
  }
  function classify(d,t) {
    if (d === true && t === false) return 'Online';
    if (d === true && t === true) return 'Gangguan';
    if (d === false && t === false) return 'Offline';
    return 'Belum diketahui';
  }
  function withdraw(page, bank) {
    const marks = [...page.querySelectorAll('h1,h2,h3,h4,h5,h6,legend,caption,strong,b,div,span,p,td,th,label,a')]
      .filter(el => el.textContent.length < 50 && section(el.textContent));
    const matches = new Map();
    let found = false;
    const normBank = v => key(v).replace(/[^\p{L}\p{N}]/gu,'');
    const head = c => key(c?.innerText || c?.textContent).replace(/[↑↓▲▼▾▴*]/g,'');
    for (const table of page.querySelectorAll('table')) {
      if (!visible(table)) continue;
      let area = '', cols = null, groups = [], carry = [];
      for (const mark of marks) {
        if (visible(mark) && !mark.closest('nav,[role=tablist],a,button') && !table.contains(mark) && (mark.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)) area = section(mark.textContent);
      }
      const pane = table.closest('[role=tabpanel],.tab-pane');
      if (pane) {
        const tab = [...page.querySelectorAll('[role=tab],a[href^="#"]')].find(el=>pane.id && (el.getAttribute('aria-controls')===pane.id || el.getAttribute('href')==='#'+pane.id));
        area = section(tab?.textContent) || section(pane.id) || area;
      }
      area = section(table.caption?.textContent) || area;
      for (const row of table.rows) {
        const cells = [...row.cells];
        if (!visible(row) || cells.some(c=>c.querySelector('table'))) continue;
        const grid = [], next = [];
        for (let i=0;i<carry.length;i++) if (carry[i]?.remaining>0) {grid[i]=carry[i].cell; if(carry[i].remaining>1) next[i]={cell:carry[i].cell,remaining:carry[i].remaining-1};}
        let pos=0;
        for (const c of cells) {
          while(grid[pos]) pos++;
          for (let k=0;k<c.colSpan;k++,pos++) {grid[pos]=c;if(c.rowSpan>1)next[pos]={cell:c,remaining:c.rowSpan-1};}
        }
        carry=next;
        const labels=Array.from(grid,head);
        const sections=Array.from(grid,c=>section(c?.innerText || c?.textContent));
        if (cells.length===1 && section(cells[0].textContent)) {area=section(cells[0].textContent);groups=[];cols=null;continue;}
        if (sections.some(Boolean) && !labels.includes('defaultbank') && !labels.includes('troublebank')) {groups=sections;cols=null;continue;}
        if (labels.includes('defaultbank') && labels.includes('troublebank')) {
          const allowed = i => groups.some(Boolean) ? groups[i]==='withdraw' : area==='withdraw';
          const d=labels.findIndex((v,i)=>v==='defaultbank' && allowed(i));
          const t=labels.findIndex((v,i)=>v==='troublebank' && allowed(i));
          let n=labels.findIndex((v,i)=>['namabank','bank'].includes(v) && allowed(i));
          if(n<0)n=labels.findIndex(v=>['namabank','bank'].includes(v));
          cols = d>=0 && t>=0 && n>=0 ? [n,d,t] : null;
          if(cols)found=true;
          continue;
        }
        if (!cols || normBank(grid[cols[0]]?.innerText || grid[cols[0]]?.textContent)!==normBank(bank)) continue;
        const d=flag(grid[cols[1]]), t=flag(grid[cols[2]]);
        const display=v=>v===true?'ON':v===false?'OFF':'?';
        const detail='Default Bank '+display(d)+' · Trouble Bank '+display(t);
        if(d===null || t===null)fail(bank+' ditemukan di Withdraw. '+detail+' (nilai belum terbaca).');
        matches.set(detail,{state:classify(d,t),detail});
      }
    }
    if(!found)fail('Tabel Withdraw dengan kolom Nama Bank, Default Bank dan Trouble Bank belum terbaca.');
    if(!matches.size)fail(bank+' tidak ditemukan di daftar Withdraw.');
    if(matches.size!==1)fail('Ada beberapa status Withdraw berbeda untuk '+bank+'.');
    return matches.values().next().value;
  }

  if (location.origin === origin) {
    const marker = location.hash.match(/^#cek-bank=([a-f0-9-]{36})$/);
    const token = marker?.[1] || sessionStorage.getItem(prefix+'tab');
    if (!token || !job(token)) return;
    sessionStorage.setItem(prefix+'tab',token);
    worker(token).catch(error => update(token,{done:true,note:error.message}));
    return;
  }
  for (const k of GM_listValues()) if (k.startsWith(prefix) && !job(k.slice(prefix.length))) GM_deleteValue(k);
  const host = document.createElement('div');
  const ui = host.attachShadow({mode:'closed'});
  ui.innerHTML = `<style>
  :host{all:initial;position:fixed;right:18px;bottom:20px;z-index:2147483600;font:13px/1.5 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#e7eefb;color-scheme:dark;isolation:isolate}
  *{box-sizing:border-box}button,input,textarea{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #5eead4;outline-offset:3px}[hidden]{display:none!important}
  form{width:min(390px,calc(100vw - 28px));max-height:calc(100vh - 80px);overflow:auto;overscroll-behavior:contain;margin:0 0 10px;padding:0;background:linear-gradient(155deg,#121f34,#0a1221 68%);border:1px solid #32435b;border-radius:23px;box-shadow:0 24px 70px #0009,0 0 26px #0d94882b;color:#e7eefb;scrollbar-width:thin;scrollbar-color:#40556c transparent}
  .head{position:relative;padding:21px 18px 18px;background:radial-gradient(ellipse at 85% 0%,#227f8066,transparent 70%),linear-gradient(120deg,#172d47,#0f373d);border-bottom:1px solid #ffffff19;display:flex;align-items:center;gap:12px}.mark{display:grid;place-items:center;width:46px;height:46px;flex:none;border-radius:15px;background:linear-gradient(135deg,#94f9d7,#21a8a0);color:#07363d;box-shadow:0 5px 20px #2dd4bf40}.mark svg{width:26px;height:26px}h3{font-size:20px;letter-spacing:-.6px;margin:0;color:#f4f9ff;line-height:1.2}.sub{display:block;color:#a4e7df;font-size:10px;font-weight:700;letter-spacing:1.7px;margin-top:6px}.head .min{margin-left:auto;background:#ffffff0f;border:1px solid #ffffff26;border-radius:10px;color:#d9f3f1;font-size:22px;width:32px;height:32px;line-height:1}
  .body{padding:17px}.eyebrow{color:#78d8ca;font-size:10px;letter-spacing:1.5px;font-weight:800;margin-bottom:6px}.hint{color:#a4b5cc;font-size:12px;margin:0 0 15px}label{display:block;font-size:12px;font-weight:700;color:#d7e5f8}.inputwrap{position:relative;margin-top:6px;margin-bottom:11px}.inputwrap svg{position:absolute;left:13px;top:13px;width:19px;height:19px;color:#7c95b1;pointer-events:none}input{display:block;width:100%;height:46px;border:1px solid #40546e;border-radius:12px;padding:10px 12px 10px 42px;background:#f5faff!important;color:#10263b!important;-webkit-text-fill-color:#10263b!important;caret-color:#10263b!important;font-size:15px;font-weight:650;opacity:1!important;color-scheme:light}input::placeholder{color:#60748a!important;-webkit-text-fill-color:#60748a!important;opacity:1}input::selection{color:white;background:#146963}input:-webkit-autofill{-webkit-text-fill-color:#10263b!important;box-shadow:0 0 0 1000px #f5faff inset}
  button[type=submit]{width:100%;border:0;border-radius:12px;padding:13px 10px;background:linear-gradient(105deg,#6ee7c5,#29b6ba);color:#082c35;font-weight:800;box-shadow:0 6px 18px #0d94883b;display:flex;align-items:center;justify-content:center;gap:8px}button[type=submit] svg{width:18px;height:18px}button[type=submit]:hover,.copy:hover{filter:brightness(1.08)}button[type=submit]:active,.copy:active{transform:translateY(1px)}
  .jobid{color:#acc1db;font-size:11px;overflow-wrap:anywhere;margin:13px 0 5px}.progress{height:3px;border-radius:8px;background:#26374c;overflow:hidden;margin-top:11px}.progress:after{content:'';display:block;width:38%;height:100%;border-radius:8px;background:linear-gradient(90deg,#2dd4bf,#a7f3d0);animation:scan 1.5s ease-in-out infinite alternate}@keyframes scan{from{transform:translateX(-10%)}to{transform:translateX(170%)}}
  output{white-space:pre-line;display:block;margin-top:10px;overflow-wrap:anywhere;padding:12px 13px;border-radius:12px;background:#17253a;border:1px solid #30435c;color:#d4e3f8;line-height:1.6;font-size:12px}output:empty{display:none}.result{--accent:#a5b4c7;margin-top:12px;padding:15px;border:1px solid #40516a;border-radius:16px;background:#17253a;color:var(--accent)}.result[data-state=Online]{--accent:#6ee7a6;background:linear-gradient(135deg,#103c30,#112b28);border-color:#27764e}.result[data-state=Gangguan]{--accent:#fde68a;background:linear-gradient(135deg,#453715,#302819);border-color:#8c6926}.result[data-state=Offline]{--accent:#fda4af;background:linear-gradient(135deg,#492532,#311d2a);border-color:#984454}.resulttop{display:flex;align-items:center;justify-content:space-between;gap:8px}.bankname{font-size:24px;line-height:1.2;font-weight:850;letter-spacing:-.6px;overflow-wrap:anywhere;min-width:0}.statepill{border:1px solid currentColor;border-radius:20px;padding:5px 8px;white-space:nowrap;font-size:10px;font-weight:800;letter-spacing:.5px}.flags{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}.flag{padding:9px 10px;background:#0002;border:1px solid #ffffff12;border-radius:10px;color:#e6edf9;font-size:11px}.flag b{display:block;font-size:14px;color:var(--accent);margin-top:2px}.result small{display:block;color:#d1dfed;margin-top:10px;font-size:11px}
  .pk{margin-top:13px;padding:13px;background:#19273a;border:1px solid #40526a;border-radius:15px}.pk[data-state=Offline]{border-color:#844352}.pk[data-state=Gangguan]{border-color:#7e6634}.pktitle{display:flex;align-items:center;gap:7px;color:#f1f6ff;font-size:13px;font-weight:750}.pktitle svg{width:17px;height:17px;color:#77e1d3}.pk textarea{display:block;width:100%;height:145px;min-height:110px;resize:vertical;background:#101a2b!important;color:#e7eefb!important;-webkit-text-fill-color:#e7eefb!important;border:1px solid #3a4c66;border-radius:10px;padding:11px;margin:9px 0;line-height:1.6;font-size:12px}.copy{width:100%;padding:11px;border:0;background:linear-gradient(110deg,#d9fff1,#81e6d9);color:#103b42;border-radius:10px;font-weight:800}.pk small{display:block;color:#aebed3;margin-top:8px;font-size:11px}.actions{margin-top:8px}.actions button{width:100%;border:1px solid #50627b;padding:9px;border-radius:10px;background:#1c2a3c;color:#e0e8f7;font-weight:650}.legend{border-top:1px solid #ffffff15;padding-top:12px;margin-top:16px;display:flex;justify-content:space-between;color:#b4c5d9;font-size:11px;gap:5px}.legend b{font-weight:600}.dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:4px}.online{background:#4ade80}.trouble{background:#facc15}.offline{background:#fb7185}
  .bubble{display:flex;align-items:center;gap:10px;float:right;padding:11px 17px 11px 11px;border:1px solid #77e7d360;background:linear-gradient(120deg,#183649,#123b42);color:#f1fffb;border-radius:50px;box-shadow:0 10px 30px #0006,0 0 24px #14b8a62b;touch-action:none;user-select:none;cursor:grab;font-weight:750}.bubble:active{cursor:grabbing}.bubbleicon{display:grid;place-items:center;background:#7ce6cf;color:#0b4145;width:30px;height:30px;border-radius:50%;font-size:18px}.bubble small{display:block;text-align:left;color:#a5ded8;font-size:9px;letter-spacing:1px;font-weight:650}.bubble[data-running=true]{box-shadow:0 0 0 4px #5eead43d,0 10px 30px #0006}.bubble[data-running=true] .bubbleicon{animation:pulse 1.4s infinite}@keyframes pulse{50%{opacity:.55}}@media(prefers-reduced-motion:reduce){*,*::after{animation:none!important}}
  /* V13 — Aurora Titanium / layered depth, no external assets */
  :host{font:13px/1.5 'Segoe UI',system-ui,sans-serif;color:#eaf1ff;color-scheme:dark}
  form{width:min(404px,calc(100vw - 24px));max-height:calc(100vh - 86px);max-height:calc(100dvh - 86px);border:1px solid #667b98;border-radius:26px;background:radial-gradient(ellipse at 96% 2%,#23597955,transparent 36%),radial-gradient(ellipse at 0% 75%,#234b6b36,transparent 47%),linear-gradient(155deg,#26374e 0%,#101c30 22%,#0a1221 68%,#18273b 100%);box-shadow:inset 0 2px 1px #ffffff30,inset 0 0 0 3px #0b1325,0 5px 0 #080e19,0 8px 0 #24344a,0 22px 38px #0008,0 40px 90px #0008,0 0 32px #45c5e51a;scrollbar-color:#6e89a5 #152236;scrollbar-width:thin;margin-bottom:15px}
  .head{isolation:isolate;overflow:hidden;min-height:104px;padding:19px 17px;gap:13px;border-bottom:1px solid #7894b44d;background:radial-gradient(ellipse at 25% -50%,#8dc4e557,transparent 65%),radial-gradient(ellipse at 100% 100%,#0a90893d,transparent 65%),linear-gradient(150deg,#344960,#14283f 53%,#112b3a);box-shadow:inset 0 1px 0 #fff3,0 8px 25px #0004}
  .head:before{content:'';position:absolute;z-index:-1;inset:0;background:repeating-linear-gradient(125deg,transparent 0 22px,#ffffff07 23px 24px,transparent 25px 48px);mask-image:linear-gradient(90deg,transparent,#000)}
  .head:after{content:'';height:2px;position:absolute;bottom:0;left:8%;right:8%;background:linear-gradient(90deg,transparent,#78e6dc99,#e7cb8caa,transparent)}
  .mark{width:56px;height:56px;border-radius:18px;border:1px solid #fff1c2;background:linear-gradient(145deg,#fff9dc 0%,#f1d699 27%,#b08442 75%,#e8c781 100%);color:#3a2914;box-shadow:inset 0 2px 1px #fff9,inset 0 -4px 6px #69441666,0 4px 0 #765a33,0 9px 15px #0008,0 0 22px #f5d79430;transform:rotate(-5deg)}
  .mark svg{width:29px;height:29px;filter:drop-shadow(0 1px 0 #fff6);transform:rotate(5deg)}
  h3{font-size:24px;font-weight:800;letter-spacing:-.9px;text-shadow:0 2px 3px #0008;color:#f7fbff}.sub{font-size:9px;letter-spacing:1.65px;color:#e6cf99;margin-top:5px}.edition{display:flex;align-items:center;gap:5px;font-size:9px;letter-spacing:1.3px;color:#91aeca;font-weight:700;margin-top:5px}.edition i{width:6px;height:6px;background:#e8cd8d;border-radius:50%;box-shadow:0 0 10px #edce8c}
  .head .min{flex:none;width:33px;height:33px;background:linear-gradient(145deg,#4a5f77,#202d43);border:1px solid #7389a2;border-radius:11px;color:#edf7ff;box-shadow:inset 0 1px 0 #fff3,0 3px 0 #0b1425,0 5px 8px #0006}.head .min:active{transform:translateY(2px);box-shadow:inset 0 1px 3px #0007}
  .body{padding:18px 16px 16px}.eyebrow{display:flex;align-items:center;gap:8px;color:#e9d2a0;font-size:10px;letter-spacing:1.65px}.eyebrow:before{content:'';width:18px;height:3px;border-radius:4px;background:linear-gradient(90deg,#a67d43,#fff0b6);box-shadow:0 0 9px #dfb97060}.hint{color:#b4c4d7;margin:0 0 16px;font-size:12px}label{color:#dce9f8;letter-spacing:.2px}
  .inputwrap{margin:7px 0 13px}.inputwrap svg{color:#506784;top:15px;left:14px}input{height:49px;border:1px solid #c6d7e7;border-radius:13px;background:linear-gradient(#dfe8f3,#fff 55%)!important;color:#101d2e!important;-webkit-text-fill-color:#101d2e!important;caret-color:#101d2e!important;box-shadow:inset 0 3px 6px #283d5930,0 1px 0 #ffffff40;font-size:15px}input::placeholder{color:#556b82!important;-webkit-text-fill-color:#556b82!important}input:focus{outline:2px solid #62d9d2;outline-offset:2px}
  button[type=submit],.copy{position:relative;overflow:hidden;isolation:isolate;transition:filter .18s,transform .18s,box-shadow .18s;border:1px solid #a7f7e4;background:linear-gradient(180deg,#c0fbea 0%,#6ee3ce 42%,#30adab 100%);color:#092e35;text-shadow:0 1px 0 #fff5;border-radius:13px;box-shadow:inset 0 2px 0 #fff8,inset 0 -2px 3px #08656933,0 4px 0 #126e71,0 8px 13px #0006,0 0 19px #45c7bd22;font-weight:800;min-height:44px}button[type=submit]:after,.copy:after{content:'';position:absolute;z-index:-1;inset:0 0 51%;background:linear-gradient(90deg,transparent,#fff3,transparent);pointer-events:none}button[type=submit]:hover,.copy:hover{filter:brightness(1.09);transform:translateY(-1px)}button[type=submit]:active,.copy:active{transform:translateY(3px);box-shadow:inset 0 2px 4px #0003,0 1px 0 #126e71}
  .jobid{padding:6px 8px;margin-top:15px;border-left:2px solid #a9d1e7;background:#ffffff08;border-radius:3px;color:#c6d7eb}.progress{height:6px;margin:14px 0 4px;background:#080f1d;box-shadow:inset 0 1px 4px #000a;border:1px solid #435a72}.progress:after{background:linear-gradient(90deg,#329c9e,#a5ffe8,#e7cb8c);box-shadow:0 0 10px #5eead4}
  output{margin-top:13px;padding:11px 12px 11px 15px;border:1px solid #4a617d;border-left:3px solid #80b3d0;border-radius:11px;background:linear-gradient(155deg,#293b51,#182437);box-shadow:inset 0 1px 0 #ffffff17,0 3px 7px #0003;color:#dce9f8}
  .result{position:relative;isolation:isolate;overflow:hidden;margin-top:14px;padding:15px;border-radius:18px;border:1px solid #8398ad;background:linear-gradient(145deg,#354357,#172335);box-shadow:inset 0 1px 0 #ffffff50,inset 0 -2px 8px #0003,0 4px 0 #070e18,0 11px 17px #0005}.result:before{content:'WITHDRAW  /  BANK STATUS';display:block;letter-spacing:1.6px;font-size:9px;font-weight:800;color:var(--accent);margin-bottom:10px}.result:after{content:'';position:absolute;z-index:-1;inset:0;background:radial-gradient(ellipse at 100% 0%,#ffffff18,transparent 66%);pointer-events:none}.result[data-state=Online]{--accent:#88ffc0;background:linear-gradient(140deg,#28694a,#12382d 53%,#0e2928);border-color:#62c490;box-shadow:inset 0 1px 0 #ccffe166,0 4px 0 #09271b,0 10px 23px #0006,0 0 18px #53e39625}.result[data-state=Gangguan]{--accent:#ffe18a;background:linear-gradient(140deg,#745b29,#403319 53%,#30271e);border-color:#cfaa57;box-shadow:inset 0 1px 0 #fff1b766,0 4px 0 #241b0d,0 10px 23px #0006,0 0 18px #ffcf5725}.result[data-state=Offline]{--accent:#ffb0b5;background:linear-gradient(140deg,#793d50,#48283b 53%,#321f30);border-color:#d47a8c;box-shadow:inset 0 1px 0 #ffd4dc66,0 4px 0 #2b1320,0 10px 23px #0006,0 0 18px #ff829c25}
  .bankname{font-size:27px;font-weight:850;letter-spacing:-.8px;text-shadow:0 2px 3px #0007}.statepill{display:flex;align-items:center;gap:5px;color:var(--accent);border:1px solid currentColor;background:#070e1955;border-radius:30px;padding:6px 8px;box-shadow:inset 0 1px 4px #0005,0 1px 0 #fff2;letter-spacing:.65px;white-space:normal;overflow-wrap:anywhere;max-width:48%}.statepill:before{content:'';flex:none;width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 9px currentColor}.flags{gap:9px;margin-top:14px}.flag{background:linear-gradient(155deg,#ffffff15,#0003);border:1px solid #ffffff30;border-radius:12px;padding:10px;box-shadow:inset 0 1px 0 #fff2,0 3px 6px #0004}.flag b{font-size:19px;letter-spacing:.6px;text-shadow:0 2px 4px #0007}.result small{font-size:10px;color:#e0e9f4;margin-top:12px}
  .pk{margin-top:17px;padding:14px;background:linear-gradient(145deg,#2d3d54,#172338 70%);border:1px solid #657e99;border-radius:17px;box-shadow:inset 0 1px 0 #ffffff28,0 4px 0 #0a1321,0 9px 15px #0004}.pk[data-state=Offline]{border-color:#a86577}.pk[data-state=Gangguan]{border-color:#b29657}.pktitle{font-size:13px;letter-spacing:.3px}.pktitle svg{width:19px;height:19px;color:#e8ce91;filter:drop-shadow(0 1px 1px #0008)}.pk textarea{height:150px;min-height:110px;border:1px solid #536a85;background:linear-gradient(160deg,#0b1424,#15243a)!important;color:#f0f5ff!important;-webkit-text-fill-color:#f0f5ff!important;box-shadow:inset 0 2px 8px #0006,0 1px 0 #ffffff19;border-radius:12px;padding:11px;font-size:12px;line-height:1.65;margin:11px 0 12px}.copy{background:linear-gradient(180deg,#fff6d9,#e9cd8c 48%,#b88b48);color:#382810;border-color:#ffebbc;box-shadow:inset 0 2px 0 #fff8,0 4px 0 #76552d,0 8px 13px #0006}.copy:active{box-shadow:inset 0 2px 4px #0003,0 1px 0 #76552d}.pk small{margin-top:13px;color:#c5d1e2}.actions{margin-top:13px}.actions button{border:1px solid #5c728c;background:linear-gradient(#34465e,#1b293d);box-shadow:inset 0 1px 0 #fff2,0 2px 0 #080f1c}.legend{margin-top:19px;padding-top:13px;border-top-color:#7287a13b;font-size:10px;color:#c5d5e7}.legend b{display:flex;align-items:center;gap:3px;font-weight:650}.dot{width:8px;height:8px;box-shadow:0 0 9px currentColor}.online{color:#4ade80}.trouble{color:#facc15}.offline{color:#fb7185}
  .bubble{gap:12px;padding:9px 20px 9px 9px;background:linear-gradient(180deg,#415976 0%,#20384d 48%,#13273a 100%);border:1px solid #9bafc4;border-radius:50px;box-shadow:inset 0 2px 0 #ffffff45,inset 0 -2px 0 #0004,0 4px 0 #080f1b,0 6px 0 #33465b,0 12px 23px #0008,0 0 24px #65d8d929;color:#f5f9ff;letter-spacing:.2px;font-weight:800}.bubbleicon{width:39px;height:39px;border:1px solid #fff0bf;background:linear-gradient(145deg,#fff9dd,#ebcc86 55%,#b18649);color:#4b3519;box-shadow:inset 0 2px 0 #fff8,0 3px 0 #74532d,0 5px 9px #0005}.bubbleicon svg{width:22px;height:22px;filter:drop-shadow(0 1px 0 #fff5)}.bubble small{color:#e4cc99;font-size:8px;letter-spacing:1.3px;margin-top:2px}.bubble:hover{filter:brightness(1.09)}.bubble[data-running=true]{box-shadow:inset 0 2px 0 #fff3,0 4px 0 #08121e,0 10px 25px #0007,0 0 0 3px #65e7d74d,0 0 28px #65e7d74d}
  @media(max-width:420px){.head{padding:15px 12px;gap:10px}.mark{width:45px;height:45px}h3{font-size:21px}.sub{letter-spacing:1px}.body{padding:15px 12px}.bankname{font-size:24px}.result{padding:12px}.legend{gap:4px}}
  /* V14 — compact 3D layout; retain readable input and copy controls. */
  :host{font:12px/1.4 'Segoe UI',system-ui,sans-serif;right:14px;bottom:16px}
  form{width:min(285px,calc(100vw - 20px));max-height:calc(100vh - 62px);max-height:calc(100dvh - 62px);border-radius:19px;margin-bottom:8px}
  .head{min-height:0;padding:11px 10px;gap:9px}.mark{width:35px;height:35px;border-radius:11px}.mark svg{width:21px;height:21px}h3{font-size:18px;letter-spacing:-.4px}.sub{font-size:8px;letter-spacing:.7px;margin-top:3px}.edition{font-size:8px;letter-spacing:.5px;margin-top:3px}.head .min{width:27px;height:27px;font-size:19px;border-radius:8px}
  .body{padding:10px 11px 11px}.eyebrow,.hint{display:none}label{font-size:11px}.inputwrap{margin:4px 0 8px}.inputwrap svg{left:10px;top:10px;width:15px;height:15px}input{height:36px;padding:7px 9px 7px 31px;border-radius:9px;font-size:13px}
  button[type=submit],.copy{min-height:33px;padding:7px 8px;border-radius:9px;font-size:12px}button[type=submit] svg{width:15px;height:15px}
  .jobid{margin:9px 0 3px;padding:3px 6px;font-size:10px}.progress{height:4px;margin:8px 0 2px}output{margin-top:7px;padding:6px 8px;font-size:11px;line-height:1.35;border-radius:8px}
  .result{margin-top:8px;padding:9px;border-radius:12px}.result:before{font-size:8px;margin-bottom:5px;letter-spacing:1px}.bankname{font-size:20px;letter-spacing:-.4px}.statepill{font-size:9px;padding:3px 5px;letter-spacing:.25px}.flags{gap:6px;margin:6px 0}.flag{padding:5px 7px;border-radius:8px;font-size:10px}.flag b{font-size:15px}.result small{font-size:9px}
  .pk{margin-top:9px;padding:8px;border-radius:11px}.pktitle{font-size:11px;gap:5px}.pktitle svg{width:15px;height:15px}.pk textarea{height:89px;min-height:60px;margin:6px 0;padding:7px;font-size:11px;line-height:1.4;border-radius:8px}.pknote{font-size:9px;margin-top:5px}.actions{margin-top:5px}.cancel{font-size:11px;padding:5px 8px}.legend{margin-top:8px;padding-top:6px;gap:5px;font-size:9px}.dot{width:6px;height:6px}
  .bubble{gap:7px;padding:5px 12px 5px 6px;font-size:12px}.bubbleicon{width:28px;height:28px}.bubbleicon svg{width:17px;height:17px}.bubble small{font-size:7px;letter-spacing:.5px;margin-top:1px}
  @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
  </style><form hidden><header class="head"><span class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h18L12 3 3 9zm2 3v6m5-6v6m4-6v6m5-6v6M3 21h18"/></svg></span><div><h3>Bank Monitor</h3><span class="sub">WITHDRAW CONTROL · V14</span><span class="edition"><i></i> TITANIUM MINI · TURBO</span></div><button type="button" class="min" aria-label="Minimalkan">−</button></header><div class="body"><div class="eyebrow">PENCARIAN ANTREAN</div><p class="hint">Cek Bank Asal dan status Withdraw secara otomatis.</p><label for="uid">UserId</label><div class="inputwrap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg><input id="uid" required autocomplete="off" placeholder="Tempel UserId di sini"></div><button type="submit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg> Cari &amp; cek bank</button><div class="jobid" hidden></div><div class="progress" hidden aria-label="Sedang mencari"></div><output aria-live="polite"></output><section class="result" hidden aria-live="polite"><div class="resulttop"><div class="bankname"></div><span class="statepill"></span></div><div class="flags"><div class="flag">Default Bank<b class="defaultflag"></b></div><div class="flag">Trouble Bank<b class="troubleflag"></b></div></div><small>Status berdasarkan panel agen · Withdraw</small></section><section class="pk" hidden><label class="pktitle" for="pktext"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 4h16v13H9l-5 4V4zM8 9h8m-8 4h5"/></svg><span class="pklabel">PK Otomatis</span></label><textarea id="pktext" readonly></textarea><button type="button" class="copy">Salin PK</button><small class="pknote">Periksa UserId dan isi PK sebelum mengirim ke chat.</small></section><div class="actions"><button type="button" class="cancel" hidden>Batalkan pencarian</button></div><div class="legend"><b><i class="dot online"></i>Online</b><b><i class="dot trouble"></i>Gangguan</b><b><i class="dot offline"></i>Offline</b></div></div></form><button class="bubble" type="button" title="Klik untuk mencari. Geser untuk memindahkan." aria-expanded="false"><span class="bubbleicon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h18L12 3 3 9zm2 3v6m5-6v6m4-6v6m5-6v6M3 21h18"/></svg></span><span>Cek Bank<small>WITHDRAW MONITOR</small></span></button>`;
  const form = ui.querySelector('form'), input = ui.querySelector('input'), output = ui.querySelector('output');
  const toggle = ui.querySelector('.bubble');
  const positionKey = 'cek-bank-bubble-position';
  let position = GM_getValue(positionKey,null), drag = null, suppressClick = false;
  function place() {
    if (!host.isConnected || !Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return;
    const rect = host.getBoundingClientRect();
    const x = Math.max(0,Math.min(position.x,window.innerWidth-rect.width));
    const y = Math.max(0,Math.min(position.y,window.innerHeight-rect.height));
    Object.assign(host.style,{left:x+'px',top:y+'px',right:'auto',bottom:'auto'});
  }
  toggle.addEventListener('pointerdown',e => {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick = false;
    const rect = host.getBoundingClientRect();
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,moved:false};
    toggle.setPointerCapture(e.pointerId);
  });
  toggle.addEventListener('pointermove',e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy) < 5) return;
    drag.moved = true;
    position = {x:drag.left+dx,y:drag.top+dy}; place();
  });
  function finishDrag(e) {
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.moved) {
      const rect = host.getBoundingClientRect();
      position = {x:rect.left,y:rect.top}; GM_setValue(positionKey,position);
      suppressClick = true;
    }
    drag = null;
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) toggle.addEventListener(type,finishDrag);
  window.addEventListener('resize',place);
  new ResizeObserver(place).observe(host);
  const cancelButton=ui.querySelector('.cancel'), pkPanel=ui.querySelector('.pk'), pkText=ui.querySelector('textarea'), copyButton=ui.querySelector('.copy'), jobId=ui.querySelector('.jobid');
  const resultPanel=ui.querySelector('.result'), progress=ui.querySelector('.progress');
  function clearPK(){pkPanel.hidden=true;pkText.value='';copyButton.textContent='Salin PK';delete pkPanel.dataset.state;resultPanel.hidden=true;delete resultPanel.dataset.state;}
  function renderResult(j){
    if(!j.state || !j.bank){output.textContent=j.note;return;}
    output.textContent='UserId ditemukan di antrean · Bank Asal berhasil dibaca.';
    resultPanel.dataset.state=j.state;resultPanel.hidden=false;
    ui.querySelector('.bankname').textContent=j.bank;
    ui.querySelector('.statepill').textContent=j.state.toUpperCase();
    const flags=String(j.detail||'').match(/Default Bank (ON|OFF) · Trouble Bank (ON|OFF)/);
    ui.querySelector('.defaultflag').textContent=flags?.[1]||'—';
    ui.querySelector('.troubleflag').textContent=flags?.[2]||'—';
    if(j.pk){
      pkPanel.dataset.state=j.state;pkText.value=j.pk;pkPanel.hidden=false;
      ui.querySelector('.pklabel').textContent='PK '+j.state+' · '+j.bank;
      ui.querySelector('.pknote').textContent=j.state==='Offline' && /^(?:BANK)?MANDIRI$/i.test(j.bank.replace(/[^\p{L}\p{N}]/gu,''))?'Pastikan jadwal 23:00–03:00 WIB masih berlaku sebelum mengirim PK.':'Periksa UserId dan isi PK sebelum mengirim ke chat.';
    }
  }
  copyButton.onclick=()=>{if(!pkText.value)return;try{GM_setClipboard(pkText.value,'text');copyButton.textContent='PK disalin';}catch{pkText.focus();pkText.select();copyButton.textContent='Tekan Ctrl+C';}};
  const clientKey=prefix+'current-job';
  let token=sessionStorage.getItem(clientKey),tab,poll,listener;
  function unwatch(){clearInterval(poll);if(listener!==undefined){try{GM_removeValueChangeListener(listener);}catch{}listener=undefined;}}
  function stop() {
    unwatch();
    if(token)GM_deleteValue(jobKey(token));
    if(tab && !tab.closed){try{tab.close();}catch{}}
    sessionStorage.removeItem(clientKey);token=null;tab=null;
    cancelButton.hidden=true;toggle.dataset.running='false';progress.hidden=true;
  }
  // SPA navigation is not a cancellation. Reattach the same UI if ChatGacor
  // replaces the DOM. On a full reload, resume the existing GM job.
  function route(){
    if(/^\/app\/3\/my-chats(?:\/|$)/.test(location.pathname)){
      if(!host.isConnected && document.body)document.body.append(host);
    }else if(host.isConnected)host.remove();
  }
  route();setInterval(route,500);
  toggle.onclick=event=>{
    if(suppressClick && event.detail){suppressClick=false;return;}
    form.hidden=!form.hidden;toggle.setAttribute('aria-expanded',String(!form.hidden));
    if(!form.hidden)input.focus();
  };
  ui.querySelector('.min').onclick=()=>{form.hidden=true;toggle.setAttribute('aria-expanded','false');};
  function watch(){
    unwatch();toggle.dataset.running='true';cancelButton.hidden=false;progress.hidden=false;
    const tick=()=>{
      const j=job(token);
      if(j?.done){renderResult(j);stop();return;}
      if(!j || tab?.closed){output.textContent=j?.bank?j.bank+' · Pemeriksaan Active Bank terhenti.':'Pencarian terhenti atau waktu habis. Pastikan panel agen sudah login.';stop();return;}
      if(output.textContent!==j.note)output.textContent=j.note;
    };
    // Receive cross-tab results immediately; polling remains a fallback.
    if(token){try{listener=GM_addValueChangeListener(jobKey(token),(_name,_old,_new,remote)=>{if(remote && token)tick();});}catch{}}
    tick();if(token)poll=setInterval(tick,250);
  }
  cancelButton.onclick=()=>{stop();clearPK();output.textContent='Pencarian dibatalkan.';delete output.dataset.state;};
  if(token && job(token)){
    input.value=job(token).id || '';jobId.textContent='UserId diperiksa: '+input.value;jobId.hidden=false;form.hidden=false;toggle.setAttribute('aria-expanded','true');watch();
  }else{token=null;sessionStorage.removeItem(clientKey);}
  form.onsubmit=event=>{
    event.preventDefault();const id=input.value.trim();if(!id){input.focus();return;}
    stop();clearPK();delete output.dataset.state;jobId.textContent='UserId diperiksa: '+id;jobId.hidden=false;
    token=crypto.randomUUID();sessionStorage.setItem(clientKey,token);
    const note='Membuka dashboard agen · index.php…';
    GM_setValue(jobKey(token),{id,stage:'refresh',note,until:Date.now()+240000});
    output.textContent=note;
    try{tab=GM_openInTab(queue+'#cek-bank='+token,{active:false,insert:true,setParent:true});watch();}
    catch{stop();output.textContent='Tab agen gagal dibuka. Periksa izin Tampermonkey pada kedua situs.';}
  };
})();
