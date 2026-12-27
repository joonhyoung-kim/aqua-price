'use strict';
const { parseProductPage } = require('./product-jsonld.cjs');
const { parseGodoPage } = require('./godo-public.cjs');
const {isDeferred,deferRefresh,recoverRefresh}=require('./refresh-deferrals.cjs');
const { httpsUrl, sourceUrl } = require('../../dist/data-model.js');
const AGENT = 'AquaPriceCatalog/0.1 (+https://github.com/joonhyoung-kim/aqua-price)';
function sameHost(a,b) { return new URL(a).hostname.replace(/^www\./,'') === new URL(b).hostname.replace(/^www\./,''); }
function robotsAllows(text, url) {
  const groups=[]; let group=null;
  for(const raw of text.split(/\r?\n/)) { const line=raw.split('#')[0].trim(); const m=line.match(/^(user-agent|allow|disallow)\s*:\s*(.*)$/i); if(!m)continue;
    const key=m[1].toLowerCase(), value=m[2].trim();
    if(key==='user-agent'){if(!group||group.rules.length){group={agents:[],rules:[]};groups.push(group);}group.agents.push(value.toLowerCase());}
    else if(group && value)group.rules.push({allow:key==='allow',path:value});
  }
  const specific=groups.filter(g=>g.agents.some(a=>a!=='*' && AGENT.toLowerCase().includes(a)));
  const applicable=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
  const path=new URL(url).pathname+new URL(url).search;
  const rules=applicable.flatMap(g=>g.rules).filter(r=>{const pattern=r.path.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*').replace(/\\\$$/,'$');return new RegExp('^'+pattern).test(path);});
  rules.sort((a,b)=>b.path.replace(/\*/g,'').length-a.path.replace(/\*/g,'').length||Number(b.allow)-Number(a.allow));
  return !rules.length || rules[0].allow;
}
function reconcile(previous, incoming, coverage) {
  const map = new Map(previous.map(x=>[x.collector_key || x.id,x]));
  for(const item of incoming)map.set(item.collector_key || item.id,item);
  const complete = coverage.kind === 'full_catalog' && coverage.paginationComplete === true && coverage.terminalPageReached === true && coverage.expectedPages > 0 && coverage.expectedPages === coverage.visitedPages && coverage.parseFailures === 0 && coverage.requestFailures === 0 && coverage.expectedProductCount === incoming.length;
  if(complete){const ids=new Set(incoming.map(x=>x.collector_key||x.id));for(const key of map.keys())if(!ids.has(key))map.delete(key);}
  return { products:[...map.values()], deletionAllowed:complete };
}
async function request(url, source, runtime, prior, redirectDepth=0) {
  if(!sourceUrl(url)||!sameHost(url,source.officialURL)||new URL(url).protocol==='http:'&&source.publicHttpApproved!==true)throw Error('URL outside registered public source');
  const clock=runtime.now(), cached=prior.cache?.[url];
  if(cached && source.cacheTtlMs>0 && Number.isFinite(Date.parse(cached.fetchedAt)) && clock-Date.parse(cached.fetchedAt)>=0 && clock-Date.parse(cached.fetchedAt)<source.cacheTtlMs)return {status:200,text:cached.text,cacheHit:true,fetchedAt:cached.fetchedAt};
  if(runtime.requests>=source.maxRequests)throw Error('request_limit');
  // Check both clocks after every wake: timers may return early, and wall time can jump.
  const monotonic=runtime.monotonicNow||(runtime.now===Date.now?()=>performance.now():runtime.now);
  const wallTarget=runtime.lastRequest==null?null:runtime.lastRequest+source.delayMs;
  const monoTarget=runtime.lastRequestMonotonic==null?null:runtime.lastRequestMonotonic+source.delayMs;
  for(;;){
    const wall=runtime.now(),wait=Math.max(0,wallTarget==null?0:wallTarget-wall,monoTarget==null?0:monoTarget-monotonic());
    if(Number.isFinite(runtime.deadline)&&wall+wait+source.timeoutMs>=runtime.deadline)throw Error('execution_deadline');
    if(wait<=0)break;
    await runtime.sleep(Math.ceil(wait));
  }
  runtime.requests++;
  let pending;
  // Anchor after the fetch wrapper dispatches, including synchronous checkpoint work.
  // This makes recorded fetch-entry spacing conservative even at a 1ms clock boundary.
  try{pending=runtime.fetch(url,{headers:{'User-Agent':AGENT,Accept:'text/html,text/plain'},redirect:'manual',signal:AbortSignal.timeout(source.timeoutMs)});}
  finally{runtime.lastRequest=runtime.now();runtime.lastRequestMonotonic=monotonic();}
  const response=await pending;
  if([403,429].includes(response.status)){const error=Error('access_stopped');error.status=response.status;error.retryAfter=response.headers.get('retry-after');throw error;}
  if(response.status>=300&&response.status<400){
    const target=response.headers.get('location');const next=target?new URL(target,url).href:null;
    if(!next||!sourceUrl(next)||!sameHost(next,source.officialURL)||new URL(next).protocol==='http:'&&source.publicHttpApproved!==true||redirectDepth>=2)throw Error('redirect_requires_explicit_review');
    return request(next,source,runtime,prior,redirectDepth+1);
  }
  if([404,410].includes(response.status))return {status:response.status,text:''};
  if(!response.ok)throw Error('http_'+response.status);
  const size=Number(response.headers.get('content-length'));if(Number.isFinite(size)&&size>source.maxBytes)throw Error('response_too_large');
  const reader=response.body?.getReader();let text='';
  if(reader){const parts=[];let bytes=0;while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>source.maxBytes){await reader.cancel();throw Error('response_too_large');}parts.push(next.value);}let buffer=Buffer.concat(parts);
    if(source.sitemapBytes&&buffer[0]===31&&buffer[1]===139){
      buffer=require('node:zlib').gunzipSync(buffer,{maxOutputLength:source.sitemapBytes});
    }
    const header=response.headers.get('content-type')||'';const charset=header.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]||buffer.subarray(0,12000).toString('ascii').match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]||'utf-8';text=new TextDecoder(charset).decode(buffer);}
  else {text=await response.text();if(Buffer.byteLength(text)>source.maxBytes)throw Error('response_too_large');}
  prior.cache=prior.cache||{};prior.cache[url]={text,fetchedAt:new Date(runtime.now()).toISOString()};
  return {status:response.status,text,cacheHit:false,fetchedAt:prior.cache[url].fetchedAt};
}
// Discovery must enforce the same option, price and stock evidence as a refresh.
function parseDetail(source, html, context) {
  const adapter=source.adapter;
  if(adapter==='cafe24_single_offer'||adapter==='cafe24_reviewed_options'){
    const strict=require('./cafe24-single-offer.cjs');
    if(adapter==='cafe24_reviewed_options'||context.reviewedOptions===true||
      (source.sourceDomain==='solaqua.kr'&&source.inventory&&/<select\b[^>]*product_type=["']product_option["']/i.test(html))){
      const checked=strict.parseReviewedOptions(html,context);
      if(checked.items.length||!source.inventory||context.reviewedOptions===true)return checked;
    }
    return strict.parseSingleOffer(html,context);
  }
  if(adapter==='wpet_public_price')return require('./wpet-public.cjs').parseWpetPage(html,context);
  if(adapter==='godo_public_price'||adapter==='legacy_godo_public_price')return parseGodoPage(html,context,adapter==='legacy_godo_public_price');
  return parseProductPage(html,context);
}
async function collectSource(source, previous={}, options={}) {
  const prior=structuredClone(previous), now=options.now||Date.now;
  const run={now,deadline:options.deadline,fetch:options.fetch||fetch,sleep:options.sleep||((ms)=>new Promise(resolve=>setTimeout(resolve,ms))),requests:0,lastRequest:options.lastRequestAt??prior.lastRequestAt??null};
  const state={...prior,products:prior.products||[],collectorLastAttempt:new Date(now()).toISOString(),status:'pending',classificationRevalidationUpdates:[],priceRefreshCompletedCount:0,coverage:{kind:'known_product_urls',paginationComplete:false,terminalPageReached:false,visitedPages:0,expectedPages:source.products?.length||0,parseFailures:0,requestFailures:0},errors:[]};
  const fail=(status,error)=>({...state,cache:prior.cache||{},status,errors:[...state.errors,error],requests:run.requests,lastRequestAt:run.lastRequest});
  if(source.technicalReadiness==='blocked'||source.enabled!==true)return fail('disabled',source.blockers?.join('; ')||'Not enabled');
  if(prior.requiresManualReview)return fail('quarantined','Prior HTTP403 requires review; no retry or alternate route');
  if(prior.blockedUntil && now()<Date.parse(prior.blockedUntil))return fail('backoff','Previous HTTP denial backoff');
  const limits={maxRequests:12,delayMs:2000,cacheTtlMs:3*3600000,timeoutMs:15000,maxBytes:2000000,...source};
  const incoming=[];const updatedKeys=[];let fresh=0;
  try {
    const robots=await request(new URL('/robots.txt',limits.officialURL).href,limits,run,prior);
    if(robots.status!==200)return fail('robots_unverified','robots.txt not available; no product request made');
    const crawlDelays=[...robots.text.matchAll(/^\s*Crawl-delay:\s*(\d+(?:\.\d+)?)\s*$/gmi)].map(m=>Number(m[1])*1000);
    if(crawlDelays.length)limits.delayMs=Math.max(limits.delayMs,...crawlDelays);
    // List requests share robots, spacing, deferral, deadline and total budget with detail requests.
    for(const url of options.listingPages||[]){
      if(!robotsAllows(robots.text,url))continue;
      try{
        const page=await request(url,limits,run,prior);
        if(page.status===200&&!page.cacheHit)options.onListing?.(url,page);
      }catch(error){
        if(error.status||['request_limit','execution_deadline'].includes(error.message))throw error;
        state.errors.push('listing_unavailable:'+url);
      }
    }
    for(const [productIndex,product] of (limits.products||[]).entries()) {
      if(isDeferred(state,product.url,now())){state.priceRefreshCompletedCount=productIndex+1;continue;}
      if(!robotsAllows(robots.text,product.url)){state.priceRefreshCompletedCount=productIndex+1;state.errors.push('robots_denied:'+product.url);state.coverage.requestFailures++;continue;}
      let page;
      try { page=await request(product.url,limits,run,prior); }
      catch(error) {
        // A single stale deep link must not disable category discovery on reachable shops.
        // Never follow an unapproved redirect, or retry an access refusal.
        if(source.inventory&&!error.status&&['redirect_requires_explicit_review','http_500','http_502','http_503','http_504','fetch failed'].includes(error.message)){
          state.priceRefreshCompletedCount=productIndex+1;
          state.coverage.requestFailures++;
          state.errors.push('detail_request_failed:'+product.url+':'+error.message);
          if(state.coverage.requestFailures>=2)break;
          continue;
        }
        if(error.message!=='response_too_large')throw error;
        state.priceRefreshCompletedCount=productIndex+1;
        state.errors.push('detail_request_failed:'+product.url+':response_too_large');
        state.coverage.requestFailures++;
        deferRefresh(state,product.url,'response_too_large',new Date(now()).toISOString());
        continue;
      }
      state.priceRefreshCompletedCount=productIndex+1;
      if([404,410].includes(page.status)){const reason='product_'+page.status+'_preserved';state.errors.push(reason+':'+product.url);state.coverage.requestFailures++;deferRefresh(state,product.url,reason,new Date(now()).toISOString());continue;}
      state.coverage.visitedPages++;
      const observedAt=page.cacheHit?(page.fetchedAt || prior.cache?.[product.url]?.fetchedAt || state.collectorLastAttempt):new Date(now()).toISOString();
      const context={...product,url:product.url,sourceId:source.id,domain:source.sourceDomain,name:source.name,photosAllowed:source.photosAllowed===true,verifiedPhotoUrls:source.verifiedPhotoUrls,observedAt};
      const parsed=parseDetail(limits,page.text,context);
      const errorsBefore=state.errors.length;
      if(parsed.status!=='success'){
        state.errors.push(...parsed.issues.map(x=>x+':'+product.url));state.coverage.parseFailures++;
        if(!page.cacheHit)deferRefresh(state,product.url,'detail_parse_failed',observedAt,parsed.issues);
        console.error('[DETAIL_PARSE_FAILED]',JSON.stringify({sourceId:source.id,url:product.url,issues:parsed.issues}));
        continue;
      }
      if(parsed.issues.some(x=>x!=='duplicate_offer')){state.errors.push(...parsed.issues.filter(x=>x!=='duplicate_offer').map(x=>x+':'+product.url));state.coverage.parseFailures++;}
      // A product URL may contain several options with different confirmed classifications.
      // A URL-level refresh hint must never relabel every existing variant as its first sibling.
      for(const item of parsed.items){
        Object.assign(item,require('./product-metadata.cjs').metadata(page.text,item,context));
        const old=state.products.find(p=>p.collector_key===item.collector_key&&p.source_id===item.source_id&&p.retailer_product_id===item.retailer_product_id&&(p.variant_id||null)===(item.variant_id||null));
        if(!old)continue;
        item.id=old.id;item.type=old.type;item.subtype=old.subtype??null;delete item.replaces_snapshot_id;
        for(const field of ['classification_basis','classification_evidence','classification_version','product_breadcrumb_evidence','discovery_category_url'])if(old[field]!==undefined)item[field]=structuredClone(old[field]);
      }
      parsed.items=parsed.items.filter(item=>{
        if(item.type!=='live'||item.subtype!=='fish'||!/새우|우렁|달팽/.test(item.title))return true;
        const classified=require('./classification.cjs').classifyProduct(page.text,item,{url:product.url,type:product.type,subtype:product.subtype,mixedCategories:false},{categories:[]});
        if(classified.status!=='classified'){state.errors.push('known_subtype_conflict:'+product.url);state.coverage.parseFailures++;return false;}
        item.type=classified.type;item.subtype=classified.subtype;item.classification_basis=classified.basis;return true;
      });
      if(!page.cacheHit){if(state.errors.length>errorsBefore)deferRefresh(state,product.url,'detail_parse_failed',observedAt,state.errors.slice(errorsBefore).map(x=>x.split(':',1)[0]));else if(parsed.items.length)recoverRefresh(state,product.url,observedAt);}
      incoming.push(...parsed.items);if(!page.cacheHit){fresh++;updatedKeys.push(...parsed.items.map(p=>p.collector_key));}else updatedKeys.push(...parsed.items.filter(p=>!state.products.some(old=>old.collector_key===p.collector_key)).map(p=>p.collector_key));
    }
    const merged=reconcile(state.products,incoming,state.coverage);state.products=merged.products;state.updatedKeys=updatedKeys;state.deletionAllowed=merged.deletionAllowed;state.cache=prior.cache||{};state.requests=run.requests;state.lastRequestAt=run.lastRequest;
    state.status=state.errors.length?'partial_failure':incoming.length?'success':'no_confirmed_products';
    if(incoming.length && !state.errors.length && (fresh>0||!prior.collectorLastSuccess))state.collectorLastSuccess=new Date(now()).toISOString();
    state.cacheOnly=fresh===0&&incoming.length>0&&updatedKeys.length===0;
    return state;
  }catch(error){if(['execution_deadline','request_limit'].includes(error.message)){state.products=reconcile(state.products,incoming,state.coverage).products;state.updatedKeys=updatedKeys;state.cacheOnly=fresh===0&&updatedKeys.length===0;state.deletionAllowed=false;return fail('budget_limited',error.message);}state.coverage.requestFailures++;if(typeof error.cause?.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.cause.code))console.error('[REQUEST_CAUSE]',JSON.stringify({sourceId:source.id,code:error.cause.code}));if([403,429].includes(error.status)){state.blockedUntil=new Date(now()+24*3600000).toISOString();state.httpStatus=error.status;state.requiresManualReview=error.status===403;state.retryAfter=error.retryAfter??null;return fail('access_stopped',String(error.message));}return fail('failed',String(error.message));}
}
module.exports={collectSource,reconcile,robotsAllows,request,parseDetail};
