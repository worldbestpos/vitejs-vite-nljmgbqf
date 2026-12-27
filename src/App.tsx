
import './App.css';

import { useEffect, useState, type FormEvent, type CSSProperties } from 'react';
import WholesaleManager from './WholesaleManager';
import CustomersManager from './CustomersManager';
import InventoryManager from './InventoryManager';
import WarehouseManager from './WarehouseManager';
import BagSerialManager from './BagSerialManager';
import ExpensesManager from './ExpensesManager';
import WholesaleQuotes from './WholesaleQuotes';
import ReportsManager from './ReportsManager';
import SuppliersPurchases from './SuppliersPurchases';
import ProductManager from './ProductManager';
import SalesManager from './SalesManager';
import WholesaleOrders from './WholesaleOrders';
import PlatformOwnerDashboard from './PlatformOwnerDashboard';
import ShopProfileSettings from './ShopProfileSettings';
import OwnerDeleteCenter from './OwnerDeleteCenter';
import ShopStaffManager from './ShopStaffManager';
import StaffEarningsManager, { StaffNotificationBell } from './StaffEarningsManager';
import StaffAttendanceManager from './StaffAttendanceManager';
import OwnerControlCenter, { OwnerNotificationBell } from './OwnerControlCenter';
import { supabase } from './supabase';
import { useLanguage } from './i18n';

type Workspace = {
  companyId: string;
  companyName: string;
  logoUrl: string | null;
  currency: string;
  defaultLanguage: 'en' | 'ne';
  branchId: string;
  branchName: string;
  role: string;
  permissions: string[];
};

type Counts = {
  products: number;
  categories: number;
  sales: number;
  customers: number;
};

type ThemeMode = 'light' | 'dark';
type FontChoice = 'Inter' | 'Roboto' | 'Poppins' | 'Arial';

type TranslationKey = Parameters<
  ReturnType<typeof useLanguage>['t']
>[0];


const menu = [
  { name: 'Dashboard', icon: '⌂', group: 'OVERVIEW' },
  { name: 'Owner Control Center', icon: '✦', group: 'OVERVIEW' },
  { name: 'Deleted Items', icon: '🗑', group: 'SYSTEM' },
  { name: 'Products', icon: '▣', group: 'MANAGEMENT' },
  { name: 'Categories', icon: '▦', group: 'MANAGEMENT' },
  { name: 'Inventory', icon: '▤', group: 'MANAGEMENT' },
  { name: 'Warehouse & Imports', icon: '🚚', group: 'MANAGEMENT' },
  { name: 'Bag Barcodes', icon: '▥', group: 'MANAGEMENT' },
  { name: 'Sales', icon: '↗', group: 'TRANSACTIONS' },
  { name: 'Quotes', icon: '📄', group: 'TRANSACTIONS' },
  { name: 'Sales Orders', icon: '📦', group: 'TRANSACTIONS' },
  { name: 'Purchases', icon: '↙', group: 'TRANSACTIONS' },
  { name: 'Customers', icon: '♙', group: 'PEOPLE' },
  { name: 'Suppliers', icon: '♧', group: 'PEOPLE' },
  { name: 'Expenses', icon: '₹', group: 'FINANCE' },
  { name: 'Reports', icon: '▥', group: 'FINANCE' },
  { name: 'Business Management', icon: '🏢', group: 'SYSTEM' },
  { name: 'Shop Profile', icon: '🏪', group: 'SYSTEM' },
  { name: 'Staff & Permissions', icon: '♙', group: 'SYSTEM' },
  { name: 'Staff Earnings', icon: '₹', group: 'FINANCE' },
  { name: 'Attendance', icon: '◷', group: 'PEOPLE' },
  { name: 'Settings', icon: '⚙', group: 'SYSTEM' },
];


const accents = [
  { name: 'Violet', value: '#7655E8' },
  { name: 'Blue', value: '#3478F6' },
  { name: 'Pink', value: '#E84F9A' },
  { name: 'Teal', value: '#0C9B91' },
  { name: 'Orange', value: '#E58A35' },
  { name: 'Gold', value: '#B88A36' },
];

const groupTranslationKeys: Record<string, TranslationKey> = {
  OVERVIEW: 'overviewGroup',
  MANAGEMENT: 'management',
  TRANSACTIONS: 'transactions',
  PEOPLE: 'people',
  FINANCE: 'finance',
  SYSTEM: 'system',
};

