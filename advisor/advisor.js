/* ═══════════════════════════════════════════════════════════════════════════
   🧭 DSE Advisor — trading signals, long-term picks, fair value & holding advice.
   The analysis runs every trading day on GitHub Actions (.github/workflows/advisor-daily.yml)
   and is published as JSON on the `advisor-data` branch. This file only reads and shows it.
   Uses globals from index.html: state, save, toast, switchTab, openModal, getSymbols, calcPnL, renderWatchlist.
   ═══════════════════════════════════════════════════════════════════════════ */
const ADV_REMOTE = 'https://raw.githubusercontent.com/driptorafat/portfolio-manager/advisor-data/';
function advBase(){ return localStorage.getItem('pm_adv_base') || ADV_REMOTE; }

const ADV = { data:null, stocks:null, companies:null, dsex:null, prices:{}, loading:false, err:null,
  view:'overview', ltList:'all', ltMinStars:0, ltQ:'', trStrat:'all', sym:null };

const ADV_VIEWS = [
  ['overview','🏠 সারসংক্ষেপ'], ['trading','📈 ট্রেডিং সিগন্যাল'], ['longterm','🏦 লং-টার্ম'],
  ['holdings','💼 আমার শেয়ারের পরামর্শ'], ['stock','🔍 শেয়ার বিশ্লেষণ'], ['fin','📑 ফাইনান্সিয়াল রিপোর্ট'], ['compare','⚖️ তুলনা'], ['guide','📚 গাইড'],
];
const ADV_LIST_BN = {
  'QVM Top (Stockopedia-style)':'QVM সেরা (মান+দাম+গতি)', 'Value — Graham Defensive':'ভ্যালু — গ্রাহাম',
  'Quality Compounders — Buffett':'মানসম্পন্ন — বাফেট', 'Growth at Reasonable Price — Lynch':'যুক্তিসঙ্গত দামে প্রবৃদ্ধি — লিঞ্চ',
  'Magic Formula — Greenblatt':'ম্যাজিক ফর্মুলা — গ্রিনব্লাট', 'Dividend Income':'ডিভিডেন্ড আয়', 'Deep Value — Margin of Safety':'গভীর ভ্যালু — সেফটি মার্জিন',
};

// ─── helpers ────────────────────────────────────────────────────────────────
const advEsc = s => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function advN(v, d=2){ if(v==null||isNaN(v)) return '—'; return (+v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}); }
function advPct(v, d=1, sign=true){ if(v==null||isNaN(v)) return '—'; return (sign&&v>0?'+':'')+(+v).toFixed(d)+'%'; }
function advCls(v){ return v==null||isNaN(v)?'zero':v>=0?'pos':'neg'; }
function advStars(n){ n=Math.round(n||0); return '<span style="color:#f59e0b;letter-spacing:1px">'+'★'.repeat(n)+'</span><span style="color:var(--border)">'+'★'.repeat(Math.max(0,5-n))+'</span>'; }
function advPrefs(){
  state.advisorPrefs = Object.assign({capital:500000, risk:1, maxPos:15, coe:15, rf:11, tg:5, mos:30}, state.advisorPrefs||{});
  return state.advisorPrefs;
}
function advQty(entry, stop){
  const p=advPrefs(), mult=(ADV.data&&ADV.data.regime&&ADV.data.regime.mult)||1;
  const per=Math.max(entry-stop,1e-9);
  let q=Math.floor(p.capital*p.risk/100*mult/per);
  q=Math.min(q, Math.floor(p.capital*p.maxPos/100/entry));
  return Math.max(q,0);
}
function advPrice(sym){ const s=ADV.stocks&&ADV.stocks[sym], l=ADV.live&&ADV.live[sym]; return (l&&l.price) || (state.currentPrices&&state.currentPrices[sym]) || (s&&s.close) || null; }
function advLT(sym){ return ADV.data ? (ADV.data.longterm||[]).find(r=>r.code===sym) : null; }

async function advFetch(file){
  const bust=ADV.bust||Math.floor(Date.now()/600000);  // new copy every 10 minutes (or right after an on-demand run)
  const r=await fetch(advBase()+file+'?v='+bust, {cache:'no-cache'});
  if(!r.ok) throw new Error(file+': HTTP '+r.status);
  return r.json();
}
async function advLoad(force){
  if(ADV.loading) return; if(ADV.data&&!force) return;
  ADV.loading=true; ADV.err=null; advDraw();
  try{
    const [d,s,meta]=await Promise.all([advFetch('advisor.json'), advFetch('stocks.json'), advFetch('meta.json').catch(()=>null)]);
    ADV.data=d; ADV.stocks=s.stocks||{}; ADV.meta=meta;
    if(force){ ADV.companies=null; ADV.dsex=null; ADV.prices={}; }
  }catch(e){ ADV.err=e.message||String(e); }
  ADV.loading=false; advDraw();
}
async function advLoadCompanies(){
  if(ADV.companies||ADV._cLoading) return; ADV._cLoading=true;
  try{ ADV.companies=(await advFetch('companies.json')).companies||{}; }catch(e){ toast('কোম্পানির বিস্তারিত আনা যায়নি','error'); ADV.companies={}; }
  ADV._cLoading=false; advDraw();
}
async function advLoadPrices(sym){
  if(ADV.prices[sym]!==undefined) return; ADV.prices[sym]=null;
  try{ ADV.prices[sym]=await advFetch('prices/'+encodeURIComponent(sym)+'.json'); }catch(_){ ADV.prices[sym]=false; }
  advDraw();
}
async function advLoadDsex(){
  if(ADV.dsex!==null&&ADV.dsex!==undefined) return; ADV.dsex=false;
  try{ ADV.dsex=await advFetch('dsex.json'); }catch(_){ ADV.dsex=false; }
  advDraw();
}

// ─── entry points (called from index.html) ─────────────────────────────────
function renderAdvisor(){ advInjectCss(); if(!ADV.data&&!ADV.loading&&!ADV.err) advLoad(); advDraw(); }
function advSetView(v, sym){ ADV.view=v; if(sym) ADV.sym=sym; advDraw(); window.scrollTo({top:0,behavior:'smooth'}); }
function advOpen(sym){ if(currentTab!=='advisor') switchTab('advisor'); advSetView('stock', sym); }

function advDraw(){
  const root=document.getElementById('adv-root'); if(!root) return;
  if(typeof currentTab!=='undefined'&&currentTab!=='advisor') return;
  const seg=`<div class="seg-toggle adv-seg">${ADV_VIEWS.map(([k,l])=>`<button class="seg-btn${ADV.view===k?' active':''}" onclick="advSetView('${k}')">${l}</button>`).join('')}</div>`;
  let status='';
  if(ADV.loading) status='<div class="adv-note">⏳ বিশ্লেষণ লোড হচ্ছে…</div>';
  else if(ADV.err) status=`<div class="adv-note adv-bad">⚠️ বিশ্লেষণের ডেটা আনা যায়নি (${advEsc(ADV.err)})। ইন্টারনেট দেখে <button class="mini-btn" onclick="advLoad(true)">আবার চেষ্টা</button> চাপুন। প্রথমবার হলে GitHub-এ দৈনিক স্ক্যান এখনো একবারও চলেনি।</div>`;
  const head=ADV.data?`<div class="adv-head"><div><b>DSE Advisor</b> · মার্কেট ডেটা <b>${advEsc(ADV.data.date)}</b>
     <span style="color:var(--muted)">· হালনাগাদ ${ADV.meta&&ADV.meta.updated?advEsc(ADV.meta.updated.replace('T',' ').slice(0,16)):''}</span></div>
     ${ADV.liveAt?`<span style="color:var(--green)"> · ⚡ লাইভ দাম ${advEsc(ADV.liveAt.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))}</span>`:''}</div>
     <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="mini-btn" onclick="advLivePrices()" ${ADV.liveBusy?'disabled':''}>${ADV.liveBusy?'⏳':'⚡'} লাইভ দাম</button><button class="mini-btn" onclick="advRunEngine()" ${ADV.engine&&ADV.engine.state==='running'?'disabled':''}>🔄 পূর্ণ আপডেট</button><button class="mini-btn" onclick="advOpenUpdate()" title="আপডেটের সেটিং">⚙️⚡</button><button class="mini-btn" onclick="advOpenPrefs()">⚙️ মূলধন ও ঝুঁকি</button></div></div>
     ${ADV.engine?`<div class="adv-note ${ADV.engine.state==='error'?'adv-bad':''}">${advEsc(ADV.engine.msg)}${ADV.engine.url?` · <a href="${ADV.engine.url}" target="_blank" rel="noopener" style="color:var(--accent2)">GitHub এ দেখুন</a>`:''}${ADV.engine.state==='error'?` <button class="mini-btn" onclick="ADV.engine=null;advDraw()">✕</button>`:''}</div>`:''}`:'';
  let body='';
  if(ADV.data){
    try{
      body=({overview:advViewOverview, trading:advViewTrading, longterm:advViewLT, holdings:advViewHoldings, stock:advViewStock, fin:advViewFin, compare:advViewCompare, guide:advViewGuide}[ADV.view]||advViewOverview)();
    }catch(e){ console.error(e); body=`<div class="adv-note adv-bad">দেখাতে সমস্যা: ${advEsc(e.message)}</div>`; }
  } else if(ADV.view==='guide') body=advViewGuide();
  else if(ADV.view==='fin'&&ADV.err) body=advViewFin();
  root.innerHTML=seg+head+status+body+`<div class="adv-disc">⚖️ নিয়মভিত্তিক বিশ্লেষণ — লাইসেন্সপ্রাপ্ত বিনিয়োগ উপদেষ্টার পরামর্শ নয়। সিগন্যাল ভুল হতে পারে; সিদ্ধান্ত ও ঝুঁকি আপনার।</div>`;
  if(ADV.view==='stock'){ const i=document.getElementById('adv-sym-input'); if(i&&!ADV.sym) i.focus(); }
}

// ─── overview ──────────────────────────────────────────────────────────────
function advRegimeCard(){
  const r=ADV.data.regime||{}; const m=r.mult||0;
  const col=m>=1?'var(--green)':m>=0.75?'var(--accent2)':m>=0.5?'var(--yellow,#f59e0b)':'var(--red)';
  advLoadDsex();
  let chart='';
  if(ADV.dsex&&ADV.dsex.c){ const c=ADV.dsex.c; chart=advLineSvg([{v:c,color:'var(--accent2)',w:2},{v:advSma(c,50),color:'#f59e0b',w:1.2},{v:advSma(c,200),color:'#ef4444',w:1.2,dash:'4 3'}],{h:130}); }
  return `<div class="chart-card adv-card"><div class="chart-card-title"><span>🌡️ বাজারের অবস্থা</span><span style="font-size:12px;color:${col};font-weight:700">পজিশন সাইজ ×${m}</span></div>
    <div style="font-size:15px;font-weight:700;color:${col};margin-bottom:6px">${advEsc(r.label||'—')}</div>
    <div style="font-size:12px;color:var(--muted);line-height:1.6">${(r.notes||[]).map(advEsc).join('<br>')}</div>
    ${chart?`<div style="margin-top:10px">${chart}<div class="adv-legend"><span style="color:var(--accent2)">━ DSEX</span><span style="color:#f59e0b">━ ৫০-দিন</span><span style="color:#ef4444">┅ ২০০-দিন</span></div></div>`:''}</div>`;
}
function advViewOverview(){
  const d=ADV.data, tr=(d.trading||[]).slice(0,6);
  const lt=(d.longterm||[]).filter(r=>(r.stars||0)>=4&&!(r.red_flags||[]).length).sort((a,b)=>b.lt_score-a.lt_score).slice(0,6);
  const hold=advHoldingRows().filter(h=>h.action!=='hold').slice(0,6);
  return `<div class="adv-grid2">${advRegimeCard()}
    <div class="chart-card adv-card"><div class="chart-card-title"><span>💼 আপনার শেয়ারে যা করণীয়</span><button class="mini-btn" onclick="advSetView('holdings')">সব দেখুন</button></div>
      ${hold.length?hold.map(h=>`<div class="adv-row" onclick="advOpen('${h.sym}')"><b>${h.sym}</b> ${advActionBadge(h.action)}<div class="adv-sub">${advEsc(h.reasons[0]||'')}</div></div>`).join(''):'<div class="adv-empty">এখন কোনো জরুরি পদক্ষেপ নেই — সব হোল্ডিং "ধরে রাখুন" অবস্থায়।</div>'}
    </div></div>
    <div class="adv-grid2">
    <div class="chart-card adv-card"><div class="chart-card-title"><span>📈 আজকের সেরা ট্রেডিং সেটআপ</span><button class="mini-btn" onclick="advSetView('trading')">সব (${(d.trading||[]).length})</button></div>
      ${tr.map(p=>{const b=p.best, q=advQty(b.entry,b.stop); return `<div class="adv-row" onclick="advOpen('${p.code}')"><b>${p.code}</b> <span class="adv-chip">${advEsc(b.name_bn)}</span> <span class="adv-score">${advN(p.score,0)}</span>
        <div class="adv-sub">এন্ট্রি ${advN(b.entry)} · স্টপ ${advN(b.stop)} · টার্গেট ${advN(b.target1)} / ${advN(b.target2)} · ${q} শেয়ার${(p.warnings||[]).length?' · ⚠️':''}</div></div>`;}).join('')||'<div class="adv-empty">আজ কোনো সেটআপ নেই।</div>'}
    </div>
    <div class="chart-card adv-card"><div class="chart-card-title"><span>🏦 লং-টার্ম: সেরা মূল্যে মানসম্পন্ন কোম্পানি</span><button class="mini-btn" onclick="advSetView('longterm')">সব</button></div>
      ${lt.map(r=>`<div class="adv-row" onclick="advOpen('${r.code}')"><b>${r.code}</b> ${advStars(r.stars)} <span class="pnl pos" style="font-size:12px">${advPct(r.upside,0)}</span>
        <div class="adv-sub">দাম ${advN(r.price)} · ফেয়ার ভ্যালু ${advN(r.fair_value)} · কিনুন ${advN(r.zones&&r.zones.buy_below)} এর নিচে · ${advEsc(r.timing||'')}</div></div>`).join('')||'<div class="adv-empty">এখন ৪★+ কোনো কোম্পানি নেই।</div>'}
    </div></div>`;
}

// ─── trading ───────────────────────────────────────────────────────────────
function advViewTrading(){
  const d=ADV.data, all=d.trading||[];
  const strats=[...new Set(all.flatMap(p=>p.setups.map(s=>s.strategy)))];
  const names={}; all.forEach(p=>p.setups.forEach(s=>names[s.strategy]=s.name_bn));
  const rows=all.filter(p=>ADV.trStrat==='all'||p.setups.some(s=>s.strategy===ADV.trStrat));
  const chips=`<div class="adv-chips"><button class="adv-chipbtn${ADV.trStrat==='all'?' on':''}" onclick="ADV.trStrat='all';advDraw()">সব (${all.length})</button>${strats.map(s=>`<button class="adv-chipbtn${ADV.trStrat===s?' on':''}" onclick="ADV.trStrat=${advEsc(JSON.stringify(s))};advDraw()">${advEsc(names[s]||s)} (${all.filter(p=>p.setups.some(x=>x.strategy===s)).length})</button>`).join('')}</div>`;
  const p=advPrefs(), mult=(d.regime&&d.regime.mult)||1;
  return `<div class="adv-note">মূলধন ৳${advN(p.capital,0)} · প্রতি ট্রেডে ঝুঁকি ${p.risk}% · বাজার গুণক ×${mult} → প্রতি ট্রেডে সর্বোচ্চ ক্ষতি ৳${advN(p.capital*p.risk/100*mult,0)}। স্টপ-লস ভাঙলে অবশ্যই বের হবেন।</div>${chips}
  <div class="table-wrap"><table class="adv-table"><thead><tr><th>শেয়ার</th><th>স্কোর</th><th>স্ট্র্যাটেজি</th><th>এন্ট্রি</th><th>স্টপ</th><th>টার্গেট ১ / ২</th><th>R:R</th><th>ঝুঁকি</th><th>পরিমাণ</th><th>টাকা লাগবে</th><th>RS</th><th>টেকনিক্যাল</th><th></th></tr></thead><tbody>
  ${rows.map(p=>{const b=ADV.trStrat==='all'?p.best:(p.setups.find(s=>s.strategy===ADV.trStrat)||p.best); const q=advQty(b.entry,b.stop);
    return `<tr><td><a class="adv-link" onclick="advOpen('${p.code}')">${p.code}</a><div class="adv-sub">${advEsc(p.sector||'')} · ${advEsc(p.category||'')} · <span class="pnl ${advCls(p.day_change_pct)}">${advPct(p.day_change_pct)}</span></div></td>
    <td><span class="adv-score">${advN(p.score,0)}</span></td>
    <td><span class="adv-chip" title="${advEsc((b.reasons||[]).join(' • '))}">${advEsc(b.name_bn)}</span>${p.setups.length>1?`<div class="adv-sub">+${p.setups.length-1}টি আরও সেটআপ</div>`:''}${(p.warnings||[]).map(w=>`<div class="adv-warn">⚠️ ${advEsc(w)}</div>`).join('')}</td>
    <td><b>${advN(b.entry)}</b></td><td style="color:var(--red)">${advN(b.stop)}</td><td style="color:var(--green)">${advN(b.target1)} / ${advN(b.target2)}</td>
    <td>${advN(b.rr,1)}</td><td>${advN(b.risk_pct,1)}%</td><td><b>${q}</b></td><td>৳${advN(q*b.entry,0)}</td><td>${advN(p.rs,0)}</td>
    <td style="font-size:11px">${advEsc((p.tech_rating||'').split(' / ')[1]||p.tech_rating||'')}<div class="adv-sub">RSI ${advN(p.rsi,0)} · ভলিউম ×${advN(p.vol_ratio,1)}</div></td>
    <td style="white-space:nowrap"><button class="mini-btn" onclick="advWatch('${p.code}',${b.entry},${advEsc(JSON.stringify('📈 '+b.name_bn+' — এন্ট্রি '+b.entry+', স্টপ '+b.stop+', টার্গেট '+b.target1))})">+ Watch</button>
      <button class="mini-btn" onclick="advTrade('${p.code}',${q},${b.entry},'trading',${advEsc(JSON.stringify(b.name_bn+' | স্টপ '+b.stop+' | টার্গেট '+b.target1+'/'+b.target2))})">Buy</button></td></tr>`;}).join('')||'<tr><td colspan="13" class="adv-empty">এই স্ট্র্যাটেজিতে আজ কোনো সেটআপ নেই</td></tr>'}
  </tbody></table></div>`;
}

