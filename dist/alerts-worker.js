'use strict';
// No fetch interception. Private targets stay in same-origin browser storage.
importScripts('./gear-taxonomy.js','./data-model.js');
const key='aqua-alerts-v1',slot=new URL('watch-state',self.location.href).href;
let queue=Promise.resolve();
function serialize(event,task){
 const pending=queue.then(task);
 queue=pending.catch(()=>{});
 event.waitUntil(pending);
}
async function update(action,watches,feed){
 if(action==='disable'||self.Notification?.permission!=='granted'){
   await caches.delete(key);
   return;
 }
 const cache=await caches.open(key);
 const stored=await cache.match(slot);
 let items=stored?await stored.json():[];
 if(action==='sync'){
   items=watches.slice(-100).filter(w=>w.enabled&&typeof w.id==='string').map(w=>{
     const existing=items.find(p=>p.id===w.id&&p.targetPrice===w.targetPrice&&p.restock===w.restock&&p.waitingSince===w.waitingSince);
     return existing||w;
   });
 }else if(action==='check'&&items.length){
   if(!feed){
     const r=await fetch('./signals.json',{cache:'no-cache'});
     if(!r.ok)return;
     feed=await r.json();
   }
   if(feed.version!==1||!feed.offers)return;
   const notices=[];
   items=items.map(w=>{
     const result=AquaCatalog.advanceWatch(w,AquaCatalog.readSignal(w.id,feed));
     if(result.events.length)notices.push({watch:w,events:result.events});
     return result.watch;
   });
   if(notices.length){
     const {watch,events}=notices[0];
     const detail=events.map(e=>e.kind==='restock'?'재입고 확인':'목표가 도달 · '+e.price.toLocaleString('ko-KR')+'원').join(' · ');
     await self.registration.showNotification('아쿠아픽 · '+(notices.length>1?notices.length+'개 상품 소식':detail),{
       body:watch.name+(notices.length>1?' 외 '+(notices.length-1)+'개 · '+detail:''),tag:'aqua-'+watch.id,
       icon:'./aqua-192.png',data:{id:watch.id}
     });
   }
 }
 if(!items.length){await caches.delete(key);return;}
 await cache.put(slot,new Response(JSON.stringify(items),{headers:{'Content-Type':'application/json'}}));
}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
 if(event.origin!==self.location.origin||!['sync','disable','check'].includes(event.data?.action))return;
 serialize(event,async()=>{
   try{await update(event.data.action,event.data.watches,event.data.feed);event.ports[0]?.postMessage(true);}
   catch{event.ports[0]?.postMessage(false);}
 });
});
self.addEventListener('periodicsync',event=>{
 if(event.tag===key)serialize(event,()=>update('check'));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.openWindow(new URL('./#observationPanel',self.location.href).href));
});