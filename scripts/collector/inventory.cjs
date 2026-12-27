'use strict';
// A public sitemap, front page or store search complements the category cursors.
// Links are hints. No list price, title, timestamp or stock is published from here.
const {request,robotsAllows}=require('./engine.cjs');
const {productKey}=require('./discovery.cjs');
const {verifiedKeys}=require('./queue-policy.cjs');
const {verifyDiscovered}=require('./verify-discovered.cjs');
const {isDeferred}=require('./refresh-deferrals.cjs');
const aquaticTitle=s=>/수족관|어항|수조|관상어|열대어|아쿠아리움|수초|새우항|구피|금붕어|베타어|양어장|어류용|aquarium/i.test(s||'')&&
  !/젓가락|숟가락|숫가락|수저받침|머그컵|식기세트|물고기무늬/.test(s);
function internal(value,base){
  try{
    const u=new URL(value.trim().replaceAll('&amp;','&'),base),o=new URL(base);
    if(u.username||u.password||u.port||u.protocol!==o.protocol||u.hostname.replace(/^www\./,'')!==o.hostname.replace(/^www\./,''))return null;
    u.hash='';return u;
  }catch{return null;}
}
function productLink(raw,base){
  const u=internal(raw,base);if(!u)return null;
  const p=u.pathname,domain=u.hostname.replace(/^www\./,'');
  const field=p==='/product/detail.html'?'product_no':p==='/goods/goods_view.php'?'goodsNo':
    p==='/shop/shopdetail.html'?'branduid':domain==='jdaqua.co.kr'&&/^\/(?:\d+|shop_view)\/?$/.test(p)?'idx':null;
  if(field){
    const id=u.searchParams.get(field);
    if(!/^[1-9]\d*$/.test(id||''))return null;
    u.search='';u.searchParams.set(field,id);
  }else if(/^\/product\/[^/]+\/[1-9]\d*\/(?:category\/\d+\/display\/\d+\/)?$/.test(p)||
           domain==='ssadagun.com'&&/^\/product\/[a-z0-9-]+\/?$/i.test(p)){
    u.search='';
  }else return null;
  return u.href;
}
function parseList(text,url,source){
  const xml=/<(?:urlset|sitemapindex)\b/i.test(text);
  const index=/<sitemapindex\b/i.test(text),children=[],links=new Map();
  const tokens=xml?text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<]{1,4096}?)(?:\]\]>)?\s*<\/loc>/gi):
    text.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi,'').matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']{1,4096})["']/gi);
  let next=null;
  for(const [,raw] of tokens){
    const u=internal(raw,url);if(!u||!internal(u.href,source.officialURL))continue;
    if(index){
      if(/^\/(?:[\w-]+\/)*[\w.-]+\.xml(?:\.gz)?$/i.test(u.pathname)&&!u.search&&children.length<256)children.push(u.href);
      continue;
    }
    if(!xml&&source.inventory?.kind==='search'&&u.pathname==='/product/search.html'){
      const current=new URL(url);
      if(u.searchParams.get('keyword')===current.searchParams.get('keyword')&&Number(u.searchParams.get('page'))===Number(current.searchParams.get('page')||1)+1){
        current.searchParams.set('page',u.searchParams.get('page'));next=current.href;
      }
    }
    const link=productLink(u.href,source.officialURL);if(!link)continue;
    let slug;try{slug=decodeURIComponent(u.pathname)}catch{continue}
    // General stores also sell unrelated industrial parts and tableware.
    if(source.inventory?.aquariumOnly&&source.inventory.kind!=='search'&&!aquaticTitle(slug))continue;
    const key=productKey(link);
    if(!links.has(key))links.set(key,link);
  }
  return {children,links,next,xml};
}
function choose(links,known,unavailable,previous,limit){
  const entries=[...links].reverse(),before=new Set(previous.keys||[]);
  const fresh=before.size?entries.filter(([k])=>!before.has(k)):[];
  const eligible=([k])=>!known.has(k)&&!unavailable.has(k);
  const reserve=limit>1?Math.ceil(limit/2):previous.turn%2?0:1;
  const selected=new Map(fresh.filter(eligible).slice(0,reserve));
  // Resume at a product identity, not a numeric offset shifted by new arrivals.
  const old=entries.findIndex(([k])=>k===previous.after);
  let after=previous.after,examined=0;
  while(examined<entries.length&&selected.size<limit){
    const pair=entries[(old+1+examined++)%entries.length];
    after=pair[0];
    if(eligible(pair))selected.set(...pair);
  }
  return {selected,after,keys:entries.map(x=>x[0]),newLinks:fresh.length,turn:(previous.turn||0)+1};
}
async function extendInventory(source,seed,state,snapshot,options={}){
  const config=source.inventory,now=options.now||Date.now,available=source.maxRequests-state.requests;
  if(!config||config.kind==='categories'||available<2||state.requiresManualReview||
     Date.parse(state.blockedUntil)>now()||!['success','partial_failure','no_confirmed_products','budget_limited'].includes(state.status))return state;
  const prior=state.inventory||{},cursor={...prior.cursor},result={status:'pending',kind:config.kind,checkedAt:new Date(now()).toISOString(),cursor,verified:0,attempted:0,errors:[]};
  const run={now,requests:0,fetch:options.fetch||fetch,sleep:options.sleep||((ms)=>new Promise(r=>setTimeout(r,ms))),lastRequest:state.lastRequestAt,deadline:options.deadline};
  const limits={...source,maxRequests:Math.min(3,available)};
  const store={cache:state.cache||{}};
  const finish=status=>{
    state.inventory={...result,status};state.cache=store.cache;
    state.requests+=run.requests;state.lastRequestAt=run.lastRequest;
    return state;
  };
  try{
    const robots=await request(new URL('/robots.txt',source.officialURL).href,limits,run,store);
    if(robots.status!==200)return finish('robots_unverified');
    limits.delayMs=Math.max(source.delayMs,...[...robots.text.matchAll(/^\s*Crawl-delay:\s*([\d.]+)/gmi)].map(m=>Number(m[1])*1000));
    const read=async url=>{
      if(!internal(url,source.officialURL)||!robotsAllows(robots.text,url))throw Error('robots_denied_inventory');
      const doc={cache:{}};
      const ceiling=source.sourceDomain==='ssadagun.com'?20000000:5000000;
      const page=await request(url,config.kind==='sitemap'?{...limits,sitemapBytes:ceiling,maxBytes:ceiling}:limits,run,doc);
      if(page.status!==200)throw Error('inventory_http_'+page.status);
      return parseList(page.text,url,source);
    };
    let url=new URL(config.path||'/',source.officialURL).href,part='main';
    if(config.kind==='search'){
      const terms=config.terms,term=terms[(cursor.term||0)%terms.length];
      cursor.term=((cursor.term||0)+1)%terms.length;
      const page=cursor[term]||1;
      const route=new URL('/product/search.html',source.officialURL);route.searchParams.set('keyword',term);
      if(page>1)route.searchParams.set('page',String(page));url=route.href;part=term+page;
    }
    let list=await read(url);
    if(list.children.length){
      const idx=(cursor.child||0)%list.children.length;
      url=list.children[idx];part='part'+idx;result.part=idx+1;result.parts=list.children.length;
      list=await read(url);cursor.child=(idx+1)%result.parts;
    }
    if(config.kind==='search'){
      const u=new URL(url);cursor[u.searchParams.get('keyword')]=list.next?Number(new URL(list.next).searchParams.get('page')):1;
    }
    result.listUrl=url;
    const links=list.links,known=verifiedKeys(snapshot,source,state);
    result.linkCount=links.size;
    result.knownLinks=[...links.keys()].filter(k=>known.has(k)).length;
    if(!links.size)return finish('no_product_links');
    const blocked=new Set((source.reviewHoldProducts||[]).map(p=>productKey(p.url)));
    for(const p of state.discoveryPending||[])if(Date.parse(p.retryAfter)>now())blocked.add(productKey(p.url));
    for(const p of state.discoveryExcluded||[])blocked.add(p.key);
    for(const [k,u] of links)if(!robotsAllows(robots.text,u)||isDeferred(state,u,now()))blocked.add(k);
    const detailBudget=Math.min(config.details||5,available-run.requests-(seed?.categories?.length?3:0));
    if(detailBudget<1)return finish('budget_limited');
    const pages=state.inventoryPages||{},last=pages[part]||{after:cursor.after?.[part]};
    const plan=choose(links,known,blocked,last,detailBudget);
    result.newLinks=plan.newLinks;
    const candidates=[...plan.selected].map(([key,url])=>({url,type:config.aquariumOnly?'gear':null,subtype:null,
      mixedCategories:!config.aquariumOnly,requiresProductClassification:true,discoveredInCategory:result.listUrl,
      discoveryScope:'all',classificationBasis:'Public catalog link, primary detail required'}));
    if(candidates.length){
      const check=await verifyDiscovered({...source,maxRequests:detailBudget},{categories:[],...seed,maxProductVerifications:detailBudget},candidates,
        {cache:store.cache,lastRequestAt:run.lastRequest},options);
      run.requests+=check.requests;run.lastRequest=check.lastRequestAt;store.cache=check.cache;
      result.attempted=check.attemptedCandidateKeys.length;
      result.verified=check.products.length;
      result.reviewCount=check.classificationIssues.length;
      result.errors=check.errors.slice(0,5);
      for(const key of ['requiresManualReview','blockedUntil','httpStatus'])if(check[key]!==undefined)state[key]=check[key];
      if(check.products.length){
        const rows=new Map(state.products.map(p=>[p.collector_key||p.id,p]));
        for(const item of check.products)rows.set(item.collector_key,item);
        state.products=[...rows.values()];state.updatedKeys=[...new Set([...state.updatedKeys,...check.updatedKeys])];
        state.cacheOnly=false;
        if(state.status==='no_confirmed_products')state.status='success';
        if(check.freshVerifiedPages)state.collectorLastSuccess=new Date(now()).toISOString();
      }
      if(check.status==='access_stopped'){state.status='partial_failure';state.errors.push('inventory_access_stopped');return finish(check.status);}
      if(check.status==='budget_limited'||check.status==='robots_unverified')return finish(check.status);
    }
    // Persist only a small cursor publicly. The previous key list belongs to the private runner cache.
    cursor.after={...cursor.after,[part]:plan.after};
    state.inventoryPages={...pages,[part]:{keys:plan.keys,turn:plan.turn,after:plan.after}};
    return finish(result.errors.length?'partial_failure':'checked');
  }catch(e){
    result.errors.push(e.message);
    if([403,429].includes(e.status)){
      state.requiresManualReview=e.status===403;state.blockedUntil=new Date(now()+86400000).toISOString();
      state.httpStatus=e.status;state.status='partial_failure';state.errors.push('inventory_access_stopped');return finish('access_stopped');
    }
    if(e.message==='execution_deadline')state.errors.push(e.message);
    return finish('unavailable');
  }
}
module.exports={productLink,parseList,choose,extendInventory,aquaticTitle};
