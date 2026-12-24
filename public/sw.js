// No market, balance, session, HTML or API caching: live data must come from server.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 // Network-only navigation with an honest offline screen; no authenticated content is retained.
 if(event.request.mode!=='navigate'||event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(event.request).catch(()=>new Response(
  '<!doctype html><html lang="sq"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Scalping AI PRO</title><body><h1>Pa lidhje</h1><p>Rilidhu me internetin dhe hape aplikacionin përsëri. Çmimet dhe sinjalet nuk janë të disponueshme offline.</p></body></html>',
  {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
const safeText=(s,fallback,max)=>typeof s==='string'&&s.trim()?s.trim().slice(0,max):fallback;
self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{}}catch{}
 const kind=['signals','news','test','ops'].includes(data.kind)?data.kind:'test';
 const now=Date.now(),sentAt=Number(data.sentAt),ttl=kind==='news'||kind==='ops'?900000:kind==='signals'?300000:120000;
 const stale=!Number.isFinite(sentAt)||sentAt>now+60000||now-sentAt>ttl;
 const opts={body:stale?'Njoftim i vonuar. Hap aplikacionin për të dhënat aktuale.':safeText(data.body,'Hap aplikacionin për përditësimet.',250),
  icon:'/icon-192.png',badge:'/badge-96.png',tag:safeText(data.tag,'scalping-update',64),renotify:false,
  data:{tab:'notifications',tag:safeText(data.tag,'',64)},timestamp:Number.isFinite(sentAt)?sentAt:now};
 event.waitUntil(self.registration.showNotification(stale?'Scalping AI PRO':safeText(data.title,'Scalping AI PRO',70),opts));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const url=new URL('/?open=notifications',self.location.origin);
 const tag=event.notification.data?.tag;if(typeof tag==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(tag))url.searchParams.set('notification',tag);
 event.waitUntil((async()=>{
  const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const page of pages){if(new URL(page.url).origin===self.location.origin){
   try{const navigated=await page.navigate(url.href);if(navigated){await navigated.focus();return}}catch{}
  }}
  return self.clients.openWindow(url.href);
 })());
});
