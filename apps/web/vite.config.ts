import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
export default defineConfig({base:process.env.VITE_BASE_PATH||'/team/',plugins:[react(),tailwind()],server:{host:process.env.VITE_HOST||'127.0.0.1',port:5173,proxy:{'/team/api':'http://127.0.0.1:4091','/team/auth':'http://127.0.0.1:4091'}},build:{outDir:'dist',sourcemap:false}});
