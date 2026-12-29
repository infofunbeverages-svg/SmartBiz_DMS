import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import MainLayout from './components/layouts/MainLayout';
import AuthLayout from './components/layouts/AuthLayout';
import Login from './pages/auth/Login';
import Dashboard from './pages/Dashboard';
import HRDashboard from './pages/hr/Dashboard';
import TransportDashboard from './pages/transport/Dashboard';
import ExpenseDashboard from './pages/expense/Dashboard';
import RepItinerary from './pages/expense/RepItinerary';
import RepExpenseReport from './pages/expense/RepExpenseReport';
import InventoryDashboard from './pages/inventory/Dashboard';
import ShopsDashboard from './pages/shops/Dashboard';
import RoutesDashboard from './pages/routes/Dashboard';
import UsersDashboard from './pages/users/Dashboard';
import FinanceDashboard from './pages/finance/Dashboard';
import SalesDashboard from './pages/sales/Dashboard';
import AccountsDashboard from './pages/accounts/Dashboard';
import AdminDashboard from './pages/admin/Dashboard';
import CompanyManagement from './pages/admin/CompanyManagement';
import BillTemplates from './pages/admin/BillTemplates';
import SubscriptionManagement from './pages/admin/SubscriptionManagement';
import AgencyManagement from './pages/admin/AgencyManagement';
import UserManagement from './pages/admin/UserManagement';
import AgencyControl from './pages/admin/AgencyControl';
import ShopApprovals from './pages/shops/ShopApprovals';
import Grn from './pages/inventory/Grn';
import AppDevices from './pages/admin/AppDevices';
import DutyReview from './pages/duty/DutyReview';
import DutyQr from './pages/duty/DutyQr';
import Divisions from './pages/admin/Divisions';
import CompanyOrders from './pages/orders/CompanyOrders';
import LoadingSheet from './pages/transport/LoadingSheet';
import ReportCentre from './pages/reports/ReportCentre';
import Registers from './pages/reports/Registers';
import SmsSettings from './pages/admin/SmsSettings';
import BmsSync from './pages/admin/BmsSync';
import SalesHub from './pages/hub/SalesHub';
import DaySummary from './pages/transport/DaySummary';
import ProductUnits from './pages/admin/ProductUnits';
import VehicleLoads from './pages/transport/VehicleLoads';
import VehicleLoadDetail from './pages/transport/VehicleLoadDetail';
import CompanyAdmins from './pages/admin/CompanyAdmins';
import InventoryMaster from './pages/admin/InventoryMaster';
import PrivacyPolicy from './pages/legal/PrivacyPolicy';
import Terms from './pages/legal/Terms';
import SalesReports from './pages/salesreports/SalesReports';
import ProfitLoss from './pages/reports/ProfitLoss';
import Collections from './pages/collections/Collections';
import Targets from './pages/targets/Targets';
import Leave from './pages/leave/Leave';
import Complaints from './pages/complaints/Complaints';
import MasterLists from './pages/settings/MasterLists';
import Returns from './pages/returns/Returns';
import Billing from './pages/billing/Billing';
import Deliveries from './pages/billing/Deliveries';
import MyOrders from './pages/sfa/MyOrders';
import AgencyStock from './pages/billing/AgencyStock';
import RoutePlans from './pages/routeplans/RoutePlans';
import ShopVisits from './pages/visits/ShopVisits';
import ShopQrCodes from './pages/shopqr/ShopQrCodes';
import DutyOnOff from './pages/duty/DutyOnOff';
import SettingsDashboard from './pages/settings/Dashboard';

// Phase 0-5 new pages
import BookingDashboard from './pages/bookings/Dashboard';
import VanDashboard from './pages/sales/VanDashboard';
import ApprovalDashboard from './pages/approvals/Dashboard';
import GPSDashboard from './pages/gps/Dashboard';
import ManagerMapView from './pages/gps/ManagerMapView';
import POSDashboard from './pages/pos/Dashboard';
import ReportsDashboard from './pages/reports/Dashboard';
import RouteOptimization from './pages/routes/RouteOptimization';

