import { defineConfig } from 'vite';

export default defineConfig({
  assetsInclude: ['**/*.fbx', '**/*.glb', '**/*.gltf'],
  server: {
    port: 5173,
    open: false,
  },
});
