import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateMaintenanceStatus as status} from '../services/mechanicRules.ts';
const car={id:'a',firstRegistrationDate:'2025-06-15',initialKm:34000,name:'Camille',fuelType:'diesel'};
const row=(date,km,operations=[],type='maintenance')=>({date,km,operations,type,carId:'a',id:date,title:'Test'});
const items=[row('2026-12-15',34000),row('2026-12-14',33980,[],'fuel'),row('2026-12-12',33850),row('2026-12-11',33800,['tires']),row('2026-12-07',33400),row('2026-12-04',33200,[],'fuel'),row('2026-12-02',33100)];
function fixed(name,fn){test(name,t=>{t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T12:00Z')});fn()})}
fixed('Camille : cinq entretiens, deux pleins et trois contrôles non critiques',()=>{
 const s=status(car,items);
 assert.equal(s.status,'warning');
 assert.equal(s.maintenanceCount,5);
 assert.equal(s.healthScore,77);
 assert.equal(s.oilStatus,'Vidange non documentée');
 assert.equal(s.tireHealth.mileageSinceChange,200);
 assert.equal(s.nextDeadline,'15/06/2029');
 assert.deepEqual(s.pendingTasks.map(x=>x.id),['check_fluids','check_brakes','check_oil']);
});
fixed('Un autre véhicule, une facture future et un ancien relevé ne changent pas le kilométrage',()=>{
 const s=status(car,[{...items[0],carId:'b',km:300000},row('2027-01-01',350000),items[3]]);
 assert.equal(s.currentKm,34000);
 assert.equal(s.tireHealth.mileageSinceChange,200);
});
fixed('Lecture seule de la notification et nouvelle vidange',()=>{
 const oil=row('2025-12-30',33000,['oilChange']);
 const notices=[{carId:'a',title:'Échéance : Vidange moteur',message:'Date limite prévue le 30/12/2026',read:true,actionDone:false}];
 const s=status(car,[...items,oil],notices);
 assert.equal(s.upcomingDeadlines.length,1);
 assert.equal(s.oilStatus,'Vidange bientôt due');
 const renewed=status(car,[...items,oil,row('2026-12-14',33900,['oilChange'])],notices);
 assert.equal(renewed.upcomingDeadlines.length,0);
 assert.equal(renewed.oilStatus,'Vidange enregistrée');
});
fixed('Seuil kilométrique franchi avant le rappel annuel sans doublon',()=>{
 const s=status(car,[...items,row('2025-12-30',13000,['oilChange'])]);
 assert.equal(s.status,'critical');
 assert.equal(s.upcomingDeadlines.length,0);
 assert.equal(s.oilStatus,'Vidange à prévoir');
});
import {pushPlan,checkLabels} from '../services/prevention.js';
const confirmed=(kind,date='2026-12-17T10:00:00Z')=>({carId:'a',title:checkLabels[kind],date,read:true,actionDone:true});
test('Un clic de lecture ne valide pas, pression à J+15, huile à un mois et voitures indépendantes',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T12:00Z')});
 const other={...car,id:'b'};
 const read={...confirmed('check_tires'),actionDone:false};
 const done=[read,confirmed('check_tires'),confirmed('check_oil')];
 const pending=(c,rows)=>status(c,[],rows).pendingTasks.map(t=>t.id);
 assert.ok(pending(car,[read]).includes('check_tires'));
 assert.deepEqual(pending(car,done),['check_fluids','check_brakes']);
 assert.ok(pending(other,done).includes('check_tires'));
 const plan=pushPlan([car,other],[],done);
 assert.equal(plan[0].checks.find(c=>c.kind==='check_tires').due,'2027-01-01');
 assert.equal(plan[0].checks.find(c=>c.kind==='check_oil').due,'2027-01-17');
 assert.notEqual(plan[1].checks.find(c=>c.kind==='check_tires').due,'2027-01-01');
 t.mock.timers.setTime(Date.parse('2026-12-31T22:59Z'));
 assert.ok(!pending(car,done).includes('check_tires'));
 t.mock.timers.setTime(Date.parse('2026-12-31T23:00Z'));
 assert.ok(pending(car,done).includes('check_tires'));
 assert.ok(!pending(car,done).includes('check_oil'));
});
test('Confirmation la plus récente, puis nouveau montage et fin de mois',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-31T14:00Z')});
 const notices=[confirmed('check_tires','2026-12-11T12:00Z'),confirmed('check_tires','2026-11-11T12:00Z'),confirmed('check_oil','2027-01-31T12:00Z')];
 const calc=inv=>pushPlan([car],inv,notices)[0].checks;
 assert.equal(calc([]).find(c=>c.kind==='check_oil').due,'2027-02-28');
 assert.equal(calc([row('2026-12-01',10000,['tires'])]).find(c=>c.kind==='check_tires').due,'2026-12-26');
 assert.equal(calc([row('2026-12-12',10100,['tires'])]).find(c=>c.kind==='check_tires').due,'2027-01-12');
});
