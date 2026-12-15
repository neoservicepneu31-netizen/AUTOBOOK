import { pushPlan } from './services/prevention.js';

import React, { useState, useEffect, useCallback } from 'react';
import { Screen, User, Car, Invoice, TechnicalSpecs, AppNotification } from './types';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { GarageScreen } from './components/GarageScreen';
import { AddInvoiceScreen } from './components/AddInvoiceScreen';
import { AssistanceScreen } from './components/AssistanceScreen';
import { AdminDashboardScreen } from './components/AdminDashboardScreen';
import { InvoicesListScreen } from './components/InvoicesListScreen';
import { SellCarScreen } from './components/SellCarScreen';
import { BuyCarScreen } from './components/BuyCarScreen';
import { ConfirmationModal } from './components/ConfirmationModal';
import { NotificationModal, NotificationType } from './components/NotificationModal';
import { db } from './services/storageService'; 
import { archiveInvoice, upsertInvoice, withDeadline } from './services/archiveInvoice';
import { cloud } from './services/cloudService';
import { emailService } from './services/emailService';
import { checkVehicleHealthAndNotify } from './services/notificationService';
import { Cloud, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';

const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>(Screen.AUTH);
  const [user, setUser] = useState<User | null>(null);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [allCars, setAllCars] = useState<Car[]>([]);
  const [allInvoices, setAllInvoices] = useState<Invoice[]>([]);
  const [isDatabaseReady, setIsDatabaseReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [activeCarId, setActiveCarId] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ isOpen: boolean; carId: string | null }>({
    isOpen: false,
    carId: null
  });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notification, setNotification] = useState<{ isOpen: boolean; type: NotificationType; title: string; message: string }>({
    isOpen: false,
    type: 'info',
    title: '',
    message: ''
  });

  const showNotification = (type: NotificationType, title: string, message: string) => {
    setNotification({ isOpen: true, type, title, message });
  };

  useEffect(()=>{
    if (!user || isSyncing || !isDatabaseReady || user.role==='admin' || !cloud.isConnected()) return;
    let cancelled=false;
    const sync=async()=>{
      const plan=pushPlan(allCars.filter(c=>c.ownerId===user.id),allInvoices);
      try {
        const status=await cloud.pushRequest('status',null);
        if (!cancelled && status.subscribed) await cloud.pushRequest('sync',null,plan);
      }
      catch {
        if (!cancelled) showNotification('info','Rappels à vérifier','Synchronisation des échéances non confirmée. Actualisez le garage pour réessayer.');
      }
    };
    const timer=setTimeout(sync,750);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[user?.id,isSyncing,isDatabaseReady,allCars,allInvoices]);

  const performHealthChecks = useCallback((cars: Car[], invoices: Invoice[], email: string, userId: string, existingNotifications: AppNotification[] = []) => {
    cars.forEach(car => {
      const carInvoices = invoices.filter(i => i.carId === car.id);
      checkVehicleHealthAndNotify(car, carInvoices, email, userId, existingNotifications);
    });
  }, []);

  const loadAllData = useCallback(async (targetUser: User) => {
    setIsSyncing(true);
    try {
      // 1. Chargement LOCAL immédiat (Source de vérité de secours)
      const localUsers = db.users.getAll();
      const localCars = db.cars.getAll();
      const localInvoices = db.invoices.getAll();

      if (targetUser.role === 'admin') {
        setAllUsers(localUsers);
        setAllCars(localCars);
        setAllInvoices(localInvoices);
        
        // On permet l'affichage immédiat des données locales
        setIsDatabaseReady(true);

        if (cloud.isConnected()) {
          const [remoteUsers, remoteCars, remoteInvoices] = await Promise.all([
            cloud.fetchAllUsers(),
            cloud.fetchAllCars(),
            cloud.fetchAllInvoices()
          ]);
          
          // FUSION INTELLIGENTE : On garde le local ET on ajoute le distant
          // En utilisant Map pour éviter les doublons par ID
          const mergedUsersMap = new Map<string, User>();
          localUsers.forEach(u => mergedUsersMap.set(u.id, u));
          
          remoteUsers.forEach(remote => {
            const local = mergedUsersMap.get(remote.id);
            if (local) {
              mergedUsersMap.set(remote.id, { 
                ...local, 
                ...remote
              });
            } else {
              mergedUsersMap.set(remote.id, remote);
            }
          });
          
          const merged = Array.from(mergedUsersMap.values());
          setAllUsers(merged);
          db.users.saveAll(merged);
          
          setAllCars(remoteCars);
          db.cars.saveAll(remoteCars); // On remplace par le cloud (source de vérité)
          
          setAllInvoices(remoteInvoices);
          db.invoices.saveAll(remoteInvoices);
        }
      } else {
        // Mode Utilisateur : On filtre pour lui
        const myLocalCars = localCars.filter(c => c.ownerId === targetUser.id);
        const myLocalInvoices = localInvoices.filter(inv => myLocalCars.some(c => c.id === inv.carId));
        
        setAllCars(myLocalCars);
        setAllInvoices(myLocalInvoices);
        
        // On permet l'affichage immédiat des données locales
        setIsDatabaseReady(true);

        if (cloud.isConnected()) {
          const remoteCars = await cloud.fetchUserCars(targetUser.id);
          let remoteInvoices: Invoice[] = [];
          for (const car of remoteCars) {
            const invs = await cloud.fetchUserInvoices(car.id);
            remoteInvoices = [...remoteInvoices, ...invs];
          }

          // On remplace le local par le distant pour cet utilisateur précis
          setAllCars(remoteCars);
          db.cars.saveAll([...localCars.filter(c => c.ownerId !== targetUser.id), ...remoteCars]);
          
          setAllInvoices(remoteInvoices);
          db.invoices.saveAll([...localInvoices.filter(inv => !remoteInvoices.some(ri => ri.id === inv.id)), ...remoteInvoices]);
        }
      }
    } catch (e) {
      console.error("Critical Sync Error", e);
    } finally {
      setIsSyncing(false);
      setIsDatabaseReady(true);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = cloud.onAuthStateChanged(async (authenticatedUser) => {
      if (authenticatedUser) {
        setUser(authenticatedUser);
        db.session.set(authenticatedUser.id);
        db.users.addOne(authenticatedUser);
        
        const rememberMe = localStorage.getItem('AUTOBOOK_REMEMBER_ME') === 'true';
        if (authenticatedUser.role !== 'admin' && rememberMe) {
          db.session.setLastEmail(authenticatedUser.email);
        }
        
        await loadAllData(authenticatedUser);
        
        // Listen to notifications
        cloud.listenToUserNotifications(authenticatedUser.id, (notifs) => {
          setNotifications(notifs);
        });
        
        // Ne change l'écran que si on est sur l'écran d'auth
        setScreen(prev => {
          if (prev === Screen.AUTH) {
            return authenticatedUser.role === 'admin' ? Screen.ADMIN_DASHBOARD : Screen.GARAGE;
          }
          return prev;
        });
      } else {
        setUser(null);
        setAllCars([]);
        setAllInvoices([]);
        db.session.clear();
        setScreen(Screen.AUTH);
      }
      setIsDatabaseReady(true);
    });

    return () => unsubscribe();
  }, [loadAllData]);

  const handleLogin = async (loggedInUser: User) => {
    // Le login réel est géré par cloud.login dans AuthScreen
    // onAuthStateChanged s'occupera du reste
    if (loggedInUser.rememberMe) {
      localStorage.setItem('AUTOBOOK_REMEMBER_ME', 'true');
      db.session.setLastEmail(loggedInUser.email);
    } else {
      localStorage.removeItem('AUTOBOOK_REMEMBER_ME');
      localStorage.removeItem('AUTOBOOK_LAST_KNOWN_EMAIL');
    }
    setUser(loggedInUser);
  };

  const handleUpdateUser = async (updatedUser: User) => {
    setAllUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
    db.users.addOne(updatedUser);
    if (cloud.isConnected()) await cloud.syncUser(updatedUser);
  };

  const handleDeleteUser = async (userId: string) => {
    setIsSyncing(true);
    try {
      if (cloud.isConnected()) {
        const userCars = allCars.filter(c => c.ownerId === userId);
        for (const car of userCars) {
          const carInvoices = allInvoices.filter(i => i.carId === car.id);
          for (const inv of carInvoices) {
            await cloud.deleteInvoice(inv.id);
          }
          await cloud.deleteCar(car.id);
        }
        await cloud.deleteUser(userId);
      }
      const updatedLocalUsers = db.users.getAll().filter(u => u.id !== userId);
      db.users.saveAll(updatedLocalUsers);
      setAllUsers(updatedLocalUsers);
    } catch (e) {
      console.error("Suppression error", e);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveCar = async (car: Car) => {
    const updatedCars = [...allCars.filter(c => c.id !== car.id), car];
    // Ensure uniqueness by ID
    const uniqueCars = Array.from(new Map(updatedCars.map(c => [c.id, c])).values());
    setAllCars(uniqueCars);
    db.cars.saveAll(uniqueCars);
    if (cloud.isConnected()) await cloud.syncCar(car);
    if (user) performHealthChecks(uniqueCars, allInvoices, user.email, user.id, notifications);
  };

  const handleDeleteCar = async (carId: string) => {
    setDeleteConfirmation({ isOpen: true, carId });
  };

  const confirmDeleteCar = async () => {
    const carId = deleteConfirmation.carId;
    if (!carId) return;
    
    setIsSyncing(true);
    setDeleteConfirmation({ isOpen: false, carId: null });
    try {
      // 1. Supprimer les factures associées
      const carInvoices = allInvoices.filter(i => i.carId === carId);
      for (const inv of carInvoices) {
        if (cloud.isConnected()) await cloud.deleteInvoice(inv.id);
      }
      
      // 2. Supprimer le véhicule
      if (cloud.isConnected()) await cloud.deleteCar(carId);
      
      // 3. Mise à jour locale
      const updatedCars = allCars.filter(c => c.id !== carId);
      const updatedInvoices = allInvoices.filter(i => i.carId !== carId);
      
      setAllCars(updatedCars);
      setAllInvoices(updatedInvoices);
      
      db.cars.saveAll(updatedCars);
      db.invoices.saveAll(updatedInvoices);
      
      setActiveCarId(null);
      setScreen(Screen.GARAGE);
    } catch (e) {
      console.error("Delete car error", e);
      // On pourrait ajouter un toast ici
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveInvoice = async (inv: Invoice, specs?: TechnicalSpecs) => {
    const cached = await archiveInvoice(inv, db.invoices,
      cloud.isConnected() ? item => cloud.syncInvoice(item) : undefined);
    const uniqueInvoices = upsertInvoice(inv, allInvoices);
    setAllInvoices(previous => upsertInvoice(inv, previous));
    setScreen(Screen.INVOICES_LIST);
    if (!cached) showNotification('info', 'Facture enregistrée en ligne',
      'Le stockage de cet appareil est plein. Une connexion sera nécessaire pour revoir la facture.');
    let cars = allCars;
    if (specs && activeCarId) {
      const car = allCars.find(c => c.id === activeCarId);
      if (car) {
        const updatedCar = { ...car, specs: { ...(car.specs || {}), ...specs } };
        cars = allCars.map(c => c.id === updatedCar.id ? updatedCar : c);
        setAllCars(cars);
        db.cars.saveAll(db.cars.getAll().map(c => c.id === updatedCar.id ? updatedCar : c));
        if (cloud.isConnected()) {
          void withDeadline(cloud.syncCar(updatedCar)).catch(() =>
            showNotification('info', 'Facture enregistrée', 'Synchronisation du véhicule non confirmée.'));
        }
      }
    }
    if (user) performHealthChecks(cars, uniqueInvoices, user.email, user.id, notifications);
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    const updated = allInvoices.filter(i => i.id !== invoiceId);
    setAllInvoices(updated);
    db.invoices.saveAll(updated);
    if (cloud.isConnected()) {
      cloud.deleteInvoice(invoiceId).catch(err => console.error(err));
    }
  };

  // Fix for error in file App.tsx on line 234: Cannot find name 'handleTransferComplete'.
  const handleTransferComplete = async (buyerEmail: string) => {
    if (!activeCarId) return;
    setIsSyncing(true);
    try {
      const updatedCars = allCars.filter(c => c.id !== activeCarId);
      setAllCars(updatedCars);
      db.cars.saveAll(updatedCars);

      const updatedInvoices = allInvoices.filter(inv => inv.carId !== activeCarId);
      setAllInvoices(updatedInvoices);
      db.invoices.saveAll(updatedInvoices);

      if (cloud.isConnected()) {
        await cloud.deleteCar(activeCarId);
      }
    } catch (e) {
      console.error("Transfer error", e);
    } finally {
      setIsSyncing(false);
      setActiveCarId(null);
      setScreen(Screen.GARAGE);
    }
  };

  // Fix for error in file App.tsx on line 235: Cannot find name 'handleImportSuccess'.
  const handleImportSuccess = async (newCar: Car, newInvoices: Invoice[]) => {
    if (!user) return;
    setIsSyncing(true);
    try {
      const carToImport = { ...newCar, ownerId: user.id };
      const updatedCars = [...allCars, carToImport];
      setAllCars(updatedCars);
      db.cars.saveAll(updatedCars);

      const updatedInvoices = [...newInvoices, ...allInvoices];
      setAllInvoices(updatedInvoices);
      db.invoices.saveAll(updatedInvoices);

      if (cloud.isConnected()) {
        await cloud.syncCar(carToImport);
        for (const inv of newInvoices) {
          await cloud.syncInvoice(inv);
        }
      }
    } catch (e) {
      console.error("Import error", e);
    } finally {
      setIsSyncing(false);
      setScreen(Screen.GARAGE);
    }
  };

  const handleLogout = async () => {
    await cloud.logout();
    setUser(null);
    setAllCars([]);
    setAllInvoices([]);
    setAllUsers(db.users.getAll());
    db.session.clear();
    setScreen(Screen.AUTH);
  };

  return (
    <div className="max-w-md mx-auto bg-nsp-bg shadow-2xl min-h-[100dvh] flex flex-col overflow-x-hidden relative">
      {isSyncing && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[3000] bg-nsp-primary text-white px-3 py-1.5 rounded-full text-[8px] font-black uppercase flex items-center gap-2 shadow-2xl border border-white/10 pointer-events-none animate-fade-in">
           <RefreshCw size={10} className="animate-spin" /> Protection Cloud Active
        </div>
      )}
      {!isDatabaseReady ? (
        <div className="flex-1 flex flex-col items-center justify-center space-y-4 p-10 bg-nsp-bg">
           <Loader2 className="animate-spin text-nsp-primary" size={40} />
           <p className="text-white font-black text-[10px] uppercase tracking-widest">Restauration du Garage...</p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col w-full h-full min-h-full">
         {screen === Screen.AUTH && <AuthScreen onLogin={handleLogin} onNotify={showNotification} />}
         {screen === Screen.GARAGE && <GarageScreen user={user!} cars={allCars} invoices={allInvoices} onSelectCar={(id) => { setActiveCarId(id); setScreen(Screen.DASHBOARD); }} onViewInvoices={(id) => { setActiveCarId(id); setScreen(Screen.INVOICES_LIST); }} onAddCar={() => setScreen(Screen.ONBOARDING)} onLogout={handleLogout} onBuyCar={() => setScreen(Screen.BUY_CAR)} onRefresh={() => loadAllData(user!)} onDeleteCar={handleDeleteCar} onNotify={showNotification} />}
         {screen === Screen.ADMIN_DASHBOARD && <AdminDashboardScreen currentUser={user!} allUsers={allUsers} allCars={allCars} allInvoices={allInvoices} onLogout={handleLogout} onUpdateUser={handleUpdateUser} onDeleteUser={handleDeleteUser} onRefresh={() => loadAllData(user!)} onNotify={showNotification} />}
         {screen === Screen.DASHBOARD && activeCarId && <DashboardScreen user={user!} car={allCars.find(c => c.id === activeCarId)!} invoices={allInvoices.filter(i => i.carId === activeCarId)} notifications={notifications} aiStatus={{status:'neutral', message:''}} onBackToGarage={() => setScreen(Screen.GARAGE)} onAddInvoice={() => setScreen(Screen.ADD_INVOICE)} onSellCar={() => setScreen(Screen.SELL_CAR)} onBuyCar={() => {}} onAssistance={() => setScreen(Screen.ASSISTANCE)} onDeleteCar={() => handleDeleteCar(activeCarId)} onUpdateSpecs={() => {}} onUpdateCar={handleSaveCar} onDeleteInvoice={handleDeleteInvoice} onNotify={showNotification} />}
         {screen === Screen.ONBOARDING && <OnboardingScreen onSave={(c) => { handleSaveCar({...c, ownerId: user!.id}); setScreen(Screen.GARAGE); }} onCancel={() => setScreen(Screen.GARAGE)} onNotify={showNotification} />}
         {screen === Screen.ADD_INVOICE && <AddInvoiceScreen carId={activeCarId!} onSave={handleSaveInvoice} onCancel={() => setScreen(Screen.DASHBOARD)} />}
         {screen === Screen.INVOICES_LIST && activeCarId && <InvoicesListScreen car={allCars.find(c => c.id === activeCarId)!} invoices={allInvoices.filter(i => i.carId === activeCarId)} onBack={() => setScreen(Screen.DASHBOARD)} onAdd={() => setScreen(Screen.ADD_INVOICE)} onDelete={handleDeleteInvoice} />}
         {screen === Screen.SELL_CAR && activeCarId && <SellCarScreen car={allCars.find(c => c.id === activeCarId)!} invoices={allInvoices.filter(i => i.carId === activeCarId)} onCancel={() => setScreen(Screen.DASHBOARD)} onConfirmTransfer={handleTransferComplete} />}
         {screen === Screen.BUY_CAR && <BuyCarScreen onCancel={() => setScreen(Screen.GARAGE)} onImportSuccess={handleImportSuccess} />}
         {screen === Screen.ASSISTANCE && <AssistanceScreen onBack={() => setScreen(Screen.DASHBOARD)} canUseAssistance={true} onRequireAccess={() => {}} onNotify={showNotification} />}
        </div>
      )}
      
      <ConfirmationModal
        isOpen={deleteConfirmation.isOpen}
        title="Supprimer le véhicule ?"
        message="Voulez-vous vraiment supprimer ce véhicule ? Cette action supprimera également toutes les factures associées et est irréversible."
        confirmLabel="Supprimer définitivement"
        cancelLabel="Annuler"
        onConfirm={confirmDeleteCar}
        onCancel={() => setDeleteConfirmation({ isOpen: false, carId: null })}
        isDanger={true}
      />

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
export default App;
