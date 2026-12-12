import type { AdminIdentity } from '../../lib/adminApi';

/**
 * Every area of the staff console, what it is for, and who may open it.
 *
 * One table instead of a tab list in the shell, a section map in the rail and
 * titles in the header: add an area here and the rail, the drawer and the page
 * header all pick it up. The server enforces the same permission matrix on
 * every request (api/src/lib/adminPermissions.ts); hiding an area here only
 * spares a role a screen that would answer 403.
 */
export type Tab =
  | 'orders'
  | 'inventory'
  | 'catalogue'
  | 'promotions'
  | 'suppliers'
  | 'purchaseOrders'
  | 'analytics'
  | 'customers'
  | 'activity'
  | 'people'
  | 'markets'
  | 'admins';

export type SectionKey = 'fulfilment' | 'shelf' | 'buying' | 'insight' | 'setup';

export const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: 'fulfilment', label: 'Today' },
  { key: 'shelf', label: 'Shelf' },
  { key: 'buying', label: 'Buying' },
  { key: 'insight', label: 'Books' },
  { key: 'setup', label: 'Setup' },
];

type Gate = (admin: AdminIdentity) => boolean;

const anyone: Gate = () => true;
const runsShop: Gate = (admin) => admin.role !== 'staff';
const ownsAccounts: Gate = (admin) => admin.role === 'super' || admin.role === 'owner';
const isPlatformSuper: Gate = (admin) => admin.role === 'super' && admin.marketId == null;

export const TABS: {
  value: Tab;
  label: string;
  section: SectionKey;
  description: string;
  visible: Gate;
}[] = [
  {
    value: 'orders',
    label: 'Orders',
    section: 'fulfilment',
    description: 'Confirm the goods, take the money, name a deliverer and move each basket out of the door.',
    visible: anyone,
  },
  {
    value: 'inventory',
    label: 'Stock',
    section: 'fulfilment',
    description: 'What is running low, the ledger of every movement, and adjustments with a reason.',
    visible: runsShop,
  },
  {
    value: 'catalogue',
    label: 'Catalogue',
    section: 'shelf',
    description: 'What the shop shows: prices, descriptions, photos and what is on or off the shelf.',
    visible: runsShop,
  },
  {
    value: 'promotions',
    label: 'Promo codes',
    section: 'shelf',
    description: 'Discount codes, their limits, and how often they have been used.',
    visible: runsShop,
  },
  {
    value: 'suppliers',
    label: 'Suppliers',
    section: 'buying',
    description: 'The farms and traders this market buys from.',
    visible: runsShop,
  },
  {
    value: 'purchaseOrders',
    label: 'Purchase orders',
    section: 'buying',
    description: 'Stock ordered from suppliers. Receiving one adds its goods to the shelf through the ledger.',
    visible: runsShop,
  },
  {
    value: 'analytics',
    label: 'Sales',
    section: 'insight',
    description: 'Money in, money owed, what sells and where it goes.',
    visible: runsShop,
  },
  {
    value: 'customers',
    label: 'Customers',
    section: 'insight',
    description: 'Everyone with an account, what they have ordered and what they have spent.',
    visible: anyone,
  },
  {
    value: 'activity',
    label: 'Activity',
    section: 'insight',
    description: 'Who changed what, and when. Every staff write lands here.',
    visible: runsShop,
  },
  {
    value: 'people',
    label: 'People',
    section: 'setup',
    description: 'Deliverers, pickers, traders and drivers. A roster, not logins.',
    visible: runsShop,
  },
  {
    value: 'markets',
    label: 'Markets',
    section: 'setup',
    description: 'Every market on the platform. Each keeps its own shelf, orders, staff and roster.',
    visible: isPlatformSuper,
  },
  {
    value: 'admins',
    label: 'Staff accounts',
    section: 'setup',
    description: 'Who can sign in to this console, with which role, in which market.',
    visible: ownsAccounts,
  },
];

export function tabsFor(admin: AdminIdentity) {
  return TABS.filter((tab) => tab.visible(admin));
}

export const ROLE_LABELS: Record<AdminIdentity['role'], string> = {
  super: 'Super admin',
  owner: 'Market owner',
  manager: 'Manager',
  staff: 'Shop assistant',
};
