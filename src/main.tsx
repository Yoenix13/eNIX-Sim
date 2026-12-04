import './world/cesiumBase'; // must come first: tells Cesium where its assets are
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
