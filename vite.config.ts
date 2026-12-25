import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VERSION } from './src/server/version.ts';
export default defineConfig({ plugins: [react()], build: { outDir: 'dist' }, define: { 'process.env.APP_VERSION': JSON.stringify(VERSION) } });
