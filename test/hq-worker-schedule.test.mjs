import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleHQWorker} from '../src/hq-worker-schedule.mjs';

function fakeClock() {
  let id=0;const pending=new Map();
  return {
    setTimeout(fn,delay){const handle=++id;pending.set(handle,{fn,delay});return handle;},
    clearTimeout(handle){pending.delete(handle);},
    delays(){return [...pending.values()].map(v=>v.delay);},
    step(){const [[handle,{fn}]]=pending;pending.delete(handle);return fn();},
  };
}
test('HQ backs off beyond Neon idle timeout and wakes immediately after an enqueue',async()=>{
  const timers=fakeClock();const work=[false,true,false];
  const worker=scheduleHQWorker(()=>work.shift(),{timers});
  assert.deepEqual(timers.delays(),[5000]);
  await timers.step();assert.deepEqual(timers.delays(),[600000]);
  worker.wake();assert.deepEqual(timers.delays(),[0]);
  await timers.step();assert.deepEqual(timers.delays(),[5000]);
  await timers.step();assert.deepEqual(timers.delays(),[600000]);
  worker.stop();worker.wake();assert.deepEqual(timers.delays(),[]);
});
test('HQ preserves concurrent wake signals without overlapping workers',async()=>{
  const timers=fakeClock();let resolve,calls=0;
  const worker=scheduleHQWorker(()=>{calls++;return new Promise(r=>{resolve=r;});},{timers});
  const running=timers.step();
  worker.wake();worker.wake();
  assert.equal(calls,1);assert.deepEqual(timers.delays(),[]);
  resolve(false);await running;
  assert.deepEqual(timers.delays(),[0]);
  const next=timers.step();worker.stop();resolve(true);await next;
  assert.equal(calls,2);assert.deepEqual(timers.delays(),[]);
});
test('HQ backs off after a failed read and can handle subsequent activity',async()=>{
  const timers=fakeClock();const worker=scheduleHQWorker(()=>{throw Error('offline');},{timers});
  await timers.step();assert.deepEqual(timers.delays(),[600000]);
  worker.wake();assert.deepEqual(timers.delays(),[0]);worker.stop();
});
