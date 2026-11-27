import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
const $=id=>document.getElementById(id);
const colors=['#e9edc9','#94d8ba','#81b8ee','#e3c86e','#ed8b7c','#d396e3','#ad9bfa','#80c9f0','#c4e393','#edb079','#e5cd83','#dfceab'];
export class Hardware {
  constructor(boards,onSchematic) {
    this.boards=boards;this.onSchematic=onSchematic;this.generation=0;this.layers=[];
    for(const board of boards){const button=document.createElement('button');button.textContent=board.name;button.dataset.board=board.id;button.onclick=()=>this.select(board.id);$('board-tabs').append(button);}
    try {
      this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.setClearColor(0,0);
      $('pcb-view').append(this.renderer.domElement);this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(38,1,.1,200);this.camera.up.set(0,1,0);
      this.orbit=new OrbitControls(this.camera,this.renderer.domElement);this.orbit.enableDamping=false;this.orbit.minDistance=5;this.orbit.maxDistance=50;this.orbit.addEventListener('change',()=>this.render());
      this.resize=new ResizeObserver(()=>{const {width,height}=$('pcb-view').getBoundingClientRect();if(width&&height){this.renderer.setSize(width,height);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.render();}});this.resize.observe($('pcb-view'));
      this.renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();$('pcb-status').textContent='Graphics context lost. Reload to restore 3D; schematics remain available.';});
    }catch(error){$('pcb-status').textContent='WebGL is unavailable. Layer images remain available in 2D.';this.renderer=null;}
    $('explode').oninput=()=>{$('explode-value').value=$('explode').value+'%';this.update();};
    $('opacity').oninput=()=>{$('opacity-value').value=$('opacity').value+'%';this.update();};
    $('vias').onchange=()=>this.update();
    $('all-layers').onclick=()=>{this.layers.forEach(l=>l.visible=true);this.syncRows();this.update();};
    $('copper-layers').onclick=()=>{this.layers.forEach((l,i)=>l.visible=i>0&&i<this.layers.length-1);this.syncRows();this.update();};
    $('reset-view').onclick=()=>this.view('perspective');$('top-view').onclick=()=>this.view('top');$('bottom-view').onclick=()=>this.view('bottom');
    $('board-schematic').onclick=e=>{e.preventDefault();this.onSchematic(this.board.id);};
  }
  view(side) {
    if(!this.renderer)return;
    const distance=this.camera.aspect<1?27:21;
    this.orbit.target.set(0,0,0);this.camera.up.set(0,1,0);
    this.camera.position.set(...(side==='top'?[0,0,distance]:side==='bottom'?[0,0,-distance]:[8,-11,distance*.8]));this.orbit.update();this.render();
  }
  render(){if(this.renderer)this.renderer.render(this.scene,this.camera);}
  clear(){if(this.group){this.scene.remove(this.group);this.group.traverse(object=>{object.geometry?.dispose();object.material?.map?.dispose();object.material?.dispose();});}this.group=new THREE.Group();this.scene?.add(this.group);this.viaLines=null;}
  async select(id) {
    const generation=++this.generation;this.board=this.boards.find(b=>b.id===id)||this.boards[0];const board=this.board;
    document.querySelectorAll('[data-board]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.board===board.id));
    $('board-meta').textContent=`${board.copper} COPPER LAYERS · ${board.vias.toLocaleString()} VIAS · ${board.width.toFixed(1)} × ${board.height.toFixed(1)} mm`;
    this.clear();this.layers=board.layers.map((l,i)=>({...l,visible:true,color:colors[Math.round(i*(colors.length-1)/(board.layers.length-1))]}));
    this.rows();this.view('perspective');$('pcb-status').textContent='Loading board layers...';
    if(!this.renderer){this.update();$('pcb-status').textContent='2D layer view. Select Solo beside a layer to inspect it.';return;}
    const width=10,height=10*board.height/board.width;this.width=width;this.height=height;
    const shape=new THREE.Shape(board.outline.map(([x,y])=>new THREE.Vector2((x-.5)*width,(.5-y)*height)));
    try {
      const loader=new THREE.TextureLoader();
      const textures=await Promise.all(this.layers.map(layer=>loader.loadAsync(layer.file)));
      if(generation!==this.generation){textures.forEach(t=>t.dispose());return;}
      textures.forEach((texture,i)=>{
        texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
        const geometry=new THREE.ShapeGeometry(shape),pos=geometry.attributes.position,uv=geometry.attributes.uv;
        for(let j=0;j<pos.count;j++){
          let u=pos.getX(j)/width+.5,v=.5-pos.getY(j)/height;
          if(i===0||i===textures.length-1){const rect=i===0?board.top:board.bottom;u=rect[0]+u*(rect[2]-rect[0]);v=rect[1]+v*(rect[3]-rect[1]);if(i!==0)u=1-u;}
          uv.setXY(j,u,1-v);
        }
        const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,side:THREE.DoubleSide,alphaTest:.04,depthWrite:false});
        const mesh=new THREE.Mesh(geometry,material);this.layers[i].mesh=mesh;this.group.add(mesh);
      });
      this.update();$('pcb-status').textContent=`${board.name} · ${board.copper} copper layers loaded`;
      const response=await fetch(board.viaFile);if(!response.ok)throw new Error('Via data could not load.');
      const buffer=await response.arrayBuffer();if(generation!==this.generation)return;
      const data=new DataView(buffer),magic=new TextDecoder().decode(buffer.slice(0,8));
      if(magic!=='PC110VIA'||data.getUint16(8,true)!==1||data.getUint16(10,true)!==12||buffer.byteLength!==72+data.getUint32(12,true)*12)throw new Error('Via dataset is invalid.');
      this.viaRecords=[];
      for(let i=0;i<data.getUint32(12,true);i++){const offset=72+i*12;this.viaRecords.push({x:(data.getUint16(offset,true)/65535-.5)*width,y:(.5-data.getUint16(offset+2,true)/65535)*height,start:data.getUint8(offset+8)+1,end:data.getUint8(offset+9)+1,blind:!!data.getUint8(offset+10)});}
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(this.viaRecords.length*6),3));
      const color=[];for(const via of this.viaRecords){const c=new THREE.Color(via.blind?'#84dbef':'#e9be62');color.push(c.r,c.g,c.b,c.r,c.g,c.b);}geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
      this.viaLines=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.8}));this.group.add(this.viaLines);this.update();
    }catch(error){if(generation===this.generation)$('pcb-status').textContent=error.message+' Select the board again to retry.';}
  }
  rows(){
    $('layer-list').replaceChildren();
    this.layers.forEach((layer,i)=>{
      const row=document.createElement('div');row.className='layer-row';
      const label=document.createElement('label');label.className='check';label.style.margin='0';const check=document.createElement('input');check.type='checkbox';check.checked=layer.visible;check.dataset.layer=i;
      check.onchange=()=>{layer.visible=check.checked;this.update();};const dot=document.createElement('span');dot.className='layer-dot';dot.style.background=layer.color;
      label.append(check,dot,document.createTextNode(layer.name));const solo=document.createElement('button');solo.textContent='Solo';solo.setAttribute('aria-label','Show only '+layer.name);solo.onclick=()=>{this.layers.forEach((l,index)=>l.visible=index===i);this.syncRows();this.update();};row.append(label,solo);$('layer-list').append(row);
    });
  }
  syncRows(){document.querySelectorAll('[data-layer]').forEach(input=>input.checked=this.layers[+input.dataset.layer].visible);}
  update(){
    if(!this.renderer){const layer=this.layers.find(l=>l.visible);$('pcb-view').replaceChildren();if(layer){const image=document.createElement('img');image.src=layer.file;image.alt=layer.name+' layer of '+this.board.name;$('pcb-view').append(image);}return;}
    const gap=.025+Number($('explode').value)*.008;
    this.layers.forEach((layer,i)=>{if(!layer.mesh)return;layer.mesh.position.z=(this.layers.length/2-i)*gap;layer.mesh.visible=layer.visible;layer.mesh.material.opacity=i===0||i===this.layers.length-1?1:Number($('opacity').value)/100;});
    if(this.viaLines){const positions=this.viaLines.geometry.attributes.position;this.viaRecords.forEach((via,i)=>{positions.setXYZ(i*2,via.x,via.y,(this.layers.length/2-via.start)*gap);positions.setXYZ(i*2+1,via.x,via.y,(this.layers.length/2-via.end)*gap);});positions.needsUpdate=true;this.viaLines.geometry.computeBoundingSphere();this.viaLines.visible=$('vias').checked;}
    this.render();
  }
}
