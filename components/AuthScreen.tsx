import {selectLocale,currentLocale} from './clientLocales';
import { messages, initialLocale, type Locale } from './entryLocales';
import './entry.css';
import {Eye,EyeOff} from 'lucide-react';

import React, { useState, useEffect } from 'react';
import { User } from '../types';
import { db } from '../services/storageService';
import { cloud } from '../services/cloudService';
import { ArrowRight, UserPlus, ShieldCheck, CheckCircle2, Wrench, Car, Lock, AlertCircle, ShieldAlert, LayoutDashboard, CheckSquare, Square, UserCircle2, KeyRound, Check, RefreshCw, Mail, ExternalLink } from 'lucide-react';

interface AuthScreenProps {
  onLogin: (user: User) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

type AuthMode = 'login' | 'register' | 'recovery';

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLogin, onNotify }) => {
  const [locale, setLocale] = useState<Locale>(currentLocale);
  const t = messages[locale];
  function chooseLanguage(next: Locale) {
    setLocale(next);
    setError(null);
    selectLocale(next);
  }
  const [mode, setMode] = useState<AuthMode>('login');
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowPassword(false);
    setError(null);
    setIsLoading(true);

    try {
      if(isAdminMode) return;
      if (mode === 'recovery') {
        try { await cloud.resetPassword(email.trim()); }
        catch (e: any) { if(e.code !== 'auth/user-not-found') throw e; }
        setPassword('');
        setMode('login');
        onNotify('info', t.sent, t.notice);
        return;
      }

      await cloud.prepareSession(rememberMe && !isAdminMode);
      let loggedInUser: User;

      if (mode === 'login') {
        loggedInUser = await cloud.login(email.trim(), password);
        

      } else {
        // Mode Inscription
        if (Array.from(password).length < 15) {
          throw new Error(t.min);
        }
        loggedInUser = await cloud.register(email, password, name);
      }

      onLogin({ ...loggedInUser, rememberMe: rememberMe && !isAdminMode });
    } catch (e: any) {
      const message = mode === 'recovery' ? t.sendFail
        : ['auth/network-request-failed','unavailable','permission-denied'].includes(e.code) ? t.offline
        : e.code === 'auth/too-many-requests' ? t.wait
        : mode === 'register' ? t.signupFail
        : t.loginFail;
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setIsLoading(true);
    try {
      setShowPassword(false);
      await cloud.prepareSession(rememberMe, isAdminMode);
      // Firebase restores the selected persistence across the same-tab Google return.
      localStorage.removeItem('AUTOBOOK_LAST_KNOWN_EMAIL');
      if(rememberMe && !isAdminMode)localStorage.setItem('AUTOBOOK_REMEMBER_ME','true');
      else localStorage.removeItem('AUTOBOOK_REMEMBER_ME');
      await cloud.loginWithGoogle();
    } catch (e: any) {
      const message = e.code==='auth/popup-blocked' ? t.popup : t.googleFail;
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  function change(next:AuthMode){
    setMode(next);setPassword('');setShowPassword(false);setError(null);
  }
  const register=mode==='register', recovery=mode==='recovery';
  return (
    <main className="entry-ab" lang={locale}>
      <header>
        <div className="ea-languages" role="group" aria-label={t.lang}>
          {(['fr','en','es'] as const).map(code =>
            <button type="button" key={code} disabled={isLoading} lang={code}
              aria-pressed={code===locale} onClick={()=>chooseLanguage(code)}>
              {{fr:'Français',en:'English',es:'Español'}[code]}
            </button>)}
        </div>
        <div className="ea-brand"><img src="/icons/autobook-192.png" width="56" height="56" alt=""/><div><h1>Auto<span>Book</span></h1><p>{isAdminMode?t.console:t.tag}</p></div></div>
        <svg className="ea-car" viewBox="0 0 420 105" aria-hidden="true">
          <defs>
            <linearGradient id="abmetal" x2="0" y2="1"><stop stopColor="#eb6671"/><stop offset=".18" stopColor="#5a1b28"/><stop offset=".46" stopColor="#200f1a"/><stop offset=".54" stopColor="#8e2836"/><stop offset="1" stopColor="#130f16"/></linearGradient>
            <linearGradient id="abglass"><stop stopColor="#190e18"/><stop offset=".6" stopColor="#4a2d39"/><stop offset="1" stopColor="#140e18"/></linearGradient>
          </defs>
          <ellipse cx="212" cy="93" rx="190" ry="5" fill="#08080b"/>
          <path fill="url(#abmetal)" d="M37 78L32 60 41 45 39 37 83 34Q140 5 186 6Q236 4 293 39Q361 44 380 61L390 82 349 87Q349 48 320 48Q290 47 290 87H131Q131 48 101 48Q71 48 71 87L39 83Z"/>
          <path fill="url(#abglass)" stroke="#d38489" strokeWidth=".8" d="M99 35Q138 11 177 11L165 36ZM184 11Q228 9 278 39L177 36Z"/>
          <path fill="none" stroke="#ff9d9f" strokeWidth="1.5" d="M35 44L90 32Q142 4 190 6Q240 7 293 39Q332 42 367 54"/>
          <path fill="#f7404f" d="M37 49L84 47 69 55 38 56ZM130 78L281 60 253 72Z"/>
          <path fill="#fff5ec" d="M335 53L377 60 380 66 353 62Z"/>
          <path fill="#0b0a10" d="M357 72L381 71 385 79 370 79Z"/>
          {[101,320].map(x=><g key={x} transform={'translate('+x+' 73)'}><circle r="24" fill="#09090d" stroke="#56323b"/><circle r="16" fill="#1e1b23" stroke="#91838d" strokeWidth="2"/>{[0,72,144,216,288].map(a=><path key={a} transform={'rotate('+a+')'} d="M-2 0L-5 -14 1 -16 3 0Z" fill="#958891"/>)}<circle r="5" fill="#16151a"/></g>)}
        </svg>
      </header>
      <section>
        {isAdminMode ? <div className="ea-info"><ShieldCheck size={30}/><h2>{t.pro}</h2><p>{t.info}</p></div> :
         recovery ? <div className="ea-info"><Mail size={28}/><h2>{t.forgot}</h2><p>{t.explain}</p></div> :
         <div className="ea-tabs">{(['login','register'] as const).map(m=><button type="button" key={m} disabled={isLoading} aria-pressed={mode===m} onClick={()=>{if(mode!==m)change(m)}}>{m==='login'?t.login:t.register}</button>)}</div>}
        {error && <div role="alert" className="ea-error">{error}{!isAdminMode && !recovery && <button type="button" onClick={()=>change('recovery')}>{t.reset}</button>}</div>}
        <form onSubmit={handleSubmit}>
          {!recovery && <>
          <button type="button" className="ea-google" onClick={handleGoogleLogin} disabled={isLoading}><img alt="" width="20" height="20" src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"/>{t.google}</button>
          {!isAdminMode && <div className="ea-or">{t.or}</div>}
          </>}
          {!isAdminMode && <>
            {register && <label>{t.name}<span><UserCircle2/><input value={name} onChange={e=>setName(e.target.value)} required autoComplete="name" placeholder="Camille Martin"/></span></label>}
            <label>{t.email}<span><Mail/><input type="email" autoComplete="email" autoCapitalize="none" required placeholder={t.sample} value={email} onChange={e=>setEmail(e.target.value)}/></span></label>
            {!recovery && <>
              <div><label htmlFor="ea-pass">{t.password}</label><div className="ea-field"><KeyRound/><input id="ea-pass" type={showPassword?'text':'password'} required minLength={register?15:undefined} value={password} placeholder={register?t.min:t.your} autoComplete={register?'new-password':'current-password'} onChange={e=>setPassword(e.target.value)}/><button type="button" aria-label={showPassword?t.hide:t.show} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff/>:<Eye/>}</button></div></div>
              <div className="ea-options"><label><input type="checkbox" checked={rememberMe} onChange={e=>setRememberMe(e.target.checked)}/>{t.remember}</label>{!register && <button type="button" onClick={()=>change('recovery')}>{t.forgot}</button>}</div>
            </>}
            <button type="submit" className="ea-main" disabled={isLoading}>{isLoading?t.loading:recovery?t.send:register?t.register:t.open}<ArrowRight size={19}/></button>
          </>}
        </form>
      </section>
      <button className="ea-pro" type="button" disabled={isLoading} onClick={()=>{if(!recovery){setRememberMe(false);setIsAdminMode(!isAdminMode);setEmail('');setName('')}change('login')}}>{recovery||isAdminMode?<UserCircle2 size={18}/>:<LayoutDashboard size={17}/>}{recovery?t.back:isAdminMode?t.garage:t.pro}</button>
    </main>
  );
};
