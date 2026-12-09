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
  ['holdings','💼 আমার শেয়ারের পরামর্শ'], ['stock','🔍 শেয়ার বিশ্লেষণ'], ['guide','📚 গাইড'],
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
  state.advisorPrefs = Object.assign({capital:500000, risk:1, maxPos:15}, state.advisorPrefs||{});
  return state.advisorPrefs;
}
function advQty(entry, stop){
  const p=advPrefs(), mult=(ADV.data&&ADV.data.regime&&ADV.data.regime.mult)||1;
  const per=Math.max(entry-stop,1e-9);
  let q=Math.floor(p.capital*p.risk/100*mult/per);
  q=Math.min(q, Math.floor(p.capital*p.maxPos/100/entry));
  return Math.max(q,0);
}
function advPrice(sym){ const s=ADV.stocks&&ADV.stocks[sym]; return (state.currentPrices&&state.currentPrices[sym]) || (s&&s.close) || null; }
function advLT(sym){ return ADV.data ? (ADV.data.longterm||[]).find(r=>r.code===sym) : null; }

async function advFetch(file){
  const bust=Math.floor(Date.now()/600000);  // new copy every 10 minutes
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
     <div style="display:flex;gap:6px"><button class="mini-btn" onclick="advOpenPrefs()">⚙️ মূলধন ও ঝুঁকি</button><button class="mini-btn" onclick="advLoad(true)">🔄</button></div></div>`:'';
  let body='';
  if(ADV.data){
    try{
      body=({overview:advViewOverview, trading:advViewTrading, longterm:advViewLT, holdings:advViewHoldings, stock:advViewStock, guide:advViewGuide}[ADV.view]||advViewOverview)();
    }catch(e){ console.error(e); body=`<div class="adv-note adv-bad">দেখাতে সমস্যা: ${advEsc(e.message)}</div>`; }
  } else if(ADV.view==='guide') body=advViewGuide();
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
function advActionBadge(a){
  return {reduce:'<span class="badge badge-sell">কমান / বিক্রি</span>', add:'<span class="badge badge-buy">আরও কিনুন</span>', hold:'<span class="badge badge-closed">ধরে রাখুন</span>'}[a]||'';
}
function advViewHoldings(){
  if(!ADV.companies) advLoadCompanies();
  const rows=advHoldingRows();
  if(!rows.length) return '<div class="adv-empty" style="padding:30px">আপনার পোর্টফোলিওতে এখন কোনো শেয়ার নেই। Add Trade দিয়ে লেনদেন যোগ করলে এখানে প্রতিটা শেয়ারের পরামর্শ দেখাবে।</div>';
  return `<div class="adv-note">প্রতিটা শেয়ারের ফেয়ার ভ্যালু, ট্রেন্ড ও ঝুঁকির নিয়ম মিলিয়ে পরামর্শ। ট্রেডিং পজিশনে কঠোর স্টপ-লস, ইনভেস্টিং পজিশনে ফেয়ার ভ্যালু মুখ্য।</div>
  <div class="table-wrap"><table class="adv-table"><thead><tr><th>শেয়ার</th><th>পরামর্শ</th><th>পরিমাণ</th><th>গড় দাম</th><th>বর্তমান</th><th>লাভ/ক্ষতি</th><th>ফেয়ার ভ্যালু</th><th>রেটিং</th><th>ট্রেন্ড</th><th>কারণ</th></tr></thead><tbody>
  ${rows.map(h=>`<tr><td><a class="adv-link" onclick="advOpen('${h.sym}')">${h.sym}</a><div class="adv-sub">${h.purpose==='trading'?'⚡ ট্রেডিং':'📈 ইনভেস্টিং'}</div></td>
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
    <div style="text-align:right"><div style="font-size:22px;font-weight:800">৳${advN(cp)}</div>${st?`<div class="pnl ${advCls(st.chg)}" style="font-size:12px">${advPct(st.chg,2)} আজ</div>`:''}</div></div>
    <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button class="mini-btn" onclick="advWatch('${sym}',${(z&&z.buy_below)||(tr&&tr.best.entry)||0},${advEsc(JSON.stringify(fv?'ফেয়ার ভ্যালু '+fv.fair_value+', কিনুন '+(z&&z.buy_below)+' এর নিচে':'DSE Advisor'))})">+ Watchlist</button>
    <button class="mini-btn" onclick="advTrade('${sym}',${tr?advQty(tr.best.entry,tr.best.stop):0},${cp||0},'${tr?'trading':'investing'}','')">+ Add Trade</button></div></div>`;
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
    <button class="btn-primary" style="width:100%" onclick="advSavePrefs()">সংরক্ষণ</button></div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
function advSavePrefs(){
  const p=advPrefs();
  p.capital=Math.max(0,+document.getElementById('adv-p-cap').value||p.capital);
  p.risk=Math.min(10,Math.max(0.1,+document.getElementById('adv-p-risk').value||p.risk));
  p.maxPos=Math.min(100,Math.max(1,+document.getElementById('adv-p-max').value||p.maxPos));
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
  .adv-disc{font-size:11px;color:var(--muted);margin:18px 0 8px;text-align:center}
  @media(max-width:760px){.adv-grid2{grid-template-columns:1fr}.adv-input{min-width:0;width:100%}}`;
  document.head.appendChild(s);
}
