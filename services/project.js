import live from '../firebase-applet-config.json' with {type:'json'};
import test from '../firebase-test.json' with {type:'json'};

// Public Firebase Web parameters only. Secrets are read separately by the server.
export function projectFor(env) {
  if (test.projectId !== 'autobook-test-nsp' || test.firestoreDatabaseId !== '(default)' ||
      test.authDomain !== test.projectId+'.firebaseapp.com' || test.apiKey === live.apiKey ||
      test.projectId === live.projectId) throw new Error('Configuration de recette invalide');
  if (env.VERCEL_ENV !== 'production') {
    if (env.VERCEL && !env.VERCEL_ENV) throw new Error('Environnement Vercel non identifié');
    return test;
  }
  if (env.AUTOBOOK_PRODUCTION_PROJECT !== live.projectId || env.AUTOBOOK_LOCAL_TEST === 'isolated' ||
      env.AUTOBOOK_TEST_PROJECT === live.projectId) throw new Error('Production non confirmée');
  return live;
}
export default projectFor(process.env);
