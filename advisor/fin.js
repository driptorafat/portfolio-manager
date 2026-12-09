/* ═══════════════════════════════════════════════════════════════════════════
   Financial-statement analytics for the 🧭 Advisor tab (browser port of the
   DSE Advisor Python engine: financials.py, valuation.py, pdf_extract.py).
   A "frame" is {periods:[...sorted], data:{period:{field:value}}}; money in one unit
   per company (e.g. BDT million), per-share values in BDT.
   ═══════════════════════════════════════════════════════════════════════════ */
const FIN_FIELDS = [
  ['revenue','Revenue / বিক্রয় আয়','Income'], ['cogs','Cost of Goods Sold / বিক্রিত পণ্যের ব্যয়','Income'],
  ['gross_profit','Gross Profit / মোট মুনাফা','Income'], ['sga','Admin + Selling Expenses / প্রশাসনিক ও বিক্রয় ব্যয়','Income'],
  ['operating_profit','Operating Profit (EBIT) / পরিচালন মুনাফা','Income'], ['finance_cost','Finance Cost / সুদ ব্যয়','Income'],
  ['other_income','Other / Non-operating Income / অন্যান্য আয়','Income'], ['profit_before_tax','Profit Before Tax / করপূর্ব মুনাফা','Income'],
  ['tax','Income Tax / আয়কর','Income'], ['net_profit','Net Profit (to owners) / নিট মুনাফা','Income'],
  ['depreciation','Depreciation & Amortization / অবচয়','Income'],
  ['eps','EPS (BDT) / শেয়ারপ্রতি আয়','Per share'], ['dps','Cash Dividend per Share (BDT) / শেয়ারপ্রতি নগদ লভ্যাংশ','Per share'],
  ['stock_dividend_pct','Stock Dividend % / বোনাস শেয়ার %','Per share'], ['nav_ps','NAV per Share (BDT) / শেয়ারপ্রতি সম্পদমূল্য','Per share'],
  ['shares','Shares Outstanding (million) / শেয়ার সংখ্যা (মিলিয়ন)','Per share'], ['price','Share Price at Period End (BDT) / বছরশেষে দাম','Per share'],
  ['total_assets','Total Assets / মোট সম্পদ','Balance'], ['current_assets','Current Assets / চলতি সম্পদ','Balance'],
  ['cash','Cash & Equivalents / নগদ','Balance'], ['receivables','Trade Receivables / প্রাপ্য','Balance'],
  ['inventory','Inventory / মজুদ','Balance'], ['ppe','Property, Plant & Equipment (net) / স্থায়ী সম্পদ','Balance'],
  ['total_liabilities','Total Liabilities / মোট দায়','Balance'], ['current_liabilities','Current Liabilities / চলতি দায়','Balance'],
  ['short_term_debt','Short-term Borrowings / স্বল্পমেয়াদি ঋণ','Balance'], ['long_term_debt','Long-term Borrowings / দীর্ঘমেয়াদি ঋণ','Balance'],
  ['total_equity',"Shareholders' Equity / মালিকানা স্বত্ব",'Balance'], ['retained_earnings','Retained Earnings / সংরক্ষিত আয়','Balance'],
  ['operating_cash_flow','Net Operating Cash Flow / পরিচালন নগদ প্রবাহ','Cash flow'], ['capex','Capital Expenditure (positive) / মূলধনী ব্যয়','Cash flow'],
  ['dividends_paid','Dividends Paid (positive) / প্রদত্ত লভ্যাংশ','Cash flow'],
];
const FIN_KEYS = FIN_FIELDS.map(f=>f[0]);
const FIN_LABEL = Object.fromEntries(FIN_FIELDS.map(f=>[f[0],f[1]])); FIN_LABEL.fcf='Free Cash Flow / ফ্রি ক্যাশ ফ্লো';
const FIN_ALIASES = {
  revenue:['revenue','turnover','net sales','sales','net revenue','total revenue','gross revenue'], cogs:['cost of goods sold','cost of sales','cogs','cost of revenue'],
  gross_profit:['gross profit'], sga:['administrative','selling','sg&a','operating expenses','distribution'],
  operating_profit:['operating profit','profit from operations','ebit','operating income'], finance_cost:['finance cost','financial expense','interest expense','finance expense'],
  other_income:['other income','non-operating income','finance income'], profit_before_tax:['profit before tax','pbt','profit before income tax'],
  tax:['income tax','tax expense','tax'], net_profit:['net profit','profit after tax','profit for the year','net income','pat'], depreciation:['depreciation'],
  eps:['eps','earnings per share','basic eps'], dps:['dps','dividend per share','cash dividend per share'], stock_dividend_pct:['stock dividend','bonus share'],
  nav_ps:['nav per share','navps','net asset value per share','book value per share'], shares:['shares outstanding','number of shares','no. of shares','shares'],
  price:['price','market price','closing price'], total_assets:['total assets'], current_assets:['current assets','total current assets'],
  cash:['cash and cash equivalents','cash & cash equivalents','cash'], receivables:['trade receivables','accounts receivable','receivables','trade and other receivables'],
  inventory:['inventories','inventory','stock in trade'], ppe:['property, plant and equipment','property plant and equipment','ppe','fixed assets'],
  total_liabilities:['total liabilities'], current_liabilities:['current liabilities','total current liabilities'],
  short_term_debt:['short term loan','short-term borrowings','short term borrowings','bank overdraft'], long_term_debt:['long term loan','long-term borrowings','long term borrowings','term loan'],
  total_equity:['total equity',"shareholders' equity",'shareholders equity','equity attributable'], retained_earnings:['retained earnings'],
  operating_cash_flow:['net cash from operating','operating cash flow','net cash generated from operating','cash flows from operating'],
  capex:['capital expenditure','acquisition of property','purchase of property','capex'], dividends_paid:['dividend paid','dividends paid'],
};

