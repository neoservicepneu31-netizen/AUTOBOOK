import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue,translate,displayLabel,selectLocale} from '../components/clientLocales';
import {checkLabels} from '../services/prevention.js';
test('All client labels have two translations and preserve French',()=>{
 for (const [k,v] of Object.entries(catalogue)){
  assert.equal(translate(k,'fr'),k);
  assert.ok(v.length===2 && v.every(x=>x.trim()));
 }
 assert.equal(translate('Renault Clio','es'),'Renault Clio');
});
test('Changing the interface preserves reminder keys and dates',()=>{
 const original=JSON.stringify(checkLabels);
 for(const language of ['en','es'] as const){
  selectLocale(language);
  for (const name of Object.values(checkLabels) as string[]) assert.notEqual(displayLabel(name),name);
  assert.ok(displayLabel('Vidange Renault · 2027-01-15').endsWith('Renault · 2027-01-15'));
 }
 assert.equal(JSON.stringify(checkLabels),original);
 selectLocale('fr');
 assert.equal(displayLabel('Vidange Renault · 2027-01-15'),'Vidange Renault · 2027-01-15');
});
