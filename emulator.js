import {Display} from './display.js';
import {media, download} from './storage.js';
import {readMediaZIP, validateFont, validateDisk, MAX_ZIP} from './media-package.mjs';
const $ = id => document.getElementById(id);
export class Emulator {
  constructor() {
    this.active = false; this.paused = true; this.busy = false; this.ready = false;
    this.pending = new Map(); this.serial = 0; this.inRun = false; this.diskName = ''; this.unsaved = false;
    this.guestFault = false;
    this.display = new Display($('screen'),()=>{this.bindScreen();this.call('renderer',{gpu:false}).catch(()=>{});$('display-backend').textContent='Software display';this.status('Graphics switched to software rendering. Your guest is preserved.');});
    $('display-backend').textContent=this.display.gpu?'GPU accelerated display':'Software display';
    this.bind(); this.controls();
    if (!window.WebAssembly || !window.Worker) { this.status('This browser cannot run the emulator. Hardware, schematics, and the archive remain available.'); return; }
    this.worker = new Worker('emulator-worker.js');
    this.worker.onmessage = ({data}) => {
      if (data.type === 'frame') {
        requestAnimationFrame(()=>{
          try {
            if (this.active) this.display.draw(new Uint8Array(data.pixels),data.planar);
            if (this.active && !this.paused) this.speaker(data.speaker);
          } finally {this.worker.postMessage({command:'frame-consumed',payload:{buffer:data.pixels}},[data.pixels]);}
        });
        return;
      }
      if (data.type === 'guest-stop') { this.guestFault=true;this.paused=true;this.controls();this.speaker(0);this.status(data.error);return; }
      if (data.type === 'fatal') { this.paused = true; this.controls(); this.speaker(0); this.status('Emulation paused: '+data.error); return; }
      const waiter = this.pending.get(data.id);
      if (waiter) { this.pending.delete(data.id); clearTimeout(waiter.timeout); data.error ? waiter.reject(new Error(data.error)) : waiter.resolve(data.value); }
    };
    this.worker.onerror = () => this.fail('The emulator worker could not run. Reload to retry; the reference atlas remains available.');
    this.call('init',{gpu:this.display.gpu}).then(() => {this.ready = true; this.controls(); this.status('Ready. Try the boot demo or import your own media.');}).catch(error => this.fail(error.message));
  }
  fail(message) { this.ready = false; this.paused = true; this.speaker(0); for (const p of this.pending.values()) {clearTimeout(p.timeout);p.reject(new Error(message));} this.pending.clear(); this.worker?.terminate(); this.controls(); this.status(message); }
  call(command,payload={}) {
    return new Promise((resolve,reject) => {
      const id = ++this.serial;
      const timeout = setTimeout(() => {this.pending.delete(id); reject(new Error('The emulator did not respond. Reload to restart it.')); this.fail('The emulator stopped responding. Reload to restart it.');}, 30000);
      this.pending.set(id,{resolve,reject,timeout}); this.worker.postMessage({id,command,payload});
    });
  }
  status(text) {$('status').textContent=text;}
  controls() {
    $('demo').disabled = $('start').disabled = !this.ready || this.busy;
    $('import-zip').disabled = this.busy;
    for (const id of ['bios','disk','font','zip','clear-font']) $(id).disabled = this.busy;
    for (const id of ['pause','reset','stop']) $(id).disabled = !this.ready || !this.active || this.busy;
    $('pause').disabled = $('pause').disabled || this.guestFault;
    $('pause').textContent = this.paused ? 'Resume' : 'Pause';
    $('keyboard').disabled = !this.ready || !this.active || this.paused || this.busy;
    $('save-disk').disabled = $('export-disk').disabled = !this.ready || !this.diskName || !this.active || this.busy;
    $('run-state').textContent = this.busy ? 'WORKING' : !this.active ? 'POWERED OFF' : this.guestFault ? 'GUEST STOPPED' : this.paused ? 'PAUSED' : 'RUNNING';
  }
  async action(fn) {
    if (this.busy) return;
    this.busy=true;this.controls();
    try {await fn();} catch(error) {this.paused=true;this.speaker(0);this.status(error.message);}
    finally {this.busy=false;this.controls();}
  }
  async pause(message='Paused. Select Resume to continue.') {
    if (!this.active || this.paused) return;
    this.paused=true;this.speaker(0);this.controls();
    try {await this.call('pause');this.status(message);} catch(error){this.status(error.message);}
  }
  async setPage(run) {this.inRun=run;if(!run) await this.pause();}
  async started(message) {
    this.guestFault=false;this.active=true;this.paused=false;this.unsaved=!!this.diskName;
    if (!this.inRun || document.hidden) await this.pause();
    else {this.status(message);$('screen').focus({preventScroll:true});}
  }
  replaceAllowed() {return !this.unsaved || confirm('Replace this guest? Save or export its disk first to keep changes.');}
  selectMedia(kind, file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    $(kind).files = transfer.files;
  }
  async importZIP() {
    const archive = $('zip').files[0];
    if (!archive) { this.status('Select a ZIP media package first.'); return; }
    if (archive.size > MAX_ZIP) { this.status('ZIP files can be up to 64 MiB in this browser edition.'); return; }
    await this.pause();
    await this.action(async () => {
      this.status('Checking and extracting local ZIP media...');
      const {files, ignored} = await readMediaZIP(await archive.arrayBuffer()).catch(error => { $('zip-status').textContent = error.message; throw error; });
      // Finish all validation before changing the selected files.
      for (const [kind, file] of Object.entries(files)) {
        this.selectMedia(kind, new File([file.bytes], file.name));
      }
      $('zip').value = '';
      const summary = Object.entries(files).map(([kind, file]) => `${kind === 'font' ? 'Japanese font' : kind.toUpperCase()}: ${file.name}`).join('; ');
      $('zip-status').textContent = summary + (ignored ? `. ${ignored} other file(s) skipped; this edition attaches one disk.` : '.');
      this.status('ZIP media selected. Choose Power on to start. Existing saved media is unchanged.');
    });
  }
  async boot(biosFile, diskFile, remember = false, fontFile = null) {
    const zippedDisk = diskFile && /\.zip$/i.test(diskFile.name);
    const error = AtlasInput.mediaError(biosFile, zippedDisk ? null : diskFile);
    if (error) { this.status(error); return; }
    if (fontFile && fontFile.size !== 1048576) { this.status('The Japanese font ROM must be exactly 1 MiB.'); return; }
    if (zippedDisk && diskFile.size > MAX_ZIP) { this.status('ZIP files can be up to 64 MiB in this browser edition.'); return; }
    if (!this.replaceAllowed()) return;
    await this.pause();
    await this.action(async () => {
      this.status('Reading local media...');
      if (zippedDisk) {
        const {files} = await readMediaZIP(await diskFile.arrayBuffer(), true);
        diskFile = new File([files.disk.bytes], files.disk.name);
      }
      const bios = await biosFile.arrayBuffer();
      const disk = diskFile ? await diskFile.arrayBuffer() : null;
      const font = fontFile ? await fontFile.arrayBuffer() : null;
      if (disk) validateDisk(new Uint8Array(disk));
      if (font) validateFont(new Uint8Array(font));
      await this.call('start', {bios, disk, font});
      this.diskName = diskFile?.name || '';
      $('bios').value = ''; $('disk').value = ''; $('font').value = '';
      await this.started('Running. ' + (font ? 'Japanese font ROM loaded. ' : '') + 'Save or export your disk to keep guest changes.');
      if (remember) {
        try {
          await media.putMany([
            {id: crypto.randomUUID(), kind: 'bios', name: biosFile.name, bytes: bios},
            ...(disk ? [{id: crypto.randomUUID(), kind: 'disk', name: diskFile.name, bytes: disk}] : []),
            ...(font ? [{id: crypto.randomUUID(), kind: 'font', name: fontFile.name, bytes: font}] : []),
          ]);
        } catch (error) { this.status('Guest started, but local storage failed: ' + error.message + '. Export your disk to keep it.'); }
      }
    });
  }
  async key(name,flags=0) {
    if(!this.active||this.paused||this.busy)return false;
    try {return await this.call('key',{value:AtlasInput.key(name,!!(flags&4)),flags});}
    catch(error){this.status(error.message);return false;}
  }
  speaker(frequency) {
    if(!this.audio)return;
    const audible=$('sound').checked&&!this.paused&&frequency>20&&frequency<16000;
    this.gain.gain.setTargetAtTime(audible?.035:0,this.audio.currentTime,.008);
    if(audible)this.osc.frequency.setValueAtTime(frequency,this.audio.currentTime);
  }
  bindScreen() {
    const canvas=$('screen');canvas.onkeydown=e=>{if(e.metaKey||!this.active||this.paused||!AtlasInput.key(e.key))return;e.preventDefault();if(e.ctrlKey&&e.altKey&&e.key==='Delete'){$('reset').click();return;}this.key(e.key,(e.shiftKey?2:0)|(e.ctrlKey?4:0)|(e.altKey?8:0));};
    canvas.oncontextmenu=e=>e.preventDefault();
    const pointer=(e,action)=>{
      if(!this.active||this.paused||this.busy||!e.isPrimary)return false;
      const rect=canvas.getBoundingClientRect();
      const width=Math.min(rect.width,rect.height*4/3),height=width*3/4;
      const screen={left:rect.left+(rect.width-width)/2,top:rect.top+(rect.height-height)/2,width,height};
      if(width<=0||height<=0)return false;
      const inside=e.clientX>=screen.left&&e.clientX<screen.left+width&&e.clientY>=screen.top&&e.clientY<screen.top+height;
      if(!inside&&!canvas.hasPointerCapture(e.pointerId))return false;
      const point=AtlasInput.point(e.clientX,e.clientY,screen);
      this.call('pointer',{action,x:point[0],y:point[1],button:e.button===2?1:e.button===1?2:0}).catch(error=>this.status(error.message));
      return true;
    };
    canvas.onpointerdown=e=>{if(pointer(e,1)){canvas.focus();canvas.setPointerCapture(e.pointerId);e.preventDefault();}};
    canvas.onpointerenter=canvas.onpointermove=e=>pointer(e,0);
    canvas.onpointerup=e=>{if(!canvas.hasPointerCapture(e.pointerId))return;pointer(e,2);canvas.releasePointerCapture(e.pointerId);if(this.ready)this.call('release').catch(()=>{});};
    canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(this.ready)this.call('release').catch(()=>{});};
  }
  bind() {
    $('demo').onclick=()=>{if(this.replaceAllowed())this.action(async()=>{await this.call('demo');this.diskName='';await this.started('Boot demo running. The original test ROM halts after drawing its message.');});};
    $('start').onclick=()=>this.boot($('bios').files[0],$('disk').files[0],$('remember').checked,$('font').files[0]);
    $('import-zip').onclick=()=>this.importZIP();
    $('clear-font').onclick=()=>{$('font').value='';};
    $('pause').onclick=()=>this.action(async()=>{if(this.paused){await this.call('resume');this.paused=false;this.unsaved=!!this.diskName;this.status('Running.');$('screen').focus();}else await this.pause();});
    $('reset').onclick=()=>this.action(async()=>{await this.call('reset');await this.started('Reset. Running with the current disk.');});
    $('stop').onclick=()=>{if(this.unsaved&&!confirm('Power off and discard unsaved disk changes?'))return;this.action(async()=>{await this.call('stop');this.active=false;this.paused=true;this.unsaved=false;this.diskName='';this.speaker(0);this.display.clear();this.status('Powered off. Saved media remains in My media.');});};
    for(const save of [true,false]) $(save?'save-disk':'export-disk').onclick=()=>this.action(async()=>{
      await this.pause();const bytes=await this.call('disk');
      if(save)await media.put({id:crypto.randomUUID(),kind:'disk',name:this.diskName.replace(/\.[^.]+$/,'')+'-saved.img',bytes});
      else download(bytes,this.diskName.replace(/\.[^.]+$/,'')+'-export.img');
      this.unsaved=false;this.status(save?'Disk snapshot saved in My media. Resume to continue.':'Disk download started. Resume to continue.');
    });
    const names=['Escape','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12','Tab',...'1234567890',...'qwertyuiop',...'asdfghjkl',...'zxcvbnm',' ','Backspace','Enter','Home','End','PageUp','PageDown','Insert','Delete','ArrowLeft','ArrowUp','ArrowDown','ArrowRight'];
    names.forEach(name=>{const button=document.createElement('button');button.textContent=name===' '?'Space':name.replace('Arrow','');button.setAttribute('aria-label','Guest '+(name===' '?'Space':name));button.onclick=()=>this.key(name);$('keys').append(button);});
    $('send').onclick=async()=>{const input=$('guest-text');if(/[^\x20-\x7e]/.test(input.value)){this.status('Text entry supports printable ASCII characters.');return;}const text=input.value;let sent=0;while(sent<text.length&&await this.key(text[sent]))sent++;input.value=text.slice(sent);if(sent<text.length)this.status('The guest input queue is full. Wait, then send the remaining text.');};
    this.bindScreen();
    $('display-mode').onclick=()=>{const enabled=document.querySelector('.console-panel').classList.toggle('display-only');$('display-mode').textContent=enabled?'Console view':'Display only';};
    $('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.querySelector('.console-panel').requestFullscreen)await document.querySelector('.console-panel').requestFullscreen();else this.status('Full screen is unavailable in this browser. Use Display only.');}catch(error){this.status(error.message);}};
    $('sound').onchange=async()=>{try{if($('sound').checked&&!this.audio){this.audio=new AudioContext();this.osc=this.audio.createOscillator();this.osc.type='square';this.gain=this.audio.createGain();this.gain.gain.value=0;this.osc.connect(this.gain).connect(this.audio.destination);this.osc.start();}if(this.audio)await this.audio.resume();this.speaker(0);}catch(error){$('sound').checked=false;this.status('PC speaker unavailable: '+error.message);}};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.pause();});window.addEventListener('blur',()=>this.pause());window.addEventListener('pagehide',()=>this.pause());
    window.addEventListener('beforeunload',event=>{if(this.unsaved){event.preventDefault();event.returnValue='';}});
  }
}
