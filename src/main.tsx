import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {SecondaryStageApp} from './components/SecondaryStageApp.tsx';
import {RemoteDeckApp} from './components/RemoteDeckApp.tsx';
import {AudiencePortalApp} from './components/AudiencePortalApp.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isSecondaryStage = params.get('stage') === '1';
const isRemoteDeck = params.get('remote') === '1';
const isAudiencePortal = params.get('audience') === '1';

createRoot(document.getElementById('root')!).render(
  isSecondaryStage ? (
    <SecondaryStageApp />
  ) : isRemoteDeck ? (
    <RemoteDeckApp />
  ) : isAudiencePortal ? (
    <AudiencePortalApp />
  ) : (
    <App />
  ),
);
