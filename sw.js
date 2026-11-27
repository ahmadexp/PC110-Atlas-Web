const CACHE='pc110-atlas-12e56367cfaad03f';
const SHELL=['./','index.html','style.css','app.js','emulator.js','display.js','media-package.mjs','console-keyboard.js','keyboard.json','storage.js','input.js','emulator-worker.js','emulator-loop.js','pc110.js','content.json','icon.svg','manifest.webmanifest','offline-assets.json'];
let allowed;
async function assets(){if(!allowed){const response=await fetch('offline-assets.json');if(!response.ok)throw new Error('Offline manifest unavailable.');allowed=await response.json();}return allowed;}
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('pc110-atlas-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),base=new URL(self.registration.scope);
  if(event.request.method!=='GET'||url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
  const path=url.pathname.slice(base.pathname.length)||'index.html';
  if(url.search||!(SHELL.includes(path)||/^(assets|vendor)\//.test(path)||['hardware.js','schematics.js','LICENSE.txt','CORE-PROVENANCE.txt','THREE-LICENSE.txt','PDFJS-LICENSE.txt'].includes(path)))return;
  event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(event.request);if(hit)return hit;const response=await fetch(event.request);if(response.ok&&response.type==='basic'&&!response.redirected)await cache.put(event.request,response.clone());return response;})());
});
self.addEventListener('message',event=>{
  if(event.data?.type!=='download-offline')return;
  event.waitUntil((async()=>{try{const cache=await caches.open(CACHE),files=await assets();for(let i=0;i<files.length;i++){const url=new URL(files[i],self.registration.scope).href;if(!await cache.match(url))await cache.add(url);if(i%10===0)event.source?.postMessage({type:'offline-progress',done:i,total:files.length});}event.source?.postMessage({type:'offline-complete'});}catch(error){event.source?.postMessage({type:'offline-error',error:error.message});}})());
});
