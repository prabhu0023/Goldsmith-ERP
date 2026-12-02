/**
 * Every screen id of the web app (one per route), shared so the api can validate the route a
 * client error report or screen timing names (EP-37-S3, S8). The web's `RouteId` is this union.
 */
export const CLIENT_ROUTE_IDS = [
  'today',
  'decisions',
  'leads',
  'lead-review',
  'lead-create',
  'lead-convert',
  'order-copy',
  'stock',
  'metal-pool',
  'stock-out',
  'edit-propose',
  'edit-apply',
  'scrap-decision',
  'parcels',
  'parcel-arrival',
  'parcel-tag',
  'parcel-qc',
  'parcel-match',
  'parcel-clear',
  'customers',
  'customer-new',
  'karigars',
  'karigar-new',
  'staff-directory',
  'staff-new',
  'scales',
  'security',
  'shop-settings',
  'wishes',
  'broadcast',
  'catalogue',
  'k-jobs',
] as const;
export type ClientRouteId = (typeof CLIENT_ROUTE_IDS)[number];