// ─── small numeric helpers (null = missing) ────────────────────────────────
const fnOk = v => v!=null && isFinite(v);
const fnDiv = (a,b) => (fnOk(a)&&fnOk(b)&&b!==0) ? a/b : null;
const fnMap2 = (A,B,fn) => A.map((a,i)=>{ const b=B[i]; return (fnOk(a)&&fnOk(b)) ? (v=>fnOk(v)?v:null)(fn(a,b)) : null; });
const fnPct = A => A.map((a,i)=> i===0?null:(fnOk(a)&&fnOk(A[i-1])&&A[i-1]!==0 ? (a/A[i-1]-1)*100 : null));
const fnClean = A => A.filter(fnOk);
const fnMean = A => { const c=fnClean(A); return c.length?c.reduce((x,y)=>x+y,0)/c.length:null; };
const fnClip = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
const fnMedian = A => { const s=fnClean(A).sort((a,b)=>a-b); if(!s.length) return null; const m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; };
const fnLast = A => { for(let i=A.length-1;i>=0;i--) if(fnOk(A[i])) return A[i]; return null; };
const fnTail = (A,n) => fnClean(A).slice(-n);

function finMatchField(label){
  const s=String(label==null?'':label).trim().toLowerCase();
  if(FIN_KEYS.includes(s)) return s;
  for(const [k,als] of Object.entries(FIN_ALIASES)) for(const a of als) if(s===a||s.startsWith(a)) return k;
  for(const [k,als] of Object.entries(FIN_ALIASES)) for(const a of als) if(a.length>4&&s.includes(a)) return k;
  return null;
}
const FIN_PERIOD_RE=/^(19|20)\d{2}([-_ ]?(Q[1-4]|H[12]|9M))?$/i;
function finNormPeriod(p){ return String(p).replace(/\.0$/,'').trim().toUpperCase().replace(/[ _]/g,'-').replace(/^(\d{4})(Q[1-4]|H[12]|9M)$/,'$1-$2'); }
function finToNum(v){
  if(v==null||v==='') return null; if(typeof v==='number') return isFinite(v)?v:null;
  let s=String(v).trim().replace(/,/g,'').replace(/৳|Tk\.?|BDT/gi,'').trim();
  if(s==='-'||s==='–'||s==='—') return null;
  const neg=s.startsWith('(')&&s.endsWith(')'); s=s.replace(/[()]/g,'');
  const n=parseFloat(s); return isFinite(n)?(neg?-n:n):null;
}
/** rows: array of arrays (first row = header). Accepts fields-as-rows (template) or periods-as-rows. */
function finParseRows(rows){
  rows=(rows||[]).filter(r=>r&&r.some(c=>c!==''&&c!=null));
  if(rows.length<2) return {periods:[],data:{}};
  const head=rows[0].map(c=>String(c==null?'':c).trim());
  const data={};
  const pcols=head.map((h,i)=>FIN_PERIOD_RE.test(h.replace(/\.0$/,''))?i:-1).filter(i=>i>=0);
  if(pcols.length){
    const keyCol=head.indexOf('field')>=0?head.indexOf('field'):0, labCol=head.indexOf('label');
    rows.slice(1).forEach(r=>{
      const k=finMatchField(r[keyCol])||(labCol>=0?finMatchField(r[labCol]):null); if(!k) return;
      pcols.forEach(i=>{ const v=finToNum(r[i]); if(v!=null){ const p=finNormPeriod(head[i]); (data[p]=data[p]||{})[k]=v; } });
    });
  } else {
    const fcols=head.map((h,i)=>i===0?null:finMatchField(h));
    rows.slice(1).forEach(r=>{
      const p=finNormPeriod(r[0]); if(!FIN_PERIOD_RE.test(p)) return;
      fcols.forEach((k,i)=>{ if(!k) return; const v=finToNum(r[i]); if(v!=null) (data[p]=data[p]||{})[k]=v; });
    });
  }
  return {periods:Object.keys(data).sort(), data};
}
function finParseCsv(text){
  const rows=[]; let row=[], cur='', q=false;
  text=String(text||'').replace(/^﻿/,'').replace(/```[a-z]*\n?/gi,'');
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(q){ if(ch==='"'){ if(text[i+1]==='"'){cur+='"';i++;} else q=false; } else cur+=ch; }
    else if(ch==='"') q=true;
    else if(ch===','||ch==='\t'){ row.push(cur); cur=''; }
    else if(ch==='\n'||ch==='\r'){ if(ch==='\r'&&text[i+1]==='\n') i++; row.push(cur); rows.push(row); row=[]; cur=''; }
    else cur+=ch;
  }
  if(cur!==''||row.length){ row.push(cur); rows.push(row); }
  return finParseRows(rows);
}
function finMerge(base, add){
  const data=JSON.parse(JSON.stringify((base&&base.data)||{}));
  Object.entries(add.data||{}).forEach(([p,vals])=>{ data[p]=Object.assign(data[p]||{}, vals); });
  return {periods:Object.keys(data).sort(), data};
}

// ─── analytics ─────────────────────────────────────────────────────────────
function finCols(frame){
  const P=frame.periods, c={};
  FIN_KEYS.forEach(k=>c[k]=P.map(p=>{ const v=(frame.data[p]||{})[k]; return fnOk(v)?+v:null; }));
  return c;
}
function finFillDerived(frame){
  const f=finCols(frame), n=frame.periods.length, or=(a,b)=>a.map((v,i)=>v!=null?v:b[i]);
  f.gross_profit=or(f.gross_profit, fnMap2(f.revenue,f.cogs,(a,b)=>a-b));
  f.cogs=or(f.cogs, fnMap2(f.revenue,f.gross_profit,(a,b)=>a-b));
  f.total_liabilities=or(f.total_liabilities, fnMap2(f.total_assets,f.total_equity,(a,b)=>a-b));
  f.total_equity=or(f.total_equity, fnMap2(f.total_assets,f.total_liabilities,(a,b)=>a-b));
  f.total_debt=f.short_term_debt.map((s,i)=>(s==null&&f.long_term_debt[i]==null)?null:(s||0)+(f.long_term_debt[i]||0));
  f.shares=or(f.shares, fnMap2(f.net_profit,f.eps,(a,b)=>b?a/b:null));
  f.eps=or(f.eps, fnMap2(f.net_profit,f.shares,(a,b)=>b?a/b:null));
  f.nav_ps=or(f.nav_ps, fnMap2(f.total_equity,f.shares,(a,b)=>b?a/b:null));
  f.fcf=fnMap2(f.operating_cash_flow,f.capex,(a,b)=>a-Math.abs(b));
  f.ebitda=fnMap2(f.operating_profit,f.depreciation,(a,b)=>a+b);
  f._n=n; f._periods=frame.periods.slice();
  return f;
}
function finRatios(frame){
  const f=finFillDerived(frame), n=f._n;
  const avg=k=>f[k].map((v,i)=> (i>0&&fnOk(v)&&fnOk(f[k][i-1])) ? (v+f[k][i-1])/2 : v);
  const eqA=avg('total_equity'), taA=avg('total_assets');
  const r={};
  const pos=A=>A.map(v=>fnOk(v)&&v>0?v:null);
  r['Revenue']=f.revenue; r['Net Profit']=f.net_profit; r['EPS']=f.eps; r['NAV/share']=f.nav_ps; r['DPS']=f.dps;
  r['Gross Margin %']=fnMap2(f.gross_profit,f.revenue,(a,b)=>100*a/b);
  r['Operating Margin %']=fnMap2(f.operating_profit,f.revenue,(a,b)=>100*a/b);
  r['Net Margin %']=fnMap2(f.net_profit,f.revenue,(a,b)=>100*a/b);
  r['ROE %']=fnMap2(f.net_profit,eqA,(a,b)=>100*a/b);
  r['ROA %']=fnMap2(f.net_profit,taA,(a,b)=>100*a/b);
  const taxRate=f.tax.map((t,i)=>{ const v=fnDiv(t,f.profit_before_tax[i]); return v==null?0.275:fnClip(v,0,0.5); });
  const invested=f.total_equity.map((e,i)=>fnOk(e)?e+(f.total_debt[i]||0)-(f.cash[i]||0):null).map(v=>fnOk(v)&&v>0?v:null);
  r['ROIC %']=f.operating_profit.map((o,i)=>fnOk(o)&&invested[i]?100*o*(1-taxRate[i])/invested[i]:null);
  r['Current Ratio']=fnMap2(f.current_assets,f.current_liabilities,(a,b)=>a/b);
  r['Quick Ratio']=fnMap2(f.current_assets.map((c,i)=>fnOk(c)?c-(f.inventory[i]||0):null),f.current_liabilities,(a,b)=>a/b);
  r['Debt/Equity']=fnMap2(f.total_debt,f.total_equity,(a,b)=>a/b);
  r['Liabilities/Equity']=fnMap2(f.total_liabilities,f.total_equity,(a,b)=>a/b);
  r['Interest Coverage']=fnMap2(f.operating_profit,pos(f.finance_cost),(a,b)=>a/b);
  r['Asset Turnover']=fnMap2(f.revenue,taA,(a,b)=>a/b);
  r['Receivable Days']=fnMap2(f.receivables,f.revenue,(a,b)=>365*a/b);
  r['Inventory Days']=fnMap2(f.inventory,f.cogs,(a,b)=>365*a/b);
  r['Operating Cash Flow']=f.operating_cash_flow; r['Free Cash Flow']=f.fcf;
  r['FCF Margin %']=fnMap2(f.fcf,f.revenue,(a,b)=>100*a/b);
  r['OCF / Net Profit']=fnMap2(f.operating_cash_flow,pos(f.net_profit),(a,b)=>a/b);
  r['Accruals % Assets']=f.net_profit.map((np_,i)=>fnOk(np_)&&fnOk(f.operating_cash_flow[i])?fnDiv(100*(np_-f.operating_cash_flow[i]),f.total_assets[i]):null);
  r['Capex / Depreciation']=fnMap2(f.capex.map(v=>fnOk(v)?Math.abs(v):null),pos(f.depreciation),(a,b)=>a/b);
  r['Payout %']=fnMap2(f.dps,pos(f.eps),(a,b)=>100*a/b);
  r['Revenue Growth %']=fnPct(f.revenue); r['Net Profit Growth %']=fnPct(f.net_profit); r['EPS Growth %']=fnPct(f.eps); r['NAV Growth %']=fnPct(f.nav_ps);
  if(f.price.some(fnOk)){
    r['P/E']=fnMap2(f.price,pos(f.eps),(a,b)=>a/b); r['P/B']=fnMap2(f.price,pos(f.nav_ps),(a,b)=>a/b);
    r['Dividend Yield %']=fnMap2(f.dps,f.price,(a,b)=>100*a/b);
  }
  return {r, f};
}
function finCagrSeries(A){ const s=fnClean(A); if(s.length<3||s[0]<=0||s[s.length-1]<=0) return null; return (Math.pow(s[s.length-1]/s[0],1/(s.length-1))-1)*100; }
function finCagrTable(f, keys=['revenue','net_profit','eps','nav_ps','operating_cash_flow','fcf','dps']){
  const n=f._n; let w=[3,5,10,15,20].filter(x=>x<n); w.push(n-1); w=[...new Set(w.filter(x=>x>=1))].sort((a,b)=>a-b);
  const rows=[];
  keys.forEach(k=>{ const s=f[k]; if(!s) return; const row={label:FIN_LABEL[k]||k};
    w.forEach(x=>{ const a=s[n-1-x], b=s[n-1]; row[x+'Y']=(a>0&&b>0)?Math.round((Math.pow(b/a,1/x)-1)*1000)/10:null; }); rows.push(row); });
  return {windows:w.map(x=>x+'Y'), rows};
}
function finPiotroski(f){
  const out={}, P=f._periods, g=(k,i)=>fnOk(f[k][i])?f[k][i]:null;
  for(let i=1;i<P.length;i++){
    const roa=j=>(g('net_profit',j)!=null&&g('total_assets',j))?g('net_profit',j)/g('total_assets',j):null;
    const lev=j=>g('total_assets',j)?(g('long_term_debt',j)||0)/g('total_assets',j):null;
    const cr=j=>(g('current_assets',j)&&g('current_liabilities',j))?g('current_assets',j)/g('current_liabilities',j):null;
    const gm=j=>(g('gross_profit',j)!=null&&g('revenue',j))?g('gross_profit',j)/g('revenue',j):null;
    const at=j=>(g('revenue',j)&&g('total_assets',j))?g('revenue',j)/g('total_assets',j):null;
    const both=(a,b,fn)=>(a!=null&&b!=null)?fn(a,b):null;
    const tests={
      'ROA > 0': roa(i)!=null?roa(i)>0:null,
      'Operating CF > 0': g('operating_cash_flow',i)!=null?g('operating_cash_flow',i)>0:null,
      'ROA improved': both(roa(i),roa(i-1),(a,b)=>a>b),
      'CFO > Net income (quality)': both(g('operating_cash_flow',i),g('net_profit',i),(a,b)=>a>b),
      'Leverage fell': both(lev(i),lev(i-1),(a,b)=>a<=b),
      'Current ratio improved': (cr(i)&&cr(i-1))?cr(i)>cr(i-1):null,
      'No new shares issued': (g('shares',i)&&g('shares',i-1))?g('shares',i)<=g('shares',i-1)*1.001:null,
      'Gross margin improved': both(gm(i),gm(i-1),(a,b)=>a>b),
      'Asset turnover improved': (at(i)&&at(i-1))?at(i)>at(i-1):null,
    };
    const known=Object.values(tests).filter(v=>v!=null);
    out[P[i]]={score:known.filter(Boolean).length, tested:known.length, tests};
  }
  return out;
}
function finAltman(f){
  const out={}, P=f._periods;
  P.forEach((p,i)=>{
    const ta=f.total_assets[i], tl=f.total_liabilities[i]; if(!ta||!tl) return;
    const x1=fnDiv((f.current_assets[i]!=null&&f.current_liabilities[i]!=null)?f.current_assets[i]-f.current_liabilities[i]:null, ta);
    const x2=(f.retained_earnings[i]||0)/ta, x3=fnDiv(f.operating_profit[i],ta), x4=fnDiv(f.total_equity[i],tl);
    if([x1,x3,x4].some(v=>v==null)) return;
    const z=3.25+6.56*x1+3.26*x2+6.72*x3+1.05*x4;
    out[p]={z:Math.round(z*100)/100, zone:z>5.85?'নিরাপদ':z>4.35?'ধূসর অঞ্চল':'বিপদ অঞ্চল'};
  });
  return out;
}
function finBeneish(f){
  const out={}, P=f._periods;
  for(let i=1;i<P.length;i++){
    const c=k=>f[k][i], p=k=>f[k][i-1];
    const v=[
      ((c('receivables')/c('revenue'))/(p('receivables')/p('revenue'))),
      (((p('revenue')-p('cogs'))/p('revenue'))/((c('revenue')-c('cogs'))/c('revenue'))),
      ((1-(c('current_assets')+c('ppe'))/c('total_assets'))/(1-(p('current_assets')+p('ppe'))/p('total_assets'))),
      (c('revenue')/p('revenue')),
      ((p('depreciation')/(p('depreciation')+p('ppe')))/(c('depreciation')/(c('depreciation')+c('ppe')))),
      ((c('sga')/c('revenue'))/(p('sga')/p('revenue'))),
      ((c('total_liabilities')/c('total_assets'))/(p('total_liabilities')/p('total_assets'))),
      ((c('net_profit')-c('operating_cash_flow'))/c('total_assets')),
    ];
    const needed=['receivables','revenue','cogs','current_assets','ppe','total_assets','depreciation','sga','total_liabilities','net_profit','operating_cash_flow'];
    if(needed.some(k=>c(k)==null||p(k)==null)||v.some(x=>!fnOk(x))) continue;
    const [dsri,gmi,aqi,sgi,depi,sgai,lvgi,tata]=v;
    const m=-4.84+0.92*dsri+0.528*gmi+0.404*aqi+0.892*sgi+0.115*depi-0.172*sgai+4.679*tata-0.327*lvgi;
    out[P[i]]={m:Math.round(m*100)/100, flag:m>-1.78};
  }
  return out;
}
function finCommonSize(f){
  const out={};
  ['cogs','gross_profit','sga','operating_profit','finance_cost','tax','net_profit'].forEach(k=>out[FIN_LABEL[k]+' (% রাজস্ব)']=fnMap2(f[k],f.revenue,(a,b)=>100*a/b));
  ['cash','receivables','inventory','ppe','current_assets','total_liabilities','total_equity'].forEach(k=>out[FIN_LABEL[k]+' (% মোট সম্পদ)']=fnMap2(f[k],f.total_assets,(a,b)=>100*a/b));
  return out;
}
function finTTM(qframe){
  const P=qframe.periods; if(P.length<4) return null;
  const flows=['revenue','cogs','gross_profit','sga','operating_profit','finance_cost','other_income','profit_before_tax','tax','net_profit','depreciation','eps','operating_cash_flow','capex','dividends_paid','dps'];
  const last4=P.slice(-4).map(p=>qframe.data[p]||{}), t=Object.assign({}, qframe.data[P[P.length-1]]);
  flows.forEach(k=>{ if(last4.every(d=>fnOk(d[k]))) t[k]=last4.reduce((a,d)=>a+d[k],0); });
  return t;
}

// ─── valuation (port of valuation.py) ──────────────────────────────────────
const fvOk=v=>fnOk(v)&&v>0;
function fvModels(inp, s){
  const r=s.coe, tg=s.tg, rf=s.rf, eps=inp.eps, norm=inp.norm_eps||eps, g=inp.growth_pct;
  const gD=g==null?null:fnClip(g,-5,20), cash=fvOk(inp.fcf_ps)?inp.fcf_ps:norm;
  const dcf=(base,g1p)=>{ if(!fvOk(base)) return null; const R=r/100,T=tg/100; if(R<=T) return null; const g1=fnClip(g1p||0,-10,25)/100; let pv=0,cf=base;
    for(let t=1;t<=10;t++){ const gg=t<=5?g1:g1+(T-g1)*(t-5)/5; cf*=1+gg; pv+=cf/Math.pow(1+R,t); } return pv+cf*(1+T)/(R-T)/Math.pow(1+R,10); };
  const ddm=(d,gp)=>{ if(!fvOk(d)) return null; const R=r/100,G=fnClip(gp||0,-5,10)/100; return R<=G?null:d*(1+G)/(R-G); };
  const jpb=(b,roe,gp)=>{ if(!(fvOk(b)&&roe)) return null; const R=r/100,G=fnClip(gp||0,0,10)/100,E=roe/100; return (R<=G||E<=G)?null:b*(E-G)/(R-G); };
  return {
    'Graham Number': (fvOk(eps)&&fvOk(inp.bvps))?Math.sqrt(22.5*eps*inp.bvps):null,
    'Graham Formula': (fvOk(norm)&&rf)?norm*(8.5+2*fnClip(g||0,0,15))*4.4/rf:null,
    'Earnings Power Value': fvOk(norm)?norm/(r/100):null,
    'DCF (2-stage)': dcf(cash, gD!=null?gD:tg),
    'Dividend Discount': ddm(inp.dps, g!=null?Math.min(g||0,tg):tg),
    'Justified P/B (ROE)': jpb(inp.bvps, inp.roe_pct, Math.min(g||tg,tg)),
    'Sector P/E': (fvOk(norm)&&fvOk(inp.sector_pe))?norm*Math.min(inp.sector_pe,30):null,
    'Lynch PEGY': (fvOk(norm)&&g!=null)?norm*fnClip((g||0)+(inp.div_yield_pct||0),5,25):null,
  };
}
function fvFairValue(inp, s){
  const models=fvModels(inp,s), vals=Object.values(models).filter(fvOk);
  const rm={}; Object.entries(models).forEach(([k,v])=>rm[k]=fvOk(v)?Math.round(v*100)/100:null);
  if(!vals.length) return {models:rm, fair_value:null};
  const med=fnMedian(vals), trimmed=vals.filter(v=>v>=med/3&&v<=med*3); const use=trimmed.length?trimmed:vals;
  const fv=fnMedian(use), mos=s.mos/100, R=v=>Math.round(v*100)/100;
  return {models:rm, fair_value:R(fv), low:R(Math.min(...use)), high:R(Math.max(...use)), n_models:use.length,
    zones:{strong_buy_below:R(fv*(1-mos-0.10)), buy_below:R(fv*(1-mos)), accumulate_below:R(fv*0.9), fair_value:R(fv), overvalued_above:R(fv*1.2)}};
}
function fvVerdict(price, fvr){
  const fv=fvr&&fvr.fair_value; if(!fv||!price) return {stars:null,label:'ডেটা অপর্যাপ্ত',upside_pct:null};
  const x=price/fv; let st,l;
  if(x<=0.6){st=5;l='অত্যন্ত অবমূল্যায়িত — শক্তিশালী কেনার জোন';} else if(x<=0.8){st=4;l='অবমূল্যায়িত — কেনার জোন (মার্জিন অব সেফটি আছে)';}
  else if(x<=1.05){st=3;l='ন্যায্য দামের কাছাকাছি — ধাপে ধাপে জমানো যায়';} else if(x<=1.25){st=2;l='কিছুটা অতিমূল্যায়িত — অপেক্ষা করুন';}
  else {st=1;l='অতিমূল্যায়িত — নতুন কেনা এড়িয়ে চলুন';}
  return {stars:st,label:l,upside_pct:Math.round((fv/price-1)*1000)/10,price_to_fv:Math.round(x*100)/100};
}
function finValuationInputs(f, r, price, sectorPe){
  const n=f._n, eps=fnLast(f.eps), epsT=fnTail(f.eps,5), normEps=epsT.length?fnMean(epsT):null;
  const gs=[finCagrSeries(f.revenue),finCagrSeries(f.eps)].filter(v=>v!=null);
  const growth=gs.length?fnClip(Math.min(...gs),-10,20):null;
  const fcfps=fnTail(fnMap2(f.fcf,f.shares,(a,b)=>a/b),3); const fcf_ps=fcfps.length?fnMean(fcfps):null;
  const roeT=fnTail(r['ROE %'],5), roe=roeT.length?fnMean(roeT):null;
  const dps=fnOk(f.dps[n-1])?f.dps[n-1]:null;
  price=price||(fnOk(f.price[n-1])?f.price[n-1]:null);
  return {inputs:{eps, norm_eps:normEps, bvps:f.nav_ps[n-1], growth_pct:growth, dps, roe_pct:roe, sector_pe:sectorPe,
    fcf_ps:(fcf_ps&&fcf_ps>0)?fcf_ps:null, div_yield_pct:(dps&&price)?dps/price*100:0}, price};
}
function finTrendWord(A){
  const s=fnClean(A); if(s.length<3) return 'পর্যাপ্ত ইতিহাস নেই';
  const n=s.length, xm=(n-1)/2, ym=s.reduce((a,b)=>a+b,0)/n; let num=0,den=0;
  s.forEach((y,i)=>{ num+=(i-xm)*(y-ym); den+=(i-xm)*(i-xm); });
  const rel=(num/den)/(Math.abs(ym)||1);
  return rel>0.03?'ঊর্ধ্বমুখী':rel<-0.03?'নিম্নমুখী':'স্থিতিশীল';
}

// ─── advisor report (port of advisor_report) ───────────────────────────────
function finReport(code, frame, s, price, sectorPe, prof){
  const {r,f}=finRatios(frame), n=f._n;
  const vi=finValuationInputs(f,r,price,sectorPe); price=vi.price;
  const fv=fvFairValue(vi.inputs,s), verdict=fvVerdict(price,fv);
  const pio=finPiotroski(f), alt=finAltman(f), ben=finBeneish(f), cg=finCagrTable(f);
  const F=(v,d=1)=>fnOk(v)?(+v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
  const lastOf=k=>{ const a=r[k]; return a?a[n-1]:null; };
  let score=0; const strengths=[], risks=[];
  const add=(cond,good,bad,w=1)=>{ if(cond==null) return; if(cond){strengths.push(good);score+=w;} else if(bad){risks.push(bad);score-=w;} };
  const roeT=fnTail(r['ROE %'],5), roeAvg=roeT.length?fnMean(roeT):null;
  add(roeAvg==null?null:roeAvg>=15, `উচ্চ ও টেকসই ROE (গড় ${F(roeAvg)}%) — মূলধন দক্ষভাবে ব্যবহার হচ্ছে (Buffett এর মানদণ্ড ≥১৫%)`,
      `ROE গড় ${F(roeAvg)}% — খরচ-অব-ইকুইটি (${s.coe}%) এর নিচে হলে মূল্য সৃষ্টি হচ্ছে না`, 2);
  const revC=finCagrSeries(f.revenue); add(revC==null?null:revC>8, `রাজস্ব বার্ষিক ${F(revC)}% হারে বেড়েছে`, `রাজস্ব প্রবৃদ্ধি দুর্বল (${F(revC)}% CAGR)`);
  const epsC=finCagrSeries(f.eps); add(epsC==null?null:epsC>8, `EPS বার্ষিক ${F(epsC)}% হারে বেড়েছে`, `EPS প্রবৃদ্ধি দুর্বল/ঋণাত্মক (${F(epsC)}% CAGR)`, 2);
  const nm=fnClean(r['Net Margin %']);
  if(nm.length>=3){ const prevAvg=fnMean(nm.slice(0,-1)), last=nm[nm.length-1], diff=last-prevAvg;
    add(Math.abs(diff)<0.5?null:diff>0, `নিট মার্জিন উন্নত হচ্ছে (${F(last)}% বনাম গড় ${F(prevAvg)}%)`, `নিট মার্জিন সংকুচিত (${F(last)}% বনাম গড় ${F(prevAvg)}%) — খরচ চাপ বা মূল্য প্রতিযোগিতা`); }
  const de=lastOf('Debt/Equity'); add(de==null?null:de<0.5, `ঋণ কম (D/E ${F(de,2)})`, `ঋণের চাপ বেশি (D/E ${F(de,2)})`, 2);
  const ic=lastOf('Interest Coverage'); if(ic!=null) add(ic>4, `সুদ পরিশোধ ক্ষমতা ভালো (কভারেজ ${F(ic)}x)`, `সুদ কভারেজ দুর্বল (${F(ic)}x) — সুদের হার বাড়লে মুনাফা ঝুঁকিতে`);
  const ocfT=fnTail(r['OCF / Net Profit'],3), ocfNi=ocfT.length?fnMean(ocfT):null;
  add(ocfNi==null?null:ocfNi>=0.9, `আয়ের মান ভালো — পরিচালন নগদ প্রবাহ নিট মুনাফার ${F(ocfNi,2)} গুণ`, `আয়ের মান প্রশ্নবিদ্ধ — নগদ প্রবাহ নিট মুনাফার মাত্র ${F(ocfNi,2)} গুণ (কাগুজে মুনাফা?)`, 2);
  const fcfT=fnTail(f.fcf,3); if(fcfT.length) add(fnMean(fcfT)>0, 'ধারাবাহিকভাবে ফ্রি ক্যাশ ফ্লো ইতিবাচক', 'ফ্রি ক্যাশ ফ্লো ঋণাত্মক — প্রবৃদ্ধির জন্য ঋণ/শেয়ারের ওপর নির্ভরশীল');
  const cr=lastOf('Current Ratio'); if(cr!=null) add(cr>=1.2, `স্বল্পমেয়াদি তারল্য পর্যাপ্ত (কারেন্ট রেশিও ${F(cr,2)})`, `তারল্য সংকটের ঝুঁকি (কারেন্ট রেশিও ${F(cr,2)})`);
  const sh=fnClean(f.shares); if(sh.length>=2){ const dil=(sh[sh.length-1]/sh[0]-1)*100; add(dil<15,'শেয়ার সংখ্যা মোটামুটি স্থির — ডাইলিউশন কম',`শেয়ার সংখ্যা ${F(dil)}% বেড়েছে (বোনাস/রাইট) — প্রতি শেয়ারে আয় কমে যায়`); }
  const pk=Object.keys(pio); if(pk.length){ const lp=pio[pk[pk.length-1]]; add(lp.score>=0.6*lp.tested, `Piotroski F-score ${lp.score}/${lp.tested} — আর্থিক অবস্থা শক্তিশালী হচ্ছে`, `Piotroski F-score ${lp.score}/${lp.tested} — মৌলিক অবস্থা দুর্বল হচ্ছে`); }
  const ak=Object.keys(alt); if(ak.length){ const la=alt[ak[ak.length-1]]; add(la.z>4.35, `Altman Z'' = ${la.z} (${la.zone}) — দেউলিয়া ঝুঁকি কম`, `Altman Z'' = ${la.z} (${la.zone}) — আর্থিক সংকটের ঝুঁকি`, 2); }
  const bk=Object.keys(ben); if(bk.length){ const lb=ben[bk[bk.length-1]];
    if(lb.flag){ risks.push(`Beneish M-score ${lb.m} (> −1.78) — হিসাব কারসাজির সম্ভাবনা; অডিটরের মতামত ও নোট পড়ুন`); score-=2; }
    else strengths.push(`Beneish M-score ${lb.m} — কারসাজির লক্ষণ নেই`); }
  const po=fnClean(r['Payout %']); if(po.length){ const pl=po[po.length-1];
    add(pl>=20&&pl<=80, `লভ্যাংশ নীতি টেকসই (পে-আউট ${F(pl)}%)`, `পে-আউট ${F(pl)}% — ${pl>80?'অতিরিক্ত, টেকসই নাও হতে পারে':'কম, শেয়ারহোল্ডাররা নগদ কম পাচ্ছেন'}`); }
  if(prof){ if(prof.category==='Z'){ risks.push('DSE তে Z ক্যাটাগরি — লেনদেন নিষ্পত্তি ধীর ও ঝুঁকি বেশি'); score-=3; }
    if(prof.sponsor!=null&&prof.sponsor<30) risks.push(`স্পন্সর শেয়ার ${F(prof.sponsor)}% — ৩০% এর নিচে`); }
  const stars=verdict.stars, quality=score>=8?'উচ্চ':score>=3?'মাঝারি':'নিম্ন';
  let rec;
  if(stars==null) rec='দাম/ভ্যালুয়েশন ডেটা অপর্যাপ্ত — বছরশেষের দাম বা বর্তমান দাম দিন';
  else if(quality==='উচ্চ'&&stars>=4) rec='<b>কিনুন (Buy)</b> — মানসম্পন্ন ব্যবসা, যুক্তিসঙ্গত মার্জিন অব সেফটিতে পাওয়া যাচ্ছে';
  else if(quality==='উচ্চ'&&stars===3) rec='<b>ধাপে ধাপে জমান (Accumulate)</b> — ভালো ব্যবসা, দাম ন্যায্যের কাছাকাছি; দরপতনে বেশি কিনুন';
  else if(quality==='মাঝারি'&&stars>=4) rec='<b>সতর্কভাবে কিনুন (Speculative Buy)</b> — সস্তা, কিন্তু মৌলিক দুর্বলতা আছে; পজিশন ছোট রাখুন';
  else if(stars<=2) rec='<b>এড়িয়ে চলুন / মুনাফা তুলুন (Avoid/Trim)</b> — দাম ন্যায্য মূল্যের চেয়ে বেশি';
  else rec='<b>হোল্ড/পর্যবেক্ষণ (Hold/Watch)</b> — স্পষ্ট সুবিধা নেই, ভ্যালুয়েশন বা ফলাফলের উন্নতির অপেক্ষা করুন';
  const z=fv.zones; const zones=z?[
    `🎯 ন্যায্য মূল্য (Fair Value): <b>${F(fv.fair_value,2)} টাকা</b> (মডেলের পরিসর ${F(fv.low,2)}–${F(fv.high,2)})`,
    `🟢 শক্তিশালী কেনার দাম: ≤ <b>${F(z.strong_buy_below,2)}</b>`, `🟢 কেনার দাম (${s.mos}% মার্জিন অব সেফটি): ≤ <b>${F(z.buy_below,2)}</b>`,
    `🟡 জমানোর জোন: ≤ ${F(z.accumulate_below,2)}`, `🔴 অতিমূল্যায়িত: ≥ ${F(z.overvalued_above,2)} — এখানে আংশিক মুনাফা তোলার কথা ভাবুন`]:[];
  const todo=['📐 পজিশন সাইজ: একটি শেয়ারে পোর্টফোলিওর ৫–১০% এর বেশি নয়; ৩ ধাপে কিনুন (৪০%/৩০%/৩০%)',
    '🔁 পুনর্মূল্যায়ন: প্রতি কোয়ার্টারের রিপোর্ট আপলোড করুন; EPS প্রবৃদ্ধি বা ROE অনুমান ভাঙলে থিসিস পুনর্বিবেচনা করুন',
    '🧾 যাচাই করুন: অডিটরের মতামত (qualified/emphasis of matter), সংশ্লিষ্ট পক্ষ লেনদেন, স্পন্সর শেয়ার বিক্রির ঘোষণা'];
  const trends=`রাজস্ব: ${finTrendWord(f.revenue)}, নিট মুনাফা: ${finTrendWord(f.net_profit)}, EPS: ${finTrendWord(f.eps)}, মার্জিন: ${finTrendWord(r['Net Margin %'])}, ROE: ${finTrendWord(r['ROE %'])}`;
  return {r,f,fv,verdict,price,inputs:vi.inputs,pio,alt,ben,cg,score,quality,rec,strengths,risks,zones,todo,trends,stars};
}

// ─── free PDF reading (port of pdf_extract.py; text comes from pdf.js) ─────
const FIN_PDF_PATTERNS = {
  revenue:'(net )?(revenue|turnover|sales)( from contracts? with customers| revenue)?\\b', cogs:'cost of (goods sold|sales|revenue)',
  gross_profit:'gross (profit|margin)', operating_profit:'(operating profit|profit from operations?|operating income|results? from operating activities)',
  finance_cost:'(finance (cost|expense)s?|financial (cost|expense)s?|interest expenses?)', other_income:'(other (operating )?income|non[- ]operating income|finance income)',
  profit_before_tax:'(net )?profit before (income )?tax', tax:'(total )?income tax expenses?|tax expenses?\\b',
  net_profit:'(net )?profit (after (income )?tax|for the (year|period))', depreciation:'depreciation( and amorti[sz]ation)?',
  eps:'(basic )?earnings per share|eps\\b', nav_ps:'(net asset value|nav)( \\(nav\\))? per share', total_assets:'total assets',
  current_assets:'total current assets', cash:'cash (and|&) cash equivalents', receivables:'(trade (and other )?receivables|accounts receivables?)',
  inventory:'inventor(y|ies)', ppe:'property,? plant (and|&) equipment', total_liabilities:'total liabilities\\b(?! and)',
  current_liabilities:'total current liabilities', short_term_debt:'short[- ]term (loans?|borrowings?)',
  long_term_debt:'long[- ]term (loans?|borrowings?)( - non[- ]current portion)?',
  total_equity:"(total (share ?holders'?|equity holders'?) equity|total equity|equity attributable to (the )?(owners|equity holders|shareholders))",
  retained_earnings:'retained earnings', operating_cash_flow:'net cash (flows? )?(generated |provided )?(from|by|used in) operating',
  capex:'(acquisition|purchase)s? of property,? plant', dividends_paid:'dividends? paid', shares:'(weighted average )?number of (ordinary )?shares',
};
const FIN_PDF_SGA=['(general and )?administrative( and general)? expenses?','(selling|distribution|marketing)( and distribution)?( expenses?| costs?)'];
const FIN_PER_SHARE=new Set(['eps','nav_ps','dps']), FIN_ABS=new Set(['capex','dividends_paid','cogs','finance_cost','tax','depreciation']);
const FIN_STMT_RE=/statement of (financial position|profit or loss|comprehensive income|cash flows?)|balance sheet|income statement/i;
const FIN_YEAR_RE=/(?<![\d,])(20[0-4]\d|19[89]\d)(?![\d,])/g;
const FIN_NUM_RE=/\(?-?\d[\d,]*(?:\.\d+)?\)?|(?<=\s)[-–—](?=\s|$)/g;
function finPdfNum(t){ t=t.trim(); if(['-','–','—'].includes(t)) return 0; const neg=(t.startsWith('(')&&t.endsWith(')'))||t.startsWith('-');
  const v=parseFloat(t.replace(/[()\-]/g,'').replace(/,/g,'')); return isFinite(v)?(neg?-v:v):null; }
function finPdfNums(rest){ return ((' '+rest).match(FIN_NUM_RE)||[]).map(finPdfNum).filter(v=>v!=null); }
function finHeaderYears(line){
  const ys=(line.match(FIN_YEAR_RE)||[]).map(Number);
  if(ys.length>=2&&new Set(ys).size===ys.length&&ys.every((y,i)=>i===0||Math.abs(y-ys[i-1])===1)){
    const others=(line.match(FIN_NUM_RE)||[]).filter(t=>!/^(20[0-4]\d|19[89]\d)$/.test(t.replace(/[()]/g,'')));
    if(others.length<=ys.length) return ys;
  }
  return null;
}
function finUnitDivisor(t){ t=t.toLowerCase();
  if(/(in|taka|tk\.?|bdt)\s*(in\s*)?(million|mn)\b|figures in million/.test(t)) return 1;
  if(/in\s*'?000|'000|in thousands?|taka in thousand/.test(t)) return 1e3;
  if(/crore/.test(t)) return 0.1; return null; }
function finExtractFromTexts(texts){
  const total=texts.reduce((a,t)=>a+t.length,0);
  const info={pages:texts.length, chars:total, scanned:total<500, statement_pages:[], consolidated:false, unit:null, found:{}};
  if(total<500) return {frame:{periods:[],data:{}}, info};
  let stmt=texts.map((t,i)=>FIN_STMT_RE.test(t.slice(0,600))?i:-1).filter(i=>i>=0);
  const cons=stmt.filter(i=>/consolidated/i.test(texts[i].slice(0,600)));
  if(cons.length){ info.consolidated=true; stmt=cons.concat(stmt.filter(i=>!cons.includes(i))); }
  info.statement_pages=stmt.map(i=>i+1);
  const order=stmt.concat(texts.map((_,i)=>i).filter(i=>!stmt.includes(i)));
  const pats=Object.entries(FIN_PDF_PATTERNS).map(([k,p])=>[k,new RegExp('^\\s*(?:\\d{1,2}(?:\\.\\d+)?\\s+)?(?:'+p+')','i')]);
  const sgaPats=FIN_PDF_SGA.map(p=>new RegExp('^\\s*(?:'+p+')','i'));
  const values={}, units={}, sga={};
  order.forEach(pi=>{
    const text=texts[pi], unit=finUnitDivisor(text.slice(0,1500)); let years=null;
    text.split('\n').forEach(line=>{
      const hy=finHeaderYears(line); if(hy){ years=hy; return; } if(!years) return;
      for(const [k,rx] of pats){ const m=line.match(rx); if(!m) continue;
        let nums=finPdfNums(line.slice(m[0].length)); if(nums.length<years.length) break;
        if(nums.length>years.length) nums=nums.slice(nums.length-years.length);
        years.forEach((y,i)=>{ const key=k+'|'+y; if(!(key in values)){ values[key]=nums[i]; units[key]=unit; if(!(k in info.found)) info.found[k]=pi+1; } });
        break; }
      sgaPats.forEach((rx,j)=>{ const m=line.match(rx); if(!m) return; let nums=finPdfNums(line.slice(m[0].length));
        if(nums.length>=years.length){ nums=nums.slice(nums.length-years.length); years.forEach((y,i)=>{ const key=j+'|'+y; if(!(key in sga)) sga[key]=nums[i]; }); } });
    });
  });
  Object.entries(sga).forEach(([key,v])=>{ const y=key.split('|')[1], k='sga|'+y; values[k]=(values[k]||0)+Math.abs(v); if(!(k in units)) units[k]=units['revenue|'+y]; });
  if(!Object.keys(values).length) return {frame:{periods:[],data:{}}, info};
  const big=Object.entries(values).filter(([key])=>units[key]==null&&/^(revenue|total_assets|total_equity)\|/.test(key)).map(([,v])=>Math.abs(v));
  const med=fnMedian(big)||0, inferred=med>1e7?1e6:med>1e4?1e3:1;
  const data={}, used={};
  Object.entries(values).forEach(([key,v])=>{ const [k,y]=key.split('|'); if(!FIN_KEYS.includes(k)) return;
    if(FIN_ABS.has(k)) v=Math.abs(v);
    if(!FIN_PER_SHARE.has(k)&&!['shares','stock_dividend_pct','price'].includes(k)){ const d=units[key]||inferred; used[d]=(used[d]||0)+1; v=v/d; }
    if(k==='shares'&&v>=1e5) v=v/1e6;
    (data[y]=data[y]||{})[k]=v; });
  const names={1000000:'Taka',1000:"Taka '000",1:'Million',0.1:'Crore'};
  info.unit=Object.entries(used).sort((a,b)=>b[1]-a[1]).map(([u])=>names[u]||u).join(', ');
  return {frame:{periods:Object.keys(data).sort(), data}, info};
}
/** pdf.js text items → one string per page, lines rebuilt from y positions */
async function finPdfPageTexts(arrayBuffer, onProgress){
  const pdfjs=window.pdfjsLib; const doc=await pdfjs.getDocument({data:arrayBuffer}).promise; const out=[];
  const N=Math.min(doc.numPages,500);
  for(let i=1;i<=N;i++){
    const page=await doc.getPage(i), tc=await page.getTextContent();
    const items=tc.items.filter(it=>it.str&&it.str.trim()).map(it=>({s:it.str,x:it.transform[4],y:it.transform[5],w:it.width||0}));
    items.sort((a,b)=>b.y-a.y||a.x-b.x);
    const lines=[]; items.forEach(it=>{ const L=lines[lines.length-1]; if(L&&Math.abs(L.y-it.y)<3) L.items.push(it); else lines.push({y:it.y,items:[it]}); });
    out.push(lines.map(L=>L.items.sort((a,b)=>a.x-b.x).reduce((acc,it,j,arr)=>{ if(j===0) return it.s; const prev=arr[j-1]; const gap=it.x-(prev.x+prev.w); return acc+(gap>1.5?' ':'')+it.s; },'')).join('\n'));
    if(onProgress) onProgress(i,N);
  }
  return out;
}
const FIN_CLAUDE_PROMPT = `এই PDF টি একটি DSE-তালিকাভুক্ত কোম্পানির আর্থিক রিপোর্ট। নিচের ফিল্ডগুলোর মান বের করে একটি CSV দাও।
- প্রথম কলাম "field", তারপর প্রতিটি বছরের জন্য একটি কলাম (যেমন 2023,2024); কোয়ার্টার হলে 2024-Q1 ইত্যাদি।
- রিপোর্টে যত বছর আছে (৫/১০ বছরের হাইলাইটসহ) সব দাও। Consolidated বিবরণী ব্যবহার করো।
- সব টাকার অঙ্ক মিলিয়ন টাকায় (যেমন Tk 1,234,567,890 -> 1234.57); শেয়ার সংখ্যা মিলিয়নে।
- EPS, dps (শেয়ারপ্রতি নগদ লভ্যাংশ টাকায়), nav_ps, price — শেয়ারপ্রতি টাকায়।
- capex ও dividends_paid ধনাত্মক সংখ্যা। না পেলে ঘর খালি রাখো, অনুমান করবে না।
- শুধু CSV টি একটি code block এ দাও।
ফিল্ডগুলো (এই নামেই, এই ক্রমে):
${FIN_KEYS.join('\n')}`;
