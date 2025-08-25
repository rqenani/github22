
const API = (window.API_BASE||'').replace(/\/$/,''); // same-origin default
const els = {
  q: document.getElementById('q'),
  btnSearch: document.getElementById('btnSearch'),
  grid: document.getElementById('grid'),
  noResults: document.getElementById('noResults'),
  filter: document.getElementById('filterSelect'),
  ticker: document.getElementById('ticker'),
  btnQuickListing: document.getElementById('btnQuickListing'),
  modal: document.getElementById('modal'),
  closeModal: document.getElementById('closeModal'),
  bookDetail: document.getElementById('bookDetail'),
  btnOpenListing: document.getElementById('btnOpenListing'),
  listingModal: document.getElementById('listingModal'),
  closeListingModal: document.getElementById('closeListingModal'),
  chosen: document.getElementById('chosen'),
  listingType: document.getElementById('listingType'),
  listingPrice: document.getElementById('listingPrice'),
  listingCondition: document.getElementById('listingCondition'),
  sellerName: document.getElementById('sellerName'),
  sellerPhone: document.getElementById('sellerPhone'),
  sellerEmail: document.getElementById('sellerEmail'),
  manualTitle: document.getElementById('manualTitle'),
  manualAuthor: document.getElementById('manualAuthor'),
  manualCover: document.getElementById('manualCover'),
  submitListing: document.getElementById('submitListing'),
  apiDot: document.getElementById('apiDot'),
  offlineTag: document.getElementById('offlineTag'),
};

let selectedBook = null; // { id?, title, author, cover_url, ext_key }
let apiOnline = false;
const LS_QUEUE = 'bibloteka_offline_queue';
const LS_NOTIF = 'bibloteka_offline_notif';

function fmt(s){ return (s??'').toString(); }
function url(p){ return API + p; }
function badge(text, color){ return `<span class="text-xs font-bold text-white px-2 py-0.5 rounded ${color}">${text}</span>`; }
function setApiDot(ok){ els.apiDot.className = `w-2 h-2 rounded-full ${ok?'bg-green-500':'bg-rose-500'}`; els.offlineTag.classList.toggle('hidden', !!ok); }

async function apiGet(p){
  const r = await fetch(url(p));
  if(!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}
async function apiPost(p, body){
  const r = await fetch(url(p),{ method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body||{}) });
  if(!r.ok){ const t = await r.text().catch(()=> ''); throw new Error(`HTTP ${r.status}: ${t}`); }
  return r.json();
}

async function checkApi(){
  try{
    const j = await apiGet('/api/diag');
    apiOnline = !!(j && j.ok);
    setApiDot(apiOnline);
    if (apiOnline) await flushQueue();
  }catch(e){
    apiOnline = false;
    setApiDot(false);
  }
}

function readQueue(){
  try{ return JSON.parse(localStorage.getItem(LS_QUEUE)||'[]'); }catch{ return []; }
}
function writeQueue(arr){
  localStorage.setItem(LS_QUEUE, JSON.stringify(arr||[]));
}
function pushNotifLocal(msg){
  const arr = JSON.parse(localStorage.getItem(LS_NOTIF)||'[]');
  arr.unshift({ message: msg, created_at: new Date().toISOString() });
  while(arr.length>10) arr.pop();
  localStorage.setItem(LS_NOTIF, JSON.stringify(arr));
}

async function flushQueue(){
  const q = readQueue();
  if (!q.length) return;
  const rest = [];
  for (const job of q){
    try{
      if (job.t==='listing'){
        const up = await apiPost('/api/books/upsert', job.book);
        await apiPost('/api/listings', { ...job.payload, book_id: up.id });
      } else if (job.t==='inventory'){
        const up = await apiPost('/api/books/upsert', job.book);
        await apiPost('/api/inventory', { ...job.payload, book_id: up.id });
      }
    }catch(e){
      rest.push(job); // lëre në radhë nëse dështoi
    }
  }
  writeQueue(rest);
}

async function refreshTicker(){
  let items = [];
  try{
    if (apiOnline){
      const rows = await apiGet('/api/notifications?limit=10');
      items = rows.map(r => `🔔 ${fmt(r.message)}`);
    }
  }catch{}
  // merge me lokale
  try{
    const loc = JSON.parse(localStorage.getItem(LS_NOTIF)||'[]').map(r=> `🔔 ${r.message}`);
    items = [...loc, ...items].slice(0,10);
  }catch{}
  const html = items.length ? items.map(x=> `<span class="px-8">${x}</span>`).join('') : `<span class="px-8">Mirësevini në Bibloteka! Bëhuni i pari që postoni një njoftim…</span>`;
  els.ticker.innerHTML = html;
}

