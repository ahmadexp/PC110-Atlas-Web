/* WebGL2 handles planar VGA expansion, palette lookup, BGRA conversion and
   presentation. Software conversion is retained for unavailable/lost GPUs. */
export const PLANAR_BYTES=157840;
export function softwarePixels(bytes, planar, output=new Uint8ClampedArray(640*480*4)) {
  const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const header=new Int32Array(bytes.buffer,bytes.byteOffset,4);
  for(let y=0;y<480;y++)for(let x=0;x<640;x++) {
    const i=y*640+x;let color;
    if(planar) {
      const off=y*80+(x>>3),bit=7-(x&7);let index=0;
      for(let p=0;p<4;p++)index|=((bytes[144+p*38400+off]>>bit)&1)<<p;
      color=words[4+index+(x>=216&&x<416&&y<120?16:0)];
      const cx=x-header[0],cy=y-header[1];
      if(cx>=0&&cx<32&&cy>=0&&cy<32){const cursor=words[38436+cy*32+cx];if(cursor>>>24)color=cursor;}
    } else color=words[i];
    output[i*4]=color>>>16&255;output[i*4+1]=color>>>8&255;output[i*4+2]=color&255;output[i*4+3]=255;
  }
  return output;
}
const vertex=`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D planes;
uniform sampler2D palette;
uniform sampler2D cursor;
uniform sampler2D frame;
uniform bool planar;
uniform ivec2 pointer;
out vec4 color;
void main(){
 ivec2 p=ivec2(int(gl_FragCoord.x),479-int(gl_FragCoord.y));
 if(!planar){color=vec4(texelFetch(frame,p,0).bgr,1.);return;}
 uint index=0u;uint bit=uint(7-(p.x&7));
 for(int i=0;i<4;i++)index|=((texelFetch(planes,ivec2(p.x>>3,p.y+i*480),0).r>>bit)&1u)<<uint(i);
 int row=p.x>=216&&p.x<416&&p.y<120?1:0;
 color=vec4(texelFetch(palette,ivec2(int(index),row),0).bgr,1.);
 ivec2 c=p-pointer;
 if(all(greaterThanEqual(c,ivec2(0)))&&all(lessThan(c,ivec2(32)))){
   vec4 overlay=texelFetch(cursor,c,0);if(overlay.a>0.)color=vec4(overlay.bgr,1.);
 }
}`;
export class Display {
  constructor(canvas,onFallback=()=>{}) {
    this.canvas=canvas;this.onFallback=onFallback;this.gpu=false;
    try {this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});if(!this.gl)throw Error('WebGL2 unavailable');this.init();this.gpu=true;}
    catch {this.fallback(false);}
    if(this.gpu)canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();this.fallback(true);},{once:true});
    this.clear();
  }
  fallback(notify) {
    // A canvas cannot switch context types. Keep its attributes and let the
    // caller rebind input to its replacement after a context loss.
    if(this.gl){const next=this.canvas.cloneNode(false);this.canvas.replaceWith(next);this.canvas=next;}
    this.gpu=false;this.context=this.canvas.getContext('2d');
    if(!this.context)throw Error('No display context available');
    if(this.last)this.draw(this.last.bytes,this.last.planar);
    if(notify)this.onFallback();
  }
  init() {
    const gl=this.gl;
    const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
    const vs=shader(gl.VERTEX_SHADER,vertex),fs=shader(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram();
    gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.deleteShader(vs);gl.deleteShader(fs);gl.useProgram(program);
    gl.disable(gl.DITHER);gl.viewport(0,0,640,480);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    this.planar=gl.getUniformLocation(program,'planar');this.pointer=gl.getUniformLocation(program,'pointer');
    this.textures=[];
    for(const [unit,name,w,h,integer] of [[0,'planes',80,1920,true],[1,'palette',16,2,false],[2,'cursor',32,32,false],[3,'frame',640,480,false]]) {
      const texture=gl.createTexture();this.textures.push(texture);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,integer?gl.R8UI:gl.RGBA8,w,h,0,integer?gl.RED_INTEGER:gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.uniform1i(gl.getUniformLocation(program,name),unit);
    }
  }
  draw(bytes,planar=false) {
    if(!this.gpu){this.output=softwarePixels(bytes,planar,this.output);this.context.putImageData(new ImageData(this.output,640,480),0,0);return;}
    // Retain one compact snapshot so a paused screen survives context loss.
    if(!this.last||this.last.bytes.length!==bytes.length)this.last={bytes:new Uint8Array(bytes.length),planar};
    this.last.bytes.set(bytes);this.last.planar=planar;
    const gl=this.gl;
    const upload=(unit,w,h,data,integer=false)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,this.textures[unit]);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,integer?gl.RED_INTEGER:gl.RGBA,gl.UNSIGNED_BYTE,data);};
    gl.uniform1i(this.planar,planar);
    if(planar){const h=new Int32Array(bytes.buffer,bytes.byteOffset,4);gl.uniform2i(this.pointer,h[0],h[1]);upload(0,80,1920,bytes.subarray(144,153744),true);upload(1,16,2,bytes.subarray(16,144));upload(2,32,32,bytes.subarray(153744));}
    else upload(3,640,480,bytes);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  clear(){this.last=null;if(this.gpu){this.gl.clearColor(0,0,0,1);this.gl.clear(this.gl.COLOR_BUFFER_BIT);}else this.context.clearRect(0,0,640,480);}
}
