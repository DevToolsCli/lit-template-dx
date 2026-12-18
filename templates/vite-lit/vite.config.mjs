import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const metaPath = path.join(__dirname, '.preview-meta.json');

function readMeta() {
  try {
    if (fs.existsSync(metaPath)) {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    }
  } catch {
    // Ignore malformed metadata
  }
  return {};
}

const meta = readMeta();
const tempNodeModules = path.join(__dirname, 'node_modules');

function readTsconfigPaths(projectRoot) {
  if (!projectRoot) return [];
  const entries = [];
  for (const name of ['tsconfig.json', 'tsconfig.base.json', 'tsconfig.app.json']) {
    const cfgPath = path.join(projectRoot, name);
    if (!fs.existsSync(cfgPath)) continue;
    try {
      const raw = fs
        .readFileSync(cfgPath, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(raw);
      const baseUrl = parsed?.compilerOptions?.baseUrl
        ? path.resolve(projectRoot, parsed.compilerOptions.baseUrl)
        : projectRoot;
      const pathsObj = parsed?.compilerOptions?.paths;
      if (pathsObj && typeof pathsObj === 'object') {
        for (const [pattern, targets] of Object.entries(pathsObj)) {
          if (!Array.isArray(targets) || targets.length === 0) continue;
          entries.push({ pattern, targets, baseUrl });
        }
      }
    } catch {
      // Ignore unreadable tsconfig
    }
  }
  return entries;
}

const tsconfigPaths = readTsconfigPaths(meta.projectRoot);
const projectRequire =
  meta.projectRoot && fs.existsSync(path.join(meta.projectRoot, 'package.json'))
    ? createRequire(path.join(meta.projectRoot, 'package.json'))
    : null;
const tempRequire = createRequire(path.join(__dirname, 'package.json'));

function tryResolveFileWithExt(candidate) {
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.json', '.css'];
  for (const ext of exts) {
    const p = candidate + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  for (const idx of ['index.ts', 'index.tsx', 'index.js', 'index.mjs']) {
    const p = path.join(candidate, idx);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

function litPreviewResolverPlugin() {
  return {
    name: 'lit-template-dx-preview-resolver',
    enforce: 'pre',
    resolveId(source) {
      if (!source || source.startsWith('\0')) return null;

      // 1. Always resolve `lit` and `lit/*` from the isolated preview temp runtime
      //    so components work even completely outside any npm project.
      if (source === 'lit' || source.startsWith('lit/')) {
        try {
          return tempRequire.resolve(source);
        } catch {
          const fallback = path.join(tempNodeModules, source);
          if (fs.existsSync(fallback)) return fallback;
        }
      }

      // Skip relative / absolute / virtual URLs
      if (source.startsWith('.') || source.startsWith('/') || source.startsWith('http:') || source.startsWith('https:')) {
        return null;
      }

      // 2. Check project tsconfig `paths` aliases if available
      const [cleanSource, query] = source.split('?');
      const suffix = query ? `?${query}` : '';
      for (const entry of tsconfigPaths) {
        if (entry.pattern.includes('*')) {
          const [prefix, post] = entry.pattern.split('*');
          if (cleanSource.startsWith(prefix) && cleanSource.endsWith(post)) {
            const matched = cleanSource.slice(prefix.length, cleanSource.length - post.length);
            for (const target of entry.targets) {
              const mapped = path.resolve(entry.baseUrl, target.replace('*', matched));
              const resolved = tryResolveFileWithExt(mapped);
              if (resolved) return resolved + suffix;
            }
          }
        } else if (cleanSource === entry.pattern) {
          for (const target of entry.targets) {
            const mapped = path.resolve(entry.baseUrl, target);
            const resolved = tryResolveFileWithExt(mapped);
            if (resolved) return resolved + suffix;
          }
        }
      }

      // 3. Fallback to original project's node_modules for third-party deps
      if (projectRequire) {
        try {
          return projectRequire.resolve(cleanSource) + suffix;
        } catch {
          // Let Vite try default resolution
        }
      }

      return null;
    },
  };
}

export default defineConfig({
  root: __dirname,
  plugins: [litPreviewResolverPlugin()],
  resolve: {
    preserveSymlinks: true,
    dedupe: ['lit', '@lit/reactive-element', 'lit-html', 'lit-element'],
  },
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: true,
        useDefineForClassFields: false,
        target: 'ES2022',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    cors: true,
    fs: {
      strict: false,
    },
    watch: {
      followSymlinks: true,
    },
  },
  optimizeDeps: {
    include: ['lit', 'lit/decorators.js'],
  },
});