async function clientSearchOpenLibrary(q){
  const u = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=12&fields=key,title,author_name,cover_i`;
  const r = await fetch(u); const j = await r.json();
  return (j.docs||[]).map(d=>({
    ext_key: d.key, title: d.title||'', author: (d.author_name||[]).join(', '),
    cover_url: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    source: 'openlibrary'
  }));
}
async function clientSearchGoogle(q){
  try{
    const u = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=12`;
    const r = await fetch(u); const j = await r.json();
    return (j.items||[]).map(it=>{
      const v = it.volumeInfo||{};
      let cover = (v.imageLinks && (v.imageLinks.thumbnail||v.imageLinks.smallThumbnail)) || null;
      return { ext_key: it.id?(`/google/${it.id}`):null, title:v.title||'', author:(v.authors||[]).join(', '), cover_url:cover, source:'google' };
    });
  }catch{ return []; }
}

async function doSearch(){
  const q = els.q.value.trim();
  if(!q){ await loadLocalCards(els.filter.value); return; }
  els.grid.innerHTML = '<div class="col-span-full p-4 text-sm text-slate-500">Duke kërkuar…</div>';
  let items=[];
  try{
    if (apiOnline){
      items = await apiGet('/api/search?q='+encodeURIComponent(q));
    }else{
      const [ol, gb] = await Promise.all([clientSearchOpenLibrary(q), clientSearchGoogle(q)]);
      const seen=new Set(); const out=[];
      for(const it of [...ol, ...gb]){
        const key=(it.title+'|'+it.author).toLowerCase();
        if(!seen.has(key)){ seen.add(key); out.push(it); }
      }
      items = out;
    }
  }catch(e){ console.error('search fail', e); }
  els.grid.innerHTML='';
  if (!items || items.length===0){ els.noResults.classList.remove('hidden'); return; }
  els.noResults.classList.add('hidden');
  items.forEach(b=>{
    const card=document.createElement('div');
    card.className='bg-white rounded-xl shadow overflow-hidden book-card relative';
    card.innerHTML = `
      <img class="h-56 w-full object-cover" src="${fmt(b.cover_url)||'https://placehold.co/400x600?text=Kopertina'}" onerror="this.onerror=null;this.src='https://placehold.co/400x600?text=Kopertina';">
      <div class="p-3">
        <div class="font-bold line-clamp-1">${fmt(b.title)}</div>
        <div class="text-sm text-gray-500 line-clamp-1">${fmt(b.author)}</div>
      </div>
      <div class="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 overlay cursor-pointer">
        <button class="text-white font-bold py-2 px-4 rounded border-2 border-white hover:bg-white hover:text-black transition">Shiko / Listo</button>
      </div>
    `;
    card.querySelector('.overlay').addEventListener('click', ()=>openBookResult(b));
    els.grid.appendChild(card);
  });
}

async function openBookResult(b){
  // Nëse API është on, upsert dhe hap detajet; nëse off, thjesht hap modal me info bazë
  if (apiOnline){
    try{
      const up = await apiPost('/api/books/upsert', { ext_key:b.ext_key, title:b.title, author:b.author, cover_url:b.cover_url });
      return openBookById(up.id);
    }catch(e){ console.error('upsert fail', e); }
  }
  // Offline: vendos si selectedBook pa id dhe hap modal me info minimale
  selectedBook = { id: null, title:b.title, author:b.author, cover_url:b.cover_url, ext_key:b.ext_key||null };
  renderBookDetailOffline(selectedBook);
  openModal();
}

async function openBookById(id){
  const b = await apiGet(`/api/books/${id}`);
  const avail = await apiGet(`/api/books/${id}/availability`);
  selectedBook = { id: b.id, title: b.title, author: b.author, cover_url: b.cover_url, ext_key: b.ext_key };
  renderBookDetail(selectedBook, avail);
  openModal();
}

