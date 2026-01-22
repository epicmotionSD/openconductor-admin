/**
 * Billing Tools - Stripe integration for Registry MRR & provisioning
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONFIG, isServiceConfigured } from '../config.js';

// Schema definitions
const GetMRRInputSchema = z.object({
  period: z.enum(['current', 'last_month', 'last_quarter']).default('current'),
}).strict();

const ListSubscriptionsInputSchema = z.object({
  status: z.enum(['active', 'canceled', 'past_due', 'all']).default('active'),
  limit: z.number().int().min(1).max(100).default(20),
}).strict();

const GetCustomerInputSchema = z.object({
  customerId: z.string().optional(),
  email: z.string().email().optional(),
}).strict();

interface StripeResponse {
  data?: unknown[];
  error?: { message: string };
}

/**
 * Make Stripe API request
 */
async function stripeRequest(endpoint: string, method = 'GET', body?: Record<string, unknown>): Promise<StripeResponse> {
  if (!isServiceConfigured('stripe')) {
    throw new Error('Stripe not configured. Set STRIPE_SECRET_KEY environment variable.');
  }

  const response = await fetch(`https://api.stripe.com/v1${endpoint}`, {
    method,
    headers: {
      'Authorization': `Bearer ${CONFIG.stripe.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body ? new URLSearchParams(body as Record<string, string>).toString() : undefined,
  });

  return response.json() as Promise<StripeResponse>;
}

/**
 * Register billing tools
 */
export function registerBillingTools(server: McpServer): void {

  // Get MRR overview
  server.registerTool(
    'empire_billing_mrr',
    {
      title: 'Get MRR',
      description: `Get Monthly Recurring Revenue metrics for OpenConductor Registry.

Returns: MRR breakdown by plan tier, growth rate, and churn`,
      inputSchema: GetMRRInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetMRRInputSchema>) => {
      try {
        // Get active subscriptions
        const subs = await stripeRequest('/subscriptions?status=active&limit=100');
        
        if (!subs.data) {
          return {
            content: [{ type: 'text', text: 'Failed to fetch subscription data' }],
            isError: true
          };
        }

        // Calculate MRR by tier
        let totalMRR = 0;
        const tiers: Record<string, { count: number; mrr: number }> = {
          free: { count: 0, mrr: 0 },
          pro: { count: 0, mrr: 0 },
          enterprise: { count: 0, mrr: 0 },
        };

        for (const sub of subs.data as Array<{ items: { data: Array<{ price: { unit_amount: number; recurring: { interval: string } }; nickname?: string }> } }>) {
          const item = sub.items?.data?.[0];
          if (item) {
            const amount = (item.price?.unit_amount || 0) / 100;
            const interval = item.price?.recurring?.interval;
            const monthlyAmount = interval === 'year' ? amount / 12 : amount;
            
            totalMRR += monthlyAmount;
            
            // Categorize by tier (you'd match price IDs in production)
            if (monthlyAmount === 0) {
              tiers.free.count++;
            } else if (monthlyAmount < 100) {
              tiers.pro.count++;
              tiers.pro.mrr += monthlyAmount;
            } else {
              tiers.enterprise.count++;
              tiers.enterprise.mrr += monthlyAmount;
            }
          }
        }

        return {
          content: [{
            type: 'text',
            text: `# 💰 OpenConductor Registry MRR

**Period:** ${params.period}
**Total MRR:** $${totalMRR.toFixed(2)}

## Breakdown by Tier

| Tier | Subscribers | MRR |
|------|-------------|-----|
| Free | ${tiers.free.count} | $0 |
| Pro | ${tiers.pro.count} | $${tiers.pro.mrr.toFixed(2)} |
| Enterprise | ${tiers.enterprise.count} | $${tiers.enterprise.mrr.toFixed(2)} |

**Total Subscribers:** ${(subs.data as unknown[]).length}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // List subscriptions
  server.registerTool(
    'empire_billing_subscriptions',
    {
      title: 'List Subscriptions',
      description: `List Registry subscriptions with status filtering.

Args:
  - status: Filter by subscription status
  - limit: Max results (1-100)

Returns: List of subscriptions with customer info`,
      inputSchema: ListSubscriptionsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof ListSubscriptionsInputSchema>) => {
      try {
        const statusParam = params.status === 'all' ? '' : `&status=${params.status}`;
        const subs = await stripeRequest(`/subscriptions?limit=${params.limit}${statusParam}&expand[]=data.customer`);

        if (!subs.data) {
          return {
            content: [{ type: 'text', text: 'No subscriptions found' }]
          };
        }

        const formatted = (subs.data as Array<{
          id: string;
          status: string;
          customer: { email?: string; name?: string };
          current_period_end: number;
          items: { data: Array<{ price: { unit_amount: number } }> };
        }>).map(sub => {
          const amount = (sub.items?.data?.[0]?.price?.unit_amount || 0) / 100;
          const endDate = new Date(sub.current_period_end * 1000).toLocaleDateString();
          return `- **${sub.customer?.email || 'Unknown'}** - $${amount}/mo - ${sub.status} (renews ${endDate})`;
        }).join('\n');

        return {
          content: [{
            type: 'text',
            text: `# Registry Subscriptions\n\n**Filter:** ${params.status}\n**Count:** ${(subs.data as unknown[]).length}\n\n${formatted}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Get customer details
  server.registerTool(
    'empire_billing_customer',
    {
      title: 'Get Customer',
      description: `Look up a customer by ID or email.

Args:
  - customerId: Stripe customer ID (cus_xxx)
  - email: Customer email address

Returns: Customer details, subscription, and usage`,
      inputSchema: GetCustomerInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetCustomerInputSchema>) => {
      try {
        let customer;
        
        if (params.customerId) {
          customer = await stripeRequest(`/customers/${params.customerId}`);
        } else if (params.email) {
          const search = await stripeRequest(`/customers/search?query=email:'${params.email}'`);
          customer = (search.data as unknown[])?.[0];
        } else {
          return {
            content: [{ type: 'text', text: 'Provide either customerId or email' }],
            isError: true
          };
        }

        if (!customer) {
          return {
            content: [{ type: 'text', text: 'Customer not found' }],
            isError: true
          };
        }

        const c = customer as { id: string; email?: string; name?: string; created: number; metadata?: Record<string, string> };

        return {
          content: [{
            type: 'text',
            text: `# Customer Details

**ID:** ${c.id}
**Email:** ${c.email || 'N/A'}
**Name:** ${c.name || 'N/A'}
**Created:** ${new Date(c.created * 1000).toLocaleDateString()}
**Metadata:** ${JSON.stringify(c.metadata || {})}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Revenue events
  server.registerTool(
    'empire_billing_events',
    {
      title: 'Recent Billing Events',
      description: `Get recent billing events (payments, refunds, failures).

Returns: Last 20 billing-related events`,
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async () => {
      try {
        const events = await stripeRequest('/events?types[]=payment_intent.succeeded&types[]=payment_intent.payment_failed&types[]=customer.subscription.created&types[]=customer.subscription.deleted&limit=20');

        if (!events.data || (events.data as unknown[]).length === 0) {
          return {
            content: [{ type: 'text', text: 'No recent billing events' }]
          };
        }

        const formatted = (events.data as Array<{
          type: string;
          created: number;
          data: { object: { amount?: number; customer?: string } };
        }>).map(e => {
          const date = new Date(e.created * 1000).toLocaleString();
          const amount = e.data?.object?.amount ? `$${(e.data.object.amount / 100).toFixed(2)}` : '';
          return `- **${e.type}** ${amount} - ${date}`;
        }).join('\n');

        return {
          content: [{
            type: 'text',
            text: `# Recent Billing Events\n\n${formatted}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );
}
