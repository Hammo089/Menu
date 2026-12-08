import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { MenuProvider } from './store';
import CustomerMenu from './CustomerMenu';
import './styles.css';
import PersonnelErrorBoundary from './personnel/ErrorBoundary';
const Admin = lazy(() => import('./Admin'));
const TVMenu = lazy(() => import('./TVMenu'));
const CustomerLoyalty = lazy(() => import('./loyalty/Customer'));
const Downloads = lazy(() => import('./screens/Downloads'));
const Personnel = lazy(() => import('./personnel/App'));
const PersonnelPrivacy = lazy(() => import('./personnel/Privacy'));
const ScreensAdmin = lazy(() => import('./screens/Admin'));
const LoyaltyAdmin = lazy(() => import('./loyalty/Admin'));
const path = window.location.pathname.replace(/\/$/, '') || '/';
function App() {
  if (['/admin/personnel', '/equipe', '/equipe/confidentialite'].includes(path))
    return (
      <PersonnelErrorBoundary>
        <Suspense
          fallback={
            <div className="loading-screen">
              Blanco<span>Un petit instant…</span>
            </div>
          }
        >
          {path === '/equipe/confidentialite' ? <PersonnelPrivacy /> : <Personnel />}
        </Suspense>
      </PersonnelErrorBoundary>
    );
  if (path === '/telecharger')
    return (
      <Suspense fallback={<div className="loading-screen">Blanco</div>}>
        <Downloads />
      </Suspense>
    );
  if (
    ['/fidelite', '/fidelite/confidentialite', '/admin/fidelite', '/admin/screens'].includes(path)
  )
    return (
      <Suspense
        fallback={
          <div className="loading-screen">
            Blanco<span>Un petit instant…</span>
          </div>
        }
      >
        {path === '/admin/screens' ? (
          <ScreensAdmin />
        ) : path === '/admin/fidelite' ? (
          <LoyaltyAdmin />
        ) : (
          <CustomerLoyalty />
        )}
      </Suspense>
    );
  if (!['/', '/menu', '/tv', '/admin'].includes(path))
    return (
      <main className="not-found">
        <h1>Cette page prend une pause.</h1>
        <a className="button dark" href="/">
          Retour chez Blanco
        </a>
      </main>
    );
  return (
    <MenuProvider>
      <Suspense
        fallback={
          <div className="loading-screen">
            Blanco<span>Un petit instant…</span>
          </div>
        }
      >
        {path === '/admin' ? <Admin /> : path === '/tv' ? <TVMenu /> : <CustomerMenu />}
      </Suspense>
    </MenuProvider>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
