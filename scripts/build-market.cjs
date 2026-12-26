'use strict';
// Render's npm posttest and local prestart build a public projection. Never
// overwrite the collector snapshot or its observation/stock timestamps.
const fs=require('node:fs'),path=require('node:path');
const A=require('../dist/data-model.js');
const root=path.resolve(__dirname,'..');
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const urlKey=url=>new URL(url).href;
const checks=read('sources/storefront-checks.json');
function project(catalog,report,snapshot,history){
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
  const verified=history[p.id]||[];
  const points=new Map(verified.filter(([at,price])=>Number.isSafeInteger(price)&&price>0&&Date.parse(at)<Date.parse(p.observedAt)));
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
 for(const key of ['variantId','registeredAt','shipping','cumulativeSales','periodSales','available','stockObservedAt','quantityPerPack','pairsPerPack','reviewEvidence','shippingPolicy','comparisonIdentity','minimumOrderPacks','priceCondition','linkWarning']){
  if(rest[key]!=null)extra[key]=rest[key];
 }
 if(rest.observedCategoryLabels?.length)extra.observedCategoryLabels=rest.observedCategoryLabels;
 if(rest.originalTitle&&rest.originalTitle!==name)extra.originalTitle=rest.originalTitle;
 const image=photo.usePermission==='allowed'?[photo.url,photo.permissionEvidenceUrl===sourceUrl?null:photo.permissionEvidenceUrl]:null;
 return [id,sellerId,sourceUrl,name,type,subtype,spec,observedAt,price?.amount??null,image,extra];
}
function build(){
 const {model,trends}=project(read('dist/catalog.json'),read('dist/collector-status.json'),read('dist/source-snapshot.json'),read('sources/price-observations.json'));
 const first=A.selectProducts(model,{...A.defaultFilters,sort:'best'}).rows.slice(0,24);
 const save=(file,data)=>fs.writeFileSync(path.join(root,'dist',file),JSON.stringify(data));
 const {products,...base}=model;
 save('first.json',{...base,publicationExclusions:[],products:first,partial:true});
 save('market.json',{...base,format:1,rows:products.map(compact)});
 save('trends.json',trends);
 console.log('Shopping index:',products.length,'items,',Object.keys(trends).length,'price series');
}
if(require.main===module)build();
module.exports={project,compact,build};
