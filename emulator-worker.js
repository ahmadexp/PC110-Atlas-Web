/* All CPU work stays off the UI thread. Media never leaves this worker/tab. */
importScripts('emulator-loop.js');
let core, active = false, diskSize = 0, gpu = false;
const loop = new EmulatorLoop({
  now:()=>performance.now(), step:n=>core._web_step(n),
  render:buffer=>draw(buffer),
  fault:error=>{pause();postMessage({type:'guest-stop',error:error?.message || core.ccall('web_fault','string',[],[])});},
  schedule:(fn,delay)=>setTimeout(fn,delay), cancel:id=>clearTimeout(id),
});
function pause() { loop.stop(); core?._atlas_release(); }
function draw(buffer) {
  const packet = gpu ? core._web_gpu_frame() : 0;
  const planar = !!packet;
  if (!planar) core._web_render();
  const ptr = packet || core._atlas_pixels();
  if (!ptr) {loop.recycle(buffer);return;}
  const size = planar ? 157840 : 640 * 480 * 4;
  const pixels = buffer?.byteLength === size ? new Uint8Array(buffer) : new Uint8Array(size);
  pixels.set(core.HEAPU8.subarray(ptr,ptr+size));
  postMessage({type:'frame', pixels:pixels.buffer, planar, speaker:core._web_speaker_enabled() ? core._web_speaker_frequency() : 0}, [pixels.buffer]);
}
function resume() {
  pause();
  if (active) loop.start();
}
self.onmessage = async ({data}) => {
  const {id, command, payload = {}} = data;
  try {
    let value = true;
    switch (command) {
      case 'renderer': gpu = !!payload.gpu; break;
      case 'init':
        gpu = !!payload.gpu;
        importScripts('pc110.js');
        core = await createPC110({print(){}, printErr(){}});
        break;
      case 'demo':
        pause();
        if (!core._atlas_demo()) throw new Error('Unable to start the boot demo.');
        active = true; diskSize = 0; core._web_render(); resume(); break;
      case 'start': {
        pause();
        const bios = new Uint8Array(payload.bios), disk = payload.disk && new Uint8Array(payload.disk), font = payload.font && new Uint8Array(payload.font);
        if (bios.length < 65536 || bios.length > 1048576 || (disk && (disk.length < 512 || disk.length > 33554432 || disk.length % 512))) throw new Error('Invalid BIOS or raw-disk size.');
        if (font && font.length !== 1048576) throw new Error('The Japanese font ROM must be exactly 1 MiB.');
        try {
          core.FS.writeFile('/tmp/web.rom', bios);
          if (disk) core.FS.writeFile('/tmp/web.img', disk);
          if (font) core.FS.writeFile('/tmp/web-font.rom', font);
          if (!core.ccall('web_start','number',['string','string','string'],['/tmp/web.rom',disk ? '/tmp/web.img' : '',font ? '/tmp/web-font.rom' : ''])) throw new Error('The emulator could not load the BIOS, disk, or Japanese font ROM. A font ROM needs a usable System DBCS 24 face. The previous guest is preserved and paused.');
          diskSize = disk?.length || 0; active = true; core._web_render(); resume();
        } finally {
          for (const path of ['/tmp/web.rom','/tmp/web.img','/tmp/web-font.rom']) { try {core.FS.unlink(path);} catch {} }
        }
        break;
      }
      case 'frame-consumed': loop.recycle(payload.buffer); return;
      case 'pause': pause(); break;
      case 'resume': resume(); break;
      case 'reset': core._atlas_release(); core._atlas_reset(); resume(); break;
      case 'stop': pause(); core._atlas_stop(); active = false; diskSize = 0; break;
      case 'key': value = loop.running && !!core._atlas_key(payload.value, payload.flags || 0); break;
      case 'pointer': if (loop.running) core._atlas_pointer(payload.action,payload.x,payload.y,payload.button); break;
      case 'release': core._atlas_release(); break;
      case 'disk': {
        const ptr = core._web_disk_pointer();
        if (!ptr || !diskSize) throw new Error('No raw disk is attached.');
        const buffer = core.HEAPU8.slice(ptr, ptr + diskSize).buffer;
        postMessage({id, value:buffer}, [buffer]); return;
      }
      default: throw new Error('Unknown emulator command.');
    }
    postMessage({id, value});
  } catch (error) { pause(); postMessage({id, error:error.message}); }
};