function canAccessMenuItem(name: string, role: string, permissions: string[]) {
  if (name === 'Owner Control Center' || name === 'Deleted Items') return role === 'owner';
  if (role === 'owner' || name === 'Dashboard') return true;
  const required: Record<string, string[]> = {
    Products: ['products.manage'], Categories: ['products.manage'],
    Inventory: ['inventory.manage'], 'Warehouse & Imports': ['inventory.manage', 'purchases.manage'], 'Bag Barcodes': ['inventory.manage'], Sales: ['sales.create', 'sales.manage'],
    Quotes: ['sales.create', 'sales.manage'], 'Sales Orders': ['sales.create', 'sales.manage'],
    Purchases: ['purchases.manage'], Customers: ['customers.manage'],
    Suppliers: ['suppliers.manage'], Expenses: ['expenses.manage', 'expenses.submit'],
    Reports: ['reports.view'], 'Business Management': ['sales.create', 'sales.manage'],
    'Shop Profile': ['settings.manage'], Settings: ['settings.manage'],
    'Staff & Permissions': [],
    'Staff Earnings': [],
    Attendance: ['attendance.view', 'attendance.manage'],
  };
  return (required[name] ?? []).some(permission => permissions.includes(permission));
}

export default function App() {
  const { t, setLanguage } = useLanguage();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [isPlatformOwner, setIsPlatformOwner] = useState(false);

  const [workspace, setWorkspace] = useState<Workspace | null>(null);

  const [counts, setCounts] = useState<Counts>({
    products: 0,
    categories: 0,
    sales: 0,
    customers: 0,
  });

  const [page, setPage] = useState(() => {
    try { return sessionStorage.getItem('ladybug-active-page') || 'Dashboard'; }
    catch { return 'Dashboard'; }
  });
  const [pageHistory, setPageHistory] = useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem('ladybug-page-history') || '[]') as string[]; }
    catch { return []; }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function navigateToPage(nextPage: string) {
    if (nextPage === page) { setMobileMenuOpen(false); return; }
    setPageHistory(current => [...current, page]);
    setPage(nextPage);
    setMobileMenuOpen(false);
  }

  function goBack() {
    const previous = pageHistory[pageHistory.length - 1] || 'Dashboard';
    setPageHistory(current => current.slice(0, -1));
    setPage(previous);
  }

  useEffect(() => {
    try {
      sessionStorage.setItem('ladybug-active-page', page);
      sessionStorage.setItem('ladybug-page-history', JSON.stringify(pageHistory));
    } catch { /* Session storage may be unavailable in restricted browser modes. */ }
  }, [page, pageHistory]);

const [layoutMode, setLayoutMode] = useState<'auto' | 'mobile' | 'desktop'>(
  () => (localStorage.getItem('drg-layout') as 'auto' | 'mobile' | 'desktop') || 'auto'
);