// ─── long-term ─────────────────────────────────────────────────────────────
function advViewLT(){
  const d=ADV.data; let rows=(d.longterm||[]).slice();
  if(ADV.ltList!=='all'){ const codes=(d.lists||{})[ADV.ltList]||[]; rows=codes.map(c=>rows.find(r=>r.code===c)).filter(Boolean); }
  else rows.sort((a,b)=>b.lt_score-a.lt_score);
  if(ADV.ltMinStars) rows=rows.filter(r=>(r.stars||0)>=ADV.ltMinStars);
  const q=ADV.ltQ.trim().toUpperCase(); if(q) rows=rows.filter(r=>r.code.includes(q)||(r.name||'').toUpperCase().includes(q)||(r.sector||'').toUpperCase().includes(q));
  const chips=`<div class="adv-chips"><button class="adv-chipbtn${ADV.ltList==='all'?' on':''}" onclick="ADV.ltList='all';advDraw()">সব র‍্যাংকিং</button>${Object.keys(d.lists||{}).map(k=>`<button class="adv-chipbtn${ADV.ltList===k?' on':''}" onclick="ADV.ltList=${advEsc(JSON.stringify(k))};advDraw()">${advEsc(ADV_LIST_BN[k]||k)}</button>`).join('')}</div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap"><input class="adv-input" placeholder="খুঁজুন: কোড / নাম / সেক্টর" value="${advEsc(ADV.ltQ)}" oninput="ADV.ltQ=this.value;clearTimeout(window._advT);window._advT=setTimeout(()=>{advDraw();const i=document.querySelector('.adv-input');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}},350)">
    <select class="adv-input" style="width:auto" onchange="ADV.ltMinStars=+this.value;advDraw()">${[0,3,4,5].map(s=>`<option value="${s}"${ADV.ltMinStars===s?' selected':''}>${s?s+'★ বা বেশি':'সব রেটিং'}</option>`).join('')}</select>
    <span style="font-size:12px;color:var(--muted)">${rows.length}টি কোম্পানি</span></div>`;
  return chips+`<div class="table-wrap"><table class="adv-table"><thead><tr><th>#</th><th>কোম্পানি</th><th>দাম</th><th>ফেয়ার ভ্যালু</th><th>আপসাইড</th><th>রেটিং</th><th>কিনুন এর নিচে</th><th>P/E</th><th>P/B</th><th>ROE</th><th>ডিভ. ইল্ড</th><th>গুরু স্ক্রিন</th><th>কখন কিনবেন</th><th></th></tr></thead><tbody>
  ${rows.slice(0,200).map((r,i)=>`<tr><td>${i+1}</td><td><a class="adv-link" onclick="advOpen('${r.code}')">${r.code}</a><div class="adv-sub" style="max-width:190px">${advEsc(r.name||'')}<br>${advEsc(r.sector||'')} · ${advEsc(r.category||'')}</div>${(r.red_flags||[]).length?`<div class="adv-warn" title="${advEsc(r.red_flags.join(' • '))}">🚩 ${r.red_flags.length}টি রেড ফ্ল্যাগ</div>`:''}</td>
    <td>${advN(r.price)}</td><td><b>${advN(r.fair_value)}</b></td><td class="pnl ${advCls(r.upside)}">${advPct(r.upside,0)}</td>
    <td>${advStars(r.stars)}<div class="adv-sub" style="max-width:150px">${advEsc(r.verdict||'')}</div></td>
    <td>${advN(r.zones&&r.zones.buy_below)}</td><td>${advN(r.pe,1)}</td><td>${advN(r.pb,2)}</td><td>${advPct(r.roe,1,false)}</td><td>${advPct(r.div_yield,1,false)}</td>
    <td style="font-size:11px;white-space:nowrap">গ্রাহাম ${r.graham}/${r.graham_max}<br>বাফেট ${r.buffett}/${r.buffett_max}<br>লিঞ্চ ${r.lynch}/${r.lynch_max} · ডিভ ${r.dividend}/${r.dividend_max}</td>
    <td style="font-size:11.5px;max-width:210px">${advEsc(r.timing||'')}</td>
    <td style="white-space:nowrap"><button class="mini-btn" onclick="advWatch('${r.code}',${(r.zones&&r.zones.buy_below)||0},${advEsc(JSON.stringify('🏦 ফেয়ার ভ্যালু '+r.fair_value+' · '+(r.stars||0)+'★ · কিনুন '+(r.zones&&r.zones.buy_below)+' এর নিচে'))})">+ Watch</button></td></tr>`).join('')||'<tr><td colspan="14" class="adv-empty">কিছু পাওয়া যায়নি</td></tr>'}
  </tbody></table></div>${rows.length>200?'<div class="adv-sub">প্রথম ২০০টি দেখানো হলো — খুঁজে বা ফিল্টার দিয়ে ছোট করুন।</div>':''}`;
}

// ─── holdings advice ───────────────────────────────────────────────────────
function advHoldingRows(){
  if(!ADV.data||typeof getSymbols!=='function') return [];
  const out=[];
  getSymbols().forEach(sym=>{
    ['investing','trading'].forEach(purpose=>{
      let d; try{ d=calcPnL(sym,purpose); }catch(_){ return; }
      if(!d||d.heldQty<=0) return;
      const cp=advPrice(sym), avg=d.avgBuy||0, st=(ADV.stocks||{})[sym]||null;
      const lt=advLT(sym), c=ADV.companies&&ADV.companies[sym];
      const fv=lt?lt.fair_value:(c&&c.fv&&c.fv.fair_value), z=lt?lt.zones:(c&&c.fv&&c.fv.zones);
      const flags=lt?(lt.red_flags||[]):(c?c.red_flags||[]:[]);
      const pnl=cp&&avg?(cp/avg-1)*100:null;
      const sell=[], add=[], info=[];
      if(pnl!=null&&pnl<=-8&&purpose==='trading') sell.push(`কেনা দাম থেকে ${advPct(pnl,1)} — ট্রেডিংয়ে ৮% কাট-লস নিয়মে বের হয়ে যান`);
      if(st&&st.st_dir===-1&&purpose==='trading') sell.push('সুপারট্রেন্ড নিচে ঘুরেছে — ট্রেইলিং স্টপ হিট');
      if(st) (st.exits||[]).forEach(x=>{ if(!/সুপারট্রেন্ড/.test(x)) info.push(x); });
      if(z&&cp){
        if(cp>=z.overvalued_above) sell.push(`দাম ফেয়ার ভ্যালুর (${advN(fv)}) চেয়ে অনেক বেশি — আংশিক লাভ তুলুন, নতুন কেনা নয়`);
        else if(cp<=z.buy_below) add.push(`বাই-জোনে (${advN(z.buy_below)} এর নিচে) — দীর্ঘমেয়াদে আরও কেনা যায়`);
        else if(cp<fv) info.push(`ফেয়ার ভ্যালু ${advN(fv)} — এখনো ${advPct((fv/cp-1)*100,0)} আপসাইড`);
        else info.push(`ফেয়ার ভ্যালু ${advN(fv)} ছুঁয়েছে — ধরে রাখুন, বেশি কিনবেন না`);
      }
      flags.forEach(f=>info.push('🚩 '+f));
      if(flags.some(f=>/Z ক্যাটাগরি|Z category/i.test(f))) sell.push('Z ক্যাটাগরি — ঝুঁকি বেশি, বের হওয়ার কথা ভাবুন');
      const techBad=st&&st.tech_score!=null&&st.tech_score< -0.3;
      if(add.length&&techBad){ info.unshift(add[0]+' (কিন্তু ট্রেন্ড এখনো দুর্বল — ধাপে ধাপে কিনুন)'); add.length=0; }
      if(purpose==='trading'&&pnl!=null&&pnl>=15&&st&&st.rsi>75) sell.push(`লাভ ${advPct(pnl,0)} ও RSI ${advN(st.rsi,0)} — অর্ধেক লাভ তুলে স্টপ ব্রেক-ইভেনে আনুন`);
      const action=sell.length?'reduce':add.length?'add':'hold';
      out.push({sym, purpose, qty:d.heldQty, avg, cp, pnl, fv, z, st, stars:lt?lt.stars:(c&&c.verdict&&c.verdict.stars), action, reasons:[...sell,...add,...info]});
    });
  });
  const rank={reduce:0,add:1,hold:2};
  return out.sort((a,b)=>rank[a.action]-rank[b.action]);
}
function advSymName(sym){
  const c=ADV.companies&&ADV.companies[sym], lt=advLT(sym), st=(ADV.stocks||{})[sym];
  return (c&&c.p&&c.p.name)||(lt&&lt.name)||(st&&st.name)||(typeof getSymbolName==='function'?getSymbolName(sym):'')||'';
}
function advHoldingCards(rows){
  const n={reduce:0,add:0,hold:0}; rows.forEach(r=>n[r.action]++);
  return `<div class="adv-note">মোট ${rows.length}টি পজিশন — <b style="color:var(--red)">${n.reduce}টি কমান</b> · <b style="color:var(--green)">${n.add}টি আরও কিনুন</b> · ${n.hold}টি ধরে রাখুন। শেয়ারের নামে চাপ দিলে পূর্ণ বিশ্লেষণ দেখাবে।</div>
  ${rows.map(h=>`<div class="chart-card adv-card adv-hcard adv-h-${h.action}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
      <div style="min-width:0"><a class="adv-link" style="font-size:16px" onclick="advOpen('${h.sym}')">${h.sym}</a>
        <div style="font-size:12px;color:var(--text);opacity:.85">${advEsc(advSymName(h.sym))}</div>
        <div class="adv-sub">${h.purpose==='trading'?'⚡ ট্রেডিং':'📈 ইনভেস্টিং'} · ${advN(h.qty,0)}টি শেয়ার</div></div>
      <div style="text-align:right;flex-shrink:0">${advActionBadge(h.action)}<div class="pnl ${advCls(h.pnl)}" style="font-size:15px;font-weight:700;margin-top:4px">${advPct(h.pnl)}</div></div>
    </div>
    <div class="adv-hgrid"><div><span>গড় দাম</span>${advN(h.avg)}</div><div><span>বর্তমান</span>${advN(h.cp)}</div><div><span>ফেয়ার ভ্যালু</span>${advN(h.fv)}</div>
      <div><span>কিনুন এর নিচে</span>${h.z?advN(h.z.buy_below):'—'}</div><div><span>রেটিং</span>${h.stars?advStars(h.stars):'—'}</div><div><span>RSI</span>${h.st?advN(h.st.rsi,0):'—'}</div></div>
    ${h.st&&h.st.tech_label?`<div class="adv-sub" style="margin-top:6px">ট্রেন্ড: ${advEsc((h.st.tech_label||'').split(' / ')[1]||h.st.tech_label)}</div>`:''}
    ${h.reasons.length?`<div style="font-size:12.5px;margin-top:6px;line-height:1.55">${h.reasons.map(r=>'• '+advEsc(r)).join('<br>')}</div>`:''}
  </div>`).join('')}`;
}
function advActionBadge(a){
  return {reduce:'<span class="badge badge-sell">কমান / বিক্রি</span>', add:'<span class="badge badge-buy">আরও কিনুন</span>', hold:'<span class="badge badge-closed">ধরে রাখুন</span>'}[a]||'';
}
function advViewHoldings(){
  if(!ADV.companies) advLoadCompanies();
  const rows=advHoldingRows();
  if(!rows.length) return '<div class="adv-empty" style="padding:30px">আপনার পোর্টফোলিওতে এখন কোনো শেয়ার নেই। Add Trade দিয়ে লেনদেন যোগ করলে এখানে প্রতিটা শেয়ারের পরামর্শ দেখাবে।</div>';
  if(window.innerWidth<760) return advHoldingCards(rows);
  return `<div class="adv-note">প্রতিটা শেয়ারের ফেয়ার ভ্যালু, ট্রেন্ড ও ঝুঁকির নিয়ম মিলিয়ে পরামর্শ। ট্রেডিং পজিশনে কঠোর স্টপ-লস, ইনভেস্টিং পজিশনে ফেয়ার ভ্যালু মুখ্য।</div>
  <div class="table-wrap"><table class="adv-table"><thead><tr><th>শেয়ার</th><th>পরামর্শ</th><th>পরিমাণ</th><th>গড় দাম</th><th>বর্তমান</th><th>লাভ/ক্ষতি</th><th>ফেয়ার ভ্যালু</th><th>রেটিং</th><th>ট্রেন্ড</th><th>কারণ</th></tr></thead><tbody>
  ${rows.map(h=>`<tr><td><a class="adv-link" onclick="advOpen('${h.sym}')">${h.sym}</a>${advSymName(h.sym)?`<div style="font-size:11.5px;max-width:170px">${advEsc(advSymName(h.sym))}</div>`:''}<div class="adv-sub">${h.purpose==='trading'?'⚡ ট্রেডিং':'📈 ইনভেস্টিং'}</div></td>
    <td>${advActionBadge(h.action)}</td><td>${advN(h.qty,0)}</td><td>${advN(h.avg)}</td><td>${advN(h.cp)}</td><td class="pnl ${advCls(h.pnl)}">${advPct(h.pnl)}</td>
    <td>${advN(h.fv)}${h.z?`<div class="adv-sub">কিনুন &lt;${advN(h.z.buy_below)}</div>`:''}</td><td>${h.stars?advStars(h.stars):'—'}</td>
    <td style="font-size:11px">${h.st?advEsc((h.st.tech_label||'').split(' / ')[1]||h.st.tech_label||'')+`<div class="adv-sub">RSI ${advN(h.st.rsi,0)}</div>`:'—'}</td>
    <td style="font-size:12px;max-width:340px">${h.reasons.map(r=>'• '+advEsc(r)).join('<br>')||'—'}</td></tr>`).join('')}
  </tbody></table></div>`;
}

