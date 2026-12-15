// A successful enqueue wakes the worker; an idle queue only polls as a safety net.
// The idle delay exceeds Neon's default five-minute suspension window.
export function scheduleHQWorker(tick, {
  activeMs=5000,idleMs=600000,timers=globalThis,
}={}) {
  let timer,running=false,wakeRequested=false,stopped=false;
  function arm(delay) {
    if(stopped)return;
    if(timer!==undefined)timers.clearTimeout(timer);
    timer=timers.setTimeout(run,delay);
    timer?.unref?.();
  }
  async function run() {
    timer=undefined;running=true;
    let worked=false;
    try{worked=await tick()===true;}catch{}
    finally{
      running=false;
      const delay=wakeRequested?0:worked?activeMs:idleMs;
      wakeRequested=false;arm(delay);
    }
  }
  arm(activeMs);
  return {
    wake(){if(stopped)return;if(running)wakeRequested=true;else arm(0);},
    stop(){stopped=true;if(timer!==undefined)timers.clearTimeout(timer);timer=undefined;},
  };
}
