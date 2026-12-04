// Cesium loads workers, images and styles from a folder at runtime. vite.config.ts copies
// that folder to /cesium. This module must be imported before anything imports 'cesium'.
declare global {
  interface Window {
    CESIUM_BASE_URL: string;
  }
}

window.CESIUM_BASE_URL = '/cesium/';

export {};
