// Bundles the Rule Builder pages with test doubles for auth, routing and the REST API.
// Usage: node build.mjs [outDir]   (run from anywhere; paths are resolved from this file)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const DASH = resolve(HERE, "../..");
const OUT = resolve(process.argv[2] ?? join(HERE, ".out"));
mkdirSync(OUT, { recursive: true });

const { build } = await import(join(ROOT, "node_modules/esbuild/lib/main.js"));
const S = join(HERE, "stubs");
const alias = {
  "@karrio/hooks/user-connection": join(S, "connections.ts"),
  "next/navigation": join(S, "navigation.ts"),
  "@karrio/ui/core/components/app-link": join(S, "app-link.tsx"),
  "@karrio/ui/hooks/use-toast": join(S, "toast.ts"),
};
await build({
  entryPoints: [join(HERE, "app.tsx")], bundle: true, outfile: join(OUT, "app.js"), format: "iife", jsx: "automatic",
  nodePaths: [join(ROOT, "node_modules")], loader: { ".css": "css" },
  define: { "process.env.NODE_ENV": '"development"' }, logLevel: "warning",
  plugins: [{
    name: "e2e-doubles",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (alias[a.path]) return { path: alias[a.path] };
        // The real hooks/rule-builder.ts runs; only its auth/client module is replaced.
        if (a.path === "./karrio" && a.importer.includes(join("packages", "hooks"))) return { path: join(S, "karrio.tsx") };
        return null;
      });
    },
  }],
});

// Real Tailwind build with the dashboard config, scanning the rule builder sources.
const css = join(OUT, "input.css");
writeFileSync(css, "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n");
execFileSync(join(ROOT, "node_modules/.bin/tailwindcss"), ["-c", join(DASH, "tailwind.config.ts"), "-i", css, "-o", join(OUT, "tw.css")], { cwd: DASH, stdio: "pipe" });
writeFileSync(join(OUT, "index.html"),
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="tw.css"><link rel="stylesheet" href="app.css">' +
  '<style>:root{--background:0 0% 100%;--foreground:222 47% 11%;--border:214 32% 91%;--input:214 32% 91%;--ring:239 84% 67%;--primary:239 84% 67%;--primary-foreground:0 0% 100%;--secondary:210 40% 96%;--secondary-foreground:222 47% 11%;--muted:210 40% 96%;--muted-foreground:215 16% 47%;--accent:210 40% 96%;--accent-foreground:222 47% 11%;--destructive:0 84% 60%;--destructive-foreground:0 0% 100%;--card:0 0% 100%;--card-foreground:222 47% 11%;--radius:0.5rem}body{margin:0;font-family:Inter,system-ui,sans-serif}</style>' +
  '</head><body><div id="root"></div><script src="app.js"></script></body></html>');
console.log(`built ${OUT}`);
