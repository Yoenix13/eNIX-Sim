import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// CesiumJS loads its web workers, images and widget styles at runtime from a folder on
// the server. We copy that folder out of node_modules and tell Cesium where it lives.
const cesiumSource = 'node_modules/cesium/Build/Cesium';
const cesiumBaseUrl = 'cesium';
// `stripBase: 4` drops node_modules/cesium/Build/Cesium from the copied paths.

export default defineConfig({
  define: {
    CESIUM_BASE_URL: JSON.stringify(`/${cesiumBaseUrl}`),
  },
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        { src: `${cesiumSource}/ThirdParty`, dest: cesiumBaseUrl, rename: { stripBase: 4 } },
        { src: `${cesiumSource}/Workers`, dest: cesiumBaseUrl, rename: { stripBase: 4 } },
        { src: `${cesiumSource}/Assets`, dest: cesiumBaseUrl, rename: { stripBase: 4 } },
        { src: `${cesiumSource}/Widgets`, dest: cesiumBaseUrl, rename: { stripBase: 4 } },
      ],
    }),
  ],
  build: {
    target: 'es2022',
    // Cesium is big (~4 MB minified). It is one long-cacheable chunk of its own, loaded only
    // for the Real world; Babylon.js gets its own chunk, loaded only for the Virtual world.
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Vite's lazy-import helper is shared by the app and Babylon.js's own lazy loaders.
            // Without a group of its own it is pulled into the Babylon.js chunk (groups take
            // their dependencies along), and the app would then load Babylon.js eagerly.
            { name: 'preload-helper', test: /vite\/preload-helper/, priority: 3 },
            { name: 'cesium', test: /node_modules[\\/](cesium|@cesium)[\\/]/, priority: 2 },
            { name: 'babylon', test: /node_modules[\\/]@babylonjs[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});
