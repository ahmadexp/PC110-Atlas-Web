/* Geometry and BIOS mappings are exported from the native 90-key JIS layout. */
export async function attachConsole(emulator) {
 const response=await fetch('keyboard.json');if(!response.ok)throw new Error('Console keyboard layout unavailable.');
 const keys=await response.json(),modifiers=new Set(),buttons=[];
 const stage=document.querySelector('.console-art');
 const flags=()=> (modifiers.has('shift')?2:0)|(modifiers.has('control')?4:0)|(modifiers.has('alt')?8:0)|(modifiers.has('scrollLock')?16:0)|(modifiers.has('numLock')?32:0)|(modifiers.has('capsLock')?64:0);
 const sync=()=>buttons.forEach(({key,button})=>{button.setAttribute('aria-pressed',String(modifiers.has(key.output.name)));});
 const toggle=name=>{modifiers.has(name)?modifiers.delete(name):modifiers.add(name);sync();};
 const clear=()=>{modifiers.clear();sync();};
 const press=async key=>{
  if(!emulator.active||emulator.paused||emulator.busy)return;
  const o=key.output;
  if(modifiers.has('fn')&&(key.id==='print-screen'||key.id==='num-lock')){toggle(key.id==='print-screen'?'numLock':'scrollLock');modifiers.delete('fn');sync();return;}
  if(o.type==='modifier'||o.type==='lock'){toggle(o.name);return;}
  if(key.id==='delete'&&modifiers.has('control')&&modifiers.has('alt')){document.getElementById('reset').click();clear();return;}
  let value=o.normal;
  if(o.type==='printable'){
   const letter=o.normal>=97&&o.normal<=122,shift=modifiers.has('shift')!==(letter&&modifiers.has('capsLock'));
   let ascii=shift?o.shifted:o.normal;
   if(modifiers.has('control')){if(letter)ascii=o.normal-96;else if(o.normal===32)ascii=0;else if(o.normal>=91&&o.normal<=95)ascii=o.normal-64;}
   else if(modifiers.has('alt'))ascii=0;
   value=o.scan<<8|ascii;
  } else if(o.type==='function'){
   const normal=[0x3b,0x3c,0x3d,0x3e,0x3f,0x40,0x41,0x42,0x43,0x44,0x85,0x86];
   const shift=[0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x5b,0x5c,0x5d,0x87,0x88];
   const control=[0x5e,0x5f,0x60,0x61,0x62,0x63,0x64,0x65,0x66,0x67,0x89,0x8a];
   const alt=[0x68,0x69,0x6a,0x6b,0x6c,0x6d,0x6e,0x6f,0x70,0x71,0x8b,0x8c];
   value=(modifiers.has('alt')?alt:modifiers.has('control')?control:modifiers.has('shift')?shift:normal)[o.number-1]<<8;
  } else value=(modifiers.has('alt')?o.alt:undefined)??(modifiers.has('control')?o.control:undefined)??(modifiers.has('shift')?o.shifted:undefined)??o.normal;
  try{await emulator.call('key',{value,flags:flags()});}catch(error){emulator.status(error.message);}
  ['shift','control','alt','fn'].forEach(name=>modifiers.delete(name));sync();
 };
 for(const key of keys){
  const button=document.createElement('button');button.className='console-key';button.title=key.label;button.setAttribute('aria-label','Console '+key.label);button.dataset.consoleKey=key.id;
  const left=Math.min(...key.rects.map(r=>r[0])),top=Math.min(...key.rects.map(r=>r[1]));const right=Math.max(...key.rects.map(r=>r[0]+r[2])),bottom=Math.max(...key.rects.map(r=>r[1]+r[3]));
  Object.assign(button.style,{left:100*left/1086+'%',top:100*top/1448+'%',width:100*(right-left)/1086+'%',height:100*(bottom-top)/1448+'%'});
  if(key.id==='enter')button.style.clipPath='polygon(0 0,100% 0,100% 100%,18.34% 100%,18.34% 49.2%,0 49.2%)';
  button.onclick=()=>press(key);stage.append(button);buttons.push({key,button});
 }
 const observe=new MutationObserver(()=>{const disabled=document.getElementById('keyboard').disabled;for(const {button} of buttons)button.disabled=disabled;if(disabled)clear();});
 observe.observe(document.getElementById('keyboard'),{attributes:true,attributeFilter:['disabled']});buttons.forEach(({button})=>button.disabled=true);
 // The pen pad maps absolute motion and pressure to the guest pointer.
 const pad=document.createElement('div');pad.className='console-pad';pad.title='Guest pointing pad';pad.setAttribute('aria-label','Guest pointing pad');stage.append(pad);
 const point=(event,action)=>{if(!emulator.active||emulator.paused||emulator.busy)return;const r=pad.getBoundingClientRect();const [x,y]=AtlasInput.point(event.clientX,event.clientY,r);emulator.call('pointer',{action,x,y,button:0}).catch(error=>emulator.status(error.message));};
 pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);point(e,1);e.preventDefault();};pad.onpointermove=e=>{if(e.buttons)point(e,0);};pad.onpointerup=e=>point(e,2);pad.onpointercancel=pad.onlostpointercapture=()=>{if(emulator.ready)emulator.call('release').catch(()=>{});};
}
