import { prototypeScreens } from '@prototype';
import type { ComponentType } from 'react';
import type { RouteId } from '../nav';
import { ApprovalMemo } from './approvals/ApprovalMemo';
import { ApprovalNew } from './approvals/ApprovalNew';
import { ApprovalPrint } from './approvals/ApprovalPrint';
import { ApprovalsList } from './approvals/ApprovalsList';
import { EstimateNew } from './estimates/EstimateNew';
import { EstimatePrint } from './estimates/EstimatePrint';
import { EstimatesList } from './estimates/EstimatesList';
import { EstimateView } from './estimates/EstimateView';
import { OwnerDecisions } from './home/OwnerDecisions';
import { StaffToday } from './home/StaffToday';
import { JobTracker } from './jobs/JobTracker';
import { Broadcast } from './marketing/Broadcast';
import { CatalogueShare } from './marketing/CatalogueShare';
import { Wishes } from './marketing/Wishes';
import { OrderCopyPage } from './jobs/OrderCopyPage';
import { KarigarPortal } from './karigar/KarigarPortal';
import { LeadConvert } from './leads/LeadConvert';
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
import { ScrapDecision } from './stock/ScrapDecision';
import { ShowroomStock } from './stock/ShowroomStock';
import { StockOut } from './stock/StockOut';
import { Sets } from './sets/Sets';
import { PieceCategories } from './reference/PieceCategories';
import { ScalesRules } from './settings/ScalesRules';
import { SecurityLog } from './settings/SecurityLog';
import { ShopSettings } from './settings/ShopSettings';
import { NotWiredYet } from './shell/NotWiredYet';
/** Screens that read the server (EP-08 S18). The rest run on the prototype store until their epic wires them. */
const wiredScreens: Partial<Record<RouteId, ComponentType>> = {
  today: StaffToday,
  customers: Customers,
  'customer-new': OnboardCustomer,
  'staff-directory': StaffDirectory,
  'staff-new': OnboardStaff,
  karigars: Karigars,
  'karigar-new': OnboardKarigar,
  security: SecurityLog,
  'shop-settings': ShopSettings,
  scales: ScalesRules,
  'piece-categories': PieceCategories,
  'metal-pool': MetalPoolPage,
  leads: LeadInbox,
  'lead-create': LeadCreate,
  'lead-review': LeadReview,
  'lead-convert': LeadConvert,
  'order-copy': OrderCopyPage,
  'job-tracker': JobTracker,
  stock: ShowroomStock,
  'edit-propose': EditPropose,
  'edit-apply': EditApply,
  'scrap-decision': ScrapDecision,
  'stock-out': StockOut,
  'on-approval': ApprovalsList,
  'approval-new': ApprovalNew,
  'approval-memo': ApprovalMemo,
  'approval-print': ApprovalPrint,
  estimates: EstimatesList,
  'estimate-new': EstimateNew,
  'estimate-view': EstimateView,
  'estimate-print': EstimatePrint,
  sets: Sets,
  parcels: ParcelsList,
  'parcel-arrival': ParcelArrival,
  'parcel-tag': TagItem,
  'parcel-qc': QcCheck,
  'k-jobs': KarigarPortal,
  'parcel-match': ParcelMatch,
  'parcel-clear': OwnerClearMismatch,
  wishes: Wishes,
  broadcast: Broadcast,
  catalogue: CatalogueShare,
  decisions: OwnerDecisions,
};
/** Whether a route runs on the prototype store (and shows the demo notice). */
export const isPrototypeRoute = (id: RouteId): boolean => !wiredScreens[id] && Boolean(prototypeScreens[id]);
/** Whether a route runs a wired screen (not the prototype and not the not-wired page). */
export const isWiredRoute = (id: RouteId): boolean => Boolean(wiredScreens[id]);
/** Route id -> screen: wired first, then the prototype seam, else the not-wired page. */
export const screenFor = (id: RouteId): ComponentType => wiredScreens[id] ?? prototypeScreens[id] ?? NotWiredYet;
