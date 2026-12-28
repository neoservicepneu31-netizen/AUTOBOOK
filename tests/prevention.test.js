import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prevention,kinds,pushPlan} from '../services/prevention.js';
import {calculateMaintenanceStatus} from '../services/mechanicRules.ts';
const car={id:'a',firstRegistrationDate:'2020-12-20',initialKm:100,name:'Camille'};
const row=(date,operations,extras={})=>({id:date,date,carId:'a',km:100,type:'maintenance',title:'Atelier Test',operations,...extras});
const oil=row('2025-12-30',['oilChange']);
const inspection=row('2024-12-20',['inspection'],{inspectionResult:'favorable'});
const tires=row('2026-12-11',['tires'],{price:35});
const other=row('2026-12-14',['other']);
const fuel=row('2026-12-15',['oilChange'],{type:'fuel'});
const fixture=[oil,inspection,tires,other,fuel];
test('Garage générique, intervention structurée, plein et pneus à 35 €',()=>{
 const plan=prevention(fixture,'2026-12-15');
 assert.deepEqual(plan.map(e=>[e.kind,e.alert,e.due]),[['inspection','2026-11-20','2026-12-20'],['oilChange','2026-12-15','2026-12-30'],['tires','2027-01-11','2027-01-11']]);
});
test('Contrôle défavorable et date explicite prioritaires',()=>{
 assert.equal(prevention([{...inspection,inspectionResult:'unfavorable'}],'2026-12-15')[0].due,inspection.date);
 assert.equal(prevention([{...inspection,nextDates:{inspection:'2025-03-01'}}],'2026-12-15')[0].due,'2025-03-01');
});
test('Une facture mixte et une nouvelle vidange conservent les autres interventions',()=>{
 const list=[row('2024-02-29',['oilChange','tires']),oil];
 assert.deepEqual(prevention(list,'2026-12-15').map(e=>e.due),['2024-03-29','2026-12-30']);
 assert.equal(prevention([row('2024-02-29',['oilChange'])],'2026-12-15')[0].due,'2025-02-28');
 assert.deepEqual(kinds({title:'Montage batterie, vidange boîte'}),[]);
 assert.deepEqual(kinds({title:'Contrôle technique'}),['inspection']);
 assert.deepEqual(kinds({title:'Devis montage pneus'}),[]);
});
test('J-16, J-15, échéance, puis pression à un mois',()=>{
 const real=Date;
 try{
  function at(day){
    global.Date=class extends real{constructor(...a){super(...(a.length?a:[day+'T12:00:00Z']))}};
    return calculateMaintenanceStatus(car,fixture);
  }
  assert.ok(!at('2026-12-14').upcomingDeadlines.some(d=>d.type==='REVISION'));
  assert.ok(at('2026-12-15').upcomingDeadlines.some(d=>d.type==='REVISION'));
  assert.ok(at('2026-12-20').alerts.includes('CT_EXPIRED'));
  assert.ok(at('2026-12-30').alerts.includes('REVISION_DUE'));
  assert.ok(!at('2027-01-10').pendingTasks.some(t=>t.id==='check_tires'));
  assert.ok(at('2027-01-11').pendingTasks.some(t=>t.id==='check_tires'));
  assert.equal(pushPlan([car],[...fixture,{...oil,carId:'b'}])[0].events.length,3);
 }finally{global.Date=real}
});
