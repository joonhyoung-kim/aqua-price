'use strict';
// Reuse already permitted pages. This layer never fetches a URL or changes stock.
const {productKey,categoryKey}=require('./discovery.cjs');
const {visibleText,parseProductPage}=require('./product-jsonld.cjs');
const norm=value=>String(value).normalize('NFC').replace(/\s+/g,'').trim();
function listingOffers(html,url){
 const result=[];
 if(!categoryKey(url))return result;
 const host=new URL(url).hostname.replace(/^www\./,'');
 const blocks=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
   .split(/<li\b[^>]*\bid=["']anchorBoxId_/i).slice(1);
 for(const raw of blocks){
   const number=raw.match(/^(\d+)["']/)?.[1];
   if(!number)continue;
   const key=host+':'+number;
   const block=raw.slice(0,16000);
   const label=block.match(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>((?:(?!<\/a>)[\s\S]){0,1600}?상품명(?:(?!<\/a>)[\s\S]){0,900})<\/a>/i);
   if(!label)continue;
   let link;
   try{link=new URL(label[1].replaceAll('&amp;','&'),url);}catch{continue;}
   if(link.protocol!=='https:'||productKey(link.href)!==key)continue;
   const name=visibleText(label[2]).replace(/^상품명\s*:\s*/,'').trim();
   const text=visibleText(block);
   const prices=[...text.matchAll(/(?:^|\s)판매가\s*:\s*([0-9][0-9,]*)\s*원(?=\s|$)/g)];
   if(!name||prices.length!==1||/회원가|회원전용|회원할인|할인판매가|할인가|쿠폰가|품절|구매불가|예약판매/.test(norm(text))||/(?:icon[_-]?soldout|alt=["'](?:품절|SOLD OUT))/i.test(block))continue;
   const amount=Number(prices[0][1].replaceAll(',',''));
   if(!Number.isSafeInteger(amount)||amount<=0||[...block.matchAll(/ec-data-price=["']([^"']+)["']/g)].some(m=>Number(m[1])!==amount))continue;
   result.push({key,name,amount});
 }
 return result;
}
function mergePages(products,source,pages,records,now=Date.now()){
 const index=new Map(), held=new Set((source.reviewHoldProducts||[]).map(x=>productKey(x.url)));
 for(const p of products){
   if(p.sellerId!==source.sourceDomain)continue;
   const key=productKey(p.sourceUrl);
   index.set(key,index.has(key)||held.has(key)||p.variantId||p.priceCondition||!p.price?.amount||p.linkWarning?null:p);
 }
 const conflict=new Set(),candidates=new Map();
 for(const [url,{fetchedAt,text}] of Object.entries(pages)){
   const at=Date.parse(fetchedAt);
   if(!Number.isFinite(at)||at>now||new URL(url).protocol!=='https:'||new URL(url).hostname.replace(/^www\./,'')!==source.sourceDomain)continue;
   let offers;
   if(categoryKey(url))offers=listingOffers(text,url);
   else{
     const key=productKey(url),p=index.get(key);
     if(!p||!key.match(/:\d+$/))continue;
     const parsed=parseProductPage(text,{url,domain:source.sourceDomain,sourceId:source.id,name:source.name,type:p.type,subtype:p.subtype,observedAt:fetchedAt});
     if(parsed.items.length!==1)continue;
     const [item]=parsed.items;
     if(item.variant_id||item.available!==true||item.storefront_condition||productKey(item.product_url)!==key)continue;
     offers=[{key,name:item.title,amount:item.price_amount,shipping:require('./product-metadata.cjs').metadata(text,item,{url,observedAt:fetchedAt}).shipping_policy}];
   }
   for(const offer of offers){
     const p=index.get(offer.key);
     if(!p||norm(offer.name)!==norm(p.originalTitle||p.name)||Date.parse(p.observedAt)>=at)continue;
     if(offer.amount!==p.price.amount){
       conflict.add(p.id);
       if(!records[p.id]||Date.parse(records[p.id].at)<at)records[p.id]={name:p.name,url:p.sourceUrl,spec:p.spec,amount:p.price.amount,at:fetchedAt,page:url,conflict:true,listedAmount:offer.amount};
       continue;
     }
     const prior=candidates.get(p.id)||records[p.id];
     if(prior&&Date.parse(prior.at)>=at)continue;
     const info={name:p.name,url:p.sourceUrl,spec:p.spec,amount:offer.amount,at:fetchedAt,page:url};
     if(offer.shipping)info.freight=[offer.shipping.amount,offer.shipping.freeThreshold];
     candidates.set(p.id,info);
   }
 }
 for(const [id,rec] of candidates)if(!conflict.has(id))records[id]=rec;
 return {matched:[...candidates.keys()].filter(id=>!conflict.has(id)).length,conflicts:conflict.size};
}
function currentCheck(p,r,now=Date.now()){
 if(!r||p.variantId||p.priceCondition||p.linkWarning||r.name!==p.name||r.url!==p.sourceUrl||r.spec!==p.spec||r.amount!==p.price?.amount||
   !(Date.parse(r.at)>Date.parse(p.observedAt)&&Date.parse(r.at)<=now))return false;
 try{
   const page=new URL(r.page);
   return page.protocol==='https:'&&!page.username&&!page.password&&page.hostname.replace(/^www\./,'')===p.sellerId&&
     (!!categoryKey(r.page)||productKey(r.page)===productKey(p.sourceUrl));
 }catch{return false;}
}
// Rank only previously observed category pages, rotating unsuccessful pages last.
function planListings(products,source,records,previous,limit,now=Date.now()){
 if(source.discovery?.adapter!=='cafe24_category_links'||limit<7)return [];
 const pages=new Map();
 for(const p of products){
   if(p.sellerId!==source.sourceDomain||p.variantId||!p.price?.amount)continue;
   const at=Date.parse(currentCheck(p,records[p.id],now)?records[p.id].at:p.observedAt);
   if(now-at<=7*86400000)continue;
   for(const label of p.observedCategoryLabels||[]){
     const u=[label.evidencePage,label.url].find(x=>x&&categoryKey(x)&&new URL(x).protocol==='https:'&&new URL(x).hostname.replace(/^www\./,'')===p.sellerId);
     if(!u)continue;
     if(!pages.has(u))pages.set(u,new Set());
     pages.get(u).add(p.id);
   }
 }
 return [...pages].filter(([url,items])=>items.size>=3&&(!previous[url]||now-Date.parse(previous[url])>=7*86400000))
   .sort(([a,x],[b,y])=>y.size-x.size||a.localeCompare(b)).slice(0,3).map(([url])=>url);
}
module.exports={listingOffers,mergePages,currentCheck,planListings};
