// Independent of market collectors or timers. Push is opt-in per browser.
(()=>{
const $=id=>document.getElementById(id);
const status=text=>{if($('pwa-status'))$('pwa-status').textContent=text};
let promptEvent=null,registration=null,busy=false,current=null;
const openedTag=new URLSearchParams(location.search).get('notification');
let openedScrolled=false;
const supported=()=>window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function renderInstall(){
 const btn=$('install-app'),login=$('install-login'),text=$('install-state');
 if(btn){btn.textContent=installed()?'Aplikacioni është instaluar':'Instalo aplikacionin';btn.disabled=installed()}
 if(login)login.hidden=installed();
 if(text)text.textContent=installed()?'Modaliteti i instaluar është aktiv.':promptEvent?'Gati për instalim.':'Nëse nuk hapet instalimi, përdor menunë e Chrome → Install app ose Add to Home screen.';
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptEvent=e;renderInstall()});
window.addEventListener('appinstalled',()=>{promptEvent=null;renderInstall()});
async function install(){
 if(installed())return;
 if(promptEvent){
  const p=promptEvent;promptEvent=null;
  try{await p.prompt();await p.userChoice}catch{}
 }
 renderInstall();if(!installed()&&!promptEvent){const text=$('install-state');if(text)text.textContent='Në Chrome, kliko ⋮ → Install app / Add to Home screen.';if($('login-install-state'))$('login-install-state').textContent='Në Chrome: ⋮ → Install app / Add to Home screen.'}
}
if($('install-app'))$('install-app').onclick=install;
if($('install-login'))$('install-login').onclick=install;
renderInstall();
if(window.isSecureContext&&'serviceWorker'in navigator){
 registration=navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready);
 // Avoid unhandled rejections before settings are opened.
 registration.catch(()=>{});
}
function getRegistration(){
 if(!registration)throw Error('Shfletuesi nuk mbështet Service Worker në këtë adresë.');
 return Promise.race([registration,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service Worker nuk u aktivizua ende. Rifresko faqen.')),10000))]);
}
function convertKey(key){
 const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function sameKey(a,b){return !!a&&a.byteLength===b.byteLength&&new Uint8Array(a).every((v,i)=>v===b[i])}
async function endpointHash(sub){if(!sub)return null;const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint)));return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function renderHistory(history){
 const container=$('push-history');if(!container)return;
 container.replaceChildren();
 const list=Array.isArray(history)?history:[];
 let selected=null;
 const labels={PENDING:'Në pritje',ACCEPTED:'Pranuar nga ofruesi push',FAILED:'Dështoi',EXPIRED:'Skadoi',NOT_SENT:'Nuk u dërgua'};
 if(!list.length){const msg=document.createElement('p');msg.textContent='Nuk ka ende mesazhe të ruajtura për këtë pajisje.';container.append(msg);return;}
 for(const h of list){
  const item=document.createElement('article');item.className='signal';
  const title=document.createElement('strong');title.textContent=h.title;
  const body=document.createElement('p');body.textContent=h.body;
  const time=document.createElement('small');time.textContent=new Date(h.sentAt).toLocaleString('sq-AL')+' · '+(labels[h.status]||'Status i panjohur');
  item.append(title,body,time);
  if(Array.isArray(h.details))for(const d of h.details){const p=document.createElement('p');p.textContent=d;item.append(p);}
  if(openedTag===h.tag){item.style.outline='2px solid #38bdf8';item.setAttribute('aria-label','Njoftimi i hapur');selected=item;}
  container.append(item);
 }
 if(selected&&!openedScrolled){openedScrolled=true;selected.scrollIntoView({block:'center'});}
 else if(openedTag&&!selected){const msg=document.createElement('p');msg.textContent='Mesazhi i kërkuar nuk gjendet në historikun e kësaj pajisjeje.';container.prepend(msg);}
}
async function render(x,subscription,notice){
 current=x;
 const ok=supported()&&x.available&&x.external,permission=supported()?Notification.permission:'unsupported',local=!!subscription&&permission==='granted';
 const active=x.enabled&&local&&await endpointHash(subscription)===x.endpointHash;
 $('push-state').textContent=active?'NJOFTIME ON':'NJOFTIME OFF';
 $('push-state').classList.toggle('live',active);
 $('push-signals').checked=x.preferences?.signals??true;
 $('push-news').checked=x.preferences?.news??false;
 $('push-news').disabled=!x.newsAllowed||!ok;
 $('push-signals').disabled=!ok;
 $('push-save').disabled=!ok||permission==='denied';
 $('push-save').textContent=active?'Ruaj preferencat':'Aktivizo njoftimet';
 $('push-disable').disabled=!x.enabled&&!local;
 $('push-test').disabled=!active||!ok;
 $('push-plan').textContent=x.newsAllowed?'Sinjale dhe lajme makro të reja.':x.delayMinutes?'Sinjalet FREE: 15 min vonesë dhe limiti i paketës. Lajmet janë për PRO/ELITE.':'Sinjale sipas limitit të paketës; lajmet janë për PRO/ELITE.';
 const last=x.lastAcceptedAt?new Date(x.lastAcceptedAt).toLocaleString('sq-AL'):'—';
 const sendStatus={'ACCEPTED':'pranuar nga shërbimi push','FAILED':'dështoi','PENDING':'në pritje'}[x.lastStatus]||'—';
 $('push-last').textContent='Dërgesa e fundit: '+last+' · Statusi: '+sendStatus;
 renderHistory(x.history);
 status(notice||(!supported()?'Përdor Chrome në Android mbi HTTPS.':!ok?(x.error||'Shërbimi push nuk është aktiv.'):permission==='denied'?'Leja e njoftimeve është bllokuar. Lejoje në cilësimet e Chrome/Android.':x.enabled&&!active?'Regjistrimi lokal mungon ose ka ndryshuar. Aktivizo përsëri njoftimet.':active?'Njoftimet janë aktive për këtë pajisje.':'Aktivizo sipas dëshirës.'));
}
async function load(){
 if(busy||!$('push-state')||!me)return;
 busy=true;
 try{
  const x=await api('/api/push','GET',undefined,8000);let sub=null;
  if(supported())try{sub=await (await getRegistration()).pushManager.getSubscription()}catch{}
  await render(x,sub);
 }catch(e){status('Nuk u lexua statusi i njoftimeve. Provo Rifresko.')}
 finally{busy=false}
}
window.loadPwaSettings=load;
async function enable(){
 if(busy||!supported())return;
 busy=true;$('push-save').disabled=true;
 try{
  const signals=$('push-signals').checked,news=$('push-news').checked&&!$('push-news').disabled;
  if(!signals&&!news)throw Error('Zgjidh sinjale ose lajme.');
  // Prompt must be requested directly from the user's click.
  const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
  if(permission!=='granted')throw Error('Leja e njoftimeve nuk u dha.');
  const x=await api('/api/push','GET',undefined,8000);
  if(!x.available||!x.external||!x.publicKey)throw Error(x.error||'Push nuk është i disponueshëm.');
  const reg=await getRegistration(),key=convertKey(x.publicKey);
  let sub=await reg.pushManager.getSubscription();
  if(sub&&!sameKey(sub.options.applicationServerKey,key)){await sub.unsubscribe();sub=null}
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  const saved=await api('/api/push/subscribe','POST',{subscription:sub.toJSON(),signals,news},10000);
  await render(saved,sub,'Njoftimet u regjistruan. Shtyp Dërgo provë për verifikim.');
 }catch(e){status(e.message||'Regjistrimi dështoi');$('push-save').disabled=false}
 finally{busy=false}
}
async function clearLocal(){
 if(!registration)return;
 try{const reg=await getRegistration(),sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe();for(const n of await reg.getNotifications())n.close()}catch{}
}
window.clearLocalPush=clearLocal;
async function disable(){
 if(busy)return;busy=true;
 try{await api('/api/push/unsubscribe','POST',{},8000);await clearLocal();
  const x=await api('/api/push','GET',undefined,8000);await render(x,null,'Njoftimet në këtë pajisje u ndalën.');
 }catch(e){status(e.message)}finally{busy=false}
}
async function test(){
 if(busy)return;busy=true;$('push-test').disabled=true;
 try{const x=await api('/api/push/test','POST',{},18000);
  status(x.status==='ACCEPTED'?'Shërbimi push pranoi provën. Kontrollo njoftimet e telefonit.':x.status==='EXPIRED'?'Regjistrimi skadoi. Aktivizo njoftimet sërish.':'Prova nuk u pranua. Kontrollo lidhjen dhe provo më vonë.');
  if(x.status==='EXPIRED'){await clearLocal();const updated=await api('/api/push','GET',undefined,8000);await render(updated,null,'Regjistrimi skadoi. Aktivizo njoftimet sërish.')}else{const updated=await api('/api/push','GET',undefined,8000);renderHistory(updated.history);$('push-test').disabled=false;}
 }catch(e){status(e.message);$('push-test').disabled=false}finally{busy=false}
}
if($('push-save'))$('push-save').onclick=enable;
if($('push-disable'))$('push-disable').onclick=disable;
if($('push-test'))$('push-test').onclick=test;
if($('push-refresh'))$('push-refresh').onclick=load;
if(typeof me!=='undefined'&&me&&$('notifications')&&!$('notifications').hidden)load();
})();
