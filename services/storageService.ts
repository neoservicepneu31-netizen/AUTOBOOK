
import { User, Car, Invoice } from '../types';

/**
 * AUTOBOOK STORAGE ENGINE V3.0
 * Système de persistance renforcé avec focus sur la confidentialité.
 */

const KEYS = {
  USERS: 'AUTOBOOK_USERS_STABLE', 
  CARS: 'AUTOBOOK_CARS_STABLE',
  INVOICES: 'AUTOBOOK_INVOICES_STABLE',
  SESSION: 'AUTOBOOK_SESSION_STABLE',
  LAST_EMAIL: 'AUTOBOOK_LAST_KNOWN_EMAIL' // Utilisé pour la restauration de session uniquement si l'utilisateur l'a accepté
};

// Le serveur reste la source de vérité. Aucun nouveau document dans localStorage.
const DEFAULT_USERS: User[] = [];
const sessionData = new Map<string,unknown>();
const loadData = <T>(key:string, fallback:T):T => (sessionData.get(key) as T) ?? fallback;
const saveData = <T>(key:string,data:T) => {sessionData.set(key,data); return true;};

export const db = {
  users: {
    getAll: () => loadData<User[]>(KEYS.USERS, DEFAULT_USERS),
    saveAll: (users: User[]) => saveData(KEYS.USERS, users),
    addOne: (user: User) => {
      const users = loadData<User[]>(KEYS.USERS, DEFAULT_USERS);
      const existingIndex = users.findIndex(u => u.id === user.id || u.email === user.email);
      
      if (existingIndex !== -1) {
        users[existingIndex] = { ...users[existingIndex], ...user };
      } else {
        users.push(user);
      }
      
      saveData(KEYS.USERS, users);
    }
  },
  cars: {
    getAll: () => loadData<Car[]>(KEYS.CARS, []),
    saveAll: (cars: Car[]) => saveData(KEYS.CARS, cars)
  },
  invoices: {
    getAll: () => loadData<Invoice[]>(KEYS.INVOICES, []),
    saveAll: (invoices: Invoice[]) => saveData(KEYS.INVOICES, invoices)
  },
  session: {
    get: () => loadData<string|null>(KEYS.SESSION,null),
    set: (uid:string) => {
      if (sessionData.get(KEYS.SESSION)!==uid) sessionData.clear();
      sessionData.set(KEYS.SESSION,uid);
    },
    clear: () => {
      sessionData.clear();
      localStorage.removeItem(KEYS.LAST_EMAIL);
      localStorage.removeItem(KEYS.SESSION);
      localStorage.removeItem('AUTOBOOK_REMEMBER_ME');
    },
    getLastEmail: () => null,
    setLastEmail: (_email:string) => localStorage.removeItem(KEYS.LAST_EMAIL)
  }
};
