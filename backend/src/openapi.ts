export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'SupplySphere Manufacturing & Supply Chain API',
    version: '1.0.0',
    description:
      'Enterprise REST API for Procurement, Supplier Portal, Warehouse & Stock Ledger, Production MRP/Work Orders, Quality Inspections, Dispatch, Finance, and Incident Simulation.',
  },
  servers: [{ url: 'http://localhost:4000/api/v1', description: 'Local Development API' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate user and issue JWT access & refresh tokens',
        security: [],
        responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Rotate refresh token and issue new access token', security: [], responses: { '200': { description: 'Rotated' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Get authenticated user profile and warehouse permissions', responses: { '200': { description: 'Profile' } } },
    },
    '/procurement/suppliers': {
      get: { tags: ['Procurement'], summary: 'List suppliers with performance scorecards', responses: { '200': { description: 'Supplier list' } } },
      post: { tags: ['Procurement'], summary: 'Register a new supplier', responses: { '201': { description: 'Created' } } },
    },
    '/procurement/purchase-orders': {
      get: { tags: ['Procurement'], summary: 'List purchase orders (scoped for supplier role)', responses: { '200': { description: 'PO list' } } },
      post: { tags: ['Procurement'], summary: 'Create purchase order with approval-limit check', responses: { '201': { description: 'Created' } } },
    },
    '/procurement/purchase-orders/{id}/approve': {
      post: { tags: ['Procurement'], summary: 'Approve PO enforcing server-side approval_limit', responses: { '200': { description: 'Approved' }, '403': { description: 'Approval limit exceeded' } } },
    },
    '/procurement/purchase-orders/{id}/pdf': {
      get: { tags: ['Procurement'], summary: 'Download Purchase Order PDF', responses: { '200': { description: 'PDF document' } } },
    },
    '/inventory/balances': {
      get: { tags: ['Inventory'], summary: 'Get bin-level inventory balances', responses: { '200': { description: 'Balances' } } },
    },
    '/inventory/ledger': {
      get: { tags: ['Inventory'], summary: 'Query immutable stock ledger', responses: { '200': { description: 'Ledger entries' } } },
    },
    '/inventory/receipts': {
      post: { tags: ['Inventory'], summary: 'Post idempotent goods receipt against PO', responses: { '201': { description: 'Receipt posted' }, '409': { description: 'Over-receipt conflict' } } },
    },
    '/inventory/adjustments': {
      post: { tags: ['Inventory'], summary: 'Post auditable stock adjustment (requires can_adjust)', responses: { '201': { description: 'Adjusted' }, '403': { description: 'Permission denied' } } },
    },
    '/production/boms': {
      get: { tags: ['Production'], summary: 'List active BOMs and component lines', responses: { '200': { description: 'BOMs' } } },
      post: { tags: ['Production'], summary: 'Create versioned BOM', responses: { '201': { description: 'Created' } } },
    },
    '/production/work-orders/{id}/reserve': {
      post: { tags: ['Production'], summary: 'Atomically reserve BOM materials with FOR UPDATE lock', responses: { '200': { description: 'Reserved' }, '409': { description: 'Material shortage' } } },
    },
    '/production/work-orders/{id}/complete': {
      post: { tags: ['Production'], summary: 'Consume materials, create batch, and queue QA inspection', responses: { '200': { description: 'Completed' } } },
    },
    '/production/batches/{id}/traceability': {
      get: { tags: ['Production'], summary: 'Full batch traceability timeline', responses: { '200': { description: 'Timeline' } } },
    },
    '/quality/inspections/{id}/record': {
      post: { tags: ['Quality'], summary: 'Record inspection pass/fail/hold', responses: { '200': { description: 'Recorded' } } },
    },
    '/quality/inspections/{id}/release': {
      post: { tags: ['Quality'], summary: 'Authorize release of passed/held batch', responses: { '200': { description: 'Released' } } },
    },
    '/dispatch': {
      post: { tags: ['Dispatch'], summary: 'Create dispatch (blocks quality-held/unreleased batches)', responses: { '201': { description: 'Dispatched' }, '409': { description: 'Blocked by quality hold' } } },
    },
    '/finance/invoices/{id}/pay': {
      post: { tags: ['Finance'], summary: 'Process simulated ACH payment within approval limit', responses: { '200': { description: 'Paid' } } },
    },
    '/integrations/webhooks/supplier': {
      post: { tags: ['Integrations'], summary: 'HMAC-SHA256 verified supplier webhook receiver', security: [], responses: { '200': { description: 'Accepted' }, '401': { description: 'Invalid HMAC' } } },
    },
    '/incidents/simulate': {
      post: { tags: ['Incidents'], summary: 'Trigger controlled manufacturing incident simulation', responses: { '201': { description: 'Simulated' } } },
    },
  },
};
