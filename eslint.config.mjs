
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",

    // Third-party generated PDF.js worker.
    // It is a static asset, not application source code.
    "public/react-pdf.worker.min.mjs",
  ]),
]);

export default eslintConfig;
