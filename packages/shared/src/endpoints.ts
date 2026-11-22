import { z } from 'zod';

export const READ_ENDPOINT_ACTIONS = [
  'exodus.quote',
  'exodus.orderbook',
  'exodus.search',
  'carina.portfolio',
  'carina.cash',
  'carina.open_orders',
  'carina.list_auto_orders',
] as const;

export const WRITE_ENDPOINT_ACTIONS = [
  'carina.place_buy',
  'carina.place_sell',
  'carina.amend_order',
  'carina.cancel_order',
  'carina.create_auto_order',
  'carina.create_bracket_order',
  'carina.cancel_auto_order',
] as const;

export const ALL_ENDPOINT_ACTIONS = [
  ...READ_ENDPOINT_ACTIONS,
  ...WRITE_ENDPOINT_ACTIONS,
] as const;

export type ReadEndpointAction = (typeof READ_ENDPOINT_ACTIONS)[number];
export type WriteEndpointAction = (typeof WRITE_ENDPOINT_ACTIONS)[number];
export type EndpointAction = (typeof ALL_ENDPOINT_ACTIONS)[number];

export const EndpointActionSchema = z.enum(ALL_ENDPOINT_ACTIONS);
export const HttpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
export type HttpMethod = z.infer<typeof HttpMethodSchema>;

export const EndpointBindingSchema = z.object({
  action: EndpointActionSchema,
  host: z.string().min(1),
  method: HttpMethodSchema,
  urlTemplate: z.string().min(1),
  requiredHeaders: z.array(z.string()).default([]),
  bodyTemplate: z.record(z.unknown()).nullable().default(null),
  responsePathHints: z.record(z.string()).default({}),
  sampleStatus: z.number().int().nullable().default(null),
  verifiedAt: z.string().nullable().default(null),
  notes: z.string().default(''),
  updatedAt: z.string(),
});

export type EndpointBinding = z.infer<typeof EndpointBindingSchema>;

export const UpsertEndpointBindingSchema = z.object({
  host: z.string().min(1),
  method: HttpMethodSchema,
  urlTemplate: z.string().min(1),
  requiredHeaders: z.array(z.string()).default([]),
  bodyTemplate: z.record(z.unknown()).nullable().default(null),
  responsePathHints: z.record(z.string()).default({}),
  sampleStatus: z.number().int().nullable().default(null),
  verifiedAt: z.string().nullable().default(null),
  notes: z.string().default(''),
});

export type UpsertEndpointBindingInput = z.infer<typeof UpsertEndpointBindingSchema>;

export const CapturedNetworkEventSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  accountLabel: z.string(),
  timestamp: z.string(),
  host: z.string(),
  path: z.string(),
  url: z.string(),
  method: z.string(),
  status: z.number().int().nullable(),
  latencyMs: z.number().nonnegative(),
  requestHeaderNames: z.array(z.string()),
  requestBodyRedacted: z.unknown().nullable(),
  responseBodyRedacted: z.unknown().nullable(),
  suggestedAction: EndpointActionSchema.nullable(),
  isControllerOrigin: z.boolean(),
});

export type CapturedNetworkEvent = z.infer<typeof CapturedNetworkEventSchema>;

export interface EndpointActionCatalogItem {
  action: EndpointAction;
  category: 'READ' | 'WRITE';
  domain: 'exodus' | 'carina';
  label: string;
  description: string;
  defaultMethod: HttpMethod;
}

export const ENDPOINT_ACTION_CATALOG: EndpointActionCatalogItem[] = [
  {
    action: 'exodus.quote',
    category: 'READ',
    domain: 'exodus',
    label: 'Stock Quote',
    description: 'Fetch latest price, change, OHLC, and market status for {symbol}.',
    defaultMethod: 'GET',
  },
  {
    action: 'exodus.orderbook',
    category: 'READ',
    domain: 'exodus',
    label: 'Orderbook Depth',
    description: 'Fetch 10-level bid/ask depth and last trade ticks for {symbol}.',
    defaultMethod: 'GET',
  },
  {
    action: 'exodus.search',
    category: 'READ',
    domain: 'exodus',
    label: 'Ticker Search',
    description: 'Search IDX tickers and company names by query.',
    defaultMethod: 'GET',
  },
  {
    action: 'carina.portfolio',
    category: 'READ',
    domain: 'carina',
    label: 'Portfolio Holdings',
    description: 'Fetch active stock holdings, lots, avg price, and unrealized P&L.',
    defaultMethod: 'GET',
  },
  {
    action: 'carina.cash',
    category: 'READ',
    domain: 'carina',
    label: 'RDN Cash & Buying Power',
    description: 'Fetch RDN balance, buying power, and unsettled cash.',
    defaultMethod: 'GET',
  },
  {
    action: 'carina.open_orders',
    category: 'READ',
    domain: 'carina',
    label: 'Open / Active Orders',
    description: 'Fetch open/partial/matched broker orders for the account.',
    defaultMethod: 'GET',
  },
  {
    action: 'carina.list_auto_orders',
    category: 'READ',
    domain: 'carina',
    label: 'Active Auto-Orders',
    description: 'Fetch native Stockbit Auto-Order / Bracket Orders.',
    defaultMethod: 'GET',
  },
  {
    action: 'carina.place_buy',
    category: 'WRITE',
    domain: 'carina',
    label: 'Place Buy Order',
    description: 'Submit regular limit Buy order (Phase 2+ execution).',
    defaultMethod: 'POST',
  },
  {
    action: 'carina.place_sell',
    category: 'WRITE',
    domain: 'carina',
    label: 'Place Sell Order',
    description: 'Submit regular limit Sell order (Phase 2+ execution).',
    defaultMethod: 'POST',
  },
  {
    action: 'carina.amend_order',
    category: 'WRITE',
    domain: 'carina',
    label: 'Amend Order',
    description: 'Modify price or lot quantity of an open order.',
    defaultMethod: 'PUT',
  },
  {
    action: 'carina.cancel_order',
    category: 'WRITE',
    domain: 'carina',
    label: 'Cancel / Withdraw Order',
    description: 'Cancel an open regular order by order ID.',
    defaultMethod: 'DELETE',
  },
  {
    action: 'carina.create_auto_order',
    category: 'WRITE',
    domain: 'carina',
    label: 'Create Auto-Order (TP/SL)',
    description: 'Submit Stockbit native conditional Auto-Order (Phase 3).',
    defaultMethod: 'POST',
  },
  {
    action: 'carina.create_bracket_order',
    category: 'WRITE',
    domain: 'carina',
    label: 'Create Bracket Order',
    description: 'Submit Stockbit native Buy + TP + SL Bracket Order (Phase 3).',
    defaultMethod: 'POST',
  },
  {
    action: 'carina.cancel_auto_order',
    category: 'WRITE',
    domain: 'carina',
    label: 'Cancel Auto-Order',
    description: 'Cancel an armed Stockbit native Auto-Order.',
    defaultMethod: 'DELETE',
  },
];

export function isReadEndpointAction(action: EndpointAction): action is ReadEndpointAction {
  return (READ_ENDPOINT_ACTIONS as readonly string[]).includes(action);
}