useEffect(() => {
  localStorage.setItem('drg-layout', layoutMode);
}, [layoutMode]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);

  const [theme, setTheme] = useState<ThemeMode>(
    () => (localStorage.getItem('drg-theme') as ThemeMode) || 'dark'
  );

  const [accent, setAccent] = useState(
    () => localStorage.getItem('drg-accent') || '#15945B'
  );

  const [font, setFont] = useState<FontChoice>(
    () => (localStorage.getItem('drg-font') as FontChoice) || 'Inter'
  );

  useEffect(() => {
    localStorage.setItem('drg-theme', theme);
    localStorage.setItem('drg-accent', accent);
    localStorage.setItem('drg-font', font);
  }, [theme, accent, font]);

  async function loadWorkspace(userId: string, selectedCompanyId?: string, selectedBranchId?: string) {
    setError('');
    setLoadingWorkspace(true);
    setCurrentUserId(userId);

    try {
      const { data: ownerFlag, error: ownerCheckError } = await supabase.rpc('is_platform_owner');
      if (ownerCheckError) throw ownerCheckError;
      const platformOwner = ownerFlag === true;
      setIsPlatformOwner(platformOwner);
      if (platformOwner && selectedCompanyId) {
        try { localStorage.setItem('ladybug-selected-company:' + userId, selectedCompanyId); } catch { /* ignore */ }
      }
      if (!platformOwner) {
        try { localStorage.removeItem('ladybug-selected-company:' + userId); } catch { /* ignore */ }
      }

      if (platformOwner && !selectedCompanyId) {
        setWorkspace(null);
        setCounts({ products: 0, categories: 0, sales: 0, customers: 0 });
        return;
      }

      let membershipQuery = supabase
        .from('company_members')
        .select('company_id, role')
        .eq('user_id', userId)
        .eq('is_active', true);

      if (selectedCompanyId) {
        membershipQuery = membershipQuery.eq('company_id', selectedCompanyId);
      }

      const { data: membership, error: memberError } = await membershipQuery
        .limit(1)
        .maybeSingle();

      if (memberError) throw memberError;

      if (!membership) {
        throw new Error('Your account has no active company membership.');
      }

      const { data: company, error: companyError } = await supabase
        .from('companies')
        .select('id, company_name, currency, logo_url, default_language')
        .eq('id', membership.company_id)
        .single();

      if (companyError) throw companyError;

      const { data: branchMembership, error: branchMemberError } =
        await supabase
          .from('branch_memberships')
          .select('branch_id')
          .eq('company_id', membership.company_id)
          .eq('user_id', userId)
          .limit(1)
          .maybeSingle();

      if (branchMemberError) throw branchMemberError;

      let branchQuery = supabase
        .from('branches')
        .select('id, branch_name')
        .eq('company_id', membership.company_id)
        .eq('is_active', true);

      if (selectedBranchId && platformOwner) {
        branchQuery = branchQuery.eq('id', selectedBranchId);
      } else if (branchMembership?.branch_id) {
        branchQuery = branchQuery.eq('id', branchMembership.branch_id);
      } else {
        branchQuery = branchQuery.eq('is_head_office', true);
      }

      const { data: branch, error: branchError } =
        await branchQuery.maybeSingle();

      if (branchError) throw branchError;

      if (!branch) {
        throw new Error('No active branch was found for your account.');
      }

      const { data: permissionRows, error: permissionError } = await supabase
        .from('user_permissions')
        .select('permission_key')
        .eq('company_id', company.id)
        .eq('user_id', userId);

      if (permissionError) throw permissionError;

      const shopLanguage = company.default_language === 'ne' ? 'ne' : 'en';
      setLanguage(shopLanguage);
      setWorkspace({
        companyId: company.id,
        companyName: company.company_name,
        logoUrl: company.logo_url ?? null,
        currency: company.currency,
        defaultLanguage: shopLanguage,
        branchId: branch.id,
        branchName: branch.branch_name,
        role: membership.role,
        permissions: (permissionRows ?? []).map((item: { permission_key: string }) => item.permission_key),
      });

      const tables = [
        'products',
        'product_categories',
        'sales',
        'customers',
      ];

      const results = await Promise.all(
        tables.map((table) => {
          let query = supabase
            .from(table)
            .select('id', { count: 'exact', head: true })
            .eq('company_id', company.id);
          if (table === 'products' || table === 'product_categories') {
            query = query.eq('is_active', true);
          }
          return query;
        })
      );

      const failed = results.find((result) => result.error);

      if (failed?.error) throw failed.error;

      setCounts({
        products: results[0].count ?? 0,
        categories: results[1].count ?? 0,
        sales: results[2].count ?? 0,
        customers: results[3].count ?? 0,
      });
    } catch (err) {
      setWorkspace(null);

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load your workspace.'
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;

      if (error) {
        setError(error.message);
        setLoadingWorkspace(false);
        return;
      }

      if (data.session) {
        setUserEmail(data.session.user.email ?? '');
        setCurrentUserId(data.session.user.id);
        let savedCompanyId: string | undefined;
        try { savedCompanyId = localStorage.getItem('ladybug-selected-company:' + data.session.user.id) || undefined; } catch { /* ignore */ }
        loadWorkspace(data.session.user.id, savedCompanyId);
      } else {
        setLoadingWorkspace(false);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;

        if (event === 'SIGNED_IN' && session) {
          setUserEmail(session.user.email ?? '');
          setCurrentUserId(session.user.id);
          window.setTimeout(() => {
            let savedCompanyId: string | undefined;
            try { savedCompanyId = localStorage.getItem('ladybug-selected-company:' + session.user.id) || undefined; } catch { /* ignore */ }
            void loadWorkspace(session.user.id, savedCompanyId);
          }, 0);
        }

        if (event === 'SIGNED_OUT' || (!session && event === 'INITIAL_SESSION')) {
          setWorkspace(null);
          setIsPlatformOwner(false);
          setCurrentUserId('');
          setUserEmail('');
          setLoadingWorkspace(false);
        }
      }
    );

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();

    setLoading(true);
    setError('');

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (error) {
      setError(error.message);
      return;
    }

    if (data.user) {
      setUserEmail(data.user.email ?? email);
      setCurrentUserId(data.user.id);
      // The auth-state listener loads the workspace after Supabase releases its auth lock.
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();

    setWorkspace(null);
    setIsPlatformOwner(false);
    setCurrentUserId('');
    setUserEmail('');
    setPage('Dashboard');
    setPageHistory([]);
    try {
      localStorage.removeItem('ladybug-selected-company:' + currentUserId);
      sessionStorage.removeItem('ladybug-active-page');
      sessionStorage.removeItem('ladybug-page-history');
    } catch { /* ignore */ }
  }

  if (loadingWorkspace && !workspace) {
    return (
      <div className="drg-loading-screen">
        <img className="drg-loading-logo-image" src="/ladybug-bags-logo.svg" alt="LADYBUG Bags Store" />
        <h2>LADYBUG BAGS STORE</h2>
        <p>{t('preparingWorkspace')}</p>
        <div className="drg-loader-line">
          <span />
        </div>
      </div>
    );
  }

  if (isPlatformOwner && !workspace) {
    return (
      <PlatformOwnerDashboard
        userEmail={userEmail}
        onOpenShop={(companyId, branchId, destinationPage = 'Dashboard') => {
          try { localStorage.setItem('ladybug-selected-company:' + currentUserId, companyId); } catch { /* ignore */ }
          setPageHistory([]);
          setPage(destinationPage);
          void loadWorkspace(currentUserId, companyId, branchId);
        }}
      />
    );
  }

  if (!workspace) {
    return (
      <div className="drg-login-page">
        <form onSubmit={handleLogin} className="drg-login-card">
          <img className="drg-login-logo-image" src="/ladybug-bags-logo.svg" alt="LADYBUG Bags Store logo" />

          <div className="drg-eyebrow">
            {t('businessManagementSuite')}
          </div>

          <h1>LADYBUG Bags Store</h1>

          <p className="drg-login-subtitle">
            {t('loginSubtitle')}
          </p>

          <label className="drg-label">
            {t('emailAddress')}
          </label>

          <input
            className="drg-input"
            type="email"
            placeholder={t('enterEmail')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <label className="drg-label">
            {t('password')}
          </label>

          <input
            className="drg-input"
            type="password"
            placeholder={t('enterPassword')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          {error && <div className="drg-error">{error}</div>}

          <button className="drg-login-button" disabled={loading}>
            {loading
              ? t('signingIn')
              : `${t('signInWorkspace')} →`}
          </button>

          <p className="drg-login-footer">
            {t('secureManagement')} · LADYBUG Bags Store
          </p>
        </form>
      </div>
    );
  }

  const rootStyle = {
    '--drg-accent': accent,
    '--drg-font': font,
  } as CSSProperties;

  return (
    <div className={`drg-app ${theme} layout-${layoutMode}`} style={rootStyle}>
      {mobileMenuOpen && (
  <button
    className="drg-mobile-backdrop"
    aria-label="Close navigation"
    onClick={() => setMobileMenuOpen(false)}
  />
)}

<aside className={`drg-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <div className="drg-brand">
          <div className="drg-brand-logo">{workspace.logoUrl ? <img src={workspace.logoUrl} alt={workspace.companyName} /> : 'LB'}</div>

          <div className="drg-brand-copy">
            <strong>{workspace.companyName}</strong>
            <span>{t('businessSuite')}</span>
          </div>
        </div>

        <div className="drg-sidebar-caption">
          {t('workspace')}
        </div>

        <div className="drg-workspace-chip">
          <span className="drg-workspace-dot" />

          <div>
            <strong>{workspace.companyName}</strong>
            <small>{workspace.branchName}</small>
          </div>
        </div>

        {[
          'OVERVIEW',
          'MANAGEMENT',
          'TRANSACTIONS',
          'PEOPLE',
          'FINANCE',
          'SYSTEM',
        ].map((group) => (
          <div className="drg-menu-group" key={group}>
            <div className="drg-sidebar-caption">
              {t(groupTranslationKeys[group])}
            </div>

            {menu
              .filter((item) => item.group === group && canAccessMenuItem(item.name, workspace.role, workspace.permissions))
              .map((item) => (
                <button
                  key={item.name}
                  onClick={() => {
                    navigateToPage(item.name);
                  }}
                  className={`drg-nav-button ${
                    page === item.name ? 'active' : ''
                  }`}
                >
                  <span className="drg-nav-icon">
                    {item.icon}
                  </span>

                  <span>
                  {item.name === 'Staff & Permissions'
                      ? 'Staff & Permissions'
                      : item.name === 'Shop Profile'
                      ? 'Shop Profile'
                      : item.name === 'Business Management'
                      ? 'Business Management'
                      : item.name === 'Quotes'
                         ? 'Quotes'
                         : item.name === 'Sales Orders'
                           ? 'Sales Orders'
                           : item.name === 'Owner Control Center'
                             ? 'Owner Control Center'
                             : item.name === 'Bag Barcodes'
                               ? 'Bag Barcodes'
                               : t(item.name.toLowerCase() as TranslationKey)}
                  </span>

                  {page === item.name && (
                    <span className="drg-nav-indicator" />
                  )}
                </button>
              ))}
          </div>
        ))}

        <div className="drg-sidebar-bottom">
          {isPlatformOwner && (
            <button
              className="drg-logout-button"
              onClick={() => {
                setWorkspace(null);
                try { localStorage.removeItem('ladybug-selected-company:' + currentUserId); } catch { /* ignore */ }
                setPageHistory([]);
                setPage('Dashboard');
                setError('');
              }}
            >
              ← <span>Platform Owner Dashboard</span>
            </button>
          )}
          <div className="drg-user-mini">
            <div className="drg-avatar">LB</div>

            <div className="drg-user-copy">
              <strong>{t('administrator')}</strong>
              <small>{userEmail}</small>
            </div>
          </div>

          <button
            className="drg-logout-button"
            onClick={handleLogout}
          >
            ↪ <span>{t('signOut')}</span>
          </button>
        </div>
      </aside>

      <main className="drg-main">
        <header className="drg-topbar">
          <div className="drg-topbar-title">
          <button
  className="drg-mobile-menu-button"
  onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
  aria-label="Toggle navigation"
>
  {mobileMenuOpen ? '✕' : '☰'}
</button>
            <div className="drg-mobile-brand">{workspace.logoUrl ? <img src={workspace.logoUrl} alt={workspace.companyName} /> : "LB"}</div>

            {page !== 'Dashboard' && (
              <button type="button" className="drg-page-back-button" onClick={goBack} aria-label="Go back to previous page">
                <span aria-hidden="true">←</span><span>Back</span>
              </button>
            )}
            <div>
              <div className="drg-page-kicker">
                {workspace.companyName} {t('workspace')}
              </div>

              <h2>
                {page === 'Shop Profile' || page === 'Staff & Permissions' || page === 'Staff Earnings' || page === 'Attendance' || page === 'Owner Control Center' || page === 'Bag Barcodes' || page === 'Deleted Items' ? page : t(page.toLowerCase() as TranslationKey)}
              </h2>
            </div>
          </div>

          <div className="drg-topbar-right">
          {workspace.role === 'owner' && <OwnerNotificationBell companyId={workspace.companyId} ownerId={currentUserId} initialTab={page === 'Owner Control Center' ? 'personal' : 'overview'} />}
          {workspace.role !== 'owner' && <StaffNotificationBell companyId={workspace.companyId} staffId={currentUserId} />}
          <select
  className="drg-layout-select"
  value={layoutMode}
  onChange={(e) => setLayoutMode(e.target.value as 'auto' | 'mobile' | 'desktop')}
  aria-label="Choose layout"
>
  <option value="auto">Automatic</option>
  <option value="mobile">Mobile</option>
  <option value="desktop">Desktop</option>
</select>
            <span className="drg-branch-pill">
              <span className="drg-live-dot" />
              {workspace.branchName}
            </span>

            <button
              className="drg-theme-shortcut"
              onClick={() => navigateToPage('Settings')}
              title={t('themeAppearance')}
            >
              ◐
            </button>

            <div className="drg-top-user">
              <div className="drg-avatar">
                {userEmail.slice(0, 1).toUpperCase() || 'D'}
              </div>

              <div>
                <strong>{t('administrator')}</strong>
                <small>{workspace.role}</small>
              </div>
            </div>
          </div>
        </header>

        <section className="drg-content">
          {page === 'Deleted Items' && workspace.role === 'owner' ? (
            <OwnerDeleteCenter companyId={workspace.companyId} />
          ) : page === 'Owner Control Center' && workspace.role === 'owner' && workspace.companyName === 'LADYBUG Bags Store' ? (
            <OwnerControlCenter companyId={workspace.companyId} currency={workspace.currency} ownerId={currentUserId} initialTab={page === 'Owner Control Center' ? 'personal' : 'overview'} />
          ) : page === 'Dashboard' ? (
            <Dashboard
              workspace={workspace}
              counts={counts}
              setPage={navigateToPage}
              onSelectBranch={(branchId) => { void loadWorkspace(currentUserId, workspace.companyId, branchId); }}
            />
          ) : page === 'Products' || page === 'Categories' ? (
            <ProductManager
              companyId={workspace.companyId}
              currency={workspace.currency}
              initialTab={page}
            />
          ) : page === 'Inventory' ? (
            <InventoryManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
            />
          ) : page === 'Warehouse & Imports' ? (
            <WarehouseManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
              canManage={workspace.role === 'owner'}
            />
          ) : page === 'Bag Barcodes' ? (
            <BagSerialManager companyId={workspace.companyId} branchId={workspace.branchId} canProcessReturns={workspace.role==='owner'||(workspace.permissions.includes('sales.manage')&&workspace.permissions.includes('inventory.manage'))} />
          ) : page === 'Sales' ? (
            <SalesManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
            />
         ) : page === 'Quotes' ? (
              <WholesaleQuotes
                companyId={workspace.companyId}
                branchId={workspace.branchId}
                currency={workspace.currency}
              />
          ) : page === 'Sales Orders' ? (
                <WholesaleOrders
                  companyId={workspace.companyId}
                  branchId={workspace.branchId}
                  currency={workspace.currency}
                />
          ) : page === 'Customers' ? (
            <CustomersManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
            />
          ) : page === 'Expenses' ? (
            <ExpensesManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
              canManage={workspace.role === 'owner' || workspace.permissions.includes('expenses.manage')}
            />
          ) : page === 'Reports' ? (
            <ReportsManager
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
              canViewAll={workspace.role === 'owner'}
            />
          ) : page === 'Suppliers' || page === 'Purchases' ? (
            <SuppliersPurchases
              companyId={workspace.companyId}
              branchId={workspace.branchId}
              currency={workspace.currency}
              initialTab={page}
            />
            ) : page === 'Business Management' ? (
              <WholesaleManager
                companyId={workspace.companyId}
                branchId={workspace.branchId}
                currency={workspace.currency}
              />
          ) : page === 'Staff & Permissions' ? (
            <ShopStaffManager companyId={workspace.companyId} />
          ) : page === 'Staff Earnings' ? (
            <StaffEarningsManager companyId={workspace.companyId} currency={workspace.currency} role={workspace.role} canManage={workspace.permissions.includes("staff.finance.manage")} />
          ) : page === 'Attendance' ? (
            <StaffAttendanceManager companyId={workspace.companyId} branchId={workspace.branchId} branchName={workspace.branchName} canManage={workspace.role === 'owner' || workspace.permissions.includes('attendance.view') || workspace.permissions.includes('attendance.manage')} />
          ) : page === 'Shop Profile' ? (
            <ShopProfileSettings
              companyId={workspace.companyId}
              onSaved={(updated) => { setWorkspace(current => current ? { ...current, companyName: updated.company_name, logoUrl: updated.logo_url || null, currency: updated.currency, defaultLanguage: updated.default_language === 'ne' ? 'ne' : 'en' } : current); setLanguage(updated.default_language === 'ne' ? 'ne' : 'en'); }}
            />
          ) : page === 'Settings' ? (
            <ThemeSettings
              theme={theme}
              setTheme={setTheme}
              accent={accent}
              setAccent={setAccent}
              font={font}
              setFont={setFont}
            />
          ) : (
            <div className="drg-panel">
              <h2>
                {page === 'Shop Profile' || page === 'Staff & Permissions' ? page : t(page.toLowerCase() as TranslationKey)}
              </h2>

              <p>
                This module will be implemented in the next development phase.
              </p>

              <button
                className="drg-primary-button"
                onClick={() => setPage('Dashboard')}
              >
                ← {t('backDashboard')}
              </button>
            </div>
          )}

          {error && <div className="drg-error">{error}</div>}
        </section>
      </main>
    </div>
  );
}

function Dashboard({
  workspace,
  counts,
  setPage,
  onSelectBranch,
}: {
  workspace: Workspace;
  counts: Counts;
  setPage: (page: string) => void;
  onSelectBranch: (branchId: string) => void;
}) {
  const [locations, setLocations] = useState<Array<{id:string;name:string;kind:'shop'|'head'|'warehouse';units:number;products:number}>>([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [locationError, setLocationError] = useState('');
  useEffect(() => {
    let cancelled=false;
    (async()=>{setLocationsLoading(true);setLocationError('');try{
      const [{data:branchRows,error:branchError},{data:warehouseRows,error:warehouseError},{data:branchStock,error:branchStockError},{data:warehouseStock,error:warehouseStockError}] = await Promise.all([
        supabase.from('branches').select('id,branch_name,is_head_office').eq('company_id',workspace.companyId).eq('is_active',true).order('is_head_office',{ascending:false}),
        supabase.from('warehouses').select('id,warehouse_name,branch_id').eq('company_id',workspace.companyId).eq('is_active',true),
        supabase.from('branch_inventory').select('branch_id,product_id,quantity_on_hand').eq('company_id',workspace.companyId),
        supabase.from('warehouse_inventory').select('warehouse_id,product_id,quantity_on_hand').eq('company_id',workspace.companyId)
      ]);
      const failed=branchError||warehouseError||branchStockError||warehouseStockError;if(failed)throw failed;
      const rows:Array<{id:string;name:string;kind:'shop'|'head'|'warehouse';units:number;products:number}> = [];
      for(const b of branchRows||[]){const stock=(branchStock||[]).filter((x:any)=>x.branch_id===b.id);rows.push({id:b.id,name:b.branch_name,kind:b.is_head_office?'head':'shop',units:stock.reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0),products:new Set(stock.filter((x:any)=>Number(x.quantity_on_hand||0)>0).map((x:any)=>x.product_id)).size});}
      for(const w of warehouseRows||[]){const stock=(warehouseStock||[]).filter((x:any)=>x.warehouse_id===w.id);rows.push({id:w.id,name:w.warehouse_name,kind:'warehouse',units:stock.reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0),products:new Set(stock.filter((x:any)=>Number(x.quantity_on_hand||0)>0).map((x:any)=>x.product_id)).size});}
      if(!cancelled)setLocations(rows);
    }catch(e){if(!cancelled)setLocationError(e instanceof Error?e.message:'Could not load shop stock.');}finally{if(!cancelled)setLocationsLoading(false);}})();return()=>{cancelled=true;};
  },[workspace.companyId]);
  const shopCount=locations.filter(x=>x.kind==='shop').length;const warehouseCount=locations.filter(x=>x.kind==='warehouse').length;const totalLocationUnits=locations.reduce((n,x)=>n+x.units,0);
  const tiles = [
    { label: 'Products in catalogue', value: counts.products, icon: '▣', tone: 'green', hint: 'Your product list' },
    { label: 'Recorded sales', value: counts.sales, icon: '↗', tone: 'mint', hint: 'Sales history' },
    { label: 'Customers', value: counts.customers, icon: '♙', tone: 'gold', hint: 'Customer records' },
    { label: 'Categories', value: counts.categories, icon: '▦', tone: 'slate', hint: 'Product groups' },
  ];
  return (
    <div className="lb-home">
      <section className="lb-hero">
        <div className="lb-hero-copy">
          <span className="lb-overline">OWNER WORKSPACE · NEPAL</span>
          <h1>Your business.<br /><em>One clear view.</em></h1>
          <p>Welcome to your new LADYBUG Bags Store dashboard. This is the central place to build and manage your business.</p>
          <div className="lb-hero-actions">
            <button onClick={() => setPage('Shop Profile')}>Set up business profile <span>↗</span></button>
            <button className="lb-quiet-action" onClick={() => setPage('Deleted Items')}>View deleted items</button>
          </div>
        </div>
        <div className="lb-hero-mark" aria-hidden="true">
          <div className="lb-orbit lb-orbit-a" /><div className="lb-orbit lb-orbit-b" />
          <div className="lb-mark-core">LB<span>✦</span></div>
          <i className="lb-spark lb-spark-a">✦</i><i className="lb-spark lb-spark-b">✧</i>
        </div>
        <div className="lb-hero-foot"><span className="lb-pulse" /> CENTRAL OWNER DASHBOARD <span>•</span> {workspace.currency}</div>
      </section>

      <section className="lb-section-head">
        <div><span className="lb-overline">LIVE WORKSPACE</span><h2>Business snapshot</h2></div>
        <span className="lb-updated"><span className="lb-pulse" /> Connected to your database</span>
      </section>
      <section className="lb-metric-grid">
        {tiles.map((tile) => <article className={`lb-metric lb-${tile.tone}`} key={tile.label}>
          <div className="lb-metric-top"><span>{tile.label}</span><b>{tile.icon}</b></div>
          <strong>{tile.value.toLocaleString()}</strong><small>{tile.hint}</small>
        </article>)}
      </section>

      <section className="lb-section-head lb-next-head">
        <div><span className="lb-overline">YOUR LOCATIONS</span><h2>Shops & stock overview</h2><p>One business · {shopCount} shop(s) · {warehouseCount} warehouse(s)</p></div>
        <span className="lb-setup-note">{totalLocationUnits.toLocaleString()} units across all locations</span>
      </section>
      {locationError && <div className="drg-error">{locationError}</div>}
      <section className="lb-location-grid">
        {locationsLoading ? <article className="lb-location-empty">Loading shop and warehouse stock…</article> : locations.length===0 ? <article className="lb-location-empty">No active shops or warehouses found.</article> : locations.map(location => <article className="lb-location-card" key={location.id}>
          <div className="lb-location-top"><span className="lb-location-icon">{location.kind==='warehouse'?'🚚':location.kind==='head'?'⌂':'🏪'}</span><span className="lb-location-type">{location.kind==='warehouse'?'WAREHOUSE':location.kind==='head'?'HEAD OFFICE':'SHOP'}</span></div>
          <h3>{location.name}</h3>
          <div className="lb-location-stats"><div><strong>{location.units.toLocaleString()}</strong><small>Stock units</small></div><div><strong>{location.products.toLocaleString()}</strong><small>Products stocked</small></div></div>
          {location.kind==='warehouse' ? <button onClick={()=>setPage('Warehouse & Imports')}>Manage warehouse & transfers ↗</button> : <button onClick={()=>onSelectBranch(location.id)}>Open this location ↗</button>}
        </article>)}
      </section>

      <section className="lb-section-head lb-next-head">
        <div><span className="lb-overline">OWNER WORKSPACE</span><h2>Manage your business</h2></div>
        <span className="lb-setup-note">One business · all locations · one owner</span>
      </section>
      <section className="lb-action-grid">
        <button className="lb-action-card lb-action-feature" onClick={() => setPage('Owner Control Center')}>
          <span className="lb-action-icon">✦</span><span className="lb-card-label">FINANCE & OVERVIEW</span>
          <strong>Owner Control Center</strong><p>Combined sales, stock value, expenses, profit/loss, branch performance and your separate personal finance.</p><b>Open owner dashboard ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Warehouse & Imports')}>
          <span className="lb-action-icon">▤</span><span className="lb-card-label">CHINA IMPORTS</span>
          <strong>Main warehouse</strong><p>Receive imported goods, record landed costs and transfer stock to shops.</p><b>Manage warehouse ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Business Management')}>
          <span className="lb-action-icon">⌂</span><span className="lb-card-label">LOCATIONS & SETTINGS</span>
          <strong>Business management</strong><p>Manage warehouse settings, business details and location-related setup.</p><b>Open management ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Products')}>
          <span className="lb-action-icon">◇</span><span className="lb-card-label">CATALOGUE</span>
          <strong>Products</strong><p>Add new bags, edit details, update prices and remove products.</p><b>Manage products ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Inventory')}>
          <span className="lb-action-icon">▦</span><span className="lb-card-label">STOCK CONTROL</span>
          <strong>Inventory</strong><p>Review shop stock, receive adjustments and track stock movements.</p><b>Manage inventory ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Sales')}>
          <span className="lb-action-icon">↗</span><span className="lb-card-label">DAILY OPERATIONS</span>
          <strong>Sales & POS</strong><p>Record sales, payments and customer purchases at your locations.</p><b>Open sales ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Expenses')}>
          <span className="lb-action-icon">₹</span><span className="lb-card-label">BUSINESS FINANCE</span>
          <strong>Expenses</strong><p>Record operating costs and keep business expenses up to date.</p><b>Manage expenses ↗</b>
        </button>
        <button className="lb-action-card" onClick={() => setPage('Reports')}>
          <span className="lb-action-icon">▥</span><span className="lb-card-label">ANALYTICS</span>
          <strong>Reports</strong><p>Review sales and business reports across your locations.</p><b>View reports ↗</b>
        </button>
      </section>
      <section className="lb-owner-note"><span>PERSONAL POS</span><strong>Your private savings, income and personal expenses are kept separate from business cash.</strong><button onClick={() => setPage('Owner Control Center')}>Open personal finance ↗</button></section>
      <footer className="lb-home-footer"><strong>LADYBUG</strong><span>BAGS STORE</span><i /> Owner-controlled business workspace</footer>
    </div>
  );
}

function ThemeSettings({
  theme,
  setTheme,
  accent,
  setAccent,
  font,
  setFont,
}: {
  theme: ThemeMode;
  setTheme: (value: ThemeMode) => void;
  accent: string;
  setAccent: (value: string) => void;
  font: FontChoice;
  setFont: (value: FontChoice) => void;
}) {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div className="drg-settings-page">
      <div className="drg-settings-intro">
        <span className="drg-section-kicker">
          {t('personalizeExperience')}
        </span>

        <h1>{t('themeAppearance')}</h1>

        <p>{t('appearanceDescription')}</p>
      </div>

      <div className="drg-panel drg-setting-card">
        <div className="drg-panel-heading">
          <div>
            <h2>{t('language')}</h2>

            <p>
              {language === 'en'
                ? 'Choose the language for your POS workspace.'
                : 'आफ्नो POS कार्यस्थलको भाषा छान्नुहोस्।'}
            </p>
          </div>
        </div>

        <label className="drg-label" htmlFor="drg-language-select">
          {t('language')}
        </label>

        <select
          id="drg-language-select"
          className="drg-input"
          value={language}
          onChange={(e) =>
            setLanguage(e.target.value as 'en' | 'ne')
          }
        >
          <option value="en">English</option>
          <option value="ne">नेपाली</option>
        </select>
      </div>

      <div className="drg-panel drg-setting-card">
        <div className="drg-panel-heading">
          <div>
            <h2>{t('displayMode')}</h2>
            <p>{t('displayModeDescription')}</p>
          </div>
        </div>

        <div className="drg-theme-options">
          <button
            className={`drg-theme-option light-option ${
              theme === 'light' ? 'selected' : ''
            }`}
            onClick={() => setTheme('light')}
          >
            <span className="drg-theme-preview light-preview">
              <i />
              <i />
              <i />
            </span>

            <strong>{t('lightTheme')}</strong>
            <small>{t('lightDescription')}</small>
          </button>

          <button
            className={`drg-theme-option dark-option ${
              theme === 'dark' ? 'selected' : ''
            }`}
            onClick={() => setTheme('dark')}
          >
            <span className="drg-theme-preview dark-preview">
              <i />
              <i />
              <i />
            </span>

            <strong>{t('darkTheme')}</strong>
            <small>{t('darkDescription')}</small>
          </button>
        </div>
      </div>

      <div className="drg-panel drg-setting-card">
        <div className="drg-panel-heading">
          <div>
            <h2>{t('accentColor')}</h2>
            <p>{t('accentDescription')}</p>
          </div>
        </div>

        <div className="drg-color-options">
          {accents.map((item) => (
            <button
              key={item.name}
              className={`drg-color-choice ${
                accent === item.value ? 'selected' : ''
              }`}
              onClick={() => setAccent(item.value)}
              title={item.name}
              aria-label={`${item.name} accent color`}
            >
              <span style={{ background: item.value }} />
              <small>{item.name}</small>

              {accent === item.value && <b>✓</b>}
            </button>
          ))}
        </div>
      </div>

      <div className="drg-panel drg-setting-card">
        <div className="drg-panel-heading">
          <div>
            <h2>{t('typography')}</h2>
            <p>{t('typographyDescription')}</p>
          </div>
        </div>

        <label className="drg-label" htmlFor="drg-font-select">
          {t('fontFamily')}
        </label>

        <select
          id="drg-font-select"
          className="drg-input drg-font-select"
          value={font}
          onChange={(e) => setFont(e.target.value as FontChoice)}
        >
          <option value="Inter">
            Inter — {t('modernClean')}
          </option>

          <option value="Roboto">
            Roboto — {t('professional')}
          </option>

          <option value="Poppins">
            Poppins — {t('roundedStylish')}
          </option>

          <option value="Arial">
            Arial — {t('classicSimple')}
          </option>
        </select>

        <div className="drg-font-sample" style={{ fontFamily: font }}>
          <strong>{t('fontSampleTitle')}</strong>
          <p>{t('fontSampleDescription')}</p>
        </div>
      </div>

      <div className="drg-settings-note">
        <strong>✓ {t('preferencesSaved')}</strong>
        <span>{t('preferencesDescription')}</span>
      </div>
    </div>
  );
}
