import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview
    ? '/workflow-lab/'
    : '/',
}));
