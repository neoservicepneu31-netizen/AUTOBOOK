import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchIdle} from '../services/idleLock.js';
function setup(){
  let now=0,closed=0,timer;
  const events=new Map();
  const api={
    addEventListener:(name,fn)=>events.set(name,fn),
    removeEventListener:(name)=>events.delete(name),
    clearTimeout:()=>timer=null,
    setTimeout:(fn,delay)=>timer={fn,delay}
  };
  const dispose=watchIdle(api,api,()=>closed++,()=>now);
  return {api,dispose,events,get closed(){return closed},get timer(){return timer},
    emit:(time,type,trusted=true)=>{
      now=time;
      let blocked=false;
      events.get(type)?.({isTrusted:trusted,stopImmediatePropagation:()=>blocked=true});
      return blocked;
    }};
}
test('first input after sleeping 15 minutes locks before any action',()=>{
  const s=setup();
  assert.equal(s.emit(900000,'click'),true);
  assert.equal(s.closed,1);assert.equal(s.timer,null);assert.equal(s.events.size,0);
});
test('resume checks deadline without extending it',()=>{
  const s=setup();
  s.emit(899990,'visibilitychange');assert.equal(s.timer.delay,10);
  s.emit(900001,'pageshow');assert.equal(s.closed,1);
});
test('only visible human activity extends the deadline',()=>{
  const s=setup();
  s.emit(1000,'keydown');s.emit(2000,'click',false);s.api.hidden=true;s.emit(3000,'pointerdown');
  s.emit(900000,'visibilitychange');assert.equal(s.timer.delay,1000);
  s.dispose();assert.equal(s.events.size,0);assert.equal(s.timer,null);assert.equal(s.closed,0);
});
