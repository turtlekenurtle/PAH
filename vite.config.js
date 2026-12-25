import fs from 'node:fs/promises';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from "vite-plugin-svgr";
import { viteStaticCopy } from "vite-plugin-static-copy";

/**
 * Remove known remote Google Fonts imports from
 * copied theme CSS without modifying dependencies.
 *
 * Semicolons inside font query strings are retained
 * as part of the URL match.
 */
function stripRemoteFontImports(css) {
  return css.replace(
    /@import\s+url\(\s*(['"]?)https:\/\/fonts\.googleapis\.com\/[^)'"]+\1\s*\)\s*;/gi,
    ''
  );
}

/**
 * Process copied theme stylesheets after the
 * static-copy writeBundle hook has completed.
 */
function localThemeAssets() {
  let outputDir;

  async function processDirectory(directory) {
    let removed = 0;
    let inspected = 0;

    const entries = await fs.readdir(directory, {
      withFileTypes: true
    });

    for (const entry of entries) {
      const filename = path.join(
        directory,
        entry.name
      );

      if (entry.isDirectory()) {
        const result = await processDirectory(filename);
        removed += result.removed;
        inspected += result.inspected;
        continue;
      }

      if (
        !entry.isFile() ||
        !entry.name.endsWith('.css')
      ) {
        continue;
      }

      inspected++;

      const original = await fs.readFile(
        filename,
        'utf8'
      );

      const corrected = stripRemoteFontImports(original);

      if (original !== corrected) {
        await fs.writeFile(
          filename,
          corrected,
          'utf8'
        );

        removed++;
      }
    }

    return { removed, inspected };
  }

  return {
    name: 'pah-local-theme-assets',
    apply: 'build',
    enforce: 'post',

    configResolved(config) {
      outputDir = path.resolve(
        config.root,
        config.build.outDir
      );
    },

    async closeBundle() {
      const themes = path.join(
        outputDir,
        'themes',
        'bootswatch'
      );

      const result = await processDirectory(themes);

      if (result.inspected === 0) {
        throw new Error(
          'No Bootswatch stylesheets found'
        );
      }

      console.log(
        '[pah-local-theme-assets] ' +
        `Inspected ${result.inspected} stylesheets; ` +
        `updated ${result.removed}.`
      );
    }
  };
}

export default defineConfig({
  plugins: [
    react(),
    svgr(),
    // Themes
    viteStaticCopy({
      targets: [
        {
          src: "../../../node_modules/bootstrap/dist/*",
          dest: "themes/bootstrap/default",
        },
        {
          src: "../../../node_modules/bootswatch/dist/*",
          dest: "themes/bootswatch",
        }
      ]
    }),
    localThemeAssets()
  ],
  root: 'src/browse/web',
  build: {
    // Serve small assets locally instead of
    // embedding them as data URLs.
    assetsInlineLimit: 0,
    outDir: '../../../dist/browse/web'
  },
  resolve: {
    alias: {
      path: 'path-browserify',
    },
  },
});