import type { NextConfig } from 'next';

export default {
  cacheComponents: true,
  partialPrefetching: true,
  // Upgrades are the owner's decision, so agents get no reminder to follow.
  experimental: { agentUpgrade: false },
  // The instructions for agents are our own `CLAUDE.md`.
  agentRules: false,
  // The package ships TypeScript source.
  transpilePackages: ['@web-app/ui'],
  // `sharp` is not installed.
  images: { unoptimized: true },
  poweredByHeader: false,
} satisfies NextConfig;
