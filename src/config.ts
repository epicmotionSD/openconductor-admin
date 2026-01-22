/**
 * Empire Configuration - API Keys and Service Endpoints
 * 
 * Environment variables for all integrated services:
 * - STRIPE_SECRET_KEY: Stripe API for billing
 * - SUPABASE_URL: Telemetry Supabase project URL
 * - SUPABASE_SERVICE_KEY: Supabase service role key
 * - VERCEL_TOKEN: Vercel API token
 * - GITHUB_TOKEN: GitHub personal access token
 * - SENTRY_AUTH_TOKEN: Sentry auth token
 * - SENTRY_ORG: Sentry organization slug
 */

export const CONFIG = {
  // Stripe - Billing & Subscriptions
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    priceIds: {
      free: 'price_free',
      pro: process.env.STRIPE_PRO_PRICE_ID || '',
      enterprise: process.env.STRIPE_ENTERPRISE_PRICE_ID || '',
    },
  },

  // Supabase - Telemetry Backend
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceKey: process.env.SUPABASE_SERVICE_KEY || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
  },

  // Vercel - Frontend Deployments
  vercel: {
    token: process.env.VERCEL_TOKEN || '',
    teamId: process.env.VERCEL_TEAM_ID || '',
    projects: {
      registry: process.env.VERCEL_PROJECT_REGISTRY || 'my-frontend',
      docs: process.env.VERCEL_PROJECT_DOCS || 'my-docs',
    },
  },

  // GitHub - Code & Issues
  github: {
    token: process.env.GITHUB_TOKEN || '',
    owner: process.env.GITHUB_OWNER || '',
    repos: {
      cli: process.env.GITHUB_REPO_CLI || 'my-cli',
      telemetry: process.env.GITHUB_REPO_TELEMETRY || 'my-telemetry',
      sdk: process.env.GITHUB_REPO_SDK || 'my-sdk',
    },
  },

  // Sentry - Error Monitoring
  sentry: {
    authToken: process.env.SENTRY_AUTH_TOKEN || '',
    org: process.env.SENTRY_ORG || '',
    projects: {
      sdk: process.env.SENTRY_PROJECT_SDK || 'my-sdk',
      registry: process.env.SENTRY_PROJECT_REGISTRY || 'my-registry',
    },
  },
} as const;

export type ServiceName = 'stripe' | 'supabase' | 'vercel' | 'github' | 'sentry';

/**
 * Check if a service is configured
 */
export function isServiceConfigured(service: ServiceName): boolean {
  switch (service) {
    case 'stripe':
      return !!CONFIG.stripe.secretKey;
    case 'supabase':
      return !!CONFIG.supabase.serviceKey;
    case 'vercel':
      return !!CONFIG.vercel.token;
    case 'github':
      return !!CONFIG.github.token;
    case 'sentry':
      return !!CONFIG.sentry.authToken;
    default:
      return false;
  }
}

/**
 * Get service status for all integrations
 */
export function getServiceStatus(): Record<ServiceName, { configured: boolean; endpoint?: string }> {
  return {
    stripe: {
      configured: isServiceConfigured('stripe'),
      endpoint: 'https://api.stripe.com',
    },
    supabase: {
      configured: isServiceConfigured('supabase'),
      endpoint: CONFIG.supabase.url,
    },
    vercel: {
      configured: isServiceConfigured('vercel'),
      endpoint: 'https://api.vercel.com',
    },
    github: {
      configured: isServiceConfigured('github'),
      endpoint: 'https://api.github.com',
    },
    sentry: {
      configured: isServiceConfigured('sentry'),
      endpoint: 'https://sentry.io/api',
    },
  };
}
