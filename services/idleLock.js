// Recheck elapsed time before accepting input after a suspended browser resumes.
export function watchIdle(win, doc, close, now=Date.now) {
  const limit=15*60*1000;
  let last=now(), timer, stopped=false;
  const events=['pointerdown','keydown','wheel','touchstart','click'];
  function stop(){
    stopped=true;
    win.clearTimeout(timer);
    for(const event of events)win.removeEventListener(event,input,true);
    win.removeEventListener('pageshow',check,true);
    doc.removeEventListener('visibilitychange',check,true);
  }
  function check(event){
    if(stopped)return false;
    const elapsed=now()-last;
    if(elapsed<0||elapsed>=limit){
      event?.stopImmediatePropagation();
      if(event?.cancelable)event.preventDefault();
      stop();
      close();
      return false;
    }
    win.clearTimeout(timer);
    timer=win.setTimeout(check,limit-elapsed);
    return true;
  }
  function input(event){
    if(!event.isTrusted||doc.hidden||!check(event))return;
    last=now();
    check();
  }
  for(const event of events)win.addEventListener(event,input,{capture:true,passive:false});
  win.addEventListener('pageshow',check,true);
  doc.addEventListener('visibilitychange',check,true);
  check();
  return stop;
}