// ─── single stock ──────────────────────────────────────────────────────────
function advPickSym(v){ v=(v||'').trim().toUpperCase(); if(!v) return; ADV.sym=v; advDraw(); }
function advViewStock(){
  const codes=Object.keys(ADV.stocks||{}).sort();
  const picker=`<div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap"><input id="adv-sym-input" class="adv-input" list="adv-codes" placeholder="শেয়ারের কোড লিখুন, যেমন SQURPHARMA" value="${advEsc(ADV.sym||'')}" onchange="advPickSym(this.value)" onkeydown="if(event.key==='Enter')advPickSym(this.value)">
    <datalist id="adv-codes">${codes.map(c=>`<option value="${c}">`).join('')}</datalist>
    ${(typeof getSymbols==='function'?getSymbols():[]).slice(0,12).map(s=>`<button class="mini-btn" onclick="advPickSym('${s}')">${s}</button>`).join('')}</div>`;
  const sym=ADV.sym; if(!sym) return picker+'<div class="adv-empty">উপরে একটা শেয়ার বাছুন — ফেয়ার ভ্যালু, ৮টা মূল্যায়ন মডেল, টেকনিক্যাল সেটআপ, চার্ট ও গুরু-স্ক্রিন দেখাবে।</div>';
  if(!ADV.companies) advLoadCompanies();
  advLoadPrices(sym);
  const st=(ADV.stocks||{})[sym], c=ADV.companies&&ADV.companies[sym], lt=advLT(sym), tr=(ADV.data.trading||[]).find(p=>p.code===sym);
  if(!st&&!c&&ADV.companies) return picker+`<div class="adv-empty">${advEsc(sym)} পাওয়া যায়নি।</div>`;
  const p=(c&&c.p)||{}, fv=c&&c.fv, cp=advPrice(sym);
  const z=fv&&fv.zones;
  // header
  let h=`<div class="chart-card adv-card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
    <div><div style="font-size:20px;font-weight:800">${advEsc(sym)} <span style="font-size:13px;font-weight:500;color:var(--muted)">${advEsc(p.name||'')}</span></div>
    <div class="adv-sub">${advEsc(p.sector||'')} · ক্যাটাগরি ${advEsc(p.category||'—')} · বছর শেষ ${advEsc(p.year_end||'—')}${p.website?' · '+advEsc(p.website):''}</div></div>
    <div style="text-align:right"><div style="font-size:22px;font-weight:800">৳${advN(cp)}</div>${(ADV.live&&ADV.live[sym]&&ADV.live[sym].chg!=null)?`<div class="pnl ${advCls(ADV.live[sym].chg)}" style="font-size:12px">${advPct(ADV.live[sym].chg,2)} আজ · ⚡ লাইভ</div>`:st?`<div class="pnl ${advCls(st.chg)}" style="font-size:12px">${advPct(st.chg,2)} আজ</div>`:''}</div></div>
    <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button class="mini-btn" onclick="advWatch('${sym}',${(z&&z.buy_below)||(tr&&tr.best.entry)||0},${advEsc(JSON.stringify(fv?'ফেয়ার ভ্যালু '+fv.fair_value+', কিনুন '+(z&&z.buy_below)+' এর নিচে':'DSE Advisor'))})">+ Watchlist</button>
    <button class="mini-btn" onclick="advTrade('${sym}',${tr?advQty(tr.best.entry,tr.best.stop):0},${cp||0},'${tr?'trading':'investing'}','')">+ Add Trade</button>
    <button class="mini-btn" onclick="cmpAdd('${sym}',true)">⚖️ তুলনায় যোগ</button></div></div>`;
  // chart
  const pr=ADV.prices[sym];
  let chart='<div class="adv-empty">চার্ট লোড হচ্ছে…</div>';
  if(pr===false) chart='<div class="adv-empty">এই শেয়ারের দামের ইতিহাস নেই।</div>';
  else if(pr&&pr.c){
    const c2=pr.c.slice(-260), hl=[];
    if(z){ hl.push({y:z.buy_below,color:'#22c55e',label:'কিনুন '+advN(z.buy_below)}); hl.push({y:z.fair_value,color:'#6366f1',label:'ফেয়ার '+advN(z.fair_value)}); }
    if(tr){ hl.push({y:tr.best.stop,color:'#ef4444',label:'স্টপ '+advN(tr.best.stop)}); hl.push({y:tr.best.target1,color:'#f59e0b',label:'টার্গেট '+advN(tr.best.target1)}); }
    chart=advLineSvg([{v:c2,color:'var(--text)',w:1.6},{v:advSma(pr.c,50).slice(-260),color:'#f59e0b',w:1.1},{v:advSma(pr.c,200).slice(-260),color:'#ef4444',w:1.1,dash:'4 3'}],{h:240,hl,dates:pr.d.slice(-260)})
      +`<div class="adv-legend"><span>━ দাম</span><span style="color:#f59e0b">━ ৫০-দিন</span><span style="color:#ef4444">┅ ২০০-দিন</span>${z?'<span style="color:#22c55e">— বাই-জোন</span><span style="color:#6366f1">— ফেয়ার ভ্যালু</span>':''}${tr?'<span style="color:#ef4444">— স্টপ</span><span style="color:#f59e0b">— টার্গেট</span>':''}</div>`;
  }
  h+=`<div class="chart-card adv-card"><div class="chart-card-title"><span>📉 দামের চার্ট (১ বছর)</span></div>${chart}</div>`;
  // valuation + technical
  let val='<div class="adv-empty">'+(ADV.companies?'এই শেয়ারের ফান্ডামেন্টাল ডেটা নেই (মিউচুয়াল ফান্ড/বন্ড হতে পারে)।':'লোড হচ্ছে…')+'</div>';
  if(fv&&fv.fair_value){
    const v=c.verdict||{};
    val=`<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><div style="font-size:24px;font-weight:800">৳${advN(fv.fair_value)}</div>${advStars(v.stars)}<span class="pnl ${advCls(v.upside_pct)}">${advPct(v.upside_pct,0)}</span></div>
    <div style="font-weight:700;margin:4px 0 10px">${advEsc(v.label||'')}</div>${advZoneBar(z,cp)}
    <table class="adv-mini" style="margin-top:12px"><tr><th>মডেল</th><th>মূল্য</th></tr>${Object.entries(fv.models||{}).map(([k,x])=>`<tr><td>${advEsc(k)}</td><td>${advN(x)}</td></tr>`).join('')}</table>
    <div class="adv-sub" style="margin-top:6px">${fv.n_models}টি মডেলের মিডিয়ান (অস্বাভাবিক মান বাদ দিয়ে)। সেক্টর P/E ${advN(c.sector_pe,1)} · PEG ${advN(c.peg,2)} · PEGY ${advN(c.pegy,2)}</div>
    ${(c.red_flags||[]).length?`<div style="margin-top:10px">${c.red_flags.map(f=>`<div class="adv-warn">🚩 ${advEsc(f)}</div>`).join('')}</div>`:''}`;
  }
  let tech='<div class="adv-empty">টেকনিক্যাল ডেটা নেই।</div>';
  if(st){
    const setups=st.setups||[];
    tech=`<div style="font-size:16px;font-weight:700;margin-bottom:6px">${advEsc(st.tech_label||'—')}</div>
    <table class="adv-mini"><tr><td>৫০ / ২০০ দিনের গড়</td><td>${advN(st.sma50)} / ${advN(st.sma200)}</td></tr><tr><td>RSI (১৪)</td><td>${advN(st.rsi,0)}</td></tr>
    <tr><td>৫২ সপ্তাহ নিম্ন – উচ্চ</td><td>${advN(st.lo52)} – ${advN(st.hi52)}</td></tr><tr><td>মিনারভিনি ট্রেন্ড টেমপ্লেট</td><td>${st.trend_template?'✅ স্টেজ-২':'✗'} (${st.trend_checks||0}/৬)</td></tr>
    <tr><td>রিটার্ন ১ / ৩ / ৬ / ১২ মাস</td><td>${[st.ret_1m,st.ret_3m,st.ret_6m,st.ret_12m].map(x=>`<span class="pnl ${advCls(x)}">${x==null?'—':advPct(x*100,0)}</span>`).join(' / ')}</td></tr>
    <tr><td>২০-দিনের গড় লেনদেন</td><td>৳${advN(st.turnover_mn,1)} মি.</td></tr></table>
    ${(st.exits||[]).length?`<div style="margin-top:8px">${st.exits.map(x=>`<div class="adv-warn">⚠️ ${advEsc(x)}</div>`).join('')}</div>`:''}
    <div style="margin-top:12px;font-weight:700">ট্রেডিং সেটআপ (${setups.length})</div>
    ${setups.map(s=>{const q=advQty(s.entry,s.stop);return `<div class="adv-setup"><b>${advEsc(s.name_bn)}</b><div class="adv-sub">এন্ট্রি <b>${advN(s.entry)}</b> · স্টপ <span style="color:var(--red)">${advN(s.stop)}</span> · টার্গেট <span style="color:var(--green)">${advN(s.target1)} / ${advN(s.target2)}</span> · R:R ${advN(s.rr,1)} · ঝুঁকি ${advN(s.risk_pct,1)}% · <b>${q} শেয়ার</b> (৳${advN(q*s.entry,0)})</div><div class="adv-sub">${(s.reasons||[]).map(advEsc).join(' • ')}</div></div>`;}).join('')||'<div class="adv-sub">আজ কোনো সেটআপ নেই — অপেক্ষা করুন।</div>'}
    ${lt&&lt.timing?`<div class="adv-setup"><b>লং-টার্ম টাইমিং:</b> ${advEsc(lt.timing)}</div>`:''}`;
  }
  h+=`<div class="adv-grid2"><div class="chart-card adv-card"><div class="chart-card-title"><span>💎 ফেয়ার ভ্যালু ও কেনার দাম</span></div>${val}</div><div class="chart-card adv-card"><div class="chart-card-title"><span>📐 টেকনিক্যাল অবস্থা</span></div>${tech}</div></div>`;
  // fundamentals
  if(c){
    const yrs=p.years||[];
    h+=`<div class="adv-grid2"><div class="chart-card adv-card"><div class="chart-card-title"><span>❄️ স্নোফ্লেক</span></div>${advSnowflake(c.snowflake||{})}</div>
      <div class="chart-card adv-card"><div class="chart-card-title"><span>✅ গুরুদের স্ক্রিন</span></div>${Object.entries(c.screens||{}).map(([k,chk])=>{const n=Object.values(chk).filter(Boolean).length,t=Object.keys(chk).length;
        return `<details class="adv-det"><summary><b>${advEsc(k)}</b> <span class="adv-score" style="background:${n/t>=0.8?'var(--green-bg)':n/t>=0.5?'rgba(245,158,11,.15)':'var(--red-bg)'}">${n}/${t}</span></summary>${Object.entries(chk).map(([q,ok])=>`<div class="adv-sub">${ok?'✅':'❌'} ${advEsc(q)}</div>`).join('')}</details>`;}).join('')}</div></div>
    <div class="chart-card adv-card"><div class="chart-card-title"><span>📊 বছরভিত্তিক তুলনা</span></div>
      <div class="adv-grid4">${advBars('EPS (টাকা)',yrs,p.eps_hist)}${advBars('NAV / শেয়ার',yrs,p.nav_hist)}${advBars('ROE %',yrs,p.roe_hist)}${advBars('নিট মুনাফা (মি. টাকা)',yrs,p.profit_hist)}${advBars('ক্যাশ ডিভিডেন্ড %',p.div_years_list||[],p.cash_pcts)}</div>
      <table class="adv-mini" style="margin-top:12px"><tr><td>EPS / NAV</td><td>${advN(p.eps)} / ${advN(p.nav)}</td><td>P/E / P/B</td><td>${advN(p.pe,1)} / ${advN(p.pb,2)}</td></tr>
      <tr><td>EPS CAGR / মুনাফা CAGR</td><td>${advPct(p.eps_cagr,1)} / ${advPct(p.profit_cagr,1)}</td><td>ডিভিডেন্ড ইল্ড / পে-আউট</td><td>${advPct(p.div_yield,1,false)} / ${advPct(p.payout,0,false)}</td></tr>
      <tr><td>মার্কেট ক্যাপ</td><td>৳${advN(p.market_cap_mn,0)} মি.</td><td>ঋণ / ইকুইটি</td><td>${advN(p.debt_to_equity,2)}</td></tr>
      <tr><td>স্পন্সর / প্রতিষ্ঠান / বিদেশি / সাধারণ</td><td colspan="3">${advPct(p.sponsor,1,false)} / ${advPct(p.institution,1,false)} (${advPct(p.inst_change,1)}) / ${advPct(p.foreign,1,false)} / ${advPct(p.public,1,false)}</td></tr></table></div>`;
  }
  return picker+h;
}

// ─── guide ─────────────────────────────────────────────────────────────────
function advViewGuide(){
  return `<div class="chart-card adv-card adv-guide">
  <h3>এটা কীভাবে কাজ করে</h3>
  <p>প্রতি রবি–বৃহস্পতি বিকেলে (DSE বন্ধের পর) GitHub-এর ফ্রি সার্ভারে বিশ্লেষণ চলে: DSE থেকে সব শেয়ারের দাম ও কোম্পানির তথ্য এনে ৯টা ট্রেডিং স্ট্র্যাটেজি, ৮টা মূল্যায়ন মডেল ও ৭টা লং-টার্ম স্ক্রিন চালানো হয়। ফলাফল এই ট্যাবে আসে — আপনার কম্পিউটার চালু রাখতে হয় না। আপনার পোর্টফোলিওর তথ্য কোথাও পাঠানো হয় না; "আমার শেয়ারের পরামর্শ" আপনার ব্রাউজারেই হিসাব হয়।</p>
  <h3>ট্রেডিং স্ট্র্যাটেজি</h3><ul>
  <li><b>Minervini SEPA / VCP</b> — স্টেজ-২ আপট্রেন্ড (দাম &gt; ৫০ &gt; ১৫০ &gt; ২০০ দিনের গড়), সংকোচনের পর ব্রেকআউট।</li>
  <li><b>Turtle ৫৫-দিনের ব্রেকআউট</b> — নতুন ৫৫ দিনের সর্বোচ্চ + বেশি ভলিউম; ২×ATR স্টপ।</li>
  <li><b>২১-EMA পুলব্যাক</b> — শক্তিশালী ট্রেন্ডে ছোট দরপতনে কেনা।</li>
  <li><b>Connors RSI(2)</b> — আপট্রেন্ডে স্বল্পমেয়াদে অতিরিক্ত বিক্রি হলে কেনা।</li>
  <li><b>MACD + ADX</b>, <b>Bollinger Squeeze</b>, <b>Supertrend</b>, <b>OBV অ্যাকিউমুলেশন</b>, <b>৫২-সপ্তাহের হাই মোমেন্টাম</b>।</li>
  <li><b>পজিশন সাইজ (Van Tharp)</b> — শেয়ার সংখ্যা = (মূলধন × ঝুঁকি%) ÷ (এন্ট্রি − স্টপ) × বাজার গুণক। "⚙️ মূলধন ও ঝুঁকি" থেকে বদলান।</li></ul>
  <h3>লং-টার্ম</h3><ul>
  <li><b>ফেয়ার ভ্যালু</b> — Graham Number, Graham Formula, EPV, DCF, DDM, Justified P/B, সেক্টর P/E, Lynch PEGY — এই ৮টার মিডিয়ান। Morningstar-এর মতো ১–৫ তারকা।</li>
  <li><b>বাই-জোন</b> — ফেয়ার ভ্যালু থেকে ৩০% সেফটি মার্জিন বাদ দিয়ে "কিনুন এর নিচে" দাম।</li>
  <li><b>স্ক্রিন</b> — Graham Defensive, Buffett Quality, Lynch GARP, Greenblatt Magic Formula, Dividend Income, Piotroski, QVM।</li>
  <li><b>রেড ফ্ল্যাগ</b> — Z ক্যাটাগরি, স্পন্সর &lt; ৩০%, বারবার স্টক ডিভিডেন্ড, অতিরিক্ত P/E, খুব ছোট কোম্পানি।</li></ul>
  <h3>বাংলাদেশ-নির্দিষ্ট নিয়ম</h3><ul><li>T+2 সেটেলমেন্ট, সার্কিট ব্রেকার (আপার সার্কিট ছোঁয়া শেয়ারে সতর্কতা), তারল্য ফিল্টার (২০-দিনের গড় লেনদেন ≥ ১ কোটি)।</li>
  <li>সরকারি বন্ড ~১১%, কস্ট অব ইকুইটি ~১৫% ধরে মূল্যায়ন — তাই অনেক শেয়ার "অতিমূল্যায়িত" দেখায়; এটা স্বাভাবিক।</li>
  <li>সরকারি তেল কোম্পানির মতো কিছু শেয়ারে বিশাল আপসাইড দেখাতে পারে — "ভ্যালু ট্র্যাপ" হতে পারে, নিজে যাচাই করুন।</li></ul></div>`;
}

