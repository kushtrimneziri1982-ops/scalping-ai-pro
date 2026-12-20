let state={status:'STARTING',items:[],updatedAt:null};
export const news=()=>state;
const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
export async function refreshNews(){
 try{
 const r=await fetch('https://www.federalreserve.gov/feeds/press_monetary.xml',{signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 const xml=await r.text();
 const items=[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0,12).map(m=>{
 const val=tag=>decode(m[1].match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','i'))?.[1]?.trim()??'');
 const title=val('title'),link=val('link'),time=val('pubDate');
 return {title,link:link.startsWith('https://www.federalreserve.gov/')?link:null,time,source:'Federal Reserve'};
 }).filter(x=>x.title);
 if(!items.length)throw Error('Feed pa artikuj');
 state={status:'AVAILABLE',items,updatedAt:Date.now()};
 }catch{state={status:'UNAVAILABLE',items:[],updatedAt:null}}
}
