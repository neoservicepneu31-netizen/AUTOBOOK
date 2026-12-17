import {readFileSync,readdirSync} from 'node:fs';
import {projectFor} from '../services/project.js';
import {missingReleaseSettings} from '../services/releaseCheck.js';
import live from '../firebase-applet-config.json' with {type:'json'};
import test from '../firebase-test.json' with {type:'json'};
import assert from 'node:assert/strict';

const project=projectFor(process.env);
const missing=missingReleaseSettings(process.env,project.projectId,project);
if(missing.length)throw Error('Publication bloquée. Paramètres absents ou invalides — '+missing.join(', '));
const other=project===test?live:test;
const folder=process.argv[2]||'dist';
const files=readdirSync(folder,{recursive:true}).filter(p=>/\.(?:js|html|map|json)$/.test(p));
const content=files.map(p=>readFileSync(folder+'/'+p,'utf8')).join('\n');
for (const name of ['AUTOBOOK_GEMINI_SERVER_KEY','API_KEY','BLOB_READ_WRITE_TOKEN','RESEND_API_KEY','CRON_SECRET','VAPID_PRIVATE_KEY']) {
  const secret=process.env[name]?.trim();
  if(secret && content.includes(secret)) throw Error('Publication bloquée. Secret serveur présent dans les fichiers web — '+name);
}
for(const key of ['projectId','authDomain','apiKey','appId']){
  assert.ok(project[key] && content.includes(project[key]),'Cible Firebase absente • '+key);
  assert.ok(!other[key] || !content.includes(other[key]),'Mélange de projets Firebase • '+key);
}
assert.equal(content.includes('Données fictives uniquement'),project===test,'Bandeau incohérent');
assert.ok(!/BEGIN (?:RSA )?PRIVATE KEY|AUTOBOOK_GEMINI_SERVER_KEY|AUTOBOOK_OIDC|AUTOBOOK_SERVICE_ACCOUNT|AUTOBOOK_MANAGER_UIDS|BLOB_READ_WRITE_TOKEN|RESEND_API_KEY/.test(content),'Paramètre serveur trouvé dans le navigateur');
console.log('Version Web vérifiée • '+(project===test?'recette':'production'));
const markup=readFileSync(folder+'/index.html','utf8');
assert.ok(!markup.includes('cdn.tailwindcss.com') && markup.includes('rel="stylesheet"'),'Feuille de style locale absente');
assert.ok(!/<script(?![^>]*src="\/assets\/)/i.test(markup),'Script inattendu dans le document');