// ─── actions ───────────────────────────────────────────────────────────────
function advWatch(sym, target, note){
  state.watchlist=state.watchlist||[];
  const w=state.watchlist.find(x=>x.symbol===sym);
  if(w){ w.targetPrice=target||w.targetPrice; w.notes=note||w.notes; w.auto=false; toast(sym+' ওয়াচলিস্টে আপডেট হলো','success'); }
  else{
    const lt=advLT(sym), c=ADV.companies&&ADV.companies[sym];
    state.watchlist.push({id:Date.now(),symbol:sym,name:(lt&&lt.name)||(c&&c.p&&c.p.name)||'',targetPrice:+target||0,sector:(lt&&lt.sector)||(c&&c.p&&c.p.sector)||'',notes:note||'',addedDate:new Date().toISOString().split('T')[0],auto:false});
    toast(sym+' ওয়াচলিস্টে যোগ হলো','success');
  }
  save(); if(typeof renderWatchlist==='function') try{ renderWatchlist(); }catch(_){}
}
function advTrade(sym, qty, price, purpose, note){
  if(typeof openModal!=='function') return;
  openModal({type:'buy', purpose, symbol:sym, qty:qty||'', price:price||'', notes:note||''});
}
function advOpenPrefs(){
  const p=advPrefs();
  const html=`<div class="modal-overlay open" id="adv-prefs" onclick="if(event.target===this)this.remove()"><div class="modal" style="max-width:420px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start"><div class="modal-title">⚙️ মূলধন ও ঝুঁকি</div><button class="mini-btn" onclick="document.getElementById('adv-prefs').remove()">✕</button></div>
    <div class="form-group"><label>ট্রেডিং মূলধন (টাকা)</label><input id="adv-p-cap" type="number" value="${p.capital}"></div>
    <div class="form-group"><label>প্রতি ট্রেডে ঝুঁকি (মূলধনের %)</label><input id="adv-p-risk" type="number" step="0.25" value="${p.risk}"></div>
    <div class="form-group"><label>একটা শেয়ারে সর্বোচ্চ (মূলধনের %)</label><input id="adv-p-max" type="number" value="${p.maxPos}"></div>
    <div class="adv-sub" style="margin-bottom:12px">পেশাদাররা সাধারণত প্রতি ট্রেডে ০.৫–২% ঝুঁকি নেন। এগুলো আপনার ক্লাউড ডেটার সাথে সব ডিভাইসে সিঙ্ক হয়।</div>
    <div style="font-weight:700;margin-bottom:8px">আপলোড করা রিপোর্টের ভ্যালুয়েশন অনুমান</div>
    <div class="form-row"><div class="form-group"><label>কস্ট অব ইকুইটি %</label><input id="adv-p-coe" type="number" step="0.5" value="${p.coe}"></div><div class="form-group"><label>ঝুঁকিমুক্ত হার % (বন্ড)</label><input id="adv-p-rf" type="number" step="0.5" value="${p.rf}"></div></div>
    <div class="form-row"><div class="form-group"><label>টার্মিনাল প্রবৃদ্ধি %</label><input id="adv-p-tg" type="number" step="0.5" value="${p.tg}"></div><div class="form-group"><label>মার্জিন অব সেফটি %</label><input id="adv-p-mos" type="number" step="5" value="${p.mos}"></div></div>
    <button class="btn-primary" style="width:100%" onclick="advSavePrefs()">সংরক্ষণ</button></div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
function advSavePrefs(){
  const p=advPrefs();
  p.capital=Math.max(0,+document.getElementById('adv-p-cap').value||p.capital);
  p.risk=Math.min(10,Math.max(0.1,+document.getElementById('adv-p-risk').value||p.risk));
  p.maxPos=Math.min(100,Math.max(1,+document.getElementById('adv-p-max').value||p.maxPos));
  p.coe=fnClip(+document.getElementById('adv-p-coe').value||p.coe,5,30); p.rf=fnClip(+document.getElementById('adv-p-rf').value||p.rf,1,25);
  p.tg=fnClip(+document.getElementById('adv-p-tg').value||0,0,10); p.mos=fnClip(+document.getElementById('adv-p-mos').value||p.mos,0,70);
  FINV.whatif=null;
  save(); document.getElementById('adv-prefs').remove(); advDraw(); toast('সংরক্ষিত','success');
}

// ─── tiny SVG charts ───────────────────────────────────────────────────────
function advSma(a,n){ const out=new Array(a.length).fill(null); let s=0; for(let i=0;i<a.length;i++){ s+=a[i]||0; if(i>=n) s-=a[i-n]||0; if(i>=n-1) out[i]=s/n; } return out; }
function advLineSvg(series,{h=200,hl=[],dates}={}){
  const W=760, H=h, padL=8, padR=70, padT=8, padB=dates?18:8;
  const vals=series.flatMap(s=>s.v.filter(x=>x!=null)).concat(hl.map(x=>x.y).filter(x=>x!=null));
  if(!vals.length) return '';
  let lo=Math.min(...vals), hi=Math.max(...vals); const pad=(hi-lo)*0.06||1; lo-=pad; hi+=pad;
  const n=Math.max(...series.map(s=>s.v.length));
  const X=i=>padL+(W-padL-padR)*i/Math.max(n-1,1), Y=v=>padT+(H-padT-padB)*(1-(v-lo)/(hi-lo));
  let svg=`<svg viewBox="0 0 ${W} ${H}" class="adv-svg" preserveAspectRatio="none">`;
  hl.forEach(l=>{ if(l.y==null||l.y<lo||l.y>hi) return; const y=Y(l.y).toFixed(1); svg+=`<line x1="${padL}" x2="${W-padR}" y1="${y}" y2="${y}" stroke="${l.color}" stroke-width="1" stroke-dasharray="5 4" opacity=".85"/><text x="${W-padR+4}" y="${+y+3}" font-size="10" fill="${l.color}">${advEsc(l.label)}</text>`; });
  series.forEach(s=>{ let d='', pen=false; s.v.forEach((v,i)=>{ if(v==null){pen=false;return;} d+=(pen?'L':'M')+X(i).toFixed(1)+' '+Y(v).toFixed(1); pen=true; });
    svg+=`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.w||1.5}" ${s.dash?`stroke-dasharray="${s.dash}"`:''} vector-effect="non-scaling-stroke"/>`; });
  const last=series[0].v.filter(x=>x!=null).slice(-1)[0];
  if(last!=null) svg+=`<text x="${W-padR+4}" y="${Y(last)+3}" font-size="10.5" font-weight="700" fill="var(--text)">${advN(last)}</text>`;
  if(dates&&dates.length){ [0,Math.floor(dates.length/2),dates.length-1].forEach(i=>{ svg+=`<text x="${X(i)}" y="${H-4}" font-size="10" fill="var(--muted)" text-anchor="${i===0?'start':i===dates.length-1?'end':'middle'}">${advEsc(dates[i])}</text>`; }); }
  return svg+'</svg>';
}
function advZoneBar(z,cp){
  if(!z) return '';
  const pts=[z.strong_buy_below,z.buy_below,z.accumulate_below,z.fair_value,z.overvalued_above,cp].filter(x=>x!=null);
  const lo=Math.min(...pts)*0.85, hi=Math.max(...pts)*1.1, P=v=>Math.max(0,Math.min(100,(v-lo)/(hi-lo)*100));
  const seg=(a,b,c,t)=>`<div title="${t}" style="position:absolute;left:${P(a)}%;width:${P(b)-P(a)}%;top:0;bottom:0;background:${c}"></div>`;
  return `<div style="position:relative;height:16px;border-radius:8px;overflow:hidden;background:var(--surface2)">
    ${seg(lo,z.strong_buy_below,'#15803d','জোরালো কেনা')}${seg(z.strong_buy_below,z.buy_below,'#22c55e','কেনা')}${seg(z.buy_below,z.accumulate_below,'#84cc16','ধীরে জমান')}${seg(z.accumulate_below,z.overvalued_above,'#f59e0b','ন্যায্য দাম')}${seg(z.overvalued_above,hi,'#ef4444','অতিমূল্যায়িত')}
    ${cp?`<div style="position:absolute;left:calc(${P(cp)}% - 2px);top:-2px;bottom:-2px;width:4px;background:var(--text);border-radius:2px"></div>`:''}</div>
    <div class="adv-zones"><span>🟢 জোরালো কেনা &lt;${advN(z.strong_buy_below)}</span><span>🟢 কেনা &lt;${advN(z.buy_below)}</span><span>🟡 জমান &lt;${advN(z.accumulate_below)}</span><span>🔴 অতিমূল্যায়িত &gt;${advN(z.overvalued_above)}</span>${cp?`<span>▮ এখন ${advN(cp)}</span>`:''}</div>`;
}
function advSnowflake(s){
  const keys=['Value','Future','Past','Health','Dividend'], bn={Value:'মূল্য',Future:'ভবিষ্যৎ',Past:'অতীত',Health:'আর্থিক স্বাস্থ্য',Dividend:'ডিভিডেন্ড'};
  const R=80, C=110, pt=(i,r)=>{ const a=-Math.PI/2+i*2*Math.PI/5; return [C+r*Math.cos(a), C+r*Math.sin(a)]; };
  let svg=`<svg viewBox="-40 0 300 225" style="width:100%;max-width:320px;display:block;margin:auto">`;
  [2,4,6].forEach(l=>{ svg+=`<polygon points="${keys.map((_,i)=>pt(i,R*l/6).join(',')).join(' ')}" fill="none" stroke="var(--border)"/>`; });
  const tot=keys.reduce((a,k)=>a+(s[k]||0),0), col=tot>=20?'#22c55e':tot>=13?'#f59e0b':'#ef4444';
  svg+=`<polygon points="${keys.map((k,i)=>pt(i,R*(s[k]||0)/6).join(',')).join(' ')}" fill="${col}" fill-opacity=".35" stroke="${col}" stroke-width="2"/>`;
  keys.forEach((k,i)=>{ const [x,y]=pt(i,R+18); svg+=`<text x="${x}" y="${y}" font-size="10" text-anchor="middle" fill="var(--muted)">${bn[k]} ${s[k]||0}</text>`; });
  return svg+`</svg><div class="adv-sub" style="text-align:center">মোট ${tot}/৩০ — বড় ও সবুজ হলে ভালো</div>`;
}
function advBars(title, labels, vals){
  vals=(vals||[]).map(v=>v==null?null:+v); if(!vals.some(v=>v!=null)) return '';
  const mx=Math.max(...vals.map(v=>Math.abs(v||0)))||1, n=vals.length, W=220, H=90, bw=W/n*0.7;
  let svg=`<svg viewBox="0 0 ${W} ${H+16}" style="width:100%">`;
  vals.forEach((v,i)=>{ if(v==null) return; const bh=Math.abs(v)/mx*(H-14), x=i*W/n+(W/n-bw)/2;
    svg+=`<rect x="${x}" y="${H-bh}" width="${bw}" height="${bh}" rx="2" fill="${v>=0?'var(--accent2)':'var(--red)'}" opacity="${i===n-1?1:.65}"><title>${labels[i]||''}: ${v}</title></rect>`;
    if(n<=10||i%2===n%2) svg+=`<text x="${x+bw/2}" y="${H+12}" font-size="8.5" text-anchor="middle" fill="var(--muted)">${String(labels[i]||'').slice(-2)}</text>`; });
  const first=vals.find(v=>v!=null), last=vals[n-1];
  return `<div><div style="font-size:12px;font-weight:600">${title} <span style="color:var(--muted);font-weight:400">${advN(last,1)}</span></div>${svg}</svg>${first&&last&&first>0&&last>0&&n>1?`<div class="adv-sub">${labels[0]}→${labels[n-1]}: ${advPct((Math.pow(last/first,1/(n-1))-1)*100,1)}/বছর</div>`:''}</div>`;
}

// ─── styles ────────────────────────────────────────────────────────────────
function advInjectCss(){
  if(document.getElementById('adv-css')) return;
  const s=document.createElement('style'); s.id='adv-css';
  s.textContent=`
  #adv-root .adv-seg{flex-wrap:wrap}
  .adv-head{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;margin-bottom:14px;flex-wrap:wrap}
  .adv-note{font-size:12.5px;color:var(--muted);background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:14px;line-height:1.6}
  .adv-bad{color:var(--red);border-color:var(--red)}
  .adv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px}
  .adv-grid4{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}
  .adv-card{margin-bottom:16px}
  .adv-grid2 .adv-card{margin-bottom:0}
  .adv-row{padding:9px 0;border-bottom:1px solid var(--border);cursor:pointer;font-size:13.5px}
  .adv-row:last-child{border-bottom:none}
  .adv-row:hover b{color:var(--accent2)}
  .adv-sub{font-size:11.5px;color:var(--muted);margin-top:2px;line-height:1.5}
  .adv-warn{font-size:11.5px;color:var(--yellow,#f59e0b);margin-top:3px}
  .adv-chip{display:inline-block;font-size:11px;padding:2px 8px;border-radius:12px;background:rgba(99,102,241,.13);color:var(--accent2);font-weight:600}
  .adv-score{display:inline-block;font-size:11.5px;padding:1px 8px;border-radius:10px;background:var(--green-bg);color:var(--green);font-weight:700}
  .adv-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
  .adv-chipbtn{font-size:12px;padding:5px 11px;border-radius:16px;border:1px solid var(--border);background:var(--surface);color:var(--muted);cursor:pointer;font-weight:600}
  .adv-chipbtn.on{background:var(--accent);border-color:var(--accent);color:#fff}
  .adv-input{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:8px 11px;color:var(--text);font-size:13px;min-width:240px}
  .adv-table td{vertical-align:top}
  .adv-link{color:var(--accent2);font-weight:700;cursor:pointer}
  .adv-empty{color:var(--muted);font-size:13px;padding:14px 0;text-align:center}
  .adv-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:4px}
  .adv-svg{width:100%;height:auto;display:block}
  .adv-mini{width:100%;font-size:12.5px;border-collapse:collapse}
  .adv-mini td,.adv-mini th{padding:5px 6px;border-bottom:1px solid var(--border);text-align:left}
  .adv-mini td:nth-child(even){text-align:right;font-weight:600}
  .adv-setup{background:var(--surface2);border-radius:8px;padding:8px 10px;margin-top:8px;font-size:12.5px}
  .adv-zones{display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:6px}
  .adv-det{padding:6px 0;border-bottom:1px solid var(--border);font-size:13px}
  .adv-det summary{cursor:pointer}
  .adv-guide h3{font-size:15px;margin:14px 0 6px}.adv-guide p,.adv-guide li{font-size:13px;line-height:1.7;color:var(--text)}.adv-guide ul{padding-left:20px}
  .adv-grid3{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
  .adv-grid3 .adv-setup{margin-top:0}
  .fin-in{width:86px;background:var(--surface2);border:1px solid var(--border);border-radius:5px;color:var(--text);padding:4px 6px;font-size:12px;text-align:right}
  .fin-in:focus{border-color:var(--accent);outline:none}
  .fin-edit td,.fin-edit th{padding:3px 5px}
  .fin-h{font-weight:700;font-size:15px;margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid var(--border)}
  .cmp-table td:first-child,.cmp-table th:first-child{position:sticky;left:0;background:var(--surface);z-index:1;max-width:120px;white-space:normal!important}
  .adv-hcard{padding:14px!important;margin-bottom:10px!important;border-left:4px solid var(--border)}
  .adv-h-reduce{border-left-color:var(--red)} .adv-h-add{border-left-color:var(--green)}
  .adv-hgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 10px;margin-top:10px;font-size:13px;font-weight:600}
  .adv-hgrid>div{white-space:nowrap;overflow:hidden}
  .adv-hgrid span{display:block;font-size:10.5px;font-weight:400;color:var(--muted)}
  .adv-disc{font-size:11px;color:var(--muted);margin:18px 0 8px;text-align:center}
  @media(max-width:760px){.adv-grid2{grid-template-columns:1fr}.adv-input{min-width:0;width:100%}}`;
  document.head.appendChild(s);
}

