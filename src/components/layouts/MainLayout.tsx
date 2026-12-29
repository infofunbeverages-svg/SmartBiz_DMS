import NotificationBell from '../NotificationBell';
import ThemeToggle from '../ThemeToggle';
import ProfileAvatar from '../ProfileAvatar';
import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu, X, LayoutDashboard, Package, ShoppingCart, Truck,
  Users, Receipt, Power, QrCode, MapPin, CalendarDays, FileText, Boxes, Undo2, MessageSquareWarning, BarChart3, LogOut, Store, Settings, CreditCard,
  Building, Map, ChevronDown, Bell, User,
  Search, TrendingUp, Wallet, ClipboardList, Eye, Shield, UserCog, ArrowLeftRight, PackagePlus, Smartphone,
} from 'lucide-react';
import { useAuthStore } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import SubscriptionGate from '../SubscriptionGate';
import { UserRole } from '../../types/user';
import { getRoleLabel, isViewOnly } from '../../lib/permissions';
import Button from '../ui/Button';
import LanguageSwitcher from '../LanguageSwitcher';
import { useI18n } from '../../lib/i18n';
import { useSwitchState, switchCompany } from '../../lib/superAdmin';
import { usePendingApprovals } from '../../lib/approvals';


interface NavItemProps {
  to: string;
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick?: () => void;
  badge?: number;
}

const NavItem: React.FC<NavItemProps> = ({ to, icon, label, active, onClick, badge }) => (
  <li>
    <Link
      to={to}
      className={`flex items-center px-4 py-3 text-sm ${
        active ? 'bg-white/15 text-white shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'
      } rounded-xl transition-colors`}
      onClick={onClick}
    >
      <span className="mr-3">{icon}</span>
      <span className="flex-1">{label}</span>
      {!!badge && <span className="ml-2 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">{badge > 99 ? '99+' : badge}</span>}
    </Link>
  </li>
);

interface NavGroup {
  label: string;
  items: Array<{ to: string; icon: React.ReactNode; label: string; roles: UserRole[] }>;
}

const ALL_ROLES = Object.values(UserRole);