function renderBookDetailOffline(b){
  els.bookDetail.innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div><img src="${fmt(b.cover_url)||'https://placehold.co/400x600?text=Kopertina'}" class="w-full h-auto rounded-lg shadow"></div>
      <div class="md:col-span-2">
        <div class="text-2xl font-bold">${fmt(b.title)}</div>
        <div class="text-lg text-gray-600 mb-2">${fmt(b.author)}</div>
        <div class="text-sm text-amber-600 font-medium">API jashtë linje — mund të publikosh njoftim, do ruhet lokalisht dhe dërgohet automatikisht sapo lidhet.</div>
        <div class="mt-3 text-sm text-gray-500">Stock dhe njoftimet aktuale s’mund të ngarkohen pa API.</div>
      </div>
    </div>
  `;
}

function renderBookDetail(b, avail){
  const inv = (avail&&avail.inventory)||[];
  const lis = (avail&&avail.listings)||[];
  const stock = inv.reduce((a,x)=>a+Number(x.quantity||0),0);
  let html = `
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div>
        <img src="${fmt(b.cover_url)||'https://placehold.co/400x600?text=Kopertina'}" class="w-full h-auto rounded-lg shadow">
      </div>
      <div class="md:col-span-2">
        <div class="text-2xl font-bold">${fmt(b.title)}</div>
        <div class="text-lg text-gray-600 mb-2">${fmt(b.author)}</div>
        <div class="text-sm text-gray-500">Stock: <b>${stock}</b> · Njoftime: ${lis.length}</div>
        <div class="mt-3">
          <h4 class="font-semibold mb-1">Inventar</h4>
          ${inv.length? '': '<div class="text-sm text-gray-500">— Nuk ka deklarime gjendje.</div>'}
          <div class="space-y-2">
            ${inv.map(x=>`
              <div class="border rounded-lg p-3 bg-gray-50">
                <div class="font-medium">${fmt(x.owner_name)||'Dikush'} · ${fmt(x.owner_phone)||'-'} · ${fmt(x.owner_email)||'-'}</div>
                <div class="text-sm">Sasi: <b>${x.quantity}</b> · Çmimi: <b>${x.price??'-'}</b> · Gjendja: ${fmt(x.condition)||'-'}</div>
                <div class="mt-2 flex gap-2">
                  <button class="px-3 py-1 text-sm rounded bg-rose-600 text-white" data-sell1="${x.id}">Shitur −1</button>
                  <button class="px-3 py-1 text-sm rounded bg-rose-800 text-white" data-sellall="${x.id}">Shitur 0</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="mt-4">
          <h4 class="font-semibold mb-1">Njoftime</h4>
          ${lis.length? '': '<div class="text-sm text-gray-500">— Nuk ka njoftime ende.</div>'}
          <div class="space-y-2">
            ${lis.map(x=>`
              <div class="border rounded-lg p-3">
                <div class="font-medium">${fmt(x.contact_name)||'Dikush'} · ${fmt(x.contact_phone)||'-'} · ${fmt(x.contact_email)||'-'}</div>
                <div class="text-sm">${fmt(x.listing_type)} · ${x.price??'-'} · ${fmt(x.condition)||'-'}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
  els.bookDetail.innerHTML = html;
  els.bookDetail.querySelectorAll('[data-sell1]').forEach(btn=>{
    btn.addEventListener('click', ()=>sellInventory(btn.getAttribute('data-sell1'), 1));
  });
  els.bookDetail.querySelectorAll('[data-sellall]').forEach(btn=>{
    btn.addEventListener('click', ()=>sellInventory(btn.getAttribute('data-sellall'), 99999));
  });
}

async function sellInventory(inventoryId, qty){
  try{
    const r = await apiPost('/api/inventory/sell', { inventory_id: Number(inventoryId), qty: Number(qty) });
    if(!r || r.error){ alert(r && r.error || 'Gabim në SHITJE'); return; }
    if (selectedBook?.id){
      const avail = await apiGet(`/api/books/${selectedBook.id}/availability`);
      renderBookDetail(selectedBook, avail);
      refreshTicker();
    }
  }catch(e){ alert('Gabim në SHITJE'); console.error(e); }
}

function openModal(){ els.modal.classList.remove('hidden'); els.modal.classList.add('flex'); }
function closeModal(){ els.modal.classList.add('hidden'); els.modal.classList.remove('flex'); }
function openListingModal(){
  // Lejo edhe pa selectedBook (manual fields do të përdoren)
  els.chosen.textContent = selectedBook ? `${selectedBook.title} — ${selectedBook.author}` : 'Njoftim manual (titull/autor/kopertinë)';
  els.listingModal.classList.remove('hidden'); els.listingModal.classList.add('flex');
}
function closeListing(){ els.listingModal.classList.add('hidden'); els.listingModal.classList.remove('flex'); }

async function openBookByCardId(id){ return openBookById(id); } // alias

async function openBookByLocalCard(b){
  selectedBook = b;
  openListingModal();
}

function queueListing(book, payload){
  const q = readQueue();
  q.push({ t:'listing', book, payload });
  writeQueue(q);
  pushNotifLocal(`${payload.contact_name||'Dikush'} shtoi njoftim për librin "${book.title}" (offline)`);
  refreshTicker();
}

async function submitListing(){
  // Përgatit librin (nga selectedBook ose nga manual fields)
  let book = selectedBook && (selectedBook.id || selectedBook.title) ? {
    ext_key: selectedBook.ext_key||null,
    title: selectedBook.title||els.manualTitle.value.trim(),
    author: selectedBook.author||els.manualAuthor.value.trim(),
    cover_url: selectedBook.cover_url||els.manualCover.value.trim()
  } : {
    ext_key: null,
    title: els.manualTitle.value.trim(),
    author: els.manualAuthor.value.trim(),
    cover_url: els.manualCover.value.trim()
  };
  if (!book.title){ alert('Vendos titullin e librit'); return; }

  const payload = {
    listing_type: els.listingType.value,
    price: els.listingPrice.value? Number(els.listingPrice.value): null,
    condition: els.listingCondition.value || null,
    contact_name: els.sellerName.value.trim()||null,
    contact_phone: els.sellerPhone.value.trim()||null,
    contact_email: els.sellerEmail.value.trim()||null,
  };

  try{
    if (apiOnline){
      const up = await apiPost('/api/books/upsert', book);
      await apiPost('/api/listings', { ...payload, book_id: up.id });
      alert('Njoftimi u publikua!');
    } else {
      queueListing(book, payload);
      alert('API jashtë linje — njoftimi u ruajt lokalisht dhe do dërgohet automatikisht sapo lidhet.');
    }
    closeListing();
    refreshTicker();
  }catch(e){
    console.error('listing fail', e);
    alert('Gabim në publikim');
  }
}

function renderLocalCards(rows){
  els.grid.innerHTML = '';
  if (!rows || rows.length===0){
    els.noResults.classList.remove('hidden'); return;
  }
  els.noResults.classList.add('hidden');
  rows.forEach(b=>{
    const badges = [
      (b.stock>0 ? badge('Gjendje', 'bg-green-600') : ''),
      (b.listing_count>0 ? badge('Ka Njoftime', 'bg-blue-600') : '')
    ].filter(Boolean).join(' ');

    const card = document.createElement('div');
    card.className = 'bg-white rounded-xl shadow overflow-hidden book-card relative';
    card.innerHTML = `
      <img class="h-56 w-full object-cover" src="${fmt(b.cover_url)||'https://placehold.co/400x600?text=Kopertina'}" onerror="this.onerror=null;this.src='https://placehold.co/400x600?text=Kopertina';">
      <div class="p-3">
        <div class="font-bold line-clamp-1">${fmt(b.title)}</div>
        <div class="text-sm text-gray-500 line-clamp-1">${fmt(b.author)}</div>
        <div class="mt-2 flex gap-2 items-center">${badges}</div>
      </div>
      <div class="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 overlay cursor-pointer">
        <button class="text-white font-bold py-2 px-4 rounded border-2 border-white hover:bg-white hover:text-black transition">Shiko / Listo</button>
      </div>
    `;
    card.querySelector('.overlay').addEventListener('click', ()=>openBookByCardId(b.id));
    els.grid.appendChild(card);
  });
}

async function loadLocalCards(filter='all'){
  if (!apiOnline){
    els.grid.innerHTML = '<div class="col-span-full p-4 text-sm text-amber-600">API jashtë linje — shfaqja e librave lokalë nuk është e mundur. Përdor kërkimin sipër ose “Njoftim i shpejtë”.</div>';
    return;
  }
  let p = '/api/books?limit=40';
  if (filter==='hasInventory') p = '/api/books?has_inventory=1&limit=40';
  if (filter==='hasListings') p = '/api/books?has_listings=1&limit=40';
  let rows=[];
  try{ rows = await apiGet(p); }catch(e){ console.error('books list fail', e); }
  renderLocalCards(rows);
}

// Events
els.btnSearch.addEventListener('click', doSearch);
els.q.addEventListener('keypress', e=>{ if(e.key==='Enter') doSearch(); });
els.filter.addEventListener('change', ()=> loadLocalCards(els.filter.value));
els.closeModal.addEventListener('click', closeModal);
els.btnOpenListing.addEventListener('click', openListingModal);
els.closeListingModal.addEventListener('click', closeListing);
els.submitListing.addEventListener('click', submitListing);
els.btnQuickListing.addEventListener('click', ()=>{ selectedBook=null; openListingModal(); });

// Boot
(async function boot(){
  await checkApi();
  refreshTicker();
  setInterval(checkApi, 5000);
  setInterval(refreshTicker, 4000);
  loadLocalCards('hasInventory');
})();
