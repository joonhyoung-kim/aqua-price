'use strict';
(()=>{
 const STORE='aqua-alerts-v1', interval=15*60*1000;
 const watch=window.aquaWatch;
 const panel=document.getElementById('observationPanel');
 const check=document.getElementById('alertCheck');
 const capable=!!(window.isSecureContext&&'Notification' in window&&navigator.serviceWorker);
 let periodic=false,lastPoll=0,pending=false,message='',installEvent,registration,enabled=false;
 try{enabled=localStorage.getItem(STORE)==='on';}catch{}
 const active=()=>enabled&&capable&&Notification.permission==='granted';
 const items=()=>watch.read().watches.filter(w=>w.enabled);
 function refresh(){
   const mode=!capable?'이 환경은 사이트 내 알림만 지원합니다.':Notification.permission==='denied'?'기기 알림이 차단됐습니다. 브라우저 사이트 설정에서 허용할 수 있습니다.':
     periodic&&active()?'기기 알림 켜짐 · 앱을 닫아도 브라우저가 허용하는 주기로 확인합니다.':
     (active()?'기기 알림 켜짐 · ':'')+'탭을 열어 두면 15분마다 확인합니다. 닫은 뒤에는 설치한 앱에서 주기적 동기화가 허용돼야 합니다.';
   for(const p of document.querySelectorAll('#alertMode,[data-alert-mode]'))p.textContent=message||mode;
   for(const b of document.querySelectorAll('[data-alert-toggle]')){
     b.hidden=!capable;
     b.textContent=enabled?'기기 알림 끄기':'기기 알림 켜기';
   }
 }
 async function send(action,extra={}){
   const reg=await ensureWorker();
   return new Promise((resolve,reject)=>{
     const channel=new MessageChannel();
     const timer=setTimeout(()=>{channel.port1.close();reject(Error('timeout'));},8000);
     channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();if(e.data)resolve();else reject(Error('notification'));};
     reg.active.postMessage({action,...extra},[channel.port2]);
   });
 }
 async function ensureWorker(){
   if(registration?.active)return registration;
   await navigator.serviceWorker.register('./alerts-worker.js',{updateViaCache:'none'});
   registration=await navigator.serviceWorker.ready;
   return registration;
 }
 async function sync(){
   refresh();
   if(!enabled)return;
   try{
     if(!active()){await disable();return;}
     const reg=await ensureWorker(),watches=items();
     await send('sync',{watches});
     periodic=false;
     if(reg.periodicSync){
       if(watches.length)try{
         if((await navigator.permissions.query({name:'periodic-background-sync'})).state==='granted'){
           await reg.periodicSync.register(STORE,{minInterval:12*60*60*1000});
           periodic=(await reg.periodicSync.getTags()).includes(STORE);
         }
       }catch{}
       else await reg.periodicSync.unregister(STORE).catch(()=>{});
     }
     message=watches.length?'':'기기 알림을 켰습니다. 상품의 목표 가격이나 재입고 조건을 저장하세요.';
   }catch{message='기기 알림 연결을 확인하지 못했습니다. 사이트 내 알림은 계속 동작합니다.';}
   refresh();
 }
 async function disable(){
   enabled=false;periodic=false;message='';
   try{localStorage.removeItem(STORE);}catch{}
   try{
     const reg=await navigator.serviceWorker.getRegistration('./');
     if(reg?.active){registration=reg;await send('disable');}
     if(reg?.periodicSync)await reg.periodicSync.unregister(STORE).catch(()=>{});
   }catch{message='기기 알림 해제를 확인하지 못했습니다. 사이트 설정에서 알림 권한을 해제하세요.';}
   try{await caches.delete(STORE);}catch{}
   refresh();
 }
 async function toggle(){
   if(enabled){await disable();return;}
   if(!watch.persistent()){message='기기 알림을 사용하려면 브라우저 저장 공간을 허용하세요.';refresh();return;}
   try{
     if(await Notification.requestPermission()!=='granted'){
       message='기기 알림이 허용되지 않았습니다. 사이트 내 알림만 표시합니다.';refresh();return;
     }
     localStorage.setItem(STORE,'on');enabled=true;await sync();
   }catch{message='기기 알림을 켜지 못했습니다. 알림 권한과 저장 공간을 확인하세요.';refresh();}
 }
 async function poll(force=false){
   if(pending||(!force&&Date.now()-lastPoll<interval))return;
   if(!items().length){if(force)check.textContent='목표가나 재입고 조건을 먼저 저장하세요.';return;}
   pending=true;lastPoll=Date.now();
   const btn=document.getElementById('pollNow');btn.disabled=true;
   try{
     const response=await fetch('signals.json',{cache:'no-cache',signal:AbortSignal.timeout(20000)});
     if(!response.ok)throw Error('status');
     const feed=await response.json();
     if(feed.version!==1||!feed.offers||!Number.isFinite(Date.parse(feed.asOf)))throw Error('feed');
     const events=watch.observeSignals(feed);
     if(active())try{await send('check',{feed});}catch{message='기기 전달을 확인하지 못했습니다. 사이트에서 알림을 확인하세요.';refresh();}
     check.textContent=new Date().toLocaleTimeString('ko-KR')+' 확인 · 새 알림 '+events.length+'건 · 판매처 재수집은 정기 갱신 때 진행됩니다.';
     if(events.length){
       render(false);
       const p=document.createElement('p');p.id='alertNotice';p.setAttribute('role','status');
       p.textContent='새 알림 '+events.length+'건 · '+(items().find(w=>w.id===events[0].id)?.name||'알림 설정 상품');
       document.getElementById('alertNotice')?.remove();
       document.querySelector('.results-head').before(p);
       setTimeout(()=>p.remove(),15000);
     }
   }catch{check.textContent='새 가격을 확인할 수 없습니다. 기존 알림은 유지합니다. 다시 시도하세요.';}
   finally{pending=false;btn.disabled=false;}
 }
 function onReady(){
   if(location.hash==='#observationPanel'){
     panel.querySelector('details').open=true;
     requestAnimationFrame(()=>panel.scrollIntoView());
   }
   sync().then(()=>{if(active())poll(true);});
 }
 document.addEventListener('click',e=>{
   if(e.target.closest('[data-alert-toggle]'))toggle();
   if(e.target.closest('[data-watch-remove],[data-watch-save]'))sync();
 });
 document.getElementById('pollNow').onclick=()=>poll(true);
 const install=document.getElementById('installAqua');
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;install.hidden=false;});
 install.onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;install.hidden=true;}};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
 window.addEventListener('online',()=>poll(true));
 window.addEventListener('storage',e=>{
   if(e.key===STORE){enabled=e.newValue==='on';periodic=false;refresh();}
   if(e.key==='aqua-observations-v1'&&watch.reload){watch.reload();if(!document.hidden)render(false);}
 });
 setInterval(()=>poll(),interval);
 window.aquaAlerts={sync,refresh,onReady};
 refresh();
 if(catalog.status==='ready'&&!catalog.partial)onReady();
})();