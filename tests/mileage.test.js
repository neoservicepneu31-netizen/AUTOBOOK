import test from 'node:test';
import assert from 'node:assert/strict';
import {mileage,recordMileage,segment,validKm} from '../services/mileage.js';
import {pushPlan} from '../services/prevention.js';
const car={id:'a',initialKm:10000};
const logged=recordMileage(car,[],'10000','manual','2026-10-01');
const newer=recordMileage(logged,[],'10930','photo','2026-11-01');
test('No assumptions from undated initial km or a single reading',()=>{
  assert.equal(mileage(car,[],'2026-12-01').estimate,null);
  assert.equal(mileage(logged,[],'2026-12-01').estimate,null);
});
test('Estimate calibrated across DST, expires after 90 days and is never saved as real',()=>{
  assert.equal(mileage(newer,[],'2026-11-11').estimate,11230);
  assert.equal(mileage(newer,[],'2027-02-01').estimate,null);
  assert.equal(newer.readings.at(-1).km,10930);
  assert.equal(recordMileage(newer,[],'11000','manual','2026-11-11').readings.at(-1).km,11000);
});
test('Only same-car dated invoices and valid readings',()=>{
  const rows=[{carId:'b',km:80000,date:'2026-11-10'},{carId:'a',km:16000,date:'2027-01-02'},{carId:'a',km:11000,date:'2026-11-08'}];
  assert.equal(mileage(newer,rows,'2026-11-11').km,11000);
  for(const v of ['10999','', '-1','5e5','123.4'])assert.equal(recordMileage(newer,rows,v,'manual','2026-11-11'),null);
  for(const x of [null,'12000',NaN,Infinity,-5,10000000])assert.equal(validKm(x),false);
});
test('Same-day replacement and one new reminder after 30 days',()=>{
  const updated=recordMileage(newer,[],'11000','manual','2026-11-01');
  assert.equal(updated.readings.length,2);
  assert.deepEqual(pushPlan([updated],[],[])[0].checks.filter(c=>c.kind==='check_odometer'),[{kind:'check_odometer',due:'2026-12-01'}]);
});
test('GPS ignores stationary jitter, jumps and long pauses',()=>{
  const a={latitude:43,longitude:1,accuracy:6,timestamp:1000};
  const dist=(latitude,timestamp=11000)=>segment(a,{...a,latitude,timestamp});
  assert.equal(dist(43.00001),0);
  assert.equal(dist(44),null);
  assert.equal(dist(43.001,90000),null);
  assert.equal(Math.round(dist(43.001)),111);
});
