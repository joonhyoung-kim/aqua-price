'use strict';
// Render's npm posttest and local prestart build a public projection. Never
// overwrite the collector snapshot or its observation/stock timestamps.
const fs=require('node:fs'),path=require('node:path');
const A=require('../dist/data-model.js');
const root=path.resolve(__dirname,'..');
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const urlKey=url=>new URL(url).href;
const checks=read('sources/storefront-checks.json');
const {currentCheck}=require('./collector/listing-prices.cjs');
function project(catalog,report,snapshot,history,receipts={}){
 A.validateCatalog(catalog);
 const holds=new Map(), source=new Map(snapshot.items.map(i=>[i.id,i]));
 for(const s of report.sources){
  for(const [url,r] of Object.entries(s.discoveryProgress?.productRefreshDeferrals||{})){
   if(r.status==='deferred'&&/^product_(404|410)_preserved$/.test(r.reason))holds.set(urlKey(url),r.lastCheckedAt);
  }
 }
 const products=[],trends={};
 const publicationExclusions=(catalog.publicationExclusions||[]).filter(e=>e.code==='confirmed_out_of_stock')
   .map(({id,code,originalObservedAt})=>({id,code,originalObservedAt}));
 const restricted=new Set(checks.filter(c=>c.status===403).filter(c=>Date.now()-Date.parse(c.observedAt)<7*86400000).map(c=>new URL(c.url).hostname));
 let asOf=catalog.asOf;
 for(const p of catalog.products){
  const check=checks.find(x=>x.id===p.id&&x.url===p.sourceUrl&&x.name===p.name);
  const last=check&&Date.parse(check.observedAt)>Date.parse(p.observedAt)?check:null;
  const held=holds.get(urlKey(p.sourceUrl));
  if(last?.status===404||held&&Date.parse(held)>=Date.parse(last?.status===200?last.observedAt:p.observedAt))continue;
  if(check?.unavailable&&!(p.available===true&&Date.parse(p.stockObservedAt)>Date.parse(check.observedAt)))continue;
  const row=structuredClone(p);
  if(restricted.has(new URL(p.sourceUrl).hostname))row.linkWarning='일부 판매처 링크 접속 제한';
  const item=source.get(p.id);
  if(last?.status===403)row.linkWarning='판매처 접속 확인 필요';
  if(last?.status===200&&p.price?.amount===last.amount){
   row.observedAt=last.observedAt;
   if(Date.parse(asOf)<Date.parse(last.observedAt))asOf=last.observedAt;
   if(last.freight)row.shippingPolicy={verified:true,sellerId:p.sellerId,evidenceUrl:p.sourceUrl,observedAt:last.observedAt,
    chargeUnit:'order',amount:last.freight[0],freeThreshold:last.freight[1],conditionsComplete:false};
  }
  if(item?.storefront_condition||check?.condition)row.priceCondition=item?.storefront_condition||check.condition;
  const record=receipts[p.id];
  if(currentCheck(row,record)){
   if(record.conflict)continue; // The new listing contradicts the last detail. Hold until reconciled.
   row.observedAt=record.at;
   row.detailObservedAt=last?.status===200&&last.amount===p.price.amount?last.observedAt:p.observedAt;
   row.priceEvidence=record.page;
   if(Date.parse(asOf)<Date.parse(record.at))asOf=record.at;
   if(record.freight)row.shippingPolicy={verified:true,sellerId:p.sellerId,evidenceUrl:record.page,observedAt:record.at,
    amount:record.freight[0],freeThreshold:record.freight[1],chargeUnit:'order',conditionsComplete:false};
  }
  const verified=history[p.id]||[];
  const points=new Map(verified.filter(([at,price])=>Number.isSafeInteger(price)&&price>0&&Date.parse(at)<Date.parse(row.observedAt)));
  if(p.price?.amount>0){
   points.set(p.observedAt,p.price.amount);
   points.set(row.observedAt,row.price.amount);
  }
  if(points.size>1)trends[p.id]=[...points].sort(([a],[b])=>Date.parse(a)-Date.parse(b)).slice(-60);
  // Compact repeated metadata. Resolve these fields before browser validation.
  products.push(row);
 }
 const model={schemaVersion:1,status:'ready',reason:'',asOf,publicationExclusions,sellers:catalog.sellers,products,sourceCount:catalog.products.length};
 A.validateCatalog(model);
 return {model,trends};
}
function compact(p){
 const {photo,id,sellerId,sourceUrl,name,type,subtype,spec,observedAt,price,...rest}=p;
 const extra={};
 for(const key of ['variantId','registeredAt','shipping','cumulativeSales','periodSales','available','stockObservedAt','quantityPerPack','pairsPerPack','reviewEvidence','shippingPolicy','comparisonIdentity','minimumOrderPacks','priceCondition','linkWarning','priceEvidence','detailObservedAt']){
  if(rest[key]!=null)extra[key]=rest[key];
 }
 if(rest.observedCategoryLabels?.length)extra.observedCategoryLabels=rest.observedCategoryLabels;
 if(rest.originalTitle&&rest.originalTitle!==name)extra.originalTitle=rest.originalTitle;
 const image=photo.usePermission==='allowed'?[photo.url,photo.permissionEvidenceUrl===sourceUrl?null:photo.permissionEvidenceUrl]:null;
 return [id,sellerId,sourceUrl,name,type,subtype,spec,observedAt,price?.amount??null,image,extra];
}
// Dictionary-encode repeated proofs and URLs independently in each part.
// Every part carries the same release token. A rolling deploy must not mix data.
function searchParts(payload){
 const release=require('node:crypto').createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0,20);
 const {rows,...base}=payload,step=Math.ceil(rows.length/4);
 return Array.from({length:4},(_,index)=>{
   const labels=[],labelMap=new Map(),urls=[],urlMap=new Map();
   function intern(value,values,map){
     const key=typeof value==='string'?value:JSON.stringify(value);
     if(!map.has(key)){map.set(key,values.length);values.push(value);}
     return map.get(key);
   }
   const part=rows.slice(index*step,(index+1)*step).map(row=>{
     const [id,seller,url,name,type,subtype,spec,at,amount,photo,extra]=row;
     const x={...extra};
     if(x.stockObservedAt===at)x.stockObservedAt=1;
     if(x.priceEvidence)x.priceEvidence=intern(x.priceEvidence,urls,urlMap);
     if(x.shippingPolicy?.evidenceUrl===url)x.shippingPolicy={...x.shippingPolicy,evidenceUrl:1};
     if(x.reviewEvidence?.url===url+'#prdReview')x.reviewEvidence={...x.reviewEvidence,url:1};
     if(x.observedCategoryLabels)x.observedCategoryLabels=x.observedCategoryLabels.map(c=>intern(c,labels,labelMap));
     return [id,seller,url,name,type,subtype,spec,at,amount,photo,x];
   });
   return {index,release,count:rows.length,base:index===0?base:undefined,labels,urls,rows:part};
 });
}
function signals(model,now=Date.now()){
 const offers=Object.create(null);
 for(const p of model.products){
   const a=A.watchObservation({products:[p]},p.id,now);
   if(a.price!=null||a.stock!=null)offers[p.id]=[a.price,a.price==null?null:a.priceAt,a.stock,a.stockAt];
 }
 for(const x of model.publicationExclusions||[])if(x.code==='confirmed_out_of_stock'&&now-Date.parse(x.originalObservedAt)<=7*86400000)
   offers[x.id]=[null,null,false,x.originalObservedAt];
 return {version:1,asOf:model.asOf,offers};
}
function build(){
 const {model,trends}=project(read('dist/catalog.json'),read('dist/collector-status.json'),read('dist/source-snapshot.json'),read('sources/price-observations.json'),read('sources/listing-prices.json').records);
 const first=A.selectProducts(model,{...A.defaultFilters,sort:'best'}).rows.slice(0,24);
 const save=(file,data)=>fs.writeFileSync(path.join(root,'dist',file),JSON.stringify(data));
 const {products,...base}=model;
 save('first.json',{...base,publicationExclusions:[],products:first,partial:true});
 const payload={...base,format:1,rows:products.map(compact)};
 save('market.json',payload);
 searchParts(payload).forEach(part=>save('search-'+part.index+'.json',part));
 save('trends.json',trends);
 save('signals.json',signals(model));
 console.log('Shopping index:',products.length,'items,',Object.keys(trends).length,'price series');
}
if(require.main===module)build();
module.exports={signals,project,compact,build,searchParts};
