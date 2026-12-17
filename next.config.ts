import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: {
    "/**": ["./supabase/**", "./node_modules/@electric-sql/pglite/dist/**"],
  },
};

export default nextConfig;