import SfaHome from './pages/sfa/SfaHome';
import MyProfile from './pages/profile/MyProfile';
import ShopMenu from './pages/sfa/ShopMenu';
import ShopAudit from './pages/sfa/ShopAudit';
import CustomerInfo from './pages/sfa/CustomerInfo';
import OrderType from './pages/sfa/OrderType';
import SpecialOrders from './pages/bookings/SpecialOrders';
import ReturnRequest from './pages/sfa/ReturnRequest';
import ReturnRequests from './pages/returns/ReturnRequests';
import Assets from './pages/assets/Assets';
import AssetEye from './pages/sfa/AssetEye';
import { SfaMore, ReportTree, RepProducts, RepCustomers, NotificationSettings, UserGuide } from './pages/sfa/SfaMore';
import RouteRequest from './pages/sfa/RouteRequest';
import RepSummary from './pages/sfa/RepSummary';
import SurveyQuestions from './pages/admin/SurveyQuestions';
import Reminders from './pages/sfa/Reminders';
import ReminderWatcher from './components/ReminderWatcher';
import { AutoLogout } from './lib/autoLogout';
import { useAuthStore } from './lib/auth';
import { UserRole } from './types';

const LoadingSpinner = () => {
  const [slow, setSlow] = React.useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 7000); return () => clearTimeout(t); }, []);
  const reset = () => {
    try { Object.keys(localStorage).filter(k => k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); sessionStorage.clear(); } catch { /* ignore */ }
    window.location.href = '/login';
  };
  return (
    <div className="flex items-center justify-center h-screen">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto" />
        <p className="mt-4 text-gray-600">Loading...</p>
        {slow && (
          <div className="mt-4">
            <p className="text-sm text-gray-500 mb-2">Taking too long?</p>
            <button onClick={reset} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">Reset session &amp; go to login</button>
          </div>
        )}
      </div>
    </div>
  );
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, checkSession } = useAuthStore();
  useEffect(() => { checkSession(); }, [checkSession]);
  // only block the screen on the very first check; later re-checks must never unmount the page
  if (isLoading && !isAuthenticated) return <LoadingSpinner />;
  if (!isAuthenticated) return <Navigate to="/login" />;
  return <><AutoLogout /><ReminderWatcher />{children}</>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // ProtectedRoute already verified the session; calling checkSession here caused an endless "Loading..." loop.
  const { user } = useAuthStore();
  if (user?.role !== UserRole.SUPER_ADMIN) return <Navigate to="/dashboard" />;
  return <>{children}</>;
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true }}>
      <Routes>
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<Terms />} />
        {/* Auth */}
        <Route path="/" element={<AuthLayout />}>
          <Route index element={<Navigate to="/login" />} />
          <Route path="login" element={<Login />} />
        </Route>

        {/* Protected */}
        <Route path="/" element={<ProtectedRoute><MainLayout /></ProtectedRoute>}>
          <Route path="dashboard"   element={<Dashboard />} />
          <Route path="sales/*"     element={<SalesDashboard />} />
          <Route path="van/*"       element={<VanDashboard />} />
          <Route path="inventory"   element={<InventoryDashboard />} />
          <Route path="orders"       element={<CompanyOrders />} />
          <Route path="agencies/*"  element={<Navigate to="/admin/agencies" replace />} />
          <Route path="shops/*"     element={<ShopsDashboard />} />
          <Route path="routes/*"    element={<RoutesDashboard />} />
          <Route path="transport"   element={<TransportDashboard />} />
          <Route path="hr/*"        element={<HRDashboard />} />
          <Route path="expense"     element={<ExpenseDashboard />} />
          <Route path="rep-itinerary" element={<RepItinerary />} />
          <Route path="rep-expenses" element={<RepExpenseReport />} />
          <Route path="users/*"     element={<UsersDashboard />} />
          <Route path="agencies"    element={<AgencyManagement />} />
          <Route path="shop-approvals" element={<ShopApprovals />} />
          <Route path="grn"            element={<Grn />} />
          <Route path="duty-review"    element={<DutyReview />} />
          <Route path="product-units"  element={<ProductUnits />} />
          <Route path="loading-sheet"  element={<LoadingSheet />} />
          <Route path="report-centre" element={<ReportCentre />} />
          <Route path="registers" element={<Registers />} />
          <Route path="sms-settings" element={<SmsSettings />} />
          <Route path="bms-sync" element={<BmsSync />} />
          <Route path="sales-hub/*" element={<SalesHub />} />
          <Route path="day-summary" element={<DaySummary />} />
          <Route path="divisions"      element={<Divisions />} />
          <Route path="duty-qr"        element={<DutyQr />} />
          <Route path="app-devices"    element={<AppDevices />} />
          <Route path="vehicle-loads"  element={<VehicleLoads />} />
          <Route path="vehicle-loads/:id" element={<VehicleLoadDetail />} />
          <Route path="finance/*"   element={<FinanceDashboard />} />
          <Route path="accounts/*"  element={<AccountsDashboard />} />

          {/* Phase 1 — Bookings + Lorry Loading Sheet */}
          <Route path="bookings/*"  element={<BookingDashboard />} />

          {/* Phase 3 — Approvals + GPS */}
          <Route path="approvals"        element={<ApprovalDashboard />} />
          <Route path="gps"              element={<GPSDashboard />} />
          <Route path="gps/manager"      element={<ManagerMapView />} />

          {/* Phase 4 — Reports */}
          <Route path="sales-reports" element={<SalesReports />} />
          <Route path="profit-loss" element={<ProfitLoss />} />
          <Route path="collections" element={<Collections />} />
          <Route path="targets" element={<Targets />} />
          <Route path="leave" element={<Leave />} />
          <Route path="complaints"    element={<Complaints />} />
          <Route path="master-lists"  element={<MasterLists />} />
          <Route path="returns"       element={<Returns />} />
          <Route path="billing"       element={<Billing />} />
          <Route path="deliveries"    element={<Deliveries />} />
          <Route path="sfa/orders"    element={<MyOrders />} />
          <Route path="agency-stock"  element={<AgencyStock />} />
          <Route path="route-plans"   element={<RoutePlans />} />
          <Route path="visits"        element={<ShopVisits />} />
          <Route path="sfa"           element={<SfaHome page="HOME" />} />
          <Route path="sfa/shops"      element={<SfaHome page="SHOPS" />} />
          <Route path="profile"        element={<MyProfile />} />
          <Route path="sfa/shop/:id"  element={<ShopMenu />} />
          <Route path="sfa/audit/:kind" element={<ShopAudit />} />
          <Route path="sfa/shop/:id/info" element={<CustomerInfo />} />
          <Route path="sfa/shop/:id/order" element={<OrderType />} />
          <Route path="special-orders" element={<SpecialOrders />} />
          <Route path="sfa/return-request" element={<ReturnRequest />} />
          <Route path="return-requests" element={<ReturnRequests />} />
          <Route path="assets" element={<Assets />} />
          <Route path="sfa/assets" element={<AssetEye />} />
          <Route path="sfa/more" element={<SfaMore />} />
          <Route path="sfa/reports" element={<ReportTree />} />
          <Route path="sfa/products" element={<RepProducts />} />
          <Route path="sfa/customers" element={<RepCustomers />} />
          <Route path="sfa/notifications" element={<NotificationSettings />} />
          <Route path="sfa/guide" element={<UserGuide />} />
          <Route path="sfa/route-request" element={<RouteRequest />} />
          <Route path="sfa/summary"   element={<RepSummary />} />
          <Route path="survey-questions" element={<SurveyQuestions />} />
          <Route path="sfa/reminders" element={<Reminders />} />
          <Route path="shop-qr"       element={<ShopQrCodes />} />
          <Route path="duty"          element={<DutyOnOff />} />
          <Route path="settings"      element={<SettingsDashboard />} />
          <Route path="reports/*"        element={<ReportsDashboard />} />

          {/* Phase 5 — POS + Route Optimization */}
          <Route path="pos"              element={<POSDashboard />} />
          <Route path="routes/optimize"  element={<RouteOptimization />} />

          {/* Admin — SUPER_ADMIN only */}
          <Route path="admin" element={<AdminRoute><Outlet /></AdminRoute>}>
            <Route index             element={<AdminDashboard />} />
            <Route path="agencies"   element={<AgencyControl />} />
            <Route path="admins"     element={<CompanyAdmins />} />
            <Route path="users"      element={<UserManagement />} />
            <Route path="companies"  element={<CompanyManagement />} />
            <Route path="bill-templates" element={<BillTemplates />} />
            <Route path="subscriptions" element={<SubscriptionManagement />} />
            <Route path="master-inventory" element={<InventoryMaster />} />
          </Route>
        </Route>

        <Route path="*" element={<div className="flex items-center justify-center h-screen text-gray-500">Page Not Found</div>} />
      </Routes>
    </Router>
  );
}

export default App;
