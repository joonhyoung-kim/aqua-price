'use strict';
const {request,robotsAllows,parseDetail}=require('./engine.cjs');const {classifyProduct}=require('./classification.cjs');const {productKey}=require('./discovery.cjs');
async function verifyDiscovered(source,seed,candidates,previous={},options={}){
 const prior=structuredClone(previous),now=options.now||Date.now,run={now,deadline:options.deadline,fetch:options.fetch||fetch,sleep:options.sleep||((ms)=>new Promise(r=>setTimeout(r,ms))),requests:0,lastRequest:prior.lastRequestAt??null},limits={delayMs:2000,cacheTtlMs:10800000,timeoutMs:15000,maxBytes:2000000,maxRequests:5,...source};
 const out={status:'success',products:[],updatedKeys:[],completedCandidateKeys:[],attemptedCandidateKeys:[],deferredCandidateKeys:[],classificationIssues:[],verifiedDetails:[],errors:[],freshVerifiedPages:0,cache:prior.cache||{}};const finish=status=>({...out,status,cache:prior.cache||{},requests:run.requests,lastRequestAt:run.lastRequest,cacheOnly:false});
 const stopped=e=>{out.requiresManualReview=e.status===403;out.blockedUntil=new Date(now()+86400000).toISOString();out.httpStatus=e.status;return finish('access_stopped');};
 if(!source.enabled||source.technicalReadiness==='blocked')return finish('disabled');if(prior.requiresManualReview)return finish('quarantined');if(prior.blockedUntil&&now()<Date.parse(prior.blockedUntil))return finish('backoff');if(!candidates.length||limits.maxRequests<1)return finish('budget_limited');
 try{
  const robots=await request(new URL('/robots.txt',source.officialURL).href,limits,run,prior);if(robots.status!==200)return finish('robots_unverified');const delays=[...robots.text.matchAll(/^\s*Crawl-delay:\s*(\d+(?:\.\d+)?)\s*$/gmi)].map(m=>Number(m[1])*1000);if(delays.length)limits.delayMs=Math.max(limits.delayMs,...delays);
  for(const candidate of candidates.slice(0,seed.maxProductVerifications)){
   const key=productKey(candidate.url);
   if(!robotsAllows(robots.text,candidate.url)){out.classificationIssues.push({key,url:candidate.url,status:'robots_denied_product'});out.completedCandidateKeys.push(key);continue;}
   const requestStart=run.requests;
   try{
    if(run.requests>=limits.maxRequests){out.errors.push('request_budget_reached');return finish('budget_limited');}
    const page=await request(candidate.url,candidate.requiresFreshVerification?{...limits,cacheTtlMs:0}:limits,run,prior);
    if([404,410].includes(page.status)){out.classificationIssues.push({key,url:candidate.url,status:'missing_detail_preserved',httpStatus:page.status});out.deferredCandidateKeys.push(key);continue;}
    const context={...candidate,type:'gear',subtype:null,url:candidate.url,domain:source.sourceDomain,sourceId:source.id,name:source.name,photosAllowed:source.photosAllowed===true,verifiedPhotoUrls:source.verifiedPhotoUrls,observedAt:page.fetchedAt||new Date(now()).toISOString()},parsed=parseDetail(source,page.text,context);
    if(parsed.status!=='success'||parsed.issues.some(e=>e!=='duplicate_offer')){out.errors.push('detail_parse_failed:'+candidate.url);console.error('[DETAIL_PARSE_FAILED]',JSON.stringify({sourceId:source.id,url:candidate.url,issues:parsed.issues}));out.classificationIssues.push({key,url:candidate.url,status:'detail_parse_failed',reason:parsed.issues.join('; ')});out.deferredCandidateKeys.push(key);continue;}
    out.verifiedDetails.push({key,url:candidate.url,observedAt:page.fetchedAt||null,cacheHit:page.cacheHit===true});
    let classified=0;
    for(const item of parsed.items){
      if(source.inventory?.aquariumOnly&&!require('./inventory.cjs').aquaticTitle(item.title)){
        out.classificationIssues.push({key,url:candidate.url,title:item.title,status:'excluded_scope',reason:'No explicit aquarium use on a general store'});continue;
      }
      Object.assign(item,require("./product-metadata.cjs").metadata(page.text,item,context));const classification=classifyProduct(page.text,item,candidate,seed);if(classification.status!=='classified'){out.classificationIssues.push({key,url:candidate.url,title:item.title,collectorKey:item.collector_key,candidate:structuredClone(candidate),...classification});continue;}item.type=classification.type;item.subtype=classification.subtype;item.classification_basis=classification.basis;item.classification_evidence=classification.evidence||null;item.classification_version=require('./queue-policy.cjs').CLASSIFICATION_VERSION;item.discovery_category_url=candidate.discoveredInCategory;item.product_breadcrumb_evidence=require('./classification.cjs').ownBreadcrumbs(page.text,candidate.url).map(c=>({label:c.name,url:c.url,evidencePage:candidate.url,observedAt:page.fetchedAt||new Date(now()).toISOString()}));out.products.push(item);out.updatedKeys.push(item.collector_key);classified++;}
    if(classified&&!page.cacheHit)out.freshVerifiedPages++;out.completedCandidateKeys.push(key);
   }catch(e){
    out.errors.push('detail_request_failed:'+candidate.url+':'+e.message);
    if(typeof e.cause?.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.cause.code))console.error('[REQUEST_CAUSE]',JSON.stringify({sourceId:source.id,url:candidate.url,code:e.cause.code}));
    if([403,429].includes(e.status))return stopped(e);
    if(['execution_deadline','request_limit'].includes(e.message))return finish('budget_limited');
    out.deferredCandidateKeys.push(key);out.classificationIssues.push({key,url:candidate.url,status:'request_failed_preserved',reason:e.message});
   }finally{if(run.requests>requestStart)out.attemptedCandidateKeys.push(key);}
  }
  return finish(out.errors.length?'partial_failure':'success');
 }catch(e){out.errors.push(e.message);if(e.message==='execution_deadline')return finish('budget_limited');if([403,429].includes(e.status))return stopped(e);return finish('failed');}
}
module.exports={verifyDiscovered};