const MainLayout: React.FC = () => {
  const { t } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hiddenMenu, setHiddenMenu] = useState<string[]>([]);
  React.useEffect(() => { supabase.rpc('my_hidden_menu').then(({ data }) => setHiddenMenu((data as any) || [])); }, []);
  const location  = useLocation();
  const navigate  = useNavigate();
    const { user, logout, hasPermission, profileDebug } = useAuthStore();
  const sw = useSwitchState();
  const approvals = usePendingApprovals();
  const badgeFor = (to: string) => to === '/shop-approvals' ? approvals.shops : to === '/special-orders' ? approvals.special : to === '/return-requests' ? approvals.returns : to === '/sfa/route-request' ? approvals.routes : 0;

  const navGroups: NavGroup[] = [
    {
      label: 'General',
      items: [
        { to: '/dashboard',  icon: <LayoutDashboard size={20} />, label: 'Dashboard', roles: ALL_ROLES },
        { to: '/sales',      icon: <TrendingUp size={20} />,      label: 'Sales',     roles: ALL_ROLES },
        { to: '/inventory',  icon: <Package size={20} />,         label: 'Inventory',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN] },
        { to: '/orders',     icon: <ShoppingCart size={20} />,    label: 'Company Orders',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.SALES_REP] },
      ],
    },
    {
      label: 'Distribution',
      items: [
        { to: '/duty',       icon: <Power size={20} />,           label: 'Duty On/Off',
          roles: [UserRole.SALES_REP, UserRole.CASH_COLLECTOR, UserRole.AREA_SALES_MANAGER, UserRole.SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.SUPER_ADMIN] },
        { to: '/sfa',        icon: <ClipboardList size={20} />,  label: 'Sell (SFA)',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK] },
        { to: '/billing',    icon: <FileText size={20} />,        label: 'Billing',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.ACCOUNTANT] },
        { to: '/vehicle-loads', icon: <Truck size={20} />, label: 'Lorry Loading / Unloading',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER] },
        { to: '/deliveries', icon: <Truck size={20} />,         label: 'Deliveries & Print',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER] },
        { to: '/targets', icon: <TrendingUp size={20} />, label: 'Targets',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/sales-reports', icon: <BarChart3 size={20} />,   label: 'Sales Reports',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.ACCOUNTANT] },
        { to: '/complaints', icon: <MessageSquareWarning size={20} />, label: 'Complaints',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/returns',    icon: <Undo2 size={20} />,          label: 'Returns',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.ACCOUNTANT] },
        { to: '/grn', icon: <PackagePlus size={20} />, label: 'GRN (Goods Received)',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER] },
        { to: '/duty-review', icon: <ClipboardList size={20} />, label: 'Duty Review', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER] },
        { to: '/product-units', icon: <Receipt size={20} />, label: 'Product Units', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/report-centre', icon: <Truck size={20} />, label: 'Reports', roles: Object.values(UserRole).filter(r => r !== UserRole.SALES_REP) },
        { to: '/bms-sync', icon: <Truck size={20} />, label: 'BMS Integration', roles: [UserRole.SUPER_ADMIN] },
        { to: '/sms-settings', icon: <Truck size={20} />, label: 'SMS & Notifications', roles: [UserRole.SUPER_ADMIN] },
        { to: '/registers', icon: <Truck size={20} />, label: 'PO, Expiry, Schemes, GPS', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/sales-hub', icon: <FileText size={20} />, label: 'Orders & Bills', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.ACCOUNTANT] },
        { to: '/day-summary', icon: <Truck size={20} />, label: 'Day Summary', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK] },
        { to: '/loading-sheet', icon: <Truck size={20} />, label: 'Loading Sheet', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK] },
        { to: '/divisions', icon: <Users size={20} />, label: 'Divisions', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/duty-qr', icon: <Smartphone size={20} />, label: 'Duty QR', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER] },
        { to: '/app-devices', icon: <Smartphone size={20} />, label: 'App Devices',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER] },
        { to: '/agency-stock', icon: <Boxes size={20} />,        label: 'Agency Stock',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER] },
        { to: '/route-plans', icon: <CalendarDays size={20} />,    label: 'Route Plans',
          roles: [UserRole.SALES_REP, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN] },
        { to: '/visits',     icon: <MapPin size={20} />,          label: 'Shop Visits',
          roles: [UserRole.SALES_REP, UserRole.AREA_SALES_MANAGER, UserRole.SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.SUPER_ADMIN] },
        { to: '/shop-qr',    icon: <QrCode size={20} />,          label: 'Shop QR Codes',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER] },
        { to: '/bookings',   icon: <ClipboardList size={20} />,   label: 'Bookings',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.SALES_REP, UserRole.CASH_COLLECTOR] },
        { to: '/shops',      icon: <Store size={20} />,           label: 'Shops',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.SALES_REP] },
        { to: '/routes',     icon: <Map size={20} />,             label: 'Routes',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/transport',  icon: <Truck size={20} />,           label: 'Transport',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN] },
      ],
    },
    {
      label: 'Financial',
      items: [
        { to: '/accounts',   icon: <Wallet size={20} />,    label: 'Accounts',  roles: ALL_ROLES },
        { to: '/finance',    icon: <CreditCard size={20} />, label: 'Finance',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.AGENCY_OWNER] },
        { to: '/collections', icon: <Wallet size={20} />, label: 'Collections',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.CASH_COLLECTOR] },
        { to: '/profit-loss', icon: <TrendingUp size={20} />, label: 'Profit & Loss',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.AGENCY_OWNER] },
        { to: '/expense',    icon: <Receipt size={20} />,   label: 'Expense',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.ACCOUNTANT, UserRole.AGENCY_CLERK] },
      ],
    },
    {
      label: 'Administration',
      items: [
        { to: '/rep-expenses', icon: <Receipt size={20} />, label: 'Rep Expense Claims', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/rep-itinerary', icon: <ClipboardList size={20} />, label: 'Itinerary Plan', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/shop-approvals', icon: <Store size={20} />, label: 'Shop Approvals', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/hr',       icon: <Users size={20} />,    label: 'Human Resources',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/return-requests', icon: <Undo2 size={20} />, label: 'Return Requests',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/assets', icon: <Boxes size={20} />, label: 'Assets',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK] },
        { to: '/special-orders', icon: <ClipboardList size={20} />, label: 'Special Orders',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/sfa/route-request', icon: <Map size={20} />, label: 'Route Requests',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/survey-questions', icon: <ClipboardList size={20} />, label: 'Survey Questions',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/leave',    icon: <ClipboardList size={20} />, label: 'Leave',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/agencies', icon: <Building size={20} />, label: 'Agencies', roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
        { to: '/users',    icon: <User size={20} />,     label: 'Users',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER] },
        { to: '/reports',  icon: <FileText size={20} />, label: 'Reports',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.ACCOUNTANT, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER] },
        { to: '/settings', icon: <Settings size={20} />, label: 'Settings',
          roles: [UserRole.SUPER_ADMIN, UserRole.ADMIN] },
      ],
    },
  ];

  // Sales reps work from one SFA flow only (no separate Orders / Billing / Bookings menus)
  const R = [UserRole.SALES_REP];
  const repGroups: NavGroup[] = [{
    label: 'Sales (SFA)',
    items: [
      { to: '/sfa',           icon: <ClipboardList size={20} />, label: 'SFA Home',   roles: R },
      { to: '/sfa/orders',    icon: <ClipboardList size={20} />, label: 'My orders',  roles: R },
      { to: '/sfa/reminders', icon: <Bell size={20} />,          label: 'Reminders',  roles: R },
      { to: '/duty',          icon: <Power size={20} />,         label: 'Duty On/Off', roles: R },
      { to: '/returns',       icon: <Undo2 size={20} />,         label: 'Returns',    roles: R },
      { to: '/complaints',    icon: <MessageSquareWarning size={20} />, label: 'Complaints', roles: R },
      { to: '/route-plans',   icon: <CalendarDays size={20} />,  label: 'Route Plans', roles: R },
      { to: '/shops',         icon: <Store size={20} />,         label: 'Shops',      roles: R },
      { to: '/profile',       icon: <User size={20} />,          label: 'My profile', roles: R },
    ],
  }];
  const SUPER = [UserRole.SUPER_ADMIN];
  const superGroups: NavGroup[] = [{
    label: 'Super Admin',
    items: [
      { to: '/admin',                 icon: <Shield size={20} />,     label: 'Control Panel',    roles: SUPER },
      { to: '/admin/companies',       icon: <Building size={20} />,   label: 'Companies',        roles: SUPER },
      { to: '/admin/admins',          icon: <UserCog size={20} />,    label: 'Company Super Admins',   roles: SUPER },
      { to: '/admin/users',           icon: <User size={20} />,       label: 'User Management',  roles: SUPER },
      { to: '/admin/subscriptions',   icon: <CreditCard size={20} />, label: 'Subscriptions',    roles: SUPER },
      { to: '/admin/agencies',        icon: <Store size={20} />,      label: 'Agency Block / Unblock', roles: SUPER },
      { to: '/admin/bill-templates',  icon: <FileText size={20} />,   label: 'Bill Templates',   roles: SUPER },
      { to: '/admin/master-inventory',icon: <Package size={20} />,    label: 'Master Inventory', roles: SUPER },
    ],
  }];
  const isSuper = user?.role === UserRole.SUPER_ADMIN;
  // Menu is grouped by purpose: Inventory, Sales, Rep, Agency, Financial, Administration
  const GROUPING: [string, string[]][] = [
    ['General', ['/dashboard']],
    ['Inventory', ['/inventory', '/admin/master-inventory', '/product-units', '/grn', '/agency-stock', '/vehicle-loads', '/loading-sheet', '/day-summary', '/bms-sync', '/sms-settings', '/registers', '/report-centre', '/assets']],
    ['Sales', ['/sales-hub', '/sales', '/sales-reports', '/targets', '/sfa', '/orders', '/bookings', '/special-orders', '/billing', '/deliveries', '/returns', '/return-requests', '/complaints', '/shops', '/shop-approvals', '/shop-qr', '/routes', '/route-plans', '/transport']],
    ['Rep', ['/duty', '/duty-review', '/duty-qr', '/visits', '/rep-itinerary', '/rep-expenses', '/sfa/route-request', '/leave']],
    ['Agency', ['/agencies', '/admin/agencies', '/app-devices', '/users']],
    ['Financial', ['/accounts', '/finance', '/collections', '/profit-loss', '/expense']],
    ['Administration', ['/divisions', '/hr', '/survey-questions', '/reports', '/settings']],
  ];
  const allItems = [...superGroups, ...navGroups].flatMap(g => g.items);
  const used = new Set<string>();
  const grouped: NavGroup[] = GROUPING.map(([label, paths]) => ({
    label,
    items: paths.map(p => allItems.find(i => i.to === p)).filter((i): i is NavGroup['items'][number] => !!i && !used.has(i.to)).map(i => { used.add(i.to); return i; }),
  })).filter(g => g.items.length);
  const leftover = allItems.filter(i => !used.has(i.to));
  if (leftover.length) grouped.unshift({ label: 'Super Admin', items: leftover });
  const visibleGroups = user?.role === UserRole.SALES_REP ? repGroups : grouped;

  const handleLogout = () => { logout(); navigate('/login'); };

  if (!user) return <Outlet />;
    if (profileDebug) {
    return (
      <div style={{ padding: 20, background: '#fee', color: '#900', fontFamily: 'monospace', fontSize: 14 }}>
        PROFILE DEBUG: {profileDebug}
      </div>
    );
    }

  const viewOnly = isViewOnly(user);

  return (
    <div className="flex h-screen bg-slate-100">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-gradient-to-b from-[#162f55] to-[#0a1730] text-white transition-transform duration-300 ease-in-out transform ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0 lg:static lg:z-auto`}>
        <div className="flex items-center justify-between h-16 px-4 border-b border-white/10">
          <Link to="/dashboard" className="flex items-center">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 flex items-center justify-center"><Package className="h-5 w-5 text-white" /></div>
            <span className="ml-2 text-xl font-bold">Smartbiz DMS</span>
          </Link>
          <button className="p-1 rounded-md lg:hidden hover:bg-white/10" onClick={() => setSidebarOpen(false)}>
            <X size={24} />
          </button>
        </div>

        <div className="py-4">
          <div className="overflow-y-auto max-h-[calc(100vh-200px)] sidebar-scroll">
            <style>{`.sidebar-scroll { scrollbar-width: thin; scrollbar-color: #4b5563 rgba(30,64,175,0.1); } .sidebar-scroll::-webkit-scrollbar { width: 6px; } .sidebar-scroll::-webkit-scrollbar-track { background: rgba(30,64,175,0.1); } .sidebar-scroll::-webkit-scrollbar-thumb { background: #4b5563; border-radius: 3px; }`}</style>
            <nav className="px-2 space-y-6">
              {visibleGroups.map((group, gi) => {
                const filtered = group.items.filter(item => hasPermission(item.roles) && !hiddenMenu.includes(item.to)
                  && !(user?.role !== UserRole.SALES_REP && ['/bookings', '/deliveries', '/billing', '/day-summary', '/loading-sheet', '/sfa', '/sales', '/sales-reports', '/reports'].includes(item.to)));
                if (!filtered.length) return null;
                return (
                  <div key={gi}>
                    <h3 className="px-4 mb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">{t(group.label)}</h3>
                    <ul className="space-y-1">
                      {filtered.map((item, ii) => (
                        <NavItem key={ii} to={item.to} icon={item.icon} label={t(item.label)}
                          active={item.to === '/admin' ? location.pathname === '/admin' : location.pathname.startsWith(item.to)} onClick={() => setSidebarOpen(false)} badge={badgeFor(item.to)} />
                      ))}
                    </ul>
                  </div>
                );
              })}
              <div>
                <h3 className="px-4 mb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">{t('Account')}</h3>
                <ul className="space-y-1">
                  <NavItem to="#" icon={<LogOut size={20} />} label={t('Logout')} active={false} onClick={handleLogout} />
                </ul>
              </div>
            </nav>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white shadow-sm z-10">
          <div className="px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-16">
              <div className="flex items-center">
                <button className="p-2 rounded-md text-gray-500 lg:hidden" onClick={() => setSidebarOpen(true)}>
                  <Menu size={24} />
                </button>
                <div className="relative ml-4 lg:ml-0 hidden sm:block">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Search className="h-5 w-5 text-gray-400" />
                  </div>
                  <input type="text" placeholder={t('Search...')} className="block w-full bg-gray-100 border border-transparent rounded-xl py-2.5 pl-10 pr-3 text-sm placeholder-gray-500 focus:outline-none focus:bg-white focus:border-blue-300" />
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <LanguageSwitcher />
                <ThemeToggle />
                <NotificationBell approvals={approvals} />
                <div className="flex items-center">
                  <ProfileAvatar />
                  <div className="ml-2 hidden sm:block">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-700">{user.name}</span>
                      {/* View Only badge — kalin Phase 0 design document eke specify kara thiyena amber badge */}
                      {viewOnly && (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                          <Eye size={11} />
                          {t('View Only')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">{getRoleLabel(user.role)}</p>
                  </div>
                  <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-auto bg-slate-100 p-4 sm:p-6 lg:p-8">
          {isSuper && sw.switched && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm border bg-amber-50 text-amber-800 border-amber-200">
              <span>Support view: <b>{sw.companyName || 'company'}</b>. Everything you open belongs to this company.</span>
              <button onClick={() => switchCompany(null).catch(e => alert(e.message))} className="shrink-0 h-9 px-3 rounded-lg bg-amber-600 text-white font-semibold flex items-center gap-1"><ArrowLeftRight size={15} /> Back to Control Panel</button>
            </div>
          )}
          <SubscriptionGate onLogout={handleLogout}>
            <Outlet />
          </SubscriptionGate>
        </main>

        <footer className="bg-white border-t border-gray-200 py-4 px-4 sm:px-6 lg:px-8">
          <div className="text-center text-sm text-gray-500">
            <p>{t('All rights reserved Smartbiz DMS 2026')} <span className="mx-2 text-gray-300">|</span> <Link to="/terms" className="hover:text-blue-700">{t('Terms & conditions')}</Link> <span className="mx-2 text-gray-300">|</span> <Link to="/privacy" className="hover:text-blue-700">{t('Privacy Policy')}</Link> <span className="mx-2 text-gray-300">|</span> <span className="text-gray-400">{t('Build 64 · Dec 2026')}</span></p>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default MainLayout;
