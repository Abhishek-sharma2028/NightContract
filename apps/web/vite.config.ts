import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({ root: 'apps/web', plugins: [tailwindcss()], build: { outDir: 'dist', emptyOutDir: true }, server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4310' } } });
