import {Emulator} from './emulator.js';
import {attachConsole} from './console-keyboard.js';
import {media,download} from './storage.js';
const $=id=>document.getElementById(id);
const titles={discover:'Discover',run:'Run the PC110',hardware:'Hardware explorer',schematics:'Schematics',archive:'Living archive',library:'My media',about:'About & credits'};
let content,hardware,schematics,current='discover',mediaGeneration=0;
const emulator=new Emulator();
attachConsole(emulator).catch(error=>emulator.status(error.message));
function element(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
async function loadContent(){const response=await fetch('content.json');if(!response.ok)throw new Error('Atlas content could not load. Reload to retry.');return response.json();}
const ready=loadContent().then(data=>{content=data;populate();return data;});
async function openSchematic(id,page=0){location.hash=`schematics/${id}/${page}`;}
async function route(){
  const [requested,id,sheet]=location.hash.slice(1).split('/');current=titles[requested]?requested:'discover';
  for(const name of Object.keys(titles))$(name).hidden=name!==current;
  document.querySelectorAll('[data-route]').forEach(a=>{if(a.dataset.route===current)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  $('breadcrumb').replaceChildren(document.createTextNode('THE COLLECTION '),element('span','/'),document.createTextNode(' '+titles[current]));document.title=titles[current]+' · PC110 Atlas';
  emulator.setPage(current==='run');window.scrollTo(0,0);
  try{
    await ready;
    if(current==='hardware'){
      if(!hardware){const {Hardware}=await import('./hardware.js');if(!hardware)hardware=new Hardware(content.boards,openSchematic);await hardware.select(id||'mainboard');}
      else if(id&&hardware.board.id!==id)await hardware.select(id);
    }
    if(current==='schematics'){
      if(!schematics){const {Schematics}=await import('./schematics.js');if(!schematics)schematics=new Schematics(content.boards);}
      await schematics.select(id||schematics.board?.id||'mainboard',Number(sheet)||0);
    }
    if(current==='library')await library();
  }catch(error){const note=element('p',error.message,'panel padded');$(current).append(note);}
}
function populate(){
  const pageByFeature={cpu:2,scamp:3,bowman:7,pluto:7,vga:4,pcic:10};
  content.features.forEach(feature=>{const card=element('article',undefined,'feature');card.id='feature-'+feature.id;card.append(element('small',feature.part+' / '+feature.role),element('h3',feature.title),element('p',feature.detail));const a=element('a','Trace the schematic →');a.href=`#schematics/mainboard/${pageByFeature[feature.id]}`;card.append(a);$('features').append(card);});
  content.timeline.forEach(event=>{const row=element('article');row.append(element('span',event.year,'year'),element('h3',event.title),element('p',event.description));$('timeline').append(row);});
  content.films.forEach(film=>{const a=element('a',undefined,'film');a.href=film.url;a.target='_blank';a.rel='noopener noreferrer';a.append(element('span',film.eyebrow.toUpperCase(),'eyebrow'),element('h3',film.title),element('span','▷ '+film.duration+' / WATCH ON YOUTUBE ↗','film-link'));$('films').append(a);});
}
async function storageStatus(){
  if(!navigator.storage?.estimate)return;
  const estimate=await navigator.storage.estimate(),persisted=await navigator.storage.persisted?.();
  $('storage-status').textContent=`${((estimate.usage||0)/1048576).toFixed(1)} MB used on this origin. ${persisted?'Durable storage granted.':'Storage may be evicted by the browser.'}`;
}
async function library(){
  const gen=++mediaGeneration;
  try{
    const items=(await media.list()).sort((a,b)=>b.updated-a.updated);if(gen!==mediaGeneration)return;$('media-list').replaceChildren();
    if(!items.length){const empty=element('div',undefined,'empty-state');empty.append(element('h2','Room for your own history.'),element('p','Import a BIOS or disk in Run and select “Keep a copy in My media”.'));$('media-list').append(empty);}
    for(const item of items){
      const row=element('article',undefined,'panel padded media-item'),info=element('div'),actions=element('div',undefined,'actions');
      info.append(element('h3',item.name),element('p',`${item.kind.toUpperCase()} · ${(item.bytes.byteLength/1024).toLocaleString()} KiB · ${new Date(item.updated).toLocaleDateString()}`));
      const use=element('button','Use in Run');use.onclick=()=>{const file=new File([item.bytes],item.name);const transfer=new DataTransfer();transfer.items.add(file);$({bios:'bios',disk:'disk',font:'font'}[item.kind]||'disk').files=transfer.files;location.hash='run';emulator.status('Media selected. Choose any other media, then Power on.');};
      const exportButton=element('button','Export ↓');exportButton.onclick=()=>download(item.bytes,item.name);
      const remove=element('button','Delete');remove.onclick=async()=>{if(!confirm('Delete '+item.name+' from this browser?'))return;try{await media.remove(item.id);await library();}catch(error){$('storage-status').textContent='Could not delete media: '+error.message;}};
      actions.append(use,exportButton,remove);row.append(info,actions);$('media-list').append(row);
    }
    await storageStatus();
  }catch(error){$('storage-status').textContent='Local media storage is unavailable: '+error.message+'. Session-only import and disk export remain available.';}
}
$('persistent-storage').onclick=async()=>{try{const granted=await navigator.storage?.persist?.();await storageStatus();if(!granted)$('storage-status').textContent+=' Durable storage was not granted. Keep exported backups.';}catch(error){$('storage-status').textContent=error.message;}};
const dialog=$('search-dialog');$('search-open').onclick=()=>{dialog.showModal();$('atlas-search').focus();search();};
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&dialog.open){event.preventDefault();dialog.close();return;}if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT','CANVAS'].includes(document.activeElement.tagName)&&!dialog.open){event.preventDefault();$('search-open').click();}});
function search(){
  $('search-results').replaceChildren();if(!content)return;const query=$('atlas-search').value.trim().toLowerCase();
  const results=[...Object.entries(titles).map(([id,title])=>({title,detail:'Section',url:'#'+id})),...content.boards.flatMap(board=>[{title:board.name,detail:`${board.copper} copper layers · ${board.vias} vias`,url:'#hardware/'+board.id},...board.sheets.map(sheet=>({title:sheet.name,detail:board.name+' / '+sheet.summary,url:`#schematics/${board.id}/${sheet.id}`}))]),...content.features.map(feature=>({title:feature.title+' '+feature.part,detail:feature.role+' / '+feature.detail,url:'#hardware'})),...content.timeline.map(event=>({title:event.title,detail:event.year+' / '+event.description,url:'#archive'}))].filter(item=>(item.title+' '+item.detail).toLowerCase().includes(query)).slice(0,16);
  if(!results.length)$('search-results').append(element('p','No matches. Try a board, chip name, or schematic topic.'));
  for(const result of results){const a=element('a',result.title);a.href=result.url;a.append(element('small',result.detail));a.onclick=()=>dialog.close();$('search-results').append(a);}
}
$('atlas-search').oninput=search;
$('capabilities').textContent=`WebAssembly: ${!!window.WebAssembly}. Workers: ${!!window.Worker}. Local storage: ${!!window.indexedDB}.`;
let installPrompt;window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('install').hidden=false;});$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
let sw;
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(reg=>{sw=reg;}).catch(error=>{$('offline-status').textContent='Offline caching unavailable: '+error.message;});
  navigator.serviceWorker.addEventListener('message',({data})=>{
    if(data.type==='offline-progress')$('offline-status').textContent=`Downloading atlas: ${data.done} of ${data.total} resources...`;
    if(data.type==='offline-complete'){$('offline-status').textContent='Atlas downloaded. Hardware, schematics, the archive, and the emulator are ready for offline use.';$('offline').disabled=false;storageStatus();}
    if(data.type==='offline-error'){$('offline-status').textContent='Offline download incomplete: '+data.error+'. Retry when connected or after freeing storage.';$('offline').disabled=false;}
  });
}else $('offline-status').textContent='Offline installation is unavailable in this browser. Use HTTPS or localhost.';
$('offline').onclick=async()=>{try{if(!sw?.active)throw new Error('Offline worker is not ready. Reload and retry.');$('offline').disabled=true;$('offline-status').textContent='Downloading the reference atlas. Keep this tab open.';sw.active.postMessage({type:'download-offline'});}catch(error){$('offline-status').textContent=error.message;$('offline').disabled=false;}};
window.addEventListener('hashchange',route);route();