// ═══════════════════════════════════════════════════════════════════════════
// 📑 Financial report upload & analysis (analytics in advisor/fin.js)
// Data lives in state.advisorFin[CODE] = {annual:{period:{field:v}}, quarterly:{...}, updated}
// and syncs to the cloud with the rest of the portfolio.
// ═══════════════════════════════════════════════════════════════════════════
const FINV = { code:null, type:'annual', sec:'report', pdf:null, pdfBusy:false, whatif:null, cmpA:null, cmpB:null, showEdit:false };
function finStore(){ state.advisorFin=state.advisorFin||{}; return state.advisorFin; }
function finFrame(code,type){ const d=((finStore()[code]||{})[type])||{}; return {periods:Object.keys(d).sort(), data:d}; }
function finSaveFrame(code,type,frame){
  const st=finStore(); st[code]=st[code]||{}; st[code][type]=frame.data; st[code].updated=new Date().toISOString().slice(0,10);
  save(); advDraw();
}
function finSizeKb(){ try{ return Math.round(JSON.stringify(state).length/1024); }catch(_){ return 0; } }
function advLoadScript(src){ return new Promise((res,rej)=>{ if(document.querySelector(`script[src="${src}"]`)){ res(); return; } const s=document.createElement('script'); s.src=src; s.onload=res; s.onerror=()=>rej(new Error('লাইব্রেরি লোড হয়নি: '+src)); document.head.appendChild(s); }); }
const FIN_XLSX_URL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const FIN_PDFJS_URL='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
async function finNeedXlsx(){ if(!window.XLSX) await advLoadScript(FIN_XLSX_URL); return window.XLSX; }
async function finNeedPdf(){ if(!window.pdfjsLib){ await advLoadScript(FIN_PDFJS_URL); window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'; } return window.pdfjsLib; }
function finSettings(){ const p=advPrefs(); return {coe:p.coe, rf:p.rf, tg:p.tg, mos:p.mos}; }

function finPickCode(v){ v=(v||'').trim().toUpperCase().replace(/\s+/g,''); if(!v) return; FINV.code=v; FINV.pdf=null; FINV.whatif=null; FINV.cmpA=FINV.cmpB=null; FINV.showEdit=false; if(!ADV.companies) advLoadCompanies(); advDraw(); }
function finSetType(t){ FINV.type=t; FINV.whatif=null; FINV.cmpA=FINV.cmpB=null; advDraw(); }

async function finTemplate(fmt){
  const yrs=[]; const y0=new Date().getFullYear()-5; for(let y=y0;y<y0+5;y++) yrs.push(FINV.type==='quarterly'?y+'-Q4':String(y));
  const rows=[['field','label',...yrs], ...FIN_FIELDS.map(f=>[f[0],f[1],...yrs.map(()=> '')])];
  if(fmt==='csv'){ const csv='﻿'+rows.map(r=>r.map(c=>/[",\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\n'); finDownload(new Blob([csv],{type:'text/csv'}),'financials_template.csv'); return; }
  try{ const X=await finNeedXlsx(); const wb=X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), 'financials');
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Instructions / নির্দেশনা'],['প্রতিটি কলাম একটি বছর (যেমন 2024) বা কোয়ার্টার (যেমন 2024-Q3)।'],['সব টাকার অঙ্ক একই এককে দিন (যেমন মিলিয়ন টাকা)। শেয়ার সংখ্যা মিলিয়নে।'],['EPS, DPS, NAV per share, price — টাকায় (শেয়ারপ্রতি)।'],['Capex ও Dividends paid ধনাত্মক সংখ্যা হিসেবে দিন।'],['যা জানা নেই খালি রাখুন।']]), 'README');
    X.writeFile(wb,'financials_template.xlsx'); }
  catch(e){ toast(e.message,'error'); }
}
function finDownload(blob,name){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500); }

async function finUploadSheets(input){
  const files=[...input.files]; input.value=''; if(!files.length||!FINV.code) return;
  let merged=finFrame(FINV.code,FINV.type), added=0, msgs=[];
  for(const file of files){
    try{
      let fr;
      if(/\.csv$|\.txt$/i.test(file.name)) fr=finParseCsv(await file.text());
      else{ const X=await finNeedXlsx(); const wb=X.read(await file.arrayBuffer(),{type:'array'}); fr={periods:[],data:{}};
        wb.SheetNames.filter(n=>n.toLowerCase()!=='readme').forEach(n=>{ fr=finMerge(fr, finParseRows(X.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:''}))); }); }
      if(!fr.periods.length){ msgs.push(`${file.name}: কোনো বছর/কোয়ার্টার কলাম পাওয়া যায়নি (কলামের নাম 2024 বা 2024-Q1 এর মতো হতে হবে)`); continue; }
      merged=finMerge(merged,fr); added+=fr.periods.length; msgs.push(`${file.name}: ${fr.periods.length}টি পিরিয়ড (${fr.periods[0]}–${fr.periods[fr.periods.length-1]})`);
    }catch(e){ msgs.push(`${file.name}: পড়া যায়নি (${e.message})`); }
  }
  if(added) finSaveFrame(FINV.code,FINV.type,merged);
  toast(added?`✅ ${added}টি পিরিয়ড যোগ হলো`:'কিছু যোগ হয়নি', added?'success':'error');
  FINV.lastMsgs=msgs; advDraw();
}
async function finUploadPdf(input){
  const file=input.files[0]; input.value=''; if(!file||!FINV.code) return;
  FINV.pdfBusy=true; FINV.pdf=null; FINV.pdfProg='PDF লাইব্রেরি লোড হচ্ছে…'; advDraw();
  try{
    await finNeedPdf();
    const texts=await finPdfPageTexts(await file.arrayBuffer(),(i,n)=>{ FINV.pdfProg=`পৃষ্ঠা পড়া হচ্ছে ${i}/${n}…`; const el=document.getElementById('fin-pdf-prog'); if(el) el.textContent=FINV.pdfProg; });
    const res=finExtractFromTexts(texts); res.name=file.name; FINV.pdf=res;
  }catch(e){ FINV.pdf={error:e.message||String(e), name:file.name}; }
  FINV.pdfBusy=false; advDraw();
}
function finPdfSave(){
  const res=FINV.pdf; if(!res||!res.frame) return;
  const sel=[...document.querySelectorAll('.fin-pdf-yr:checked')].map(x=>x.value);
  const add={periods:sel, data:Object.fromEntries(sel.map(p=>[p,res.frame.data[p]]))};
  finSaveFrame(FINV.code,FINV.type,finMerge(finFrame(FINV.code,FINV.type),add)); FINV.pdf=null; FINV.showEdit=true; advDraw();
  toast(`✅ ${sel.length}টি বছর সংরক্ষিত — নিচের টেবিলে মিলিয়ে নিন`,'success');
}
function finPasteSave(){
  const t=document.getElementById('fin-paste').value; const fr=finParseCsv(t);
  if(!fr.periods.length) return toast('CSV থেকে কোনো পিরিয়ড পাওয়া যায়নি — প্রথম লাইনে field,2023,2024… থাকতে হবে','error');
  finSaveFrame(FINV.code,FINV.type,finMerge(finFrame(FINV.code,FINV.type),fr)); toast(`✅ ${fr.periods.length}টি পিরিয়ড যোগ হলো`,'success');
}
function finCopyPrompt(){ navigator.clipboard.writeText(FIN_CLAUDE_PROMPT).then(()=>toast('প্রম্পট কপি হয়েছে — claude.ai তে PDF সহ পেস্ট করুন','success'),()=>toast('কপি হয়নি','error')); }
function finCell(code,type,p,k,el){
  const st=finStore(); st[code]=st[code]||{}; st[code][type]=st[code][type]||{}; const d=st[code][type];
  const v=finToNum(el.value); d[p]=d[p]||{}; if(v==null) delete d[p][k]; else d[p][k]=v;
  if(!Object.keys(d[p]).length) delete d[p];
  st[code].updated=new Date().toISOString().slice(0,10); save();
  clearTimeout(window._finT); window._finT=setTimeout(advDraw,900);
}
function finAddPeriod(){
  const el=document.getElementById('fin-newp'); const p=finNormPeriod(el.value||'');
  if(!FIN_PERIOD_RE.test(p)) return toast('পিরিয়ড লিখুন যেমন 2025 বা 2025-Q1','error');
  const st=finStore(); st[FINV.code]=st[FINV.code]||{}; st[FINV.code][FINV.type]=st[FINV.code][FINV.type]||{};
  st[FINV.code][FINV.type][p]=st[FINV.code][FINV.type][p]||{price:null}; delete st[FINV.code][FINV.type][p].price;
  // keep an empty period visible in the editor
  FINV.extraPeriods=(FINV.extraPeriods||[]).concat(p); save(); advDraw();
}
function finDelPeriod(p){ if(!confirm(p+' পিরিয়ডের সব সংখ্যা মুছবেন?')) return; const d=(finStore()[FINV.code]||{})[FINV.type]||{}; delete d[p]; save(); advDraw(); }
function finDelCompany(code){ if(!confirm(code+' এর সব আপলোড করা আর্থিক বিবরণী (বার্ষিক ও কোয়ার্টারলি) মুছবেন? এটা ফেরত আনা যাবে না।')) return; delete finStore()[code]; if(FINV.code===code) FINV.code=null; save(); advDraw(); }

function advViewFin(){
  const st=finStore(), have=Object.keys(st).sort(), codes=Object.keys(ADV.stocks||{}).sort();
  let h=`<div class="adv-note">যেকোনো কোম্পানির ১০/১৫/২০ বছরের বা কোয়ার্টারের আর্থিক বিবরণী দিন — Excel/CSV টেমপ্লেট, PDF (ফ্রি রিডার) বা claude.ai থেকে পাওয়া CSV। বিশ্লেষণ পুরোটাই আপনার ব্রাউজারে হয়; ডেটা আপনার ক্লাউড অ্যাকাউন্টে সিঙ্ক হয়।</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <input class="adv-input" list="adv-codes2" placeholder="কোম্পানির কোড, যেমন SQURPHARMA" value="${advEsc(FINV.code||'')}" onchange="finPickCode(this.value)" onkeydown="if(event.key==='Enter')finPickCode(this.value)">
    <datalist id="adv-codes2">${codes.map(c=>`<option value="${c}">`).join('')}</datalist>
    ${have.map(c=>`<button class="adv-chipbtn${FINV.code===c?' on':''}" onclick="finPickCode('${c}')">${c} <span style="opacity:.7">${Object.keys(st[c].annual||{}).length}ব/${Object.keys(st[c].quarterly||{}).length}ক</span></button>`).join('')}
  </div>`;
  if(!FINV.code) return h+'<div class="adv-empty">উপরে একটা কোম্পানির কোড লিখুন বা বাছুন। নিজের তৈরি কোম্পানির নামও দেওয়া যায় (যেমন DEMO)।</div>';
  const code=FINV.code, fr=finFrame(code,FINV.type);
  h+=`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><div class="seg-toggle" style="margin:0"><button class="seg-btn${FINV.type==='annual'?' active':''}" onclick="finSetType('annual')">বার্ষিক</button><button class="seg-btn${FINV.type==='quarterly'?' active':''}" onclick="finSetType('quarterly')">কোয়ার্টারলি</button></div>
    <b>${advEsc(code)}</b> <span class="adv-sub">${fr.periods.length?fr.periods.length+'টি পিরিয়ড: '+fr.periods[0]+' – '+fr.periods[fr.periods.length-1]:'এখনো কোনো ডেটা নেই'}</span>
    ${fr.periods.length?`<button class="mini-btn" style="margin-left:auto" onclick="cmpAdd('${code}',true)">⚖️ তুলনায় যোগ</button>`:''}
    ${st[code]?`<button class="mini-btn" style="${fr.periods.length?'':'margin-left:auto;'}color:var(--red)" onclick="finDelCompany('${code}')">🗑️ মুছুন</button>`:''}</div>`;
  h+=finInputCard(code,fr);
  if(fr.periods.length) h+=finAnalysis(code,fr);
  const kb=finSizeKb(); if(kb>600) h+=`<div class="adv-note adv-bad">⚠️ আপনার মোট ডেটা ${kb} KB — ক্লাউড সিঙ্কের সীমা প্রায় ১০০০ KB। পুরনো কোয়ার্টারলি ডেটা মুছে জায়গা করুন।</div>`;
  return h;
}
function finInputCard(code,fr){
  const open=!fr.periods.length||FINV.showEdit||FINV.pdf||FINV.pdfBusy;
  let h=`<details class="chart-card adv-card" ${open?'open':''}><summary style="cursor:pointer;font-weight:700">📥 ডেটা দিন / সংশোধন করুন</summary><div style="margin-top:12px">
  <div class="adv-grid3">
    <div class="adv-setup"><b>১. Excel / CSV</b><div class="adv-sub">টেমপ্লেট নামিয়ে পূরণ করে আপলোড করুন (একসাথে অনেক ফাইল দেওয়া যায়)। সব টাকার অঙ্ক এক এককে — যেমন মিলিয়ন টাকা।</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="mini-btn" onclick="finTemplate('xlsx')">⬇️ Excel টেমপ্লেট</button><button class="mini-btn" onclick="finTemplate('csv')">⬇️ CSV</button>
      <label class="mini-btn" style="cursor:pointer">⬆️ ফাইল আপলোড<input type="file" accept=".xlsx,.xls,.csv,.txt" multiple style="display:none" onchange="finUploadSheets(this)"></label></div></div>
    <div class="adv-setup"><b>২. PDF বার্ষিক রিপোর্ট (ফ্রি)</b><div class="adv-sub">লেখাভিত্তিক PDF থেকে নিজে থেকে সংখ্যা পড়ে (স্ক্যান করা ছবির PDF হবে না)। সংরক্ষণের আগে মিলিয়ে নিন।</div>
      <label class="mini-btn" style="cursor:pointer;display:inline-block;margin-top:8px">📄 PDF বাছুন<input type="file" accept=".pdf" style="display:none" onchange="finUploadPdf(this)"></label></div>
    <div class="adv-setup"><b>৩. claude.ai দিয়ে (ফ্রি, সবচেয়ে নির্ভুল)</b><div class="adv-sub">প্রম্পট কপি করে claude.ai তে PDF সহ পাঠান, উত্তরের CSV এখানে পেস্ট করুন।</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="mini-btn" onclick="finCopyPrompt()">📋 প্রম্পট কপি</button></div>
      <textarea id="fin-paste" class="adv-input" style="width:100%;min-width:0;height:70px;margin-top:6px;font-family:monospace;font-size:11px" placeholder="field,2023,2024&#10;revenue,1234,1400&#10;…"></textarea>
      <button class="mini-btn" style="margin-top:4px" onclick="finPasteSave()">➕ যোগ করুন</button></div>
  </div>`;
  if(FINV.lastMsgs&&FINV.lastMsgs.length){ h+=`<div class="adv-note" style="margin-top:10px">${FINV.lastMsgs.map(advEsc).join('<br>')}</div>`; FINV.lastMsgs=null; }
  if(FINV.pdfBusy) h+=`<div class="adv-note" id="fin-pdf-prog" style="margin-top:10px">${advEsc(FINV.pdfProg||'')}</div>`;
  if(FINV.pdf) h+=finPdfPreview(FINV.pdf);
  // editor
  const periods=[...new Set(fr.periods.concat((FINV.extraPeriods||[])))].sort();
  if(periods.length){
    h+=`<div style="margin-top:14px;font-weight:700">✏️ টেবিল — যেকোনো ঘরে ক্লিক করে সংশোধন করুন (নিজে থেকে সেভ হয়)</div>
    <div class="table-wrap" style="max-height:520px;overflow:auto;margin-top:6px"><table class="adv-table fin-edit"><thead><tr><th style="position:sticky;left:0;background:var(--surface);z-index:2">ফিল্ড</th>${periods.map(p=>`<th>${p} <span style="cursor:pointer;color:var(--red)" title="মুছুন" onclick="finDelPeriod('${p}')">✕</span></th>`).join('')}</tr></thead><tbody>
    ${FIN_FIELDS.map(([k,l])=>`<tr><td style="position:sticky;left:0;background:var(--surface);font-size:11.5px;max-width:230px">${advEsc(l)}</td>${periods.map(p=>{const v=((fr.data[p]||{})[k]); return `<td><input class="fin-in" value="${v==null?'':v}" onchange="finCell('${code}','${FINV.type}','${p}','${k}',this)"></td>`;}).join('')}</tr>`).join('')}
    </tbody></table></div>`;
  }
  h+=`<div style="display:flex;gap:6px;margin-top:8px;align-items:center"><input id="fin-newp" class="adv-input" style="min-width:0;width:140px" placeholder="${FINV.type==='quarterly'?'2025-Q1':'2025'}"><button class="mini-btn" onclick="finAddPeriod()">➕ নতুন পিরিয়ড (হাতে লিখতে)</button></div>`;
  return h+'</div></details>';
}
function finPdfPreview(res){
  if(res.error) return `<div class="adv-note adv-bad" style="margin-top:10px">${advEsc(res.name)}: পড়া যায়নি — ${advEsc(res.error)}</div>`;
  const info=res.info, fr=res.frame;
  if(info.scanned||!fr.periods.length) return `<div class="adv-note adv-bad" style="margin-top:10px">${advEsc(res.name)}: ${info.scanned?'এটা স্ক্যান করা (ছবির) PDF — লেখা নেই। claude.ai পদ্ধতি ব্যবহার করুন।':'কোনো আর্থিক বিবরণীর সংখ্যা পাওয়া যায়নি। claude.ai পদ্ধতি বা Excel টেমপ্লেট ব্যবহার করুন।'}</div>`;
  const found=Object.keys(info.found), miss=FIN_KEYS.filter(k=>!found.includes(k)&&!['price','stock_dividend_pct','dps'].includes(k));
  return `<div class="adv-setup" style="margin-top:12px;border:1px solid var(--accent)"><b>📄 ${advEsc(res.name)}</b> — ${info.pages} পৃষ্ঠা · একক: ${advEsc(info.unit||'?')} → মিলিয়ন টাকায় রূপান্তরিত · ${info.consolidated?'Consolidated বিবরণী':'Separate বিবরণী'} · বিবরণীর পৃষ্ঠা ${info.statement_pages.slice(0,8).join(', ')||'—'}
    <div class="adv-sub">পাওয়া গেছে ${found.length}টি ফিল্ড। ${miss.length?'পাওয়া যায়নি: '+miss.map(k=>advEsc(FIN_LABEL[k].split(' / ')[0])).join(', '):''}</div>
    <div class="table-wrap" style="margin-top:8px;max-height:360px;overflow:auto"><table class="adv-table"><thead><tr><th>ফিল্ড</th>${fr.periods.map(p=>`<th><label><input type="checkbox" class="fin-pdf-yr" value="${p}" checked> ${p}</label></th>`).join('')}</tr></thead><tbody>
    ${FIN_KEYS.filter(k=>fr.periods.some(p=>(fr.data[p]||{})[k]!=null)).map(k=>`<tr><td style="font-size:11.5px">${advEsc(FIN_LABEL[k])}</td>${fr.periods.map(p=>`<td>${advN((fr.data[p]||{})[k])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <div class="adv-warn">⚠️ PDF থেকে পড়া সংখ্যা ভুল হতে পারে — বিশেষ করে একক (টাকা/হাজার/মিলিয়ন) ও কলামের বছর মিলিয়ে নিন।</div>
    <div style="display:flex;gap:6px;margin-top:8px"><button class="btn-primary" style="flex:0;padding:8px 16px;white-space:nowrap" onclick="finPdfSave()">✅ বাছাই করা বছর সংরক্ষণ</button><button class="mini-btn" onclick="FINV.pdf=null;advDraw()">বাতিল</button></div></div>`;
}

function finAnalysis(code, fr){
  const lt=advLT(code), c=ADV.companies&&ADV.companies[code];
  const sector=(lt&&lt.sector)||(c&&c.p&&c.p.sector);
  const sectorPe=sector&&ADV.data&&ADV.data.sector_pe?ADV.data.sector_pe[sector]:null;
  const prof=c&&c.p?{category:c.p.category,sponsor:c.p.sponsor}:null;
  const price=finPriceFor(code);
  const s=finSettings();
  let R; try{ R=finReport(code,fr,s,price,sectorPe,prof); }catch(e){ console.error(e); return `<div class="adv-note adv-bad">বিশ্লেষণে সমস্যা: ${advEsc(e.message)}</div>`; }
  const secs=[['report','🧑‍💼 উপদেষ্টা রিপোর্ট'],['yoy','📊 বছরভিত্তিক তুলনা'],['charts','📈 চার্ট'],['ratios','🧮 রেশিও'],['scores','🩺 স্কোর (F/Z/M)'],['common','📐 কমন-সাইজ'],['whatif','💰 ভ্যালুয়েশন (What-if)'],['export','⬇️ ডাউনলোড']];
  let h=`<div class="adv-chips" style="margin-top:6px">${secs.map(([k,l])=>`<button class="adv-chipbtn${FINV.sec===k?' on':''}" onclick="FINV.sec='${k}';advDraw()">${l}</button>`).join('')}</div>`;
  const P=fr.periods;
  if(FINV.type==='quarterly'&&P.length>=4){ const t=finTTM(fr); if(t) h+=`<div class="adv-note">📅 TTM (শেষ ৪ কোয়ার্টার ${P.slice(-4)[0]}–${P[P.length-1]}): রাজস্ব ${advN(t.revenue)} · নিট মুনাফা ${advN(t.net_profit)} · EPS ${advN(t.eps)}${price&&t.eps>0?` · TTM P/E ${advN(price/t.eps,1)}`:''}</div>`; }
  h+=`<div class="chart-card adv-card">`+({report:finSecReport, yoy:finSecYoY, charts:finSecCharts, ratios:finSecRatios, scores:finSecScores, common:finSecCommon, whatif:finSecWhatIf, export:finSecExport}[FINV.sec]||finSecReport)(code,fr,R,s,sectorPe)+'</div>';
  return h;
}
const FIN_KEY_COLS=['Revenue','Net Profit','EPS','NAV/share','DPS','Gross Margin %','Net Margin %','ROE %','ROIC %','Debt/Equity','Current Ratio','Operating Cash Flow','Free Cash Flow','OCF / Net Profit','Payout %'];
function finFmtR(k,v){ if(v==null) return '—'; const d=/%|Ratio|Equity|Coverage|Turnover|\/ Net|\/ Dep|P\/E|P\/B/.test(k)?(Math.abs(v)<10?2:1):(Math.abs(v)<100?2:0); return advN(v,d); }
function finSecReport(code,fr,R,s,sectorPe){
  const P=fr.periods, v=R.verdict;
  return `<h3 style="margin:0 0 4px">${advEsc(code)} — আর্থিক উপদেষ্টা রিপোর্ট</h3>
  <div class="adv-sub">বিশ্লেষিত সময়কাল: <b>${P[0]} – ${P[P.length-1]}</b> (${P.length} পিরিয়ড) · বর্তমান/শেষ দাম: <b>${advN(R.price)} টাকা</b>${sectorPe?` · সেক্টর P/E ${advN(sectorPe,1)}`:''}</div>
  ${!advPrice(code)?`<div class="adv-sub" style="margin-top:6px">এটি DSE-র লাইভ দামের তালিকায় নেই — বর্তমান দাম লিখুন: <input class="fin-in" value="${(finStore()[code]||{}).px||''}" placeholder="টাকা" onchange="finSetPx(this.value)"></div>`:''}
  <div class="fin-h">১. সারসংক্ষেপ ও সুপারিশ</div>
  <div>ব্যবসার মান: <b>${R.quality}</b> (স্কোর ${R.score}) · ভ্যালুয়েশন: ${v.stars?advStars(v.stars):'—'} ${advEsc(v.label)}${v.upside_pct!=null?` (সম্ভাব্য আপসাইড ${advPct(v.upside_pct,1)})`:''}</div>
  <div class="adv-setup" style="font-size:14px">সুপারিশ: ${R.rec}</div>
  <div class="fin-h">২. কোথায় কেনা যায় — প্রাইস জোন</div>${R.zones.length?R.zones.map(z=>`<div>${z}</div>`).join('')+advZoneBar(R.fv.zones,R.price):'<div class="adv-sub">EPS/NAV ডেটা লাগবে।</div>'}
  <div class="fin-h">৩. শক্তি</div>${R.strengths.map(x=>`<div>✅ ${advEsc(x)}</div>`).join('')||'—'}
  <div class="fin-h">৪. ঝুঁকি ও দুর্বলতা</div>${R.risks.map(x=>`<div>⚠️ ${advEsc(x)}</div>`).join('')||'<div>উল্লেখযোগ্য ঝুঁকি পাওয়া যায়নি (তবুও নোটগুলো পড়ুন)</div>'}
  <div class="fin-h">৫. প্রবৃদ্ধির ধারা</div><div>${advEsc(R.trends)}</div>${finCagrHtml(R.cg)}
  <div class="fin-h">৬. ভ্যালুয়েশন মডেল</div><table class="adv-mini">${Object.entries(R.fv.models||{}).map(([k,x])=>`<tr><td>${advEsc(k)}</td><td>${advN(x)}</td></tr>`).join('')}</table>
  <div class="adv-sub">অনুমান: প্রবৃদ্ধি ${advN(R.inputs.growth_pct,1)}%, কস্ট অব ইকুইটি ${s.coe}%, টার্মিনাল প্রবৃদ্ধি ${s.tg}%, স্বাভাবিক EPS ${advN(R.inputs.norm_eps)} (⚙️ মূলধন ও ঝুঁকি থেকে বদলান)</div>
  <div class="fin-h">৭. করণীয়</div>${R.todo.map(x=>`<div>${advEsc(x)}</div>`).join('')}
  <div class="adv-sub" style="margin-top:10px">⚖️ এটি স্বয়ংক্রিয় বিশ্লেষণ, লাইসেন্সপ্রাপ্ত বিনিয়োগ পরামর্শ নয়। সিদ্ধান্তের আগে মূল রিপোর্ট ও নিজের ঝুঁকি সক্ষমতা যাচাই করুন।</div>`;
}
function finCagrHtml(cg){
  if(!cg.rows.length) return '';
  return `<div class="table-wrap" style="margin-top:8px"><table class="adv-table"><thead><tr><th>CAGR %</th>${cg.windows.map(w=>`<th>${w}</th>`).join('')}</tr></thead><tbody>${cg.rows.map(r=>`<tr><td style="font-size:11.5px">${advEsc(r.label)}</td>${cg.windows.map(w=>`<td class="pnl ${advCls(r[w])}">${r[w]==null?'—':advPct(r[w],1)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function finHeat(v){ if(v==null) return ''; const x=fnClip(v,-30,30)/30; return x>=0?`background:rgba(34,197,94,${(x*.35).toFixed(2)})`:`background:rgba(239,68,68,${(-x*.35).toFixed(2)})`; }
function finSecYoY(code,fr,R){
  const P=fr.periods, cols=FIN_KEY_COLS.filter(k=>R.r[k]&&R.r[k].some(fnOk));
  let h=`<div style="font-weight:700;margin-bottom:6px">মান ও আগের পিরিয়ডের তুলনায় পরিবর্তন — সবুজ = বৃদ্ধি, লাল = কমেছে</div><div class="table-wrap" style="overflow:auto"><table class="adv-table"><thead><tr><th>মেট্রিক</th>${P.map(p=>`<th>${p}</th>`).join('')}</tr></thead><tbody>
  ${cols.map(k=>{ const a=R.r[k]; return `<tr><td style="font-size:11.5px;white-space:nowrap">${advEsc(k)}</td>${a.map((v,i)=>{ const ch=i>0&&fnOk(v)&&fnOk(a[i-1])&&a[i-1]!==0?(v/a[i-1]-1)*100:null; return `<td style="${finHeat(ch)}">${finFmtR(k,v)}${ch!=null?`<div style="font-size:10px;opacity:.8">${advPct(ch,0)}</div>`:''}</td>`; }).join('')}</tr>`; }).join('')}
  </tbody></table></div>${finCagrHtml(R.cg)}`;
  const a=FINV.cmpA&&P.includes(FINV.cmpA)?FINV.cmpA:P[0], b=FINV.cmpB&&P.includes(FINV.cmpB)?FINV.cmpB:P[P.length-1];
  const ia=P.indexOf(a), ib=P.indexOf(b);
  h+=`<div style="font-weight:700;margin:14px 0 6px">দুই পিরিয়ড পাশাপাশি: <select class="adv-input" style="min-width:0;width:auto" onchange="FINV.cmpA=this.value;advDraw()">${P.map(p=>`<option${p===a?' selected':''}>${p}</option>`).join('')}</select> বনাম <select class="adv-input" style="min-width:0;width:auto" onchange="FINV.cmpB=this.value;advDraw()">${P.map(p=>`<option${p===b?' selected':''}>${p}</option>`).join('')}</select></div>
  <table class="adv-mini"><tr><th>মেট্রিক</th><th>${a}</th><th>${b}</th><th>পরিবর্তন</th></tr>${cols.map(k=>{ const x=R.r[k][ia], y=R.r[k][ib], ch=fnOk(x)&&fnOk(y)&&x!==0?(y/x-1)*100:null; return `<tr><td>${advEsc(k)}</td><td>${finFmtR(k,x)}</td><td>${finFmtR(k,y)}</td><td class="pnl ${advCls(ch)}">${ch==null?'—':advPct(ch,1)}</td></tr>`; }).join('')}</table>`;
  return h;
}
function finMultiLine(title, P, series){
  const ok=series.filter(s=>s.v&&s.v.some(fnOk)); if(!ok.length) return '';
  const cols=['var(--accent2)','#22c55e','#f59e0b','#ef4444','#06b6d4'];
  return `<div><div style="font-size:12.5px;font-weight:700;margin-bottom:4px">${title}</div>${advLineSvg(ok.map((s,i)=>({v:s.v,color:cols[i],w:2})),{h:170,dates:P})}<div class="adv-legend">${ok.map((s,i)=>`<span style="color:${cols[i]}">━ ${advEsc(s.n)}</span>`).join('')}</div></div>`;
}
function finSecCharts(code,fr,R){
  const P=fr.periods, r=R.r;
  return `<div class="adv-grid4" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">
  ${advBars('রাজস্ব',P,r['Revenue'])}${advBars('নিট মুনাফা',P,r['Net Profit'])}${advBars('EPS (টাকা)',P,r['EPS'])}${advBars('শেয়ারপ্রতি লভ্যাংশ (DPS)',P,r['DPS'])}
  ${finMultiLine('নগদ প্রবাহ বনাম মুনাফা',P,[{n:'Operating CF',v:r['Operating Cash Flow']},{n:'Free CF',v:r['Free Cash Flow']},{n:'Net Profit',v:r['Net Profit']}])}
  ${finMultiLine('মার্জিন ট্রেন্ড %',P,[{n:'Gross',v:r['Gross Margin %']},{n:'Operating',v:r['Operating Margin %']},{n:'Net',v:r['Net Margin %']}])}
  ${finMultiLine('ROE / ROIC %',P,[{n:'ROE',v:r['ROE %']},{n:'ROIC',v:r['ROIC %']}])}
  ${finMultiLine('আর্থিক স্বাস্থ্য',P,[{n:'Debt/Equity',v:r['Debt/Equity']},{n:'Current Ratio',v:r['Current Ratio']}])}
  ${finMultiLine('ওয়ার্কিং ক্যাপিটাল (দিন)',P,[{n:'Receivable',v:r['Receivable Days']},{n:'Inventory',v:r['Inventory Days']}])}</div>`;
}
function finSecRatios(code,fr,R){
  const P=fr.periods;
  return `<div class="table-wrap" style="overflow:auto"><table class="adv-table"><thead><tr><th>রেশিও</th>${P.map(p=>`<th>${p}</th>`).join('')}</tr></thead><tbody>${Object.entries(R.r).filter(([,a])=>a.some(fnOk)).map(([k,a])=>`<tr><td style="white-space:nowrap;font-size:11.5px">${advEsc(k)}</td>${a.map(v=>`<td>${finFmtR(k,v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function finSecScores(code,fr,R){
  const pk=Object.keys(R.pio), tests=pk.length?Object.keys(R.pio[pk[0]].tests):[];
  return `<div style="font-weight:700">Piotroski F-Score (০–৯) — ৮–৯ শক্তিশালী, ০–২ দুর্বল</div>
  ${pk.length?`<div class="table-wrap" style="overflow:auto;margin-top:6px"><table class="adv-table"><thead><tr><th>টেস্ট</th>${pk.map(p=>`<th>${p}</th>`).join('')}</tr></thead><tbody>
  ${tests.map(t=>`<tr><td style="font-size:11.5px;white-space:nowrap">${advEsc(t)}</td>${pk.map(p=>{const v=R.pio[p].tests[t]; return `<td>${v==null?'—':v?'✅':'❌'}</td>`;}).join('')}</tr>`).join('')}
  <tr><td><b>স্কোর</b></td>${pk.map(p=>`<td><b>${R.pio[p].score}/${R.pio[p].tested}</b></td>`).join('')}</tr></tbody></table></div>`:'<div class="adv-sub">অন্তত ২টি পিরিয়ড লাগবে।</div>'}
  <div style="font-weight:700;margin-top:14px">Altman Z''-Score — &gt;5.85 নিরাপদ, 4.35–5.85 ধূসর, &lt;4.35 বিপদ</div>
  <div class="adv-chips" style="margin-top:6px">${Object.entries(R.alt).map(([p,d])=>`<span class="adv-chip" style="background:${d.z>5.85?'var(--green-bg)':d.z>4.35?'rgba(245,158,11,.15)':'var(--red-bg)'};color:var(--text)">${p}: ${d.z} · ${advEsc(d.zone)}</span>`).join('')||'<span class="adv-sub">মোট সম্পদ, দায়, চলতি সম্পদ/দায়, পরিচালন মুনাফা লাগবে।</span>'}</div>
  <div style="font-weight:700;margin-top:14px">Beneish M-Score — &gt; −1.78 হলে হিসাব কারসাজির সম্ভাবনা</div>
  <div class="adv-chips" style="margin-top:6px">${Object.entries(R.ben).map(([p,d])=>`<span class="adv-chip" style="background:${d.flag?'var(--red-bg)':'var(--green-bg)'};color:var(--text)">${p}: ${d.m} ${d.flag?'⚠️':'✅'}</span>`).join('')||'<span class="adv-sub">প্রাপ্য, SG&A, স্থায়ী সম্পদ, অবচয়সহ বিস্তারিত ফিল্ড লাগবে।</span>'}</div>
  <div class="adv-sub" style="margin-top:8px">কিছু টেস্ট '—' হলে সংশ্লিষ্ট ফিল্ড (যেমন current assets, receivables, SG&A) টেবিলে যোগ করুন।</div>`;
}
function finSecCommon(code,fr,R){
  const cs=finCommonSize(R.f), P=fr.periods;
  return `<div class="table-wrap" style="overflow:auto"><table class="adv-table"><thead><tr><th>আইটেম</th>${P.map(p=>`<th>${p}</th>`).join('')}</tr></thead><tbody>${Object.entries(cs).filter(([,a])=>a.some(fnOk)).map(([k,a])=>`<tr><td style="font-size:11.5px">${advEsc(k)}</td>${a.map(v=>`<td>${v==null?'—':advN(v,1)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function finSecWhatIf(code,fr,R,s){
  const w=FINV.whatif=FINV.whatif||{g:R.inputs.growth_pct!=null?Math.round(fnClip(R.inputs.growth_pct,-10,25)*2)/2:5, coe:s.coe, tg:s.tg, mos:s.mos};
  const fv=fvFairValue(Object.assign({},R.inputs,{growth_pct:w.g}),{coe:w.coe,rf:s.rf,tg:w.tg,mos:w.mos}), vd=fvVerdict(R.price,fv);
  const sl=(k,l,min,max,step)=>`<label class="adv-sub" style="display:block">${l}: <b>${w[k]}%</b><input type="range" min="${min}" max="${max}" step="${step}" value="${w[k]}" style="width:100%" oninput="this.previousElementSibling.textContent=this.value+'%'" onchange="FINV.whatif.${k}=+this.value;advDraw()"></label>`;
  const vals=Object.entries(fv.models||{}).filter(([,v])=>v), mx=Math.max(...vals.map(([,v])=>v),R.price||0,1);
  return `<div class="adv-grid4">${sl('g','প্রবৃদ্ধি অনুমান',-10,25,0.5)}${sl('coe','কস্ট অব ইকুইটি',8,25,0.5)}${sl('tg','টার্মিনাল প্রবৃদ্ধি',0,8,0.5)}${sl('mos','মার্জিন অব সেফটি',10,50,5)}</div>
  <div style="display:flex;gap:12px;align-items:baseline;margin:12px 0"><div style="font-size:24px;font-weight:800">৳${advN(fv.fair_value)}</div>${vd.stars?advStars(vd.stars):''}<span class="pnl ${advCls(vd.upside_pct)}">${advPct(vd.upside_pct,1)}</span><span class="adv-sub">${advEsc(vd.label)}</span></div>
  ${vals.map(([k,v])=>`<div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-size:12px"><span style="width:150px">${advEsc(k)}</span><div style="flex:1;background:var(--surface2);border-radius:4px;height:14px;position:relative"><div style="width:${v/mx*100}%;height:100%;background:var(--accent2);border-radius:4px"></div>${R.price?`<div style="position:absolute;left:${R.price/mx*100}%;top:-3px;bottom:-3px;width:2px;background:var(--red)"></div>`:''}</div><span style="width:60px;text-align:right">${advN(v)}</span></div>`).join('')}
  <div class="adv-sub">লাল দাগ = বর্তমান দাম ${advN(R.price)}</div>${fv.zones?advZoneBar(fv.zones,R.price):''}`;
}
function finSecExport(code,fr,R){
  return `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="mini-btn" onclick="finExportXlsx()">⬇️ সম্পূর্ণ বিশ্লেষণ (Excel)</button><button class="mini-btn" onclick="finPrintReport()">🖨️ রিপোর্ট প্রিন্ট / PDF</button><button class="mini-btn" onclick="finExportCsv()">⬇️ কাঁচা ডেটা (CSV)</button></div>
  <div class="adv-sub" style="margin-top:8px">Excel-এ থাকবে: Raw ডেটা, রেশিও, CAGR, কমন-সাইজ। প্রিন্ট থেকে "Save as PDF" দিয়ে রিপোর্ট রাখতে পারবেন।</div>`;
}
function finPriceFor(code){ return advPrice(code) || ((finStore()[code]||{}).px) || null; }
function finSetPx(v){ const st=finStore(); st[FINV.code]=st[FINV.code]||{}; const n=finToNum(v); if(n>0) st[FINV.code].px=n; else delete st[FINV.code].px; save(); advDraw(); }
function finCurrent(){ const fr=finFrame(FINV.code,FINV.type); const lt=advLT(FINV.code), c=ADV.companies&&ADV.companies[FINV.code]; const sector=(lt&&lt.sector)||(c&&c.p&&c.p.sector);
  return {fr, R:finReport(FINV.code,fr,finSettings(),finPriceFor(FINV.code),sector&&ADV.data&&ADV.data.sector_pe?ADV.data.sector_pe[sector]:null,c&&c.p?{category:c.p.category,sponsor:c.p.sponsor}:null)}; }
function finExportCsv(){ const {fr}=finCurrent(); const rows=[['field',...fr.periods],...FIN_KEYS.map(k=>[k,...fr.periods.map(p=>{const v=(fr.data[p]||{})[k]; return v==null?'':v;})])];
  finDownload(new Blob(['﻿'+rows.map(r=>r.join(',')).join('\n')],{type:'text/csv'}),`${FINV.code}_${FINV.type}_financials.csv`); }
async function finExportXlsx(){
  try{ const X=await finNeedXlsx(); const {fr,R}=finCurrent(); const P=fr.periods, wb=X.utils.book_new();
    const sheet=(rows,name)=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),name);
    sheet([['field',...P],...FIN_KEYS.map(k=>[FIN_LABEL[k],...P.map(p=>(fr.data[p]||{})[k]??'')])],'Raw');
    sheet([['Ratio',...P],...Object.entries(R.r).map(([k,a])=>[k,...a.map(v=>v==null?'':Math.round(v*100)/100)])],'Ratios');
    sheet([['CAGR %',...R.cg.windows],...R.cg.rows.map(r=>[r.label,...R.cg.windows.map(w=>r[w]??'')])],'CAGR');
    sheet([['Item',...P],...Object.entries(finCommonSize(R.f)).map(([k,a])=>[k,...a.map(v=>v==null?'':Math.round(v*10)/10)])],'Common size');
    sheet([['Model','Value'],...Object.entries(R.fv.models||{}).map(([k,v])=>[k,v??'']),['Fair value',R.fv.fair_value??''],['Recommendation',R.rec.replace(/<[^>]+>/g,'')]],'Valuation');
    X.writeFile(wb,`${FINV.code}_analysis.xlsx`);
  }catch(e){ toast(e.message,'error'); }
}
function finPrintReport(){
  const {fr,R}=finCurrent(); const w=window.open('','_blank'); if(!w) return toast('পপ-আপ ব্লক হয়েছে','error');
  const body=finSecReport(FINV.code,fr,R,finSettings(),null)+'<h3>বছরভিত্তিক তুলনা</h3>'+finSecYoY(FINV.code,fr,R);
  w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${FINV.code} advisor report</title><style>body{font-family:-apple-system,'Segoe UI',sans-serif;padding:24px;color:#111;font-size:13px;line-height:1.6}table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #ddd;padding:4px 6px;font-size:11px;text-align:right}td:first-child,th:first-child{text-align:left}.fin-h{font-weight:700;font-size:15px;margin:16px 0 6px;border-bottom:2px solid #6366f1}.adv-sub{color:#555;font-size:11.5px}.adv-setup{background:#f3f4f6;padding:8px;border-radius:6px}select,button{display:none}.table-wrap{overflow:visible}</style></head><body>${body}</body></html>`);
  w.document.close(); setTimeout(()=>w.print(),400);
}

// ═══════════════════════════════════════════════════════════════════════════
// ⚖️ Company comparison — any DSE company (8-yr DSE history from companies.json)
// plus uploaded statements (state.advisorFin) where available, which take priority.
// ═══════════════════════════════════════════════════════════════════════════
function cmpList(){ try{ return JSON.parse(localStorage.getItem('pm_adv_cmp')||'[]'); }catch(_){ return []; } }
function cmpSetList(a){ localStorage.setItem('pm_adv_cmp', JSON.stringify(a.slice(0,6))); }
function cmpAdd(code, go){ code=(code||'').trim().toUpperCase().replace(/\s+/g,''); if(!code) return; const a=cmpList();
  if(!a.includes(code)){ if(a.length>=6) return toast('সর্বোচ্চ ৬টি কোম্পানি তুলনা করা যায়','error'); a.push(code); cmpSetList(a); }
  if(go){ ADV.view='compare'; } toast(`${code} তুলনায় যোগ হলো (${cmpList().length}টি)`,'success'); advDraw(); }
function cmpDel(code){ cmpSetList(cmpList().filter(c=>c!==code)); advDraw(); }

/** one normalized metrics object per company */
function cmpMetrics(code){
  const c=ADV.companies&&ADV.companies[code], p=(c&&c.p)||{}, up=(finStore()[code]||{}).annual;
  const price=finPriceFor(code), m={code, name:p.name||'', sector:p.sector||'', category:p.category||null, price, src:'DSE', hist:{}};
  m.sponsor=p.sponsor; m.snow=c&&c.snowflake?Object.values(c.snowflake).reduce((a,b)=>a+(b||0),0):null; m.snowObj=c&&c.snowflake;
  if(up&&Object.keys(up).length>=2){
    const fr={periods:Object.keys(up).sort(), data:up}, sector=p.sector, spe=sector&&ADV.data&&ADV.data.sector_pe?ADV.data.sector_pe[sector]:null;
    const R=finReport(code,fr,finSettings(),price,spe,c&&c.p?{category:p.category,sponsor:p.sponsor}:null), r=R.r, n=fr.periods.length, L=k=>r[k]?r[k][n-1]:null;
    Object.assign(m,{src:`আপলোড (${fr.periods.length} বছর)`, price:R.price, fv:R.fv.fair_value, stars:R.verdict.stars, upside:R.verdict.upside_pct,
      eps:L('EPS'), nav:L('NAV/share'), pe:R.price&&L('EPS')>0?R.price/L('EPS'):null, pb:R.price&&L('NAV/share')>0?R.price/L('NAV/share'):null,
      roe:fnMean(fnTail(r['ROE %'],5)), roic:fnMean(fnTail(r['ROIC %'],5)), nm:L('Net Margin %'), gm:L('Gross Margin %'),
      epsC:finCagrSeries(R.f.eps), revC:finCagrSeries(R.f.revenue), profC:finCagrSeries(R.f.net_profit),
      dy:R.price&&L('DPS')?L('DPS')/R.price*100:null, de:L('Debt/Equity'), cr:L('Current Ratio'), payout:L('Payout %'), ocf:fnMean(fnTail(r['OCF / Net Profit'],3)),
      pio:(()=>{const k=Object.keys(R.pio); return k.length?R.pio[k[k.length-1]].score+'/'+R.pio[k[k.length-1]].tested:null;})(),
      z:(()=>{const k=Object.keys(R.alt); return k.length?R.alt[k[k.length-1]].z:null;})(), quality:R.quality, rec:R.rec.replace(/<[^>]+>/g,'').split(' — ')[0]});
    fr.periods.forEach((per,i)=>{ const y=per.slice(0,4); m.hist[y]={eps:r['EPS'][i], roe:r['ROE %'][i], profit:r['Net Profit'][i], nav:r['NAV/share'][i]}; });
  } else if(c){
    const fv=c.fv||{}, v=c.verdict||{};
    Object.assign(m,{fv:fv.fair_value, stars:v.stars, upside:price&&fv.fair_value?(fv.fair_value/price-1)*100:v.upside_pct,
      eps:p.eps, nav:p.nav, pe:price&&p.eps>0?price/p.eps:p.pe, pb:price&&p.nav>0?price/p.nav:p.pb, roe:fnMean(fnTail(p.roe_hist||[],5))??p.roe,
      epsC:p.eps_cagr, profC:p.profit_cagr, dy:price&&p.dps?p.dps/price*100:p.div_yield, de:p.debt_to_equity, payout:p.payout,
      mcap:p.market_cap_mn, rec:v.label});
    (p.years||[]).forEach((y,i)=>{ m.hist[y]={eps:(p.eps_hist||[])[i], roe:(p.roe_hist||[])[i], profit:(p.profit_hist||[])[i], nav:(p.nav_hist||[])[i]}; });
  } else return null;
  return m;
}
const CMP_ROWS=[ // [key, label, better: 1 high / -1 low / 0 none, fmt]
  ['price','দাম (টাকা)',0,v=>advN(v)], ['fv','ফেয়ার ভ্যালু',0,v=>advN(v)], ['upside','আপসাইড %',1,v=>advPct(v,1)], ['stars','ভ্যালুয়েশন ★',1,v=>v?advStars(v):'—'],
  ['pe','P/E',-1,v=>advN(v,1)], ['pb','P/B',-1,v=>advN(v,2)], ['dy','ডিভিডেন্ড ইল্ড %',1,v=>advN(v,1)],
  ['roe','ROE % (৫ বছর গড়)',1,v=>advN(v,1)], ['roic','ROIC %',1,v=>advN(v,1)], ['gm','গ্রস মার্জিন %',1,v=>advN(v,1)], ['nm','নিট মার্জিন %',1,v=>advN(v,1)],
  ['revC','রাজস্ব CAGR %',1,v=>advPct(v,1)], ['epsC','EPS CAGR %',1,v=>advPct(v,1)], ['profC','মুনাফা CAGR %',1,v=>advPct(v,1)],
  ['de','ঋণ/ইকুইটি',-1,v=>advN(v,2)], ['cr','কারেন্ট রেশিও',1,v=>advN(v,2)], ['ocf','নগদ প্রবাহ / মুনাফা',1,v=>advN(v,2)], ['payout','পে-আউট %',0,v=>advN(v,0)],
  ['pio','Piotroski F',0,v=>v||'—'], ['z',"Altman Z''",1,v=>advN(v,2)], ['snow','স্নোফ্লেক (/৩০)',1,v=>v==null?'—':v],
  ['sponsor','স্পন্সর %',1,v=>advN(v,1)], ['category','ক্যাটাগরি',0,v=>v||'—'], ['mcap','মার্কেট ক্যাপ (মি.)',0,v=>advN(v,0)],
  ['quality','ব্যবসার মান',0,v=>v||'—'], ['rec','সিদ্ধান্ত',0,v=>v?`<span style="font-size:11px">${advEsc(v)}</span>`:'—'], ['src','ডেটার উৎস',0,v=>`<span class="adv-sub">${advEsc(v)}</span>`],
];
function advViewCompare(){
  if(!ADV.companies){ advLoadCompanies(); }
  const codes=Object.keys(ADV.stocks||{}).concat(Object.keys(finStore())).filter((v,i,a)=>a.indexOf(v)===i).sort();
  const list=cmpList();
  let h=`<div class="adv-note">২–৬টি কোম্পানি পাশাপাশি তুলনা করুন। DSE-র যেকোনো কোম্পানির ৮ বছরের তথ্য নিজে থেকে আসে; 📑 ফাইনান্সিয়াল রিপোর্টে আপলোড করা থাকলে সেই বিস্তারিত ডেটা ব্যবহার হয়। প্রতিটি সারিতে সেরা মান <span style="background:var(--green-bg);padding:0 4px;border-radius:3px">সবুজ</span>।</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <input class="adv-input" list="adv-codes3" placeholder="কোড লিখে Enter — যেমন BATBC" onkeydown="if(event.key==='Enter'){cmpAdd(this.value);this.value=''}" onchange="if(this.value){cmpAdd(this.value);this.value=''}">
    <datalist id="adv-codes3">${codes.map(c=>`<option value="${c}">`).join('')}</datalist>
    ${list.map(c=>`<span class="adv-chipbtn on">${advEsc(c)} <span style="cursor:pointer;margin-left:4px" onclick="cmpDel('${c}')">✕</span></span>`).join('')}
    ${list.length?`<button class="mini-btn" onclick="cmpSetList([]);advDraw()">সব মুছুন</button>`:''}</div>`;
  const mine=(typeof getSymbols==='function'?getSymbols():[]).filter(s=>!list.includes(s)).slice(0,10);
  if(mine.length) h+=`<div class="adv-sub" style="margin:-4px 0 12px">আমার শেয়ার থেকে: ${mine.map(s=>`<button class="mini-btn" onclick="cmpAdd('${s}')">+ ${s}</button>`).join(' ')}</div>`;
  if(list.length<2) return h+'<div class="adv-empty">অন্তত ২টি কোম্পানি যোগ করুন। একই সেক্টরের কোম্পানি তুলনা করলে সবচেয়ে অর্থবহ হয় (যেমন SQURPHARMA, BEXIMCO PHARMA, RENATA)।</div>';
  if(!ADV.companies) return h+'<div class="adv-empty">কোম্পানির তথ্য লোড হচ্ছে…</div>';
  const M=list.map(c=>{ try{ return cmpMetrics(c); }catch(e){ console.error(e); return null; } });
  const miss=list.filter((c,i)=>!M[i]); const ms=M.filter(Boolean);
  if(miss.length) h+=`<div class="adv-note adv-bad">পাওয়া যায়নি: ${miss.map(advEsc).join(', ')} — DSE কোড ঠিক আছে কিনা দেখুন, অথবা 📑 ফাইনান্সিয়াল রিপোর্টে ডেটা আপলোড করুন।</div>`;
  if(ms.length<2) return h;
  const secs=new Set(ms.map(m=>m.sector).filter(Boolean)); if(secs.size>1) h+=`<div class="adv-sub" style="margin-bottom:8px">⚠️ ভিন্ন সেক্টর (${[...secs].map(advEsc).join(', ')}) — P/E, মার্জিন, ঋণের মাত্রা সেক্টরভেদে স্বাভাবিকভাবেই আলাদা।</div>`;
  // table with best-cell highlight and "wins" count
  const wins=Object.fromEntries(ms.map(m=>[m.code,0]));
  const rows=CMP_ROWS.filter(([k])=>ms.some(m=>m[k]!=null&&m[k]!=='')).map(([k,l,dir,fmt])=>{
    let best=null; if(dir){ const vals=ms.map(m=>m[k]).filter(v=>fnOk(v)&&!(k==='pe'&&v<=0)); if(vals.length>=2) best=dir>0?Math.max(...vals):Math.min(...vals); }
    if(best!=null) ms.forEach(m=>{ if(m[k]===best) wins[m.code]++; });
    return `<tr><td style="white-space:nowrap;font-size:12px">${l}</td>${ms.map(m=>`<td style="${best!=null&&m[k]===best?'background:var(--green-bg);font-weight:700':''}">${m[k]==null||m[k]===''?'—':fmt(m[k])}</td>`).join('')}</tr>`; }).join('');
  h+=`<div class="chart-card adv-card"><div class="table-wrap" style="overflow:auto"><table class="adv-table cmp-table"><thead><tr><th>মেট্রিক</th>${ms.map(m=>`<th style="cursor:pointer" onclick="ADV.view='stock';advPickSym('${m.code}')" title="${advEsc(m.name)}">${advEsc(m.code)}<div style="font-weight:400;font-size:10px;color:var(--muted);max-width:130px;white-space:normal">${advEsc(m.name)}</div></th>`).join('')}</tr></thead>
    <tbody>${rows}<tr><td><b>সেরা সারির সংখ্যা</b></td>${ms.map(m=>`<td><b>${wins[m.code]}</b></td>`).join('')}</tr></tbody></table></div></div>`;
  // verdict
  const rank=ms.slice().sort((a,b)=>(wins[b.code]+(b.stars||0)*1.5)-(wins[a.code]+(a.stars||0)*1.5));
  const top=rank[0], cheap=ms.filter(m=>m.upside!=null).sort((a,b)=>b.upside-a.upside)[0], qual=ms.filter(m=>m.roe!=null).sort((a,b)=>b.roe-a.roe)[0];
  h+=`<div class="chart-card adv-card"><div class="chart-card-title"><span>🧑‍💼 তুলনামূলক মতামত</span></div>
    <div>🏆 সামগ্রিকভাবে এগিয়ে: <b>${advEsc(top.code)}</b> — ${wins[top.code]}টি মেট্রিকে সেরা${top.stars?`, ভ্যালুয়েশন ${advStars(top.stars)}`:''}</div>
    ${qual?`<div>💎 সবচেয়ে মানসম্পন্ন ব্যবসা (ROE): <b>${advEsc(qual.code)}</b> (${advN(qual.roe,1)}%)</div>`:''}
    ${cheap?`<div>💰 ফেয়ার ভ্যালুর তুলনায় সবচেয়ে সস্তা: <b>${advEsc(cheap.code)}</b> (আপসাইড ${advPct(cheap.upside,1)})</div>`:''}
    ${qual&&cheap&&qual.code!==cheap.code?`<div class="adv-sub" style="margin-top:6px">মান ও দাম আলাদা কোম্পানিতে — দীর্ঘমেয়াদে সাধারণত "ভালো ব্যবসা, যুক্তিসঙ্গত দাম" (${advEsc(qual.code)}) নিরাপদ; সস্তাটা (${advEsc(cheap.code)}) কেনার আগে কেন সস্তা তা যাচাই করুন।</div>`:''}
    <div class="adv-sub" style="margin-top:6px">⚖️ স্বয়ংক্রিয় তুলনা, বিনিয়োগ পরামর্শ নয়।</div></div>`;
  // history charts aligned by year
  const years=[...new Set(ms.flatMap(m=>Object.keys(m.hist)))].sort().slice(-12);
  const cols=['var(--accent2)','#22c55e','#f59e0b','#ef4444','#06b6d4','#a855f7'];
  const chart=(title,key,norm)=>{ const ser=ms.map((m,i)=>{ let v=years.map(y=>(m.hist[y]||{})[key]); v=v.map(x=>fnOk(x)?x:null);
      if(norm){ const b=v.find(x=>x!=null&&x>0); v=v.map(x=>x!=null&&b?x/b*100:null); } return {v,color:cols[i],w:2,n:m.code}; }).filter(s=>s.v.some(x=>x!=null));
    if(!ser.length) return ''; return `<div class="chart-card adv-card"><div class="chart-card-title"><span>${title}</span></div>${advLineSvg(ser,{h:170,dates:years})}<div class="adv-legend">${ser.map(s=>`<span style="color:${s.color}">━ ${advEsc(s.n)}</span>`).join('')}</div></div>`; };
  h+=`<div class="adv-grid2">${chart('ROE % — বছরভিত্তিক','roe')}${chart('EPS প্রবৃদ্ধি (প্রথম বছর = ১০০)','eps',true)}${chart('নিট মুনাফা প্রবৃদ্ধি (প্রথম বছর = ১০০)','profit',true)}${chart('NAV/শেয়ার প্রবৃদ্ধি (প্রথম বছর = ১০০)','nav',true)}</div>`;
  const snows=ms.filter(m=>m.snowObj);
  if(snows.length>=2) h+=`<div class="chart-card adv-card"><div class="chart-card-title"><span>❄️ স্নোফ্লেক পাশাপাশি</span></div><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px">${snows.map(m=>`<div><div style="text-align:center;font-weight:700">${advEsc(m.code)}</div>${advSnowflake(m.snowObj)}</div>`).join('')}</div></div>`;
  return h;
}

// ═══════════════════════════════════════════════════════════════════════════
// ⚡ On-demand updates
//  • Live prices: straight from dse.com.bd (via the app's proxy) — instant, no setup.
//  • Full re-analysis: starts the GitHub Actions engine (needs a GitHub token that is
//    kept ONLY in this browser's localStorage, never in the cloud copy), then reloads.
// ═══════════════════════════════════════════════════════════════════════════
const ADV_GH = {repo:'driptorafat/portfolio-manager', wf:'advisor-daily.yml'};
function advGhToken(){ return localStorage.getItem('pm_adv_gh')||''; }
async function advLivePrices(quiet){
  if(ADV.liveBusy) return; ADV.liveBusy=true; advDraw();
  try{
    const txt=await fetchViaProxy(DSE_API,15000,'text',t=>t.includes('"rows"')&&t.includes('"code"'));
    const m=txt.match(/\{[\s\S]*"rows"[\s\S]*\}/); const data=JSON.parse(m?m[0]:txt);
    const rows=(data&&data.rows)||[]; if(rows.length<50) throw new Error('DSE থেকে পর্যাপ্ত ডেটা আসেনি');
    ADV.live=ADV.live||{}; let n=0;
    rows.forEach(r=>{ const c=String(r.code||'').toUpperCase(), p=+r.price; if(c&&p>0){ ADV.live[c]={price:p, chg:r.changePct!=null?+r.changePct:null}; n++; } });
    ADV.liveAt=new Date();
    // also refresh the portfolio's own prices, exactly like "Sync Latest Price"
    if(typeof applyQuotes==='function'){ applyQuotes(rows); state.lastSync=new Date().toISOString(); save(); }
    if(!quiet) toast(`⚡ ${n}টি শেয়ারের লাইভ দাম আনা হলো (${ADV.liveAt.toLocaleTimeString()})`,'success');
  }catch(e){ toast('লাইভ দাম আনা যায়নি: '+(e.message||e),'error'); }
  ADV.liveBusy=false; advDraw();
}
async function advGh(path, opt={}){
  const t=advGhToken(), h={'Accept':'application/vnd.github+json'}; if(t) h.Authorization='Bearer '+t;
  const r=await fetch('https://api.github.com/repos/'+ADV_GH.repo+path, Object.assign({cache:'no-store', headers:Object.assign(h,{'Content-Type':'application/json'})},opt));
  if(r.status===401||r.status===403) throw new Error('GitHub টোকেন কাজ করছে না (মেয়াদ শেষ বা অনুমতি নেই) — ⚡ আপডেট থেকে নতুন টোকেন দিন');
  if(r.status===404) throw new Error('GitHub রিপো/ওয়ার্কফ্লো পাওয়া যায়নি — টোকেনে portfolio-manager রিপো বাছাই করা আছে কিনা দেখুন');
  if(!r.ok) throw new Error('GitHub: HTTP '+r.status);
  return r.status===204?null:r.json();
}
async function advRunEngine(){
  if(!advGhToken()) return advOpenUpdate();
  if(ADV.engine&&ADV.engine.state==='running') return toast('আপডেট আগেই চলছে…','info');
  ADV.engine={state:'running', msg:'আপডেট শুরু হচ্ছে…', start:Date.now()}; advDraw();
  try{
    // a run already in progress (e.g. the scheduled one)? just follow it
    // cache:'no-store' + a unique query param: GitHub sends max-age=60, so a cached list would hide the new run
    const runsNow=async()=>((await advGh(`/actions/workflows/${ADV_GH.wf}/runs?per_page=5&_=${Date.now()}`)).workflow_runs||[]);
    const cur=await runsNow();
    let run=cur.find(r=>r.status!=='completed');
    if(!run){
      const maxId=cur.reduce((m,r)=>Math.max(m,r.id),0);   // compare run ids, not clocks (device time may be off)
      await advGh(`/actions/workflows/${ADV_GH.wf}/dispatches`,{method:'POST', body:JSON.stringify({ref:'main'})});
      for(let i=0;i<40&&!run;i++){ await new Promise(r=>setTimeout(r,i<10?3000:5000));
        ADV.engine.msg='GitHub এ রান খোঁজা হচ্ছে…'; advDraw();
        run=(await runsNow()).find(r=>r.id>maxId); }
      if(!run) throw new Error('রানটা খুঁজে পাওয়া যায়নি — GitHub এ হয়তো চলছে; ২–৩ মিনিট পর পাতা রিফ্রেশ করুন');
    }
    ADV.engine.url=run.html_url;
    while(true){
      const sec=Math.round((Date.now()-ADV.engine.start)/1000);
      ADV.engine.msg=`⏳ GitHub এ বিশ্লেষণ চলছে… ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')} (সাধারণত ২–৪ মিনিট) — অন্য ট্যাবে যেতে পারেন`; advDraw();
      await new Promise(r=>setTimeout(r,10000));
      run=await advGh(`/actions/runs/${run.id}`);
      if(run.status==='completed') break;
      if(Date.now()-ADV.engine.start>40*60000) throw new Error('অনেক সময় লাগছে — GitHub Actions পেজে দেখুন');
    }
    if(run.conclusion!=='success') throw new Error('বিশ্লেষণ ব্যর্থ হয়েছে ('+run.conclusion+') — সম্ভবত DSE সাইট সাড়া দেয়নি; কিছুক্ষণ পর আবার চেষ্টা করুন');
    ADV.engine={state:'done', msg:'✅ নতুন বিশ্লেষণ পাওয়া গেছে — লোড হচ্ছে…'}; advDraw();
    await new Promise(r=>setTimeout(r,5000));   // let the data branch settle
    ADV.bust=Date.now(); await advLoad(true); ADV.live=null;
    ADV.engine=null; toast('✅ মার্কেট ডেটা ও সব সিগন্যাল হালনাগাদ হয়েছে','success');
  }catch(e){ ADV.engine={state:'error', msg:'❌ '+(e.message||e), url:ADV.engine&&ADV.engine.url}; }
  advDraw();
}
function advOpenUpdate(){
  let m=document.getElementById('adv-upd-modal'); if(m) m.remove();
  m=document.createElement('div'); m.id='adv-upd-modal'; m.className='modal-overlay open';
  m.onclick=e=>{ if(e.target===m) m.remove(); };
  const has=!!advGhToken();
  m.innerHTML=`<div class="modal" style="max-width:520px"><div class="modal-title">⚡ যখন খুশি মার্কেট আপডেট</div>
    <div style="font-size:13.5px;line-height:1.6">
    <div class="adv-setup"><b>⚡ লাইভ দাম</b> — সঙ্গে সঙ্গে, কোনো সেটআপ লাগে না। সব শেয়ারের বর্তমান দাম, আজকের পরিবর্তন, আপনার হোল্ডিংয়ের লাভ/ক্ষতি ও ফেয়ার ভ্যালুর তুলনা হালনাগাদ হয়।
      <div style="margin-top:6px"><button class="mini-btn" onclick="document.getElementById('adv-upd-modal').remove();advLivePrices()">⚡ এখনই লাইভ দাম আনুন</button></div></div>
    <div class="adv-setup" style="margin-top:10px"><b>🔄 পূর্ণ বিশ্লেষণ</b> — ২–৪ মিনিট। আজকের দাম দিয়ে সব ইন্ডিকেটর, ট্রেডিং সিগন্যাল, লং-টার্ম তালিকা ও ফেয়ার ভ্যালু নতুন করে হিসাব হয় (মার্কেট চলাকালীনও কাজ করে)।
      ${has?`<div style="margin-top:6px">✅ এই ডিভাইসে চালু আছে। <button class="mini-btn" onclick="document.getElementById('adv-upd-modal').remove();advRunEngine()">🔄 এখনই চালান</button> <button class="mini-btn" style="color:var(--red)" onclick="localStorage.removeItem('pm_adv_gh');advOpenUpdate();advDraw()">টোকেন মুছুন</button></div>`
      :`<div style="margin-top:8px">এক বারের সেটআপ (প্রতিটি ডিভাইসে একবার, ২ মিনিট):</div>
      <ol style="margin:4px 0 0 18px;padding:0">
        <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener" style="color:var(--accent2)">GitHub → নতুন Fine-grained token</a> খুলুন (driptorafat অ্যাকাউন্টে)</li>
        <li>Token name: <code>advisor-update</code> · Expiration: ১ বছর</li>
        <li>Repository access → <b>Only select repositories</b> → <b>portfolio-manager</b></li>
        <li>Permissions → Repository → <b>Actions: Read and write</b> (শুধু এটুকু)</li>
        <li><b>Generate token</b> চেপে টোকেনটা কপি করে নিচে পেস্ট করুন</li>
      </ol>
      <input id="adv-gh-tok" class="adv-input" style="width:100%;min-width:0;margin-top:8px" type="password" autocomplete="off" placeholder="github_pat_…">
      <div class="adv-sub" style="margin-top:4px">🔒 টোকেন শুধু এই ব্রাউজারে থাকে — ক্লাউডে বা অন্য কোথাও যায় না। এটা দিয়ে শুধু এই বিশ্লেষণ চালানো যায়, আপনার কোড বা অন্য কিছু বদলানো যায় না।</div>
      <div style="margin-top:6px"><button class="btn-primary" style="padding:8px 16px" onclick="advSaveGhToken()">সংরক্ষণ করে চালান</button></div>`}
    </div>
    <div class="adv-sub" style="margin-top:10px">এছাড়া প্রতি কার্যদিবসে বিকেল ৩:৪৫ ও সন্ধ্যা ৬:৩০ এ নিজে থেকেই আপডেট হয়।</div></div>
    <div style="text-align:right;margin-top:12px"><button class="btn-cancel" onclick="document.getElementById('adv-upd-modal').remove()">বন্ধ</button></div></div>`;
  document.body.appendChild(m);
}
async function advSaveGhToken(){
  const v=(document.getElementById('adv-gh-tok').value||'').trim();
  if(!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(v)) return toast('টোকেনটা ঠিক মনে হচ্ছে না — github_pat_ দিয়ে শুরু হওয়ার কথা','error');
  localStorage.setItem('pm_adv_gh',v);
  try{ await advGh(`/actions/workflows/${ADV_GH.wf}`); }catch(e){ localStorage.removeItem('pm_adv_gh'); return toast(e.message,'error'); }
  document.getElementById('adv-upd-modal').remove(); toast('✅ টোকেন সংরক্ষিত — বিশ্লেষণ শুরু হচ্ছে','success'); advRunEngine();
}
