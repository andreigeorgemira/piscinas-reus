import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The service-role client bypasses Row Level Security, which is the
    // authorization layer. With many companies in one database, every import
    // of it is a place where one company's rows can reach another, so it is
    // allowed only where a reviewer has said so: add the file below, with a
    // reason, rather than disabling the rule inline.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/lib/supabase/admin.ts",
      "src/lib/supabase/admin.test.ts",
      // Issues invitation link tokens and makes the invited account: steps no
      // signed-in person may take for themselves (0022_team.sql explains why).
      "src/lib/invitations/service.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/supabase/admin",
              message:
                "The service-role client bypasses RLS. Allow-list the file in eslint.config.mjs with a reason.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Playwright's dev server builds here rather than into .next, so it gets
    // its own `next dev` lock (see next.config.ts). ".next/**" does not cover
    // a sibling directory, and without this entry `npm run lint` reports
    // hundreds of errors in generated code after any e2e run.
    ".next-e2e/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
