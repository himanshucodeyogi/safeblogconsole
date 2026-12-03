import path from 'node:path';
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  output: 'server',
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  server: {
    port: 4321,
    host: true,
  },
  vite: {
    resolve: {
      alias: {
        mongoose: path.resolve('./node_modules/mongoose/index.js'),
      },
    },
  },
});
