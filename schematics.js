import * as pdfjs from './vendor/pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc='./vendor/pdf.worker.mjs';
const $=id=>document.getElementById(id);
export class Schematics {
  constructor(boards){
    this.boards=boards;this.documents=new Map();this.generation=0;this.zoom=1;this.page=0;this.text=[];
    boards.forEach(board=>{const option=document.createElement('option');option.value=board.id;option.textContent=board.name;$('schematic-board').append(option);});
    $('schematic-board').onchange=()=>this.select($('schematic-board').value,0);
    $('sheet-search').oninput=()=>this.list();
    $('pdf-prev').onclick=()=>this.select(this.board.id,this.page-1);$('pdf-next').onclick=()=>this.select(this.board.id,this.page+1);
    $('pdf-in').onclick=()=>{this.zoom=Math.min(4,this.zoom+.25);this.render();};$('pdf-out').onclick=()=>{this.zoom=Math.max(.5,this.zoom-.25);this.render();};$('pdf-fit').onclick=()=>{this.zoom=1;this.render();};
    $('pdf-find').onclick=()=>this.find();$('pdf-query').onkeydown=e=>{if(e.key==='Enter')this.find();};
    let timeout;this.resize=new ResizeObserver(()=>{clearTimeout(timeout);timeout=setTimeout(()=>{if(this.doc&&!$('schematics').hidden)this.render();},150);});this.resize.observe($('pdf-viewport'));
  }
  async select(id,page=0){
    const board=this.boards.find(b=>b.id===id)||this.boards[0];this.board=board;this.page=Math.max(0,Math.min(board.sheets.length-1,page));
    $('schematic-board').value=board.id;$('pdf-download').href=board.pdf;$('pdf-download').download=board.pdf.split('/').pop();this.list();
    const gen=++this.generation;this.doc=null;this.text=[];this.task?.cancel();$('pdf-matches').textContent='';$('pdf-status').textContent='Loading vector schematic...';$('pdf-canvas').style.visibility='hidden';
    try{
      if(!this.documents.has(id))this.documents.set(id,pdfjs.getDocument({url:board.pdf,cMapUrl:'./vendor/cmaps/',cMapPacked:true,standardFontDataUrl:'./vendor/standard_fonts/',wasmUrl:'./vendor/wasm/'}).promise);
      const doc=await this.documents.get(id);if(gen!==this.generation)return;this.doc=doc;await this.render();
    }catch(error){this.documents.delete(id);if(gen===this.generation)$('pdf-status').textContent='Schematic could not load: '+error.message+'. The PDF download is still available.';}
  }
  list(){
    const query=$('sheet-search').value.toLowerCase();$('sheet-list').replaceChildren();
    this.board.sheets.forEach((sheet,index)=>{if(!(sheet.name+' '+sheet.summary).toLowerCase().includes(query))return;const button=document.createElement('button');const number=document.createElement('small');number.textContent=String(index+1).padStart(2,'0');button.append(number,document.createTextNode(sheet.name));if(index===this.page)button.setAttribute('aria-current','page');button.onclick=()=>this.select(this.board.id,index);$('sheet-list').append(button);});
    if(!$('sheet-list').children.length)$('sheet-list').textContent='No matching sheets.';
    $('pdf-prev').disabled=this.page===0;$('pdf-next').disabled=this.page===this.board.sheets.length-1;
    $('sheet-title').textContent=`${this.page+1} / ${this.board.sheets.length} · ${this.board.sheets[this.page].name}`;
  }
  async render(){
    if(!this.doc)return;const gen=++this.generation;this.task?.cancel();const previous=this.task;
    try{
      if(previous)await previous.promise.catch(()=>{});const page=await this.doc.getPage(this.page+1);if(gen!==this.generation)return;
      const viewport=page.getViewport({scale:1});this.baseScale=Math.max(100,$('pdf-viewport').clientWidth-32)/viewport.width;const scale=this.baseScale*this.zoom;
      this.viewport=page.getViewport({scale});const ratio=Math.min(devicePixelRatio,2);const canvas=$('pdf-canvas');canvas.width=Math.ceil(this.viewport.width*ratio);canvas.height=Math.ceil(this.viewport.height*ratio);canvas.style.width=this.viewport.width+'px';canvas.style.height=this.viewport.height+'px';canvas.style.visibility='visible';
      this.task=page.render({canvasContext:canvas.getContext('2d'),viewport:this.viewport,transform:[ratio,0,0,ratio,0,0]});await this.task.promise;if(gen!==this.generation)return;
      this.text=(await page.getTextContent()).items.filter(item=>item.str);if(gen!==this.generation)return;
      $('pdf-zoom').textContent=Math.round(this.zoom*100)+'%';$('pdf-status').textContent=this.board.sheets[this.page].summary+' · Vector PDF';$('pdf-matches').textContent='';
    }catch(error){if(error.name!=='RenderingCancelledException'&&gen===this.generation)$('pdf-status').textContent='Could not render the sheet: '+error.message;}
  }
  find(){
    const query=$('pdf-query').value.trim().toLowerCase();if(!query){$('pdf-matches').textContent='Enter a component or net name.';return;}
    const matches=this.text.filter(item=>item.str.toLowerCase().includes(query));
    $('pdf-matches').textContent=matches.length?`${matches.length} match${matches.length===1?'':'es'}: ${matches.slice(0,6).map(m=>m.str).join(', ')}`:'No matching text on this sheet.';
    if(matches.length&&this.viewport){const [x,y]=this.viewport.convertToViewportPoint(matches[0].transform[4],matches[0].transform[5]);$('pdf-viewport').scrollTo({left:Math.max(0,x-$('pdf-viewport').clientWidth/2),top:Math.max(0,y-$('pdf-viewport').clientHeight/2)});}
  }
}
