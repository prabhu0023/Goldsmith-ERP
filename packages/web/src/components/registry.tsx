import { PrototypeNotice, prototypeScreens } from '@prototype';
import type { ComponentType } from 'react';
import type { RouteId } from '../nav';
import { OwnerDecisions } from './home/OwnerDecisions';
import { JobTracker } from './jobs/JobTracker';
import { Wishes } from './marketing/Wishes';
import { OrderCopyPage } from './jobs/OrderCopyPage';
import { KarigarPortal } from './karigar/KarigarPortal';
import { LeadCreate } from './leads/LeadCreate';
import { LeadInbox } from './leads/LeadInbox';
import { LeadReview } from './leads/LeadReview';
import { MetalPoolPage } from './pool/MetalPoolPage';
import { OwnerClearMismatch } from './parcels/OwnerClearMismatch';
import { ParcelArrival } from './parcels/ParcelArrival';
import { ParcelMatch } from './parcels/ParcelMatch';
import { ParcelsList } from './parcels/ParcelsList';
import { QcCheck } from './parcels/QcCheck';
import { TagItem } from './parcels/TagItem';
import { Customers } from './people/Customers';
import { OnboardCustomer } from './people/OnboardCustomer';
import { Karigars } from './people/Karigars';
import { OnboardKarigar } from './people/OnboardKarigar';
import { OnboardStaff } from './people/OnboardStaff';
import { StaffDirectory } from './people/StaffDirectory';
import { EditApply } from './stock/EditApply';
import { EditPropose } from './stock/EditPropose';
import { ShowroomStock } from './stock/ShowroomStock';
import { StockOut } from './stock/StockOut';
import { SecurityLog } from './settings/SecurityLog';
import { ShopSettings } from './settings/ShopSettings';
import { NotWiredYet } from './shell/NotWiredYet';
import { useNavigation } from '../shell/navigation';
/**
 * `order-copy` (EP-19-S3): from a lead (a `leadId` param) it is still the prototype builder until
 * EP-30 wires the lead path; without a lead, or with a `designId` for a reorder, the wired screen.
 */
export function OrderCopyRoute() {
  const { route } = useNavigation();
  if (route.params?.leadId) {
    const Prototype = prototypeScreens['order-copy'] ?? NotWiredYet;
    return (
      <>
        <PrototypeNotice />
        <Prototype />
      </>
    );
  }
  return <OrderCopyPage />;
}
/** Screens that read the server (EP-08 S18). The rest run on the prototype store until their epic wires them. */
const wiredScreens: Partial<Record<RouteId, ComponentType>> = {
  customers: Customers,
  'customer-new': OnboardCustomer,
  'staff-directory': StaffDirectory,
  'staff-new': OnboardStaff,
  karigars: Karigars,
  'karigar-new': OnboardKarigar,
  security: SecurityLog,
  'shop-settings': ShopSettings,
  'metal-pool': MetalPoolPage,
  leads: LeadInbox,
  'lead-create': LeadCreate,
  'lead-review': LeadReview,
  'order-copy': OrderCopyRoute,
  'job-tracker': JobTracker,
  stock: ShowroomStock,
  'edit-propose': EditPropose,
  'edit-apply': EditApply,
  'stock-out': StockOut,
  parcels: ParcelsList,
  'parcel-arrival': ParcelArrival,
  'parcel-tag': TagItem,
  'parcel-qc': QcCheck,
  'k-jobs': KarigarPortal,
  'parcel-match': ParcelMatch,
  'parcel-clear': OwnerClearMismatch,
  wishes: Wishes,
  decisions: OwnerDecisions,
};
/** Whether a route runs on the prototype store (and shows the demo notice). */
export const isPrototypeRoute = (id: RouteId): boolean => !wiredScreens[id] && Boolean(prototypeScreens[id]);
/** Whether a route runs a wired screen (not the prototype and not the not-wired page). */
export const isWiredRoute = (id: RouteId): boolean => Boolean(wiredScreens[id]);
/** Route id -> screen: wired first, then the prototype seam, else the not-wired page. */
export const screenFor = (id: RouteId): ComponentType => wiredScreens[id] ?? prototypeScreens[id] ?? NotWiredYet;
