/* CPU time and display cadence are independent. Bound each turn so input can
   run, discard catch-up after suspension, and allow just one frame in flight. */
(function(root) {
  class EmulatorLoop {
    constructor({now, step, render, fault, schedule, cancel}) {
      Object.assign(this,{now,step,render,fault,schedule,cancel});
      this.running=false;this.inFlight=false;this.buffer=null;
    }
    start() {
      this.stop();this.running=true;
      this.last=this.now();this.nextFrame=this.last;this.credit=0;
      this.timer=this.schedule(()=>this.tick(),0);
    }
    stop() {this.running=false;if(this.timer!==undefined)this.cancel(this.timer);this.timer=undefined;}
    recycle(buffer) {this.inFlight=false;this.buffer=buffer;}
    tick() {
      if(!this.running)return;
      const start=this.now();
      // Target 12 million instructions/s, with at most 50 ms of catch-up.
      this.credit=Math.min(600000,this.credit+Math.max(0,start-this.last)*12000);
      this.last=start;
      try {
        while(this.credit>=10000 && this.now()-start<8) {
          const status=this.step(10000);this.credit-=10000;
          if(status===2){this.stop();this.fault();return;}
          if(status===1){this.credit=0;break;} // Guest HLT, wait for input.
        }
        const time=this.now();
        if(!this.inFlight && time>=this.nextFrame) {
          this.inFlight=true;this.render(this.buffer);this.buffer=null;
          this.nextFrame+=Math.max(1,Math.floor((time-this.nextFrame)/(1000/60))+1)*(1000/60);
        }
        this.timer=this.schedule(()=>this.tick(),4);
      } catch(error) {this.stop();this.fault(error);}
    }
  }
  if(typeof module==='object'&&module.exports)module.exports=EmulatorLoop;
  else root.EmulatorLoop=EmulatorLoop;
})(globalThis);
