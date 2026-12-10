import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, Ban, Bell, Boxes,
  Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign,
  ClipboardList, CreditCard, Download, Ellipsis, FileBarChart, Filter, House, ImagePlus, Info, Instagram, LayoutDashboard,
  LogOut, Mail, Menu, Minus, Package, Phone, Plus, Printer, Search, Settings, ShoppingBag,
  Music2, RefreshCw, Send, ShoppingCart, SlidersHorizontal, Smartphone, Tag, Trash2, TrendingUp, Truck, UserPlus,
  MapPin, UserRound, Users, Wallet, X, ClipboardCheck,
} from "lucide-react";
import {
  adjustStock, archiveProduct, assignTeamMemberBranch, confirmUnverifiedAccount, createBranch,
  approveInventoryTransfer, createCustomerAccount, createCustomerOrder, createExpense, createInventoryTransfer,
  createManagedCustomer, createProduct, createSale, dispatchInventoryTransfer,
  deleteProductPermanently, deleteSalePermanently,
  deleteManagedCustomer, getCustomerOrderPaymentProofUrl, inviteTeamMember, listCustomerSignupOrganizations,
  loadAvailableTransferSerials, loadBranchProductSales, loadCustomerPortal, loadPublicCustomerStorefront, loadSalesRegister, loadWorkspace, receiveInventoryTransfer, rejectInventoryTransfer, removeTeamMember, reviewCustomerOrderPayment,
  submitCustomerOrderPaymentReference, updateCustomerOrderStatus, updateProductImage, voidSale,
  updateCustomerProfile, updateManagedCustomer, updateOrganization, updateTeamMember,
} from "./lib/data";
import { isSupabaseConfigured, supabase, supabaseConfigError } from "./lib/supabase";
import { LanguagePicker, useLanguage } from "./lib/i18n";

const navGroups = [
  { label: "OVERVIEW", items: [{ id: "Dashboard", icon: LayoutDashboard }, { id: "Sales", icon: ShoppingCart }, { id: "Products", icon: Package }, { id: "Inventory", icon: Boxes }] },
  { label: "MANAGEMENT", items: [{ id: "Expenses", icon: Wallet }, { id: "Reports", icon: FileBarChart }, { id: "Orders", icon: ClipboardCheck }, { id: "Users", icon: Users }, { id: "Branches", icon: Building2 }] },
  { label: "PREFERENCES", items: [{ id: "Settings", icon: Settings }] },
];

const money = (value, currency = "USD", locale = "en-US") => new Intl.NumberFormat(locale, {
  style: "currency",
  currency: currency || "USD",
}).format(Number(value || 0));

function formatLocalDate(value, locale, includeTime = false) {
  if (!value) return "-";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  const options = includeTime && !dateOnly
    ? { dateStyle: "medium", timeStyle: "short" }
    : { dateStyle: "medium" };
  return new Intl.DateTimeFormat(locale, options).format(date);
}

function localDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function workspaceLoadErrorMessage(error) {
  const message = error?.message || "";
  if (/fetch failed|failed to fetch|networkerror|network error|timed out|timeout/i.test(message)) {
    return "Could not reach the configured Supabase project. Check VITE_SUPABASE_URL, the internet connection, and the project's API availability.";
  }
  if (/Failed to send a request to the Edge Function/i.test(message)) {
    return "Could not reach the team-management Edge Function. Redeploy team-members with gateway JWT verification disabled to allow CORS preflight; the function still validates each session token and admin role.";
  }
  if (error?.code === "PGRST116" || /Cannot coerce the result to a single JSON object/i.test(message)) {
    return "The SMS database is available, but this sign-in is not linked to exactly one workspace profile or organization. Check the signed-in user's profile and organization in Supabase.";
  }
  if (/relation "public\.(organizations|branches|products|inventory|sales|expenses|customer_orders|team_invites)" does not exist|schema cache|Could not find the function|Could not find the table/i.test(message)) {
    return "Supabase sign-in succeeded, but required SMS database objects are missing. Apply the migrations to the same Supabase project configured in .env.local; do not delete existing profiles or users. For this version, apply 202612030002_product_delete_preserve_history.sql last and run NOTIFY pgrst, 'reload schema';.";
  }
  if (/column\s+sale_items\.product_name|sale_items\.product_name.*(does not exist|could not find|schema cache)/i.test(message)) {
    return "The connected Supabase database is missing sale_items.product_name. Apply 202612030002_product_delete_preserve_history.sql to the configured project, then run NOTIFY pgrst, 'reload schema'; and retry.";
  }
  return message || "Unable to load your workspace.";
}

function withTimeout(promise, timeoutMs, timeoutMessage) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => window.clearTimeout(timeoutId));
}

function customerPortalLoadErrorMessage(error) {
  const message = error?.message || "";
  if (/permission denied for function (public\.)?get_customer_portal_profile/i.test(message)) {
    return "The customer portal database function needs its signed-in access restored. Run database/migrations/202612090002_customer_portal_profile_execute_grant.sql in the Supabase SQL Editor, then sign in again.";
  }
  if (/Could not find the function public\.get_customer_portal_profile|function public\.get_customer_portal_profile.*schema cache/i.test(message)) {
    return "Apply database migration 202611280002_customer_portal_profile.sql to the Supabase project configured in this app.";
  }
  if (error?.code === "PGRST116" || /Cannot coerce the result to a single JSON object/i.test(message)) {
    return "The customer portal could not find exactly one matching customer or store record. Verify this customer's organization link and that the organization still exists, then apply database migration 202612070005_customer_portal_profile_store_details.sql.";
  }
  if (/relation "public\.(organizations|branches|products|inventory|sales|customer_orders|customer_order_items)" does not exist|schema cache|Could not find the table/i.test(message)) {
    return "The customer portal database objects are missing. Apply the customer-account migrations to the Supabase project configured in .env.local.";
  }
  return message || "Unable to load your customer account.";
}

function Logo({ small = false }) {
  return <div className={`brand-mark${small ? " brand-mark-small" : ""}`} aria-label="Rodas">
    <span className="brand-symbol"><Activity size={24} strokeWidth={2.6} /></span>
    {!small && <span className="brand-name">rodas<span>.</span></span>}
  </div>;
}

function Sidebar({ page, onNavigate, open, onClose, profile, branches, branchId, onBranchChange, lowStockCount, onSignOut, allowedPages }) {
  const { t, locale } = useLanguage();
  const initials = (profile?.full_name || profile?.email || "U").split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const visibleGroups = navGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) => allowedPages.includes(item.id)),
  })).filter((group) => group.items.length > 0);
  return <>
    {open && <button className="drawer-scrim" aria-label={t("Close navigation")} onClick={onClose} />}
    <aside className={`sidebar${open ? " sidebar-open" : ""}`}>
      <div className="sidebar-brand"><Logo /><button className="icon-button mobile-close" onClick={onClose} aria-label={t("Close menu")}><X size={19} /></button></div>
      <div className="workspace-switch"><span className="workspace-icon"><ShoppingBag size={17} /></span><span className="workspace-copy"><strong>{profile?.organization_name || t("Your workspace")}</strong><select className="branch-select" aria-label={t("Select branch")} value={branchId || ""} onChange={(event) => onBranchChange(event.target.value)} disabled={profile?.role !== "admin"}>{profile?.role === "admin" && <option value="all">{t("All branches")}</option>}{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></span>{profile?.role === "admin" && <ChevronDown size={16} />}</div>
      <nav className="side-nav" aria-label={t("Main navigation")}>
        {visibleGroups.map((group) => <div className="nav-group" key={group.label}>
          <p className="nav-heading">{t(group.label)}</p>
          {group.items.map(({ id, icon: Icon }) => <button key={id} className={`nav-item${page === id ? " active" : ""}`} onClick={() => { onNavigate(id); onClose(); }}>
            <Icon size={20} strokeWidth={1.8} /><span>{t(id)}</span>{id === "Inventory" && lowStockCount > 0 && <span className="nav-count">{lowStockCount}</span>}
          </button>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="profile-row"><span className="avatar">{initials}</span><span className="profile-copy"><strong>{profile?.full_name || profile?.email}</strong><small>{t(({ admin: "Admin", manager: "Branch Manager", cashier: "Staff", inventory_officer: "Inventory Officer" })[profile?.role] || profile?.role)}</small></span></div>
        <button className="sidebar-logout" onClick={onSignOut}><LogOut size={17} />{t("Log out")}</button>
      </div>
    </aside>
  </>;
}

function MobileNavigation({ page, onNavigate, allowedPages }) {
  const { t } = useLanguage();
  const priority = ["Dashboard", "Sales", "Inventory", "Orders", "Products", "Expenses", "Reports", "Users", "Branches", "Settings"];
  const items = navGroups
    .flatMap((group) => group.items)
    .filter((item) => allowedPages.includes(item.id))
    .sort((left, right) => priority.indexOf(left.id) - priority.indexOf(right.id))
    .slice(0, 5);

  return <nav className="mobile-bottom-nav" aria-label={t("Main navigation")}>
    {items.map(({ id, icon: Icon }) => <button
      key={id}
      type="button"
      className={`mobile-nav-item${page === id ? " active" : ""}`}
      aria-current={page === id ? "page" : undefined}
      onClick={() => onNavigate(id)}
    >
      <Icon size={19} strokeWidth={1.9} />
      <span>{t(id)}</span>
    </button>)}
  </nav>;
}

function Topbar({ page, onMenu, query, setQuery, profile, orders = [], currency, onViewOrders, onRefreshNotifications, showSearch = true }) {
  const { t, locale } = useLanguage();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsRef = useRef(null);
  const initials = (profile?.full_name || profile?.email || "U").split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const pendingOrderNotifications = orders.filter((order) => order.status === "pending" || order.payment_status === "reference_submitted");
  useEffect(() => {
    if (!notificationsOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!notificationsRef.current?.contains(event.target)) setNotificationsOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setNotificationsOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [notificationsOpen]);
  return <header className="topbar">
    <button className="icon-button menu-button" onClick={onMenu} aria-label={t("Open menu")}><Menu size={21} /></button>
    <div className="breadcrumb"><span>{t("Workspace")}</span><ChevronRight size={14} /><strong>{t(page)}</strong></div>
    {showSearch && <label className="global-search"><Search size={16} /><input placeholder={t("Search anything...")} value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label>}
    <LanguagePicker className="topbar-language" />
    <div className="topbar-actions">
      {onViewOrders && <div className="topbar-notifications" ref={notificationsRef}>
        <button
          type="button"
          className="icon-button notification-button"
          aria-label={t("Notifications, {count} pending", { count: pendingOrderNotifications.length })}
          aria-haspopup="dialog"
          aria-expanded={notificationsOpen}
          aria-controls="topbar-notifications-panel"
          onClick={() => setNotificationsOpen((open) => !open)}
        >
          <Bell size={19} />
          {pendingOrderNotifications.length > 0 && <span className="notification-count">{pendingOrderNotifications.length > 99 ? "99+" : pendingOrderNotifications.length}</span>}
        </button>
        {notificationsOpen && <section id="topbar-notifications-panel" className="topbar-notifications-panel" role="dialog" aria-label={t("Pending Notifications")}>
          <div className="topbar-notifications-heading">
            <strong><Bell size={15} />{t("Pending Notifications")}</strong>
            <button type="button" aria-label={t("Refresh notifications")} title={t("Refresh notifications")} disabled={!onRefreshNotifications} onClick={onRefreshNotifications}><RefreshCw size={15} /></button>
          </div>
          {pendingOrderNotifications.length > 0
            ? <div className="topbar-notification-list">
              {pendingOrderNotifications.slice(0, 8).map((order) => {
                const paymentReview = order.payment_status === "reference_submitted";
                return <button type="button" className="topbar-notification-item" key={order.id} onClick={() => { setNotificationsOpen(false); onViewOrders(); }}>
                  <span className={`topbar-notification-icon${paymentReview ? " payment-review" : ""}`}>{paymentReview ? <CreditCard size={16} /> : <ClipboardCheck size={16} />}</span>
                  <span className="topbar-notification-copy">
                    <strong>{t(paymentReview ? "Payment proof awaiting review" : "Online order awaiting confirmation")}</strong>
                    <small>{order.customerName} · {order.id.slice(0, 8).toUpperCase()}</small>
                    <small>{order.branchName} · {formatLocalDate(order.created_at, locale, true)} · {money(order.total, currency, locale)}</small>
                    {order.payment_reference && <small>{t("Submitted reference")}: {order.payment_reference}</small>}
                  </span>
                  <ChevronRight size={15} />
                </button>;
              })}
              {pendingOrderNotifications.length > 8 && <button type="button" className="topbar-notifications-view-all" onClick={() => { setNotificationsOpen(false); onViewOrders(); }}>{t("View all {count} pending orders", { count: pendingOrderNotifications.length.toLocaleString(locale) })}<ChevronRight size={14} /></button>}
            </div>
            : <div className="topbar-notifications-empty">
              <span><Check size={21} /></span>
              <strong>{t("All caught up!")}</strong>
              <small>{t("No pending notifications")}</small>
            </div>}
        </section>}
      </div>}
      {onViewOrders && <span className="topbar-divider" />}
      <div className="topbar-user"><span className="avatar">{initials}</span><span>{profile?.full_name || profile?.email}</span></div>
    </div>
  </header>;
}

function PageHeading({ eyebrow, title, description, actions }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div><div className="heading-actions">{actions}</div></div>;
}

function Button({ children, variant = "primary", icon: Icon, onClick, className = "", type = "button", disabled = false }) {
  return <button type={type} className={`button button-${variant} ${className}`} onClick={onClick} disabled={disabled}>{Icon && <Icon size={16} />}{children}</button>;
}

function MetricCard({ title, value, change, icon: Icon, tone, note }) {
  return <article className="metric-card"><div className="metric-top"><span>{title}</span><span className={`metric-icon ${tone}`}><Icon size={18} /></span></div><div className="metric-value">{value}</div><div className="metric-foot"><span className={`metric-change ${change.startsWith("-") ? "negative" : ""}`}>{change.startsWith("-") ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}{change.replace("-", "")}</span><span>{note}</span></div></article>;
}

function getPhonePalette(color) {
  const value = (color || "").toLowerCase();
  if (/black|midnight|graphite|charcoal/.test(value)) return { body: "#252b38", accent: "#596477" };
  if (/silver|gray|grey|titanium|white/.test(value)) return { body: "#b9c3d0", accent: "#eef2f7" };
  if (/blue|navy|ocean/.test(value)) return { body: "#3479c9", accent: "#72b7f4" };
  if (/green|mint|sage/.test(value)) return { body: "#4b8b71", accent: "#8ed1ad" };
  if (/gold|bronze|champagne/.test(value)) return { body: "#b78b52", accent: "#ebc88e" };
  if (/pink|rose/.test(value)) return { body: "#c87896", accent: "#f0a8c0" };
  if (/purple|violet/.test(value)) return { body: "#7962b4", accent: "#b59cec" };
  if (/red/.test(value)) return { body: "#b94c55", accent: "#f18e88" };
  return { body: "#5659bf", accent: "#a9a9f5" };
}

function ProductArtwork({ product, variant = "thumbnail" }) {
  const { t } = useLanguage();
  if (product.imageUrl) {
    return <img
      className={`product-artwork product-artwork-${variant} product-photo`}
      src={product.imageUrl}
      alt={product.name || t("Product image")}
      loading="lazy"
      decoding="async"
    />;
  }
  const isPhone = (product.category || "").toLowerCase() === "phones";
  if (!isPhone) {
    return <span className={`product-artwork product-artwork-${variant} ${product.color || "blue"}`} aria-hidden="true">{product.image || "📦"}</span>;
  }
  const palette = getPhonePalette(product.deviceColor);
  const label = [product.name, product.deviceColor].filter(Boolean).join(" · ") || t("Phone image");
  return <span className={`product-artwork product-artwork-${variant} phone-artwork`} style={{ "--device-body": palette.body, "--device-accent": palette.accent }} role="img" aria-label={label}>
    <svg viewBox="0 0 128 144" aria-hidden="true">
      <ellipse cx="65" cy="130" rx="38" ry="6" fill="#19243a" opacity=".12" />
      <g transform="translate(15 27) rotate(-13 33 53)">
        <rect x="4" y="4" width="60" height="106" rx="13" fill="var(--device-body)" stroke="#ffffff" strokeOpacity=".6" strokeWidth="2" />
        <rect x="10" y="10" width="30" height="30" rx="8" fill="#252c39" />
        <circle cx="19" cy="19" r="4.3" fill="#101620" stroke="#718094" strokeWidth="1.5" />
        <circle cx="31" cy="31" r="4.3" fill="#101620" stroke="#718094" strokeWidth="1.5" />
        <circle cx="19" cy="31" r="2" fill="#f3d982" />
        <circle cx="50" cy="91" r="3" fill="var(--device-accent)" opacity=".8" />
      </g>
      <g transform="translate(44 12) rotate(8 31 56)">
        <rect x="3" y="3" width="60" height="116" rx="14" fill="#182234" />
        <rect x="7" y="7" width="52" height="108" rx="10" fill="#101827" />
        <path d="M9 34 Q33 12 57 34 L57 78 Q33 94 9 78Z" fill="var(--device-body)" opacity=".78" />
        <circle cx="44" cy="42" r="29" fill="var(--device-accent)" opacity=".48" />
        <path d="M10 92 Q34 60 58 89 L58 108 L10 108Z" fill="var(--device-body)" opacity=".9" />
        <rect x="26" y="11" width="18" height="3" rx="2" fill="#657187" opacity=".8" />
        <circle cx="35" cy="109" r="2" fill="#c7d2e3" opacity=".7" />
      </g>
    </svg>
  </span>;
}

function SalesChart({ sales, currency }) {
  const { locale, t } = useLanguage();
  const values = Array(12).fill(0);
  const now = Date.now();
  sales.forEach((sale) => {
    if (sale.status !== "Completed") return;
    const daysAgo = (now - new Date(sale.createdAt || sale.date).getTime()) / 86400000;
    if (daysAgo >= 0 && daysAgo < 30) values[Math.min(11, 11 - Math.floor(daysAgo / 3))] += sale.amount;
  });
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => `${(index / 11) * 600},${184 - (value / max) * 155}`);
  const line = `M${points.join(" L")}`;
  const area = `${line} L600 200 L0 200 Z`;
  return <div className="chart-area">
    <div className="chart-y-labels"><span>{money(max, currency, locale)}</span><span>{money(max * 0.75, currency, locale)}</span><span>{money(max * 0.5, currency, locale)}</span><span>{money(max * 0.25, currency, locale)}</span><span>{money(0, currency, locale)}</span></div>
    <div className="chart-plot">
      <div className="chart-grid"><i /><i /><i /><i /><i /></div>
      <svg className="line-chart" viewBox="0 0 600 200" preserveAspectRatio="none" role="img" aria-label={t("Sales revenue trend chart")}>
        <defs><linearGradient id="salesFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#5d64e8" stopOpacity=".2" /><stop offset="100%" stopColor="#5d64e8" stopOpacity="0" /></linearGradient></defs>
        <path d={area} fill="url(#salesFill)" />
        <path d={line} fill="none" stroke="#6268e8" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="chart-x-labels"><span>{t("30 days ago")}</span><span>24d</span><span>18d</span><span>12d</span><span>6d</span><span>{t("Today")}</span></div>
    </div>
  </div>;
}

function Dashboard({ products, sales, recentSales, branches, summary, expenses, orders = [], profile, onNavigate, onViewAllSales, onViewOrders, onVoidSale, onDeleteSale, busy, currency, branchId, branchInventoryError }) {
  const { t, locale } = useLanguage();
  const revenue = Number(summary.revenue || 0);
  const grossProfit = Number(summary.gross_profit || 0);
  const expenseTotal = Number(summary.expenses || 0);
  const stockValue = products.reduce((sum, product) => sum + Math.round(Number(product.cost) * 100) * product.stock, 0) / 100;
  const stockCount = products.reduce((sum, product) => sum + product.stock, 0);
  const phoneCount = products
    .filter((product) => product.category === "Phones")
    .reduce((sum, product) => sum + product.stock, 0);
  const lowStock = products.filter((product) => product.isLowStock ?? product.stock <= product.reorderLevel);
  const recentCustomerOrders = orders.slice(0, 4);
  const openCustomerOrderCount = orders.filter((order) => ["pending", "confirmed", "ready"].includes(order.status)).length;
  const paymentReviewCount = orders.filter((order) => order.payment_status === "reference_submitted").length;
  const today = new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric" }).format(new Date());
  const branchName = branches.find((branch) => branch.id === branchId)?.name;
  const formatMoney = (value) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  return <div className="page-content">
    <PageHeading eyebrow={today.toUpperCase()} title={t("Welcome, {name}", { name: profile.full_name || t("Admin") })} description={branchId === "all" ? t("Here is how your mobile retail business is doing today.") : t("Branch dashboard for {branch}. Inventory, sales, and alerts are limited to this location.", { branch: branchName || t("Assigned branch") })} actions={<Button variant="outline" icon={CalendarDays}>{t("This month")} <ChevronDown size={14} /></Button>} />
    <section className="metrics-grid">
      <MetricCard title={t("Sales this month")} value={Number(summary.sales_count || 0).toLocaleString(locale)} change={t("Live")} note={t("this month")} icon={ShoppingCart} tone="violet" />
      <MetricCard title={t("Revenue")} value={formatMoney(revenue)} change={t("Live")} note={t("this month")} icon={CircleDollarSign} tone="green" />
      <MetricCard title={t("Gross profit")} value={formatMoney(grossProfit)} change={t("Live")} note={t("this month")} icon={TrendingUp} tone="blue" />
      <MetricCard title={t("Net profit")} value={formatMoney(grossProfit - expenseTotal)} change={t("Live")} note={t("after expenses")} icon={Wallet} tone="amber" />
    </section>
    <section className="metrics-grid metrics-grid-secondary">
      <MetricCard title={t("Expenses")} value={formatMoney(expenseTotal)} change={t("Live")} note={t("this month")} icon={CreditCard} tone="rose" />
      <MetricCard title={t("Phones in stock")} value={phoneCount.toLocaleString(locale)} change={t("Live")} note={t("selected branch")} icon={Package} tone="blue" />
      <MetricCard title={t("Stock units")} value={stockCount.toLocaleString(locale)} change={t("Live")} note={t("selected branch")} icon={Boxes} tone="green" />
      <MetricCard title={t("Branches")} value={branches.length.toLocaleString(locale)} change={t("Live")} note={t("your business")} icon={Building2} tone="violet" />
      <MetricCard title={t("Stock value")} value={formatMoney(stockValue)} change={t("Live")} note={t("cost value")} icon={CircleDollarSign} tone="green" />
    </section>
    <div className="dashboard-grid">
      <section className="panel revenue-panel"><div className="panel-heading"><div><h2>{t("Revenue overview")}</h2><p>{t("Daily sales from the last 30 days")}</p></div></div><div className="revenue-summary"><strong>{formatMoney(revenue)}</strong><small>{t("month to date")}</small></div><SalesChart sales={sales} currency={currency} /></section>
      <section className="panel low-stock-panel"><div className="panel-heading"><div><h2>{t("Stock alerts")}</h2><p>{t("Items to replenish at this branch")}</p></div><span className="alert-count">{t("{count} items", { count: lowStock.length })}</span></div>{lowStock.slice(0, 4).map((product) => <div className="stock-alert-row" key={product.id}><ProductArtwork product={product} variant="thumbnail" /><span className="stock-product"><strong>{product.name}</strong><small>{product.sku}</small></span><span className="stock-level"><strong>{product.stock.toLocaleString(locale)}</strong><small>{t("left")}</small></span></div>)}{lowStock.length === 0 && <p className="empty-note">{t("Everything is stocked up.")}</p>}{profile.role !== "cashier" && <button className="text-button stock-link" onClick={() => onNavigate("Inventory")}>{t("Manage inventory")} <ChevronRight size={15} /></button>}</section>
    </div>
    <BranchInventory products={products} branches={branches} onNavigate={onNavigate} canOpenInventory={profile.role !== "cashier"} branchId={branchId} branchInventoryError={branchInventoryError} />
    <div className="dashboard-grid lower-grid">
      <section className="panel table-panel recent-sales-panel">
        <div className="panel-heading">
          <div><h2>{t("Recent sales")}</h2><p>{t(profile.role === "admin" ? "Recent sales across all branches with seller and item details." : "Latest transactions for this branch")}</p></div>
          {onViewAllSales && <button className="text-button" onClick={onViewAllSales}>{t("View all")} <ChevronRight size={15} /></button>}
        </div>
        <RecentSalesList rows={recentSales.slice(0, 10)} currency={currency} isAdmin={profile.role === "admin"} onVoidSale={onVoidSale} onDeleteSale={onDeleteSale} busy={busy} />
      </section>
      <section className="panel low-stock-panel"><div className="panel-heading"><div><h2>{t("Recent expenses")}</h2><p>{t("Latest store costs")}</p></div><span className="alert-count">{t("{count} records", { count: expenses.length })}</span></div>{expenses.slice(0, 4).map((expense) => <div className="stock-alert-row" key={expense.id}><span className="product-thumb blue"><Wallet size={16} /></span><span className="stock-product"><strong>{expense.customer}</strong><small>{formatLocalDate(expense.date, locale)}</small></span><span className="stock-level"><strong>{formatMoney(expense.amount)}</strong></span></div>)}{expenses.length === 0 && <p className="empty-note">{t("No expenses recorded this month.")}</p>}</section>
    </div>
    {onViewOrders && <section className="panel dashboard-customer-orders-panel">
      <div className="panel-heading">
        <div><h2>{t("Recent customer orders")}</h2><p>{t("Online order requests from customers")}</p></div>
        <div className="dashboard-customer-order-counts">
          <span className="alert-count">{t("{count} open", { count: openCustomerOrderCount.toLocaleString(locale) })}</span>
          {paymentReviewCount > 0 && <span className="dashboard-payment-review-count">{paymentReviewCount.toLocaleString(locale)} {t("payments to review")}</span>}
        </div>
      </div>
      {recentCustomerOrders.length > 0
        ? <div className="dashboard-customer-order-list">{recentCustomerOrders.map((order) => {
          const paymentMethod = ({ cash: "Cash", card: "Card", mobile: "Mobile money", telebirr: "Telebirr", cbe: "CBE Birr" })[order.payment_method] || "Payment method";
          return <article className="dashboard-customer-order-row" key={order.id}>
            <div className="dashboard-customer-order-overview">
            <div className="dashboard-customer-order-copy">
              <strong>{order.customerName} · {order.id.slice(0, 8).toUpperCase()}</strong>
              <small>{order.branchName} · {formatLocalDate(order.created_at, locale, true)} · {t("{count} items", { count: (order.items?.length || 0).toLocaleString(locale) })}</small>
              <small>{t("Customer payment preference")}: {t(paymentMethod)}</small>
              <CustomerOrderPaymentStatus status={order.payment_status} />
            </div>
            <span className="dashboard-customer-order-side">
              <strong>{formatMoney(order.total)}</strong>
              <span className={`status-pill ${order.status === "completed" ? "completed" : order.status === "cancelled" ? "voided" : "pending"}`}><i />{t(order.status)}</span>
            </span>
            </div>
            {order.payment_reference && <p className="dashboard-customer-order-reference"><span>{t("Submitted reference")}:</span> <code>{order.payment_reference}</code></p>}
            {order.payment_proof_path && <CustomerPaymentProof path={order.payment_proof_path} compact />}
            <button type="button" className="text-button dashboard-customer-order-review" onClick={onViewOrders}>{t("Review order")} <ChevronRight size={15} /></button>
          </article>;
        })}</div>
        : <p className="empty-note">{t("Online requests submitted by customer accounts will appear here.")}</p>}
      {onViewOrders && <button type="button" className="text-button dashboard-customer-orders-link" onClick={onViewOrders}>{orders.length > 0 ? t("View all customer orders") : t("Open order management")} <ChevronRight size={15} /></button>}
    </section>}
  </div>;
}

function BranchInventory({ products, branches, onNavigate, canOpenInventory, branchId, branchInventoryError }) {
  const { t, locale } = useLanguage();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const categories = useMemo(() => [...new Set(products.map((product) => product.category).filter(Boolean))], [products]);
  const filtered = products.filter((product) => {
    const matchesSearch = `${product.name} ${product.brand || ""} ${product.model || ""} ${product.deviceColor || ""} ${product.storageGb || ""} ${product.sku}`.toLowerCase().includes(query.trim().toLowerCase());
    const matchesFilter = filter === "all"
      || (filter === "low" && (product.isLowStock ?? product.stock <= product.reorderLevel))
      || (filter === "out" && product.stock === 0)
      || product.category === filter;
    return matchesSearch && matchesFilter;
  });
  return <section className="panel branch-inventory-panel">
    <div className="panel-heading branch-inventory-heading">
      <div><h2>{t("Branch inventory")}</h2><p>{t(branchId === "all" ? "All active products and stock across branches." : "All active products and stock at this branch.")}</p></div>
      {canOpenInventory && <button className="text-button" onClick={() => onNavigate("Inventory")}>{t("Open inventory")} <ChevronRight size={15} /></button>}
    </div>
    <div className="dashboard-inventory-toolbar">
      <label className="field-search"><Search size={15} /><input aria-label={t("Search inventory")} placeholder={t("Search inventory")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <select aria-label={t("Filter inventory")} value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="all">{t("All inventory")}</option>
        <option value="low">{t("Low stock")}</option>
        <option value="out">{t("Out of stock")}</option>
        {categories.map((category) => <option key={category} value={category}>{t(category)}</option>)}
      </select>
      <span className="dashboard-inventory-count">{t("Showing {count} of {total} products", { count: filtered.length.toLocaleString(locale), total: products.length.toLocaleString(locale) })}</span>
    </div>
    {branchInventoryError && <p className="form-error" role="alert">{t(branchInventoryError)}</p>}
    {filtered.length > 0 ? <div className="dashboard-inventory-grid">
      {filtered.map((product) => {
        const outOfStock = product.stock === 0;
        const hasStockElsewhere = outOfStock && Number(product.totalStock) > 0;
        const lowStock = product.isLowStock ?? product.stock <= product.reorderLevel;
        const details = [product.brand, product.model, product.storageGb ? `${product.storageGb} GB` : null, product.deviceColor].filter(Boolean).join(" · ");
        const branchBalances = product.branchStocks || [];
        return <article className="dashboard-inventory-card" key={product.id}>
          <div className="dashboard-inventory-art">
            <ProductArtwork product={product} variant="inventory" />
            <span className={`dashboard-stock-badge${outOfStock ? " out" : lowStock ? " low" : ""}`}>{hasStockElsewhere ? t("No stock at this branch") : outOfStock ? t("Out of stock") : lowStock ? t("Low stock") : t("In stock")}</span>
          </div>
          <div className="dashboard-inventory-copy">
            <strong title={product.name}>{product.name}</strong>
            <small>{details || product.sku}</small>
            <div className="dashboard-inventory-footer">
              <span>{t(branchId === "all" ? "Stock across branches" : "Stock at this branch")}</span><b>{product.stock.toLocaleString(locale)}</b>
            </div>
            {branchId !== "all" && product.totalStock !== null && product.totalStock !== undefined && <small className="dashboard-inventory-total">{t("Total across branches")}: <strong>{product.totalStock.toLocaleString(locale)}</strong></small>}
            {branchBalances.length > 1 && <div className="dashboard-inventory-branches" aria-label={t("Stock by branch")}>
              {branchBalances.map((branch) => <span key={branch.branchId}><span>{branch.branchName || branches.find((item) => item.id === branch.branchId)?.name || t("Branch")}</span><strong>{Number(branch.quantity).toLocaleString(locale)}</strong></span>)}
            </div>}
          </div>
        </article>;
      })}
    </div> : <p className="empty-note">{t("No inventory matches this filter.")}</p>}
  </section>;
}

function SaleItems({ items, currency, defaultOpen = false }) {
  const { t, locale } = useLanguage();
  if (!items?.length) return <small className="sale-items-empty">{t("No item details recorded.")}</small>;
  return <details className="sale-items-details" open={defaultOpen || undefined}>
    <summary>{t("View items")} <span>{items.reduce((count, item) => count + item.quantity, 0).toLocaleString(locale)}</span></summary>
    <div className="sale-items-list">
      {items.map((item) => {
        const specifications = [item.brand, item.model, item.storageGb ? `${item.storageGb} GB` : null, item.deviceColor, item.sku && `${t("SKU")} ${item.sku}`].filter(Boolean).join(" · ");
        return <div className="sale-item-row" key={item.id}>
          <ProductArtwork product={item} variant="sale" />
          <span><strong>{item.name}</strong>{specifications && <small>{specifications}</small>}<small>{item.quantity.toLocaleString(locale)} × {money(item.unitPrice, currency, locale)}</small><small>{t("Current branch stock")}: {item.currentStock.toLocaleString(locale)}</small><small className="sale-item-profit">{t("Profit")}: {money(item.lineTotal - item.unitCost * item.quantity, currency, locale)}</small></span>
          <b>{money(item.lineTotal, currency, locale)}</b>
        </div>;
      })}
    </div>
  </details>;
}

function SalesTable({ rows, currency = "USD", showSalesDetails = false, emptyMessage = "No records yet for this branch.", onVoidSale, onDeleteSale, busy = false }) {
  const { t, locale } = useLanguage();
  const canShowActions = onVoidSale || onDeleteSale;
  return <div className="table-scroll"><table className={showSalesDetails ? "sales-detail-table" : ""}><thead><tr><th>{t("ORDER")}</th><th>{t(showSalesDetails ? "CUSTOMER / ITEMS" : "CUSTOMER / ITEM")}</th><th>{t("BRANCH")}</th><th>{t(showSalesDetails ? "DATE & TIME" : "DATE")}</th>{showSalesDetails && <><th>{t("UNITS SOLD")}</th><th>{t("SOLD BY")}</th></>}<th>{t("PAYMENT / CATEGORY")}</th><th>{t(showSalesDetails ? "TOTAL" : "AMOUNT")}</th>{showSalesDetails && <th>{t("GROSS PROFIT")}</th>}<th>{t("STATUS")}</th>{canShowActions && <th>{t("ACTIONS")}</th>}</tr></thead><tbody>{rows.map((row) => <tr key={row.id}>
    <td className="strong-cell">{row.id}</td>
    <td>{showSalesDetails ? <><div className="sale-customer-name"><span className="customer-avatar">{(row.customer || t("Sale")).split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><strong>{row.customer}</strong></div><SaleItems items={row.items} currency={currency} /></> : <span className="customer-cell"><span className="customer-avatar">{(row.customer || t("Sale")).split(" ").map((part) => part[0]).join("").slice(0, 2)}</span>{row.customer}</span>}</td>
    <td>{row.branch || "-"}</td><td>{formatLocalDate(row.date, locale, true)}</td>{showSalesDetails && <><td className="strong-cell">{Number(row.totalQuantity || 0).toLocaleString(locale)}</td><td>{row.cashier || t("Team member")}</td></>}<td>{t(row.method)}</td><td className="strong-cell">{money(row.amount, currency, locale)}</td>
    {showSalesDetails && <td className="sale-profit-cell">{row.status === "Completed" ? money(row.grossProfit, currency, locale) : "—"}</td>}
    <td><span className={`status-pill ${(row.status || "Completed").toLowerCase()}`}><i />{t(row.status || "Completed")}</span></td>
    {canShowActions && <td><div className="sale-row-actions">
      {onVoidSale && row.status === "Completed" && <button type="button" className="sale-void-button" onClick={() => onVoidSale(row)} disabled={busy} aria-label={t("Void sale {receipt}", { receipt: row.id })}><Ban size={14} />{t("Void sale")}</button>}
      {onDeleteSale && ["Completed", "voided"].includes(row.status) && <button type="button" className="sale-delete-button" onClick={() => onDeleteSale(row)} disabled={busy} aria-label={t("Permanently delete sale {receipt}", { receipt: row.id })}><Trash2 size={14} />{t("Delete permanently")}</button>}
      {row.status !== "Completed" && row.status !== "voided" && <span aria-label={t("No action available")}>—</span>}
    </div></td>}
  </tr>)}</tbody></table>{rows.length === 0 && <p className="empty-note">{t(emptyMessage)}</p>}</div>;
}

function RecentSalesList({ rows, currency, isAdmin, onVoidSale, onDeleteSale, busy }) {
  const { t, locale } = useLanguage();
  if (rows.length === 0) return <p className="empty-note">{t("No recent sales to show.")}</p>;
  return <div className="recent-sales-list">
    {rows.map((sale) => <article className="recent-sale-card" key={sale.saleId}>
      <div className="recent-sale-heading">
        <div className="recent-sale-identity">
          <strong>{sale.id}</strong>
          <span>{sale.customer}</span>
        </div>
        <span className={`status-pill ${(sale.status || "Completed").toLowerCase()}`}><i />{t(sale.status || "Completed")}</span>
        <strong className="recent-sale-total">{money(sale.amount, currency, locale)}</strong>
      </div>
      <div className="recent-sale-meta">
        <span><Building2 size={14} />{sale.branch || t("Branch")}</span>
        <span><UserRound size={14} />{sale.cashier || t("Team member")}</span>
        <span><CalendarDays size={14} />{formatLocalDate(sale.date, locale, true)}</span>
        <span>{t(sale.method)}</span>
      </div>
      <SaleItems items={sale.items} currency={currency} defaultOpen />
      {isAdmin && <div className="recent-sale-actions">
        {onVoidSale && sale.status === "Completed" && <button type="button" className="sale-void-button" onClick={() => onVoidSale(sale)} disabled={busy} aria-label={t("Void sale {receipt}", { receipt: sale.id })}>
          <Ban size={14} />{t("Void sale")}
        </button>}
        {onDeleteSale && ["Completed", "voided"].includes(sale.status) && <button type="button" className="sale-delete-button" onClick={() => onDeleteSale(sale)} disabled={busy} aria-label={t("Permanently delete sale {receipt}", { receipt: sale.id })}>
          <Trash2 size={14} />{t("Delete permanently")}
        </button>}
      </div>}
    </article>)}
  </div>;
}

function TeamMembersTable({ members, branches, onAssignBranch, onEdit, disabled }) {
  const { t } = useLanguage();
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  return <div className="table-scroll"><table className="team-table"><thead><tr><th>{t("User")}</th><th>{t("Role")}</th><th>{t("Branch")}</th><th>{t("Status")}</th><th>{t("Actions")}</th></tr></thead><tbody>
    {members.map((member) => {
      const name = member.full_name || member.email;
      const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
      const role = t(({ admin: "Admin", manager: "Branch Manager", cashier: "Staff", inventory_officer: "Inventory Officer" })[member.role] || member.role);
      const branchName = member.branch_id ? branchNames.get(member.branch_id) || t("Unassigned") : member.role === "admin" ? t("All Branches") : t("Unassigned");
      const statusKey = member.status === "invited" ? "Invited" : member.status === "active" ? "Active" : "Unavailable";
      const status = t(statusKey);
      const statusClass = statusKey === "Invited" ? "pending" : statusKey === "Active" ? "completed" : "unknown";
      return <tr key={member.id}>
        <td><span className="team-user"><span className="customer-avatar">{initials || "U"}</span><span><strong>{name}</strong><small>{member.email}</small></span></span></td>
        <td><span className={`role-badge role-${member.role}`}>{role}</span></td>
        <td>{branchName === t("Unassigned") ? <span className="branch-unassigned">{branchName}</span> : branchName}</td>
        <td><span className={`status-pill ${statusClass}`}><i />{status}</span></td>
        <td><div className="team-actions"><button type="button" className="team-action-button assign-action" onClick={() => onAssignBranch(member)} disabled={disabled} title={disabled ? t("Deploy the team-management function to enable this action.") : undefined}>{t("Assign Branch")}</button><button type="button" className="team-action-button edit-action" onClick={() => onEdit(member)} disabled={disabled} title={disabled ? t("Deploy the team-management function to enable this action.") : undefined}>{t("Edit / Remove")}</button></div></td>
      </tr>;
    })}
  </tbody></table>{members.length === 0 && <p className="empty-note">{t("No team members match your search.")}</p>}</div>;
}

const samsungBrandAliases = new Set(["samsung", "sumsung", "samaung", "samusung", "samsumg"]);
const inferredCustomerBrands = [
  { name: "Samsung", pattern: /\b(samsung|sumsung|samaung|samusung|samsumg|galaxy)\b/i },
  { name: "Apple", pattern: /\b(apple|iphone|ipad|airpods)\b/i },
  { name: "Xiaomi", pattern: /\b(xiaomi|redmi|poco)\b/i },
  { name: "Tecno", pattern: /\btecno\b/i },
  { name: "Infinix", pattern: /\binfinix\b/i },
  { name: "Nokia", pattern: /\bnokia\b/i },
  { name: "Huawei", pattern: /\bhuawei\b/i },
  { name: "Honor", pattern: /\bhonor\b/i },
  { name: "Oppo", pattern: /\boppo\b/i },
  { name: "Vivo", pattern: /\bvivo\b/i },
  { name: "OnePlus", pattern: /\boneplus\b/i },
  { name: "Motorola", pattern: /\b(motorola|moto)\b/i },
  { name: "Google", pattern: /\b(google|pixel)\b/i },
  { name: "Realme", pattern: /\brealme\b/i },
  { name: "Itel", pattern: /\bitel\b/i },
  { name: "JBL", pattern: /\bjbl\b/i },
  { name: "Anker", pattern: /\banker\b/i },
];

function getCustomerBrand(product) {
  const brand = String(product.brand || "").trim();
  const searchText = [brand, product.name, product.model].filter(Boolean).join(" ");
  const brandTokens = searchText.toLowerCase().split(/[^a-z0-9]+/);
  if (brandTokens.some((token) => samsungBrandAliases.has(token))) return "Samsung";
  if (brand) return brand;
  return inferredCustomerBrands.find(({ pattern }) => pattern.test(searchText))?.name || "";
}

function getCatalogStorageOptions(products) {
  return [...new Set(products
    .map((product) => product.storageGb)
    .filter((storage) => storage != null && Number.isFinite(Number(storage)) && Number(storage) > 0)
    .map(Number))]
    .sort((left, right) => left - right);
}

function ProductSpecifications({ product }) {
  const { t } = useLanguage();
  const specifications = [
    { label: "Brand", value: getCustomerBrand(product) },
    { label: "Model", value: product.model },
    { label: "Storage", value: product.storageGb ? `${product.storageGb} GB` : "" },
    { label: "Color", value: product.deviceColor },
  ].filter((specification) => specification.value);

  if (!specifications.length) {
    return <p className="customer-product-specs-empty">{t("No specifications listed")}</p>;
  }

  return <dl className="customer-product-specs" aria-label={t("Specifications")}>
    {specifications.map((specification) => <div key={specification.label}>
      <dt>{t(specification.label)}</dt>
      <dd>{specification.value}</dd>
    </div>)}
  </dl>;
}

function ProductTile({ product, onSellOne, currency, disabled }) {
  const { t, locale } = useLanguage();
  const details = [product.brand, product.model, product.storageGb ? `${product.storageGb} GB` : null, product.deviceColor].filter(Boolean).join(" · ");
  return <article className="pos-product"><ProductArtwork product={product} variant="pos" /><span className="pos-product-info"><strong>{product.name}</strong><small>{details || t(product.category)} · {t("{count} in stock", { count: product.stock.toLocaleString(locale) })}</small><b>{money(product.price, currency, locale)}</b></span><button type="button" className="pos-sell-button" onClick={() => onSellOne(product)} disabled={disabled}>{t("Sell one")}</button></article>;
}

function CustomerOrderProgress({ status }) {
  const { t } = useLanguage();
  const steps = [
    { id: "pending", label: "Request sent" },
    { id: "confirmed", label: "Confirmed" },
    { id: "ready", label: "Ready for pickup" },
    { id: "completed", label: "Completed" },
  ];
  if (status === "cancelled") {
    return <p className="customer-order-cancelled"><Ban size={15} />{t("This order was cancelled.")}</p>;
  }
  const currentStep = steps.findIndex((step) => step.id === status);
  if (currentStep < 0) return null;
  return <ol className="customer-order-progress" aria-label={t("Order progress")}>
    {steps.map((step, index) => <li
      key={step.id}
      className={index < currentStep ? "complete" : index === currentStep ? "current" : ""}
      aria-current={index === currentStep ? "step" : undefined}
    >
      <span className="customer-order-progress-dot">{index < currentStep ? <Check size={11} /> : index + 1}</span>
      <small>{t(step.label)}</small>
    </li>)}
  </ol>;
}

function CustomerOrderPaymentStatus({ status }) {
  const { t } = useLanguage();
  const labels = {
    awaiting_collection: "Payment due at collection",
    awaiting_reference: "Waiting for payment reference",
    reference_submitted: "Payment reference submitted; awaiting branch review",
    verified: "Transfer verified",
    rejected: "Payment reference rejected",
    paid: "Paid",
    refund_required: "Refund must be arranged manually",
  };
  const isComplete = status === "verified" || status === "paid";
  const needsAttention = status === "rejected" || status === "refund_required";
  const Icon = isComplete ? Check : needsAttention ? AlertTriangle : CreditCard;
  return <p className={`customer-order-payment-status${isComplete ? " is-complete" : needsAttention ? " needs-attention" : ""}`}>
    <Icon size={14} /><span><strong>{t("Payment status")}:</strong> {t(labels[status] || "Payment status")}</span>
  </p>;
}

function CustomerPaymentProof({ path, compact = false }) {
  const { t } = useLanguage();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setUrl("");
    setError("");
    setLoading(true);
    getCustomerOrderPaymentProofUrl(path)
      .then((signedUrl) => {
        if (active) setUrl(signedUrl);
      })
      .catch((proofError) => {
        if (active) setError(proofError.message || t("Unable to load payment screenshot."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, attempt, t]);

  return <div className={`customer-payment-proof${compact ? " customer-payment-proof-compact" : ""}`}>
    {loading && <p aria-live="polite">{t("Loading payment screenshot...")}</p>}
    {error && <div className="customer-payment-proof-error" role="alert">
      <strong>{t("Unable to load payment screenshot.")}</strong>
      <small>{error}</small>
      <button type="button" onClick={() => setAttempt((current) => current + 1)}>{t("Retry")}</button>
    </div>}
    {url && <a className="customer-payment-proof-link" href={url} target="_blank" rel="noreferrer">
      <img
        src={url}
        alt={t("Payment screenshot")}
        onError={() => {
          setUrl("");
          setError(t("Payment screenshot preview could not be loaded. Refresh the link and retry."));
        }}
      />
      <span>{t("View payment screenshot")}</span>
    </a>}
  </div>;
}

function CustomerPortal({
  portal,
  busy,
  error,
  toast,
  onSignOut,
  onRefresh,
  onPlaceOrder,
  onSubmitPaymentReference,
  onSaveProfile,
}) {
  const { t, locale } = useLanguage();
  const [tab, setTab] = useState("Home");
  const [orderHistoryTab, setOrderHistoryTab] = useState("Orders");
  const [orderConfirmationId, setOrderConfirmationId] = useState("");
  const [isOrderSheetOpen, setIsOrderSheetOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [detailsProduct, setDetailsProduct] = useState(null);
  const orderSheetCloseRef = useRef(null);
  const [branchId, setBranchId] = useState(portal.customer.branchId || portal.branches[0]?.id || "");
  const [cart, setCart] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [inventorySearch, setInventorySearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All items");
  const [brandFilter, setBrandFilter] = useState("All brands");
  const [storageFilter, setStorageFilter] = useState("All storage");
  const [catalogSort, setCatalogSort] = useState("featured");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentReferences, setPaymentReferences] = useState({});
  const [paymentProofFiles, setPaymentProofFiles] = useState({});
  const [profile, setProfile] = useState({
    name: portal.customer.name || "",
    phone: portal.customer.phone || "",
    address: portal.customer.address || "",
  });
  const moneyText = (value) => money(value, portal.organization.currency, locale);
  const selectTab = (nextTab) => {
    setTab(nextTab);
    setIsOrderSheetOpen(false);
    setIsMoreMenuOpen(false);
  };
  const branchName = (id) => portal.branches.find((branch) => branch.id === id)?.name || t("Branch");
  const stockFor = (product) => product.branchStocks.find((branch) => branch.branchId === branchId)?.quantity || 0;
  const categories = [...new Set(portal.products.map((product) => product.category).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
  const brands = [...new Set(portal.products
    .filter((product) => categoryFilter === "All items" || product.category === categoryFilter)
    .map(getCustomerBrand)
    .filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
  useEffect(() => {
    if (!portal.branches.some((branch) => branch.id === branchId)) {
      setBranchId(portal.branches[0]?.id || "");
    }
  }, [branchId, portal.branches]);
  useEffect(() => {
    if (!isOrderSheetOpen) return undefined;
    orderSheetCloseRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsOrderSheetOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOrderSheetOpen]);
  useEffect(() => {
    if (!isMoreMenuOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsMoreMenuOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMoreMenuOpen]);
  useEffect(() => {
    if (!detailsProduct) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setDetailsProduct(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [detailsProduct]);
  const normalizedSearch = catalogSearch.trim().toLocaleLowerCase();
  const brandProducts = portal.products.filter((product) =>
    (categoryFilter === "All items" || product.category === categoryFilter)
    && (brandFilter === "All brands" || getCustomerBrand(product) === brandFilter));
  const storageOptions = getCatalogStorageOptions(brandProducts);
  const visibleProducts = portal.products
    .filter((product) => {
      const matchesCategory = categoryFilter === "All items" || product.category === categoryFilter;
      const matchesBrand = brandFilter === "All brands" || getCustomerBrand(product) === brandFilter;
      const matchesStorage = storageFilter === "All storage" || Number(product.storageGb) === Number(storageFilter);
      const searchableText = [
        product.name,
        product.sku,
        product.brand,
        getCustomerBrand(product),
        product.model,
        product.deviceColor,
        product.category,
        product.storageGb ? `${product.storageGb} GB` : "",
      ].filter(Boolean).join(" ").toLocaleLowerCase();
      return matchesCategory && matchesBrand && matchesStorage && (!normalizedSearch || searchableText.includes(normalizedSearch));
    })
    .sort((left, right) => {
      if (catalogSort === "price-low") return left.price - right.price || left.name.localeCompare(right.name);
      if (catalogSort === "price-high") return right.price - left.price || left.name.localeCompare(right.name);
      if (catalogSort === "name") return left.name.localeCompare(right.name);
      return Number(stockFor(right) > 0) - Number(stockFor(left) > 0) || left.name.localeCompare(right.name);
    });
  const cartItemCount = cart.reduce((total, item) => total + item.quantity, 0);
  const cartSubtotal = cart.reduce((total, item) => total + item.price * item.quantity, 0);
  const cartTax = Math.round(cartSubtotal * Number(portal.organization.tax_rate || 0) * 100) / 100;
  const cartTotal = cartSubtotal + cartTax;
  const updateQuantity = (product, delta) => setCart((items) => {
    const current = items.find((item) => item.id === product.id);
    const nextQuantity = (current?.quantity || 0) + delta;
    if (nextQuantity < 0 || nextQuantity > stockFor(product) || nextQuantity > 99) return items;
    return nextQuantity === 0
      ? items.filter((item) => item.id !== product.id)
      : current
        ? items.map((item) => item.id === product.id ? { ...item, quantity: nextQuantity } : item)
        : [...items, { ...product, quantity: nextQuantity }];
  });
  const selectPickupBranch = (nextBranchId) => {
    if (nextBranchId === branchId) return true;
    if (cart.length && !window.confirm(t("Changing the pickup branch will clear your current order. Continue?"))) return false;
    setBranchId(nextBranchId);
    setCart([]);
    return true;
  };
  const orderProductFromInventory = (product, targetBranchId) => {
    const available = Number(product.branchStocks.find((branch) => branch.branchId === targetBranchId)?.quantity || 0);
    if (available < 1 || !selectPickupBranch(targetBranchId)) return false;
    const branchCart = branchId === targetBranchId ? cart : [];
    const currentItem = branchCart.find((item) => item.id === product.id);
    const currentQuantity = currentItem?.quantity || 0;
    if (currentQuantity >= available || currentQuantity >= 99) return false;
    const nextQuantity = currentQuantity + 1;
    setCart(currentItem
      ? branchCart.map((item) => item.id === product.id ? { ...item, quantity: nextQuantity } : item)
      : [...branchCart, { ...product, quantity: nextQuantity }]);
    setInventorySearch("");
    setIsOrderSheetOpen(false);
    setTab("Shop");
    window.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  };
  const orderFromProductDetails = (product, targetBranchId) => {
    if (orderProductFromInventory(product, targetBranchId)) setDetailsProduct(null);
  };
  const placeOrder = async (event) => {
    event.preventDefault();
    setOrderConfirmationId("");
    const result = await onPlaceOrder({ branchId, items: cart, note, paymentMethod });
    if (result) {
      setOrderConfirmationId(typeof result === "string" ? result : "");
      setCart([]);
      setNote("");
      setIsOrderSheetOpen(false);
      setTab("Orders");
    }
  };
  const saveProfile = async (event) => {
    event.preventDefault();
    await onSaveProfile(profile);
  };
  const submitPaymentReference = async (event, orderId) => {
    event.preventDefault();
    const success = await onSubmitPaymentReference({
      orderId,
      reference: paymentReferences[orderId] || "",
      proofFile: paymentProofFiles[orderId],
    });
    if (success) {
      setPaymentReferences((references) => ({ ...references, [orderId]: "" }));
      setPaymentProofFiles((proofFiles) => {
        const nextProofFiles = { ...proofFiles };
        delete nextProofFiles[orderId];
        return nextProofFiles;
      });
    }
  };
  const selectedPaymentAccount = paymentMethod === "telebirr"
    ? portal.organization.telebirr_account_number
    : paymentMethod === "cbe" ? portal.organization.cbe_birr_account_number : null;
  const tabs = [
    { id: "Home", icon: House },
    { id: "Shop", icon: ShoppingBag },
    { id: "Inventory", icon: Boxes },
    { id: "About us", icon: Info },
    { id: "Contact", icon: MapPin },
    { id: "Orders", icon: ClipboardList },
    { id: "My account", icon: UserRound },
  ];
  const desktopTabs = tabs.filter(({ id }) => id !== "My account");
  const mobileTabs = [
    ...tabs.filter(({ id }) => ["Home", "Shop", "Inventory", "Orders"].includes(id)),
    { id: "More", icon: Ellipsis },
  ];
  const inventoryProducts = portal.products
    .filter((product) => [
      product.name,
      product.brand,
      product.model,
      product.sku,
      product.category,
      product.deviceColor,
      product.storageGb ? `${product.storageGb} GB` : "",
    ].filter(Boolean).join(" ").toLocaleLowerCase().includes(inventorySearch.trim().toLocaleLowerCase()))
    .sort((left, right) => left.name.localeCompare(right.name));
  const storeStockCount = portal.products.reduce((total, product) => total
    + product.branchStocks.reduce((branchTotal, branch) => branchTotal + Number(branch.quantity || 0), 0), 0);
  const companyName = "Degu Smart Phone Distributor Center";
  const contactPhone = "0931060870";
  const contactEmail = "tnsae54@gmail.com";
  const organizationName = portal.organization.name?.trim();
  const storeName = organizationName && organizationName !== "My organization"
    ? organizationName
    : companyName;
  const productMetric = portal.products.length
    ? portal.products.length.toLocaleString(locale)
    : "15+";
  const branchMetric = portal.branches.length
    ? portal.branches.length.toLocaleString(locale)
    : "5";
  const stockMetric = storeStockCount
    ? storeStockCount.toLocaleString(locale)
    : "108+";
  const socialChannels = [
    { name: "Telegram", icon: Send, tone: "telegram", href: "https://t.me/Tnsu19", username: "@Tnsu19" },
    { name: "Instagram", icon: Instagram, tone: "instagram" },
    { name: "X / Twitter", icon: X, tone: "x" },
    { name: "TikTok", icon: Music2, tone: "tiktok" },
  ];
  const featuredProducts = [...portal.products]
    .sort((left, right) => Number(stockFor(right) > 0) - Number(stockFor(left) > 0) || left.name.localeCompare(right.name))
    .slice(0, 4);
  const activeCustomerOrderCount = portal.orders.filter((order) => ["pending", "confirmed", "ready"].includes(order.status)).length;
  const latestCustomerOrder = [...portal.orders]
    .sort((left, right) => String(right.created_at || "").localeCompare(String(left.created_at || "")))[0];
  const customerFirstName = String(portal.customer.name || t("Customer")).trim().split(/\s+/)[0] || t("Customer");
  const storeBrands = [...portal.products.reduce((summary, product) => {
    const brand = getCustomerBrand(product);
    if (!brand) return summary;
    const item = summary.get(brand) || { name: brand, count: 0, stock: 0 };
    item.count += 1;
    item.stock += product.branchStocks.reduce((total, branch) => total + Number(branch.quantity || 0), 0);
    summary.set(brand, item);
    return summary;
  }, new Map()).values()].sort((left, right) => left.name.localeCompare(right.name));
  const shopByBrand = (brand) => {
    setCategoryFilter("All items");
    setBrandFilter(brand);
    setStorageFilter("All storage");
    setCatalogSearch("");
    selectTab("Shop");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const shopByCategory = (category) => {
    setCategoryFilter(category);
    setBrandFilter("All brands");
    setStorageFilter("All storage");
    setCatalogSearch("");
    selectTab("Shop");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const pageHeading = {
    Inventory: ["STORE INVENTORY", "Availability by branch", "Check current product availability at each pickup location."],
    Orders: ["ORDER HISTORY", "Orders & purchases", "Track your requests, payment status, and completed purchases."],
    "My account": ["ACCOUNT SETTINGS", "My account", "Manage the contact details used for your customer account."],
  }[tab];

  return <div className="customer-portal">
    <div className="customer-portal-main">
    <header className="customer-portal-header">
      <div className="customer-storefront-brand"><Logo small /><div><strong>{storeName}</strong><span>{t("Phones & accessories")}</span></div></div>
      <div className="customer-mobile-brand"><Logo small /><div className="customer-portal-store"><strong>{storeName}</strong><span>{t("Online store")}</span></div></div>
      <nav className="customer-store-nav" aria-label={t("Store navigation")}>
        {desktopTabs.map(({ id, icon: Icon }) => <button key={id} type="button" className={tab === id ? "selected" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => selectTab(id)}>
          <Icon size={16} /><span>{t(id)}</span>{id === "Shop" && cartItemCount > 0 && <i>{cartItemCount.toLocaleString(locale)}</i>}
        </button>)}
      </nav>
      <div className="customer-portal-header-actions">
        <button type="button" className="customer-header-cart" onClick={() => selectTab("Shop")} aria-label={t("Open shopping cart")}>
          <ShoppingCart size={18} /><span>{t("Cart")}</span>{cartItemCount > 0 && <i>{cartItemCount.toLocaleString(locale)}</i>}
        </button>
        <button type="button" className={`customer-header-account${tab === "My account" ? " selected" : ""}`} onClick={() => selectTab("My account")} aria-label={t("Open my account")}><UserRound size={17} /><span>{portal.customer.name}</span></button>
        <LanguagePicker className="topbar-language" />
        <button type="button" className="customer-header-logout" onClick={onSignOut} aria-label={t("Log out")}><LogOut size={17} /><span>{t("Log out")}</span></button>
      </div>
    </header>
    <main className="customer-portal-content">
      {pageHeading && <PageHeading eyebrow={t(pageHeading[0])} title={t(pageHeading[1])} description={t(pageHeading[2])} />}
      {error && <div className="app-error" role="alert">{t(error)}</div>}

      {tab === "Home" && <section className="customer-home-page">
        <div className="customer-home-hero">
          <div className="customer-home-hero-copy">
            <span className="customer-home-eyebrow"><ShoppingBag size={14} />{t("WELCOME BACK, {name}", { name: customerFirstName })}</span>
            <h1>{t("Find your next phone or accessory.")}</h1>
            <p>{t("Browse the store catalog, compare live stock at each pickup branch, and place your order online.")}</p>
            <div className="customer-home-actions">
              <Button icon={ShoppingBag} onClick={() => selectTab("Shop")}>{t("Shop products")}</Button>
              <Button variant="outline" icon={ClipboardList} onClick={() => selectTab("Orders")}>{t("Track my orders")}</Button>
            </div>
          </div>
          <div className="customer-home-hero-art" aria-hidden="true"><ShoppingBag size={78} strokeWidth={1.35} /><span><Check size={18} /></span></div>
        </div>
        <div className="customer-home-metrics">
          <article><span><Package size={17} /></span><div><strong>{portal.products.length.toLocaleString(locale)}</strong><small>{t("Products in catalog")}</small></div></article>
          <article><span><Boxes size={17} /></span><div><strong>{portal.branches.length.toLocaleString(locale)}</strong><small>{t("Pickup branches")}</small></div></article>
          <article><span><Check size={17} /></span><div><strong>{storeStockCount.toLocaleString(locale)}</strong><small>{t("Units available across branches")}</small></div></article>
        </div>
        <section className="customer-home-orders">
          <div className="customer-home-section-heading"><div><span className="eyebrow">{t("ACCOUNT OVERVIEW")}</span><h2>{t("Your orders")}</h2></div><button type="button" className="customer-home-text-link" onClick={() => selectTab("Orders")}>{t("View order history")} <ChevronRight size={16} /></button></div>
          <div className="customer-home-orders-card">
            <div className="customer-home-orders-count"><span><ClipboardList size={19} /></span><div><small>{t("Orders in progress")}</small><strong>{activeCustomerOrderCount.toLocaleString(locale)}</strong><p>{t("Follow updates from your pickup branch.")}</p></div></div>
            {latestCustomerOrder
              ? <div className="customer-home-latest-order-wrap">
                <button type="button" className="customer-home-latest-order" onClick={() => selectTab("Orders")}>
                  <span className="customer-home-latest-copy"><small>{t("LATEST ORDER")} · {formatLocalDate(latestCustomerOrder.created_at, locale, true)}</small><strong>{t("Order request")} · {latestCustomerOrder.id.slice(0, 8).toUpperCase()}</strong><span>{branchName(latestCustomerOrder.branch_id)} · {moneyText(latestCustomerOrder.total)}</span></span>
                  <span className={`status-pill ${latestCustomerOrder.status === "completed" ? "completed" : latestCustomerOrder.status === "cancelled" ? "voided" : "pending"}`}><i />{t(latestCustomerOrder.status)}</span><ArrowUpRight size={16} />
                </button>
                <div className="customer-home-latest-order-progress">
                  <CustomerOrderProgress status={latestCustomerOrder.status} />
                  {latestCustomerOrder.payment_method && <p className="user-invite-note">{t("Payment method")}: {t(({ cash: "Cash", card: "Card", mobile: "Mobile money", telebirr: "Telebirr", cbe: "CBE Birr" })[latestCustomerOrder.payment_method] || latestCustomerOrder.payment_method)}</p>}
                  <CustomerOrderPaymentStatus status={latestCustomerOrder.payment_status} />
                  {latestCustomerOrder.payment_reference && <p className="dashboard-customer-order-reference"><span>{t("Submitted reference")}:</span> <code>{latestCustomerOrder.payment_reference}</code></p>}
                  {latestCustomerOrder.payment_proof_path && <CustomerPaymentProof path={latestCustomerOrder.payment_proof_path} compact />}
                </div>
              </div>
              : <div className="customer-home-no-orders"><div><strong>{t("No orders yet")}</strong><span>{t("Your latest order updates will appear here.")}</span></div><Button variant="outline" icon={ShoppingBag} onClick={() => selectTab("Shop")}>{t("Start shopping")}</Button></div>}
          </div>
        </section>
        {storeBrands.length > 0 && <section className="customer-home-brand-section">
          <div className="customer-home-section-heading"><div><span className="eyebrow">{t("SHOP BY BRAND")}</span><h2>{t("Choose your favorite brand")}</h2></div><button type="button" className="customer-home-text-link" onClick={() => shopByBrand("All brands")}>{t("View all products")} <ChevronRight size={16} /></button></div>
          <div className="customer-home-brand-grid">{storeBrands.map((brand, index) => <button key={brand.name} type="button" className={`customer-home-brand-card tone-${index % 4}`} aria-label={t("Shop {brand}", { brand: brand.name })} onClick={() => shopByBrand(brand.name)}>
            <span className="customer-home-brand-mark">{brand.name.slice(0, 2).toUpperCase()}</span>
            <span className="customer-home-brand-copy"><strong>{t(brand.name)}</strong><small>{t("{count} products", { count: brand.count.toLocaleString(locale) })}</small></span>
            <span className="customer-home-brand-stock">{t("{count} in stock", { count: brand.stock.toLocaleString(locale) })}</span>
            <ChevronRight className="customer-home-brand-arrow" size={16} />
          </button>)}</div>
        </section>}
        <div className="customer-home-section-heading"><div><span className="eyebrow">{t("SHOP BY CATEGORY")}</span><h2>{t("Explore the collection")}</h2></div><button type="button" className="customer-home-text-link" onClick={() => selectTab("Shop")}>{t("View all products")} <ChevronRight size={16} /></button></div>
        {categories.length > 0
          ? <div className="customer-home-categories">{categories.slice(0, 6).map((category, index) => <button key={category} type="button" className={`customer-home-category tone-${index % 4}`} onClick={() => shopByCategory(category)}>
            <span><Package size={19} /></span><strong>{t(category)}</strong><small>{t("{count} products", { count: portal.products.filter((product) => product.category === category).length.toLocaleString(locale) })}</small>
          </button>)}</div>
          : <div className="customer-catalog-empty"><span><Package size={25} /></span><strong>{t(portal.branches.length ? "This store hasn't added products to its online catalog yet." : "This store has no active pickup branches yet.")}</strong><p>{t(portal.branches.length ? "Please check back soon or contact the store for help." : "The store has no active pickup branches. Please contact the store to ask when ordering will be available.")}</p><button type="button" onClick={onRefresh} disabled={busy}><RefreshCw size={14} />{t("Refresh products")}</button></div>}
        {featuredProducts.length > 0 && <section className="customer-home-products">
          <div className="customer-home-section-heading"><div><span className="eyebrow">{t("FROM OUR CATALOG")}</span><h2>{t("Phones & accessories")}</h2>{branchId && <small className="customer-home-stock-location"><MapPin size={12} />{t("Pickup at")} {branchName(branchId)}</small>}</div><button type="button" className="customer-home-text-link" onClick={() => selectTab("Shop")}>{t("Shop all")} <ChevronRight size={16} /></button></div>
          <div className="customer-home-product-grid">{featuredProducts.map((product) => {
            const availableStock = stockFor(product);
            return <article className="customer-home-product" key={product.id}>
              <div className={`customer-home-product-image ${product.color}`}><ProductArtwork product={product} variant="catalog" /><span className={`customer-home-stock-badge${availableStock < 1 ? " sold-out" : ""}`}>{availableStock > 0 ? t("{count} available", { count: availableStock.toLocaleString(locale) }) : product.stock > 0 ? t("No stock at this branch") : t("Sold out")}</span></div>
              <div className="customer-home-product-copy"><small>{t(product.category)}</small><h3>{product.name}</h3><strong>{moneyText(product.price)}</strong><button type="button" onClick={() => setDetailsProduct(product)}>{t("View product details")} <ChevronRight size={14} /></button></div>
            </article>;
          })}</div>
        </section>}
        <div className="customer-home-service-row">
          <article><Boxes size={19} /><div><strong>{t("Branch-by-branch availability")}</strong><span>{t("Check current stock before choosing a pickup location.")}</span></div></article>
          <article><ClipboardList size={19} /><div><strong>{t("Order tracking")}</strong><span>{t("Review order status and payment updates from your account.")}</span></div></article>
          <article><MapPin size={19} /><div><strong>{t("Convenient pickup")}</strong><span>{t("Choose from the store's active branches at checkout.")}</span></div></article>
        </div>
      </section>}

      {tab === "About us" && <section className="customer-info-page">
        <div className="customer-info-hero customer-about-hero"><span className="eyebrow">{t("ABOUT DEGU SMART PHONE DISTRIBUTOR CENTER")}</span><h1>{t("About Degu Smart Phone Distributor Center")}</h1><p>{t("Your trusted distributor for genuine smartphones and quality mobile accessories across 5 connected branches in Addis Ababa—including Main Branch, Ayat, Bole, and Jemo. Browse by brand and model, view transparent ETB prices, check live stock at every branch, and place your online order for fast pickup.")}</p></div>
        <div className="customer-about-metrics">
          <article><span><Package size={18} /></span><div><strong>{productMetric}</strong><small>{t("Total Products in Catalog")}</small><p>{t("Smartphones & genuine accessories")}</p></div></article>
          <article><span><MapPin size={18} /></span><div><strong>{branchMetric}</strong><small>{t("Active Branches")}</small><p>{t("Main Branch, Ayat, Bole, Jemo & more")}</p></div></article>
          <article><span><Boxes size={18} /></span><div><strong>{stockMetric}</strong><small>{t("Total Units Available Across Branches")}</small><p>{t("Live inventory synced in real time")}</p></div></article>
        </div>
        <section className="customer-about-cta"><div><span className="eyebrow">{t("A CLEAR WAY TO SHOP")}</span><h2>{t("Transparent Prices, Live 5-Branch Stock & Easy Online Ordering")}</h2><p>{t("Every smartphone and accessory listed in our catalog is synced in real time with our 5-branch inventory and sales system. Filter easily by brand and model (Apple iPhone, Samsung Galaxy, TECNO Spark, and genuine accessories), see exact upfront prices in ETB, check live unit availability per branch, and submit an online order request for your chosen pickup branch.")}</p><small>{t("Pickup stock is confirmed by the branch before an order is reserved.")}</small><div className="customer-about-actions"><Button icon={ShoppingBag} onClick={() => selectTab("Shop")}>{t("Browse the Catalog")}</Button><Button variant="outline" icon={MapPin} onClick={() => selectTab("Contact")}>{t("Contact a Branch")}</Button></div></div></section>
        <div className="customer-about-features">
          <article><span><Smartphone size={19} /></span><div><h3>{t("All Top Brands & Models")}</h3><p>{t("Genuine Apple, Samsung, TECNO smartphones and certified accessories with clear specifications and upfront ETB pricing.")}</p></div></article>
          <article><span><Boxes size={19} /></span><div><h3>{t("Real-Time 5-Branch Stock")}</h3><p>{t("Live unit counts across Main Branch, Ayat, Bole, Jemo, and partner locations so you always know where your model is in stock.")}</p></div></article>
          <article><span><Truck size={19} /></span><div><h3>{t("Fast Online Order & Pickup")}</h3><p>{t("Select your brand, model, and preferred pickup branch online, then wait for branch confirmation before visiting.")}</p></div></article>
        </div>
      </section>}

      {tab === "Contact" && <section className="customer-info-page customer-contact-page">
        <section className="customer-contact-hero">
          <div className="customer-contact-hero-copy">
            <span className="eyebrow">{t("CONTACT DEGU SMART PHONE DISTRIBUTOR CENTER")}</span>
            <h1>{t("We're here to help.")}</h1>
            <p>{t("Questions about a phone, accessories, or pickup? Call or email our team and we'll be happy to help.")}</p>
            <div className="customer-contact-hero-actions">
              <a className="customer-contact-primary" href="tel:+251931060870"><Phone size={17} /><span>{t("Call us")}<strong>{contactPhone}</strong></span></a>
              <a className="customer-contact-secondary" href={`mailto:${contactEmail}`}><Mail size={17} /><span>{t("Email us")}<strong>{contactEmail}</strong></span></a>
            </div>
          </div>
          <div className="customer-contact-art" aria-hidden="true">
            <div className="customer-contact-art-orbit" />
            <span className="customer-contact-art-phone"><Phone size={30} /></span>
            <span className="customer-contact-art-mail"><Mail size={19} /></span>
            <span className="customer-contact-art-send"><Send size={18} /></span>
            <div className="customer-contact-art-caption"><strong>{t("Degu customer care")}</strong><small>{t("Here when you need us")}</small></div>
          </div>
        </section>
        <section className="customer-social-section">
          <div className="customer-home-section-heading"><div><span className="eyebrow">{t("STAY CONNECTED")}</span><h2>{t("Follow Degu")}</h2></div><span className="customer-contact-count">{t("Telegram: @Tnsu19")}</span></div>
          <div className="customer-social-grid">
            {socialChannels.map(({ name, icon: Icon, tone, href, username }) => {
              const cardContent = <>
                <span className="customer-social-icon"><Icon size={19} /></span>
                <div><strong>{name}</strong><small>{username || t("Official profile coming soon")}</small></div>
                <span className="customer-social-status">{href ? t("Open chat") : t("Coming soon")}</span>
              </>;
              const className = `customer-social-card tone-${tone}${href ? " customer-social-card-link" : ""}`;
              return href
                ? <a className={className} key={name} href={href} target="_blank" rel="noopener noreferrer">{cardContent}</a>
                : <article className={className} key={name}>{cardContent}</article>;
            })}
          </div>
        </section>
        <section className="customer-contact-section"><div className="customer-home-section-heading"><div><span className="eyebrow">{t("PICKUP LOCATIONS")}</span><h2>{t("Our branches")}</h2></div><span className="customer-contact-count">{portal.branches.length.toLocaleString(locale)} {t("locations")}</span></div>
          {portal.branches.length > 0 ? <div className="customer-contact-grid">{portal.branches.map((branch) => <article className="customer-contact-card" key={branch.id}><span className="customer-contact-icon"><MapPin size={19} /></span><div><h3>{branch.name}</h3><p>{branch.address || t("Address not provided")}</p>{branch.address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(branch.address)}`} target="_blank" rel="noreferrer">{t("Get directions")} <ChevronRight size={14} /></a>}</div></article>)}</div>
            : <div className="customer-catalog-empty"><span><MapPin size={23} /></span><strong>{t("This store has no active pickup branches yet.")}</strong><p>{t("The store has no active pickup branches. Please contact the store to ask when ordering will be available.")}</p></div>}
        </section>
        <section className="customer-contact-help"><span><ClipboardList size={20} /></span><div><h2>{t("Need help with an order?")}</h2><p>{t("Open your order history to see the latest branch updates and payment status.")}</p></div><Button variant="outline" icon={ClipboardList} onClick={() => selectTab("Orders")}>{t("View my orders")}</Button></section>
      </section>}

      {tab === "Inventory" && <section className="customer-inventory-page">
        <div className="customer-inventory-summary">
          <article><span>{t("Active products")}</span><strong>{portal.products.length.toLocaleString(locale)}</strong><small>{t("Across the store catalog")}</small></article>
          <article><span>{t("Available units")}</span><strong>{storeStockCount.toLocaleString(locale)}</strong><small>{t("Across all pickup branches")}</small></article>
          <article><span>{t("Pickup branches")}</span><strong>{portal.branches.length.toLocaleString(locale)}</strong><small>{t("Ready to serve you")}</small></article>
        </div>
        <section className="panel customer-inventory-panel">
          <div className="customer-inventory-heading"><div><h2>{t("Availability by branch")}</h2><p>{t("Compare current stock at every active pickup location.")}</p></div><label className="customer-inventory-search"><Search size={16} /><input type="search" aria-label={t("Search inventory")} placeholder={t("Search products, brand or model")} value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} /></label></div>
          {inventoryProducts.length > 0 ? <>
            <div className="customer-inventory-table-wrap"><table className="customer-inventory-table"><thead><tr><th>{t("Product")}</th>{portal.branches.map((branch) => <th key={branch.id}>{branch.name}</th>)}<th>{t("Total available")}</th></tr></thead><tbody>
              {inventoryProducts.map((product) => {
                const total = product.branchStocks.reduce((sum, stock) => sum + Number(stock.quantity || 0), 0);
                return <tr key={product.id}><td><span className="customer-inventory-product"><ProductArtwork product={product} variant="thumbnail" /><span><strong>{product.name}</strong><small>{[product.brand, product.model, product.storageGb ? `${product.storageGb} GB` : null, product.deviceColor].filter(Boolean).join(" · ") || product.sku}</small><b>{t("Price")}: {moneyText(product.price)}</b></span></span></td>
                  {portal.branches.map((branch) => {
                    const quantity = product.branchStocks.find((stock) => stock.branchId === branch.id)?.quantity || 0;
                    const cartQuantity = branchId === branch.id ? cart.find((item) => item.id === product.id)?.quantity || 0 : 0;
                    return <td key={branch.id}><div className="customer-inventory-branch-cell"><span className={`customer-branch-stock${quantity < 1 ? " unavailable" : ""}`}>{quantity.toLocaleString(locale)}<small>{t(quantity > 0 ? "available" : "out of stock")}</small></span><button type="button" className="customer-inventory-order-button" aria-label={t("Order online")} onClick={() => orderProductFromInventory(product, branch.id)} disabled={quantity < 1 || cartQuantity >= quantity || cartQuantity >= 99}><ShoppingCart size={13} />{t("Order online")}</button></div></td>;
                  })}
                  <td className="customer-inventory-total">{total.toLocaleString(locale)}</td>
                </tr>;
              })}
            </tbody></table></div>
            <div className="customer-inventory-mobile-list">
              {inventoryProducts.map((product) => <article className="customer-inventory-mobile-card" key={product.id}>
                <div className="customer-inventory-product"><ProductArtwork product={product} variant="thumbnail" /><span><strong>{product.name}</strong><small>{[product.brand, product.model, product.storageGb ? `${product.storageGb} GB` : null, product.deviceColor].filter(Boolean).join(" · ") || product.sku}</small><b>{t("Price")}: {moneyText(product.price)}</b></span></div>
                <div className="customer-inventory-mobile-branches">{portal.branches.map((branch) => {
                  const quantity = product.branchStocks.find((stock) => stock.branchId === branch.id)?.quantity || 0;
                  const cartQuantity = branchId === branch.id ? cart.find((item) => item.id === product.id)?.quantity || 0 : 0;
                  return <div key={branch.id}><span>{branch.name}</span><strong className={quantity < 1 ? "unavailable" : ""}>{quantity.toLocaleString(locale)} <small>{t(quantity > 0 ? "available" : "out of stock")}</small></strong><button type="button" className="customer-inventory-order-button" aria-label={t("Order online")} onClick={() => orderProductFromInventory(product, branch.id)} disabled={quantity < 1 || cartQuantity >= quantity || cartQuantity >= 99}><ShoppingCart size={13} />{t("Order online")}</button></div>;
                })}</div>
              </article>)}
            </div>
          </> : <div className="customer-catalog-empty"><span><Package size={25} /></span><strong>{t(inventorySearch ? "No products found" : portal.branches.length ? "This store hasn't added products to its online catalog yet." : "This store has no active pickup branches yet.")}</strong><p>{t(inventorySearch ? "Try another search to see more products." : portal.branches.length ? "Please check back soon or contact the store for help." : "The store has no active pickup branches. Please contact the store to ask when ordering will be available.")}</p>{!inventorySearch && <button type="button" onClick={onRefresh} disabled={busy}><RefreshCw size={14} />{t("Refresh products")}</button>}</div>}
        </section>
      </section>}

      {tab === "Shop" && <div className="customer-shop-layout">
        <section className="panel customer-catalog">
          <section className="customer-shop-hero">
            <div className="customer-shop-hero-copy">
              <span className="customer-shop-eyebrow"><ShoppingBag size={14} />{t("THE STORE, JUST FOR YOU")}</span>
              <h2>{t("Find something you'll love")}</h2>
              <p>{t("Explore the live catalog, check branch availability, and send your order when you're ready.")}</p>
              <span className="customer-shop-product-count"><Package size={15} />{t("{count} products to explore", { count: portal.products.length.toLocaleString(locale) })}</span>
              <button type="button" className="customer-shop-refresh" onClick={onRefresh} disabled={busy}>
                <RefreshCw size={14} />{t("Refresh products")}
              </button>
            </div>
            <div className="customer-shop-hero-art" aria-hidden="true"><ShoppingBag size={68} strokeWidth={1.4} /><span><Check size={18} /></span></div>
          </section>
          <div className="customer-catalog-toolbar">
            <div className="customer-catalog-heading"><div><h2>{t("Shop phones and accessories")}</h2><p>{t("Choose a pickup branch to see availability.")}</p></div></div>
            <label className="customer-branch-picker"><span>{t("Pickup branch")}</span><select aria-label={t("Select branch")} value={branchId} disabled={!portal.branches.length} onChange={(event) => selectPickupBranch(event.target.value)}><option value="" disabled>{portal.branches.length ? t("Select branch") : t("No pickup branches available")}</option>{portal.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          </div>
          <div className="customer-catalog-tools">
            <label className="customer-catalog-search"><Search size={17} /><input type="search" aria-label={t("Search the store")} placeholder={t("Search products, brand or model")} value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} />{catalogSearch && <button type="button" aria-label={t("Clear search")} onClick={() => setCatalogSearch("")}><X size={15} /></button>}</label>
            <label className="customer-sort-picker"><span>{t("Sort by")}</span><select aria-label={t("Sort products")} value={catalogSort} onChange={(event) => setCatalogSort(event.target.value)}><option value="featured">{t("Recommended")}</option><option value="price-low">{t("Price: low to high")}</option><option value="price-high">{t("Price: high to low")}</option><option value="name">{t("Name: A to Z")}</option></select></label>
          </div>
          <div className="customer-category-list" aria-label={t("Filter by category")}>
            {["All items", ...categories].map((category) => <button key={category} type="button" className={categoryFilter === category ? "active" : ""} aria-pressed={categoryFilter === category} onClick={() => { setCategoryFilter(category); setBrandFilter("All brands"); setStorageFilter("All storage"); }}>{t(category)}</button>)}
          </div>
          {brands.length > 0 && <div className="customer-category-list customer-brand-list" aria-label={t("Filter by brand")}>
            {["All brands", ...brands].map((brand) => <button key={brand} type="button" className={brandFilter === brand ? "active" : ""} aria-pressed={brandFilter === brand} onClick={() => { setBrandFilter(brand); setStorageFilter("All storage"); }}>{t(brand)}</button>)}
          </div>}
          <div className="customer-catalog-filter-row">
            <div className="customer-catalog-selection">
              <strong>{brandFilter === "All brands" ? t("Browse all products") : t("{brand} products", { brand: brandFilter })}</strong>
              <span>{t("Compare product details and branch stock before choosing.")}</span>
            </div>
            {storageOptions.length > 0 && <label className="customer-storage-picker"><span>{t("Storage capacity")}</span><select aria-label={t("Filter by storage")} value={storageFilter} onChange={(event) => setStorageFilter(event.target.value)}><option value="All storage">{t("All storage")}</option>{storageOptions.map((storage) => <option key={storage} value={storage}>{storage} GB</option>)}</select></label>}
          </div>
          <div className="customer-results-line"><span>{t("Showing {count} of {total} products", { count: visibleProducts.length.toLocaleString(locale), total: portal.products.length.toLocaleString(locale) })}</span>{(catalogSearch || categoryFilter !== "All items" || brandFilter !== "All brands" || storageFilter !== "All storage") && <button type="button" onClick={() => { setCatalogSearch(""); setCategoryFilter("All items"); setBrandFilter("All brands"); setStorageFilter("All storage"); }}>{t("Clear filters")}</button>}</div>
          <div className="product-grid">
            {visibleProducts.map((product) => {
              const stock = stockFor(product);
              const item = cart.find((entry) => entry.id === product.id);
              return <article className="product-card" key={product.id}>
                <div className={`product-card-image ${product.color}`}><ProductArtwork product={product} variant="catalog" /><span className={`customer-stock-badge${stock < 1 ? " sold-out" : ""}`}>{stock > 0 ? t("In stock") : t("Sold out")}</span></div>
                <div className="product-card-body"><span className="product-category">{t(product.category)}</span><h3>{product.name}</h3><ProductSpecifications product={product} /><button type="button" className="customer-details-button" onClick={() => setDetailsProduct(product)}>{t("View product details")}</button><div className="product-card-footer"><strong>{moneyText(product.price)}</strong><span className={stock > 0 && stock <= 3 ? "customer-low-stock" : ""}>{stock > 0 ? t("{count} available", { count: stock.toLocaleString(locale) }) : t("Currently unavailable")}</span></div>
                  {item
                    ? <div className="customer-quantity-controls"><button type="button" aria-label={t("Decrease quantity")} onClick={() => updateQuantity(product, -1)}><Minus size={15} /></button><strong>{item.quantity.toLocaleString(locale)}</strong><button type="button" aria-label={t("Increase quantity")} onClick={() => updateQuantity(product, 1)} disabled={!branchId || stock < 1 || item.quantity >= stock || item.quantity >= 99}><Plus size={15} /></button></div>
                    : <button type="button" className="customer-add-button" onClick={() => updateQuantity(product, 1)} disabled={!branchId || stock < 1}><Plus size={16} />{t("Add to order")}</button>}
                </div>
              </article>;
            })}
          </div>
          {!portal.products.length && <div className="customer-catalog-empty"><span><Package size={25} /></span><strong>{t(portal.branches.length ? "This store hasn't added products to its online catalog yet." : "This store has no active pickup branches yet.")}</strong><p>{t(portal.branches.length ? "Please check back soon or contact the store for help." : "The store has no active pickup branches. Please contact the store to ask when ordering will be available.")}</p><button type="button" onClick={onRefresh} disabled={busy}><RefreshCw size={14} />{t("Refresh products")}</button></div>}
          {portal.products.length > 0 && visibleProducts.length === 0 && <div className="customer-catalog-empty"><span><Search size={25} /></span><strong>{t("No products found")}</strong><p>{t("Try another search or clear your filters to see the full catalog.")}</p><button type="button" onClick={() => { setCatalogSearch(""); setCategoryFilter("All items"); setBrandFilter("All brands"); setStorageFilter("All storage"); }}>{t("Clear filters")}</button></div>}
        </section>
        <form className={`panel customer-order-cart${isOrderSheetOpen ? " customer-order-sheet-open" : ""}`} onSubmit={placeOrder} role={isOrderSheetOpen ? "dialog" : undefined} aria-modal={isOrderSheetOpen ? "true" : undefined} aria-labelledby="customer-order-title">
          <div className="cart-heading"><div className="customer-cart-title"><span><ShoppingCart size={17} /></span><div><h2 id="customer-order-title">{t("Your order")}</h2><p>{t("{count} items", { count: cartItemCount.toLocaleString(locale) })}</p></div></div><div className="customer-cart-heading-actions">{cart.length > 0 && <button type="button" className="text-button" onClick={() => setCart([])}>{t("Clear")}</button>}<button ref={orderSheetCloseRef} type="button" className="customer-order-sheet-close" aria-label={t("Close order")} onClick={() => setIsOrderSheetOpen(false)}><X size={19} /></button></div></div>
          {cart.length > 0 ? <>
            {branchId && <p className="customer-cart-branch"><Check size={14} />{t("Pickup at")} <strong>{branchName(branchId)}</strong></p>}
            <div className="cart-items customer-cart-items">{cart.map((item) => <div className="cart-item customer-cart-item" key={item.id}><ProductArtwork product={item} variant="cart" /><span className="cart-item-copy"><strong>{item.name}</strong><small>{moneyText(item.price)} · {t("each")}</small><span className="quantity-controls"><button type="button" onClick={() => updateQuantity(item, -1)} aria-label={t("Decrease quantity")}><Minus size={13} /></button><b>{item.quantity.toLocaleString(locale)}</b><button type="button" onClick={() => updateQuantity(item, 1)} aria-label={t("Increase quantity")} disabled={item.quantity >= stockFor(item) || item.quantity >= 99}><Plus size={13} /></button></span></span><strong>{moneyText(item.price * item.quantity)}</strong></div>)}</div>
            <label className="form-field"><span>{t("Note for the branch (optional)")}</span><textarea rows="3" maxLength="500" value={note} onChange={(event) => setNote(event.target.value)} /></label>
            <div className="customer-order-summary"><div><span>{t("Subtotal")}</span><strong>{moneyText(cartSubtotal)}</strong></div><div><span>{t("Estimated tax")}</span><strong>{moneyText(cartTax)}</strong></div><div className="customer-order-grand-total"><span>{t("Estimated total")}</span><strong>{moneyText(cartTotal)}</strong></div><small>{t("Final total is confirmed by the branch when your order is reviewed.")}</small></div>
            <label className="form-field payment-select"><span>{t("Payment method")}</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="mobile">{t("Mobile money")}</option><option value="telebirr" disabled={!portal.organization.telebirr_account_number}>{t("Telebirr")}</option><option value="cbe" disabled={!portal.organization.cbe_birr_account_number}>{t("CBE Birr")}</option></select></label>
            {paymentMethod === "telebirr" || paymentMethod === "cbe"
              ? <p className="user-invite-note">{t("This is a manual transfer. Wait for branch confirmation, transfer to the store account, then submit the transaction reference and payment screenshot. Staff verify payments manually.")}</p>
              : <p className="user-invite-note">{t("This is an order request, not a payment. The branch must confirm availability before it is final. Stock is not reserved until confirmed.")}</p>}
            {(paymentMethod === "telebirr" || paymentMethod === "cbe") && !selectedPaymentAccount && <p className="form-error" role="alert">{t("This payment method is not configured by the store yet.")}</p>}
            <Button type="submit" disabled={busy || !branchId || ((paymentMethod === "telebirr" || paymentMethod === "cbe") && !selectedPaymentAccount)}>{busy ? t("Sending request...") : t("Send order request")}</Button>
          </> : <div className="customer-cart-empty customer-cart-empty-state">
            <span><ShoppingCart size={23} /></span>
            <strong>{t("Your order is empty")}</strong>
            <p>{t("Add a product from the catalog to get started.")}</p>
            <Button type="button" onClick={() => setIsOrderSheetOpen(false)}>{t("Shop")}</Button>
          </div>}
        </form>
        <button type="button" className={`customer-order-scrim${isOrderSheetOpen ? " customer-order-scrim-visible" : ""}`} aria-label={t("Close order")} onClick={() => setIsOrderSheetOpen(false)} />
        <button type="button" className={`customer-mobile-order-trigger${isOrderSheetOpen ? " is-hidden" : ""}`} aria-haspopup="dialog" aria-expanded={isOrderSheetOpen} onClick={() => setIsOrderSheetOpen(true)}>
          <span className="customer-mobile-order-icon"><ShoppingCart size={19} /><i>{cartItemCount.toLocaleString(locale)}</i></span>
          <span className="customer-mobile-order-copy"><strong>{cartItemCount ? t("Your order") : t("Your order is empty")}</strong><small>{cartItemCount ? t("{count} items", { count: cartItemCount.toLocaleString(locale) }) : t("Add a product from the catalog to get started.")}</small></span>
          {cartItemCount > 0 && <strong className="customer-mobile-order-total">{moneyText(cartTotal)}</strong>}
          <span className="customer-mobile-order-action">{cartItemCount ? t("Review") : t("Shop")}</span>
        </button>
      </div>}

      {tab === "Orders" && <section className="customer-history-page">
        {orderConfirmationId && <div className="customer-order-confirmation" role="status">
          <span><Check size={17} /></span>
          <div><strong>{t("Order request submitted")}</strong><small>{t("Your request was sent to the branch. Keep this ID for reference.")}</small></div>
          <code>{orderConfirmationId.slice(0, 8).toUpperCase()}</code>
        </div>}
        <div className="customer-order-switch" role="tablist" aria-label={t("Order history")}>
          {["Orders", "Purchases"].map((item) => <button key={item} type="button" role="tab" aria-selected={orderHistoryTab === item} className={orderHistoryTab === item ? "selected" : ""} onClick={() => setOrderHistoryTab(item)}>{t(item)}{item === "Orders" && portal.orders.length > 0 && <span>{portal.orders.length.toLocaleString(locale)}</span>}</button>)}
        </div>
        {orderHistoryTab === "Orders" && <section className="customer-order-list">
        {portal.orders.map((order) => <article className="panel customer-order-card" key={order.id}>
          <div className="panel-heading"><div><h2>{t("Order request")} · {order.id.slice(0, 8).toUpperCase()}</h2><p>{branchName(order.branch_id)} · {formatLocalDate(order.created_at, locale, true)}</p></div><span className={`status-pill ${order.status === "completed" ? "completed" : order.status === "cancelled" ? "voided" : "pending"}`}><i />{t(order.status)}</span></div>
          <CustomerOrderProgress status={order.status} />
          {order.items.map((item, index) => <div className="stock-alert-row" key={`${order.id}-${index}`}><span className="stock-product"><strong>{item.product_name}</strong><small>{item.quantity} × {moneyText(Number(item.unit_price))}</small></span><span className="stock-level"><strong>{moneyText(Number(item.line_total))}</strong></span></div>)}
          <div className="customer-order-total"><span>{t("Estimated total")}</span><strong>{moneyText(order.total)}</strong></div>
          {order.note && <p className="user-invite-note">{t("Your note")}: {order.note}</p>}
          {order.payment_method && <p className="user-invite-note">{t("Payment method")}: {t(({ cash: "Cash", card: "Card", mobile: "Mobile money", telebirr: "Telebirr", cbe: "CBE Birr" })[order.payment_method] || order.payment_method)}</p>}
          <CustomerOrderPaymentStatus status={order.payment_status} />
          {(order.payment_method === "telebirr" || order.payment_method === "cbe") && order.status === "pending" && <p className="user-invite-note">{t("Wait for the branch to confirm availability before transferring money.")}</p>}
          {(order.payment_method === "telebirr" || order.payment_method === "cbe") && ["confirmed", "ready"].includes(order.status) && ["awaiting_reference", "rejected"].includes(order.payment_status) && <div className="payment-instructions">
            <h3>{t("Manual transfer instructions")}</h3>
            <p>{t("Transfer the order total to this store account, then submit the transaction reference below.")}</p>
            {order.payment_method === "telebirr"
              ? <p>{t("Telebirr")}: {portal.organization.telebirr_account_name || t("Store account")} · <strong>{portal.organization.telebirr_account_number}</strong></p>
              : <p>{t("CBE Birr")}: {portal.organization.cbe_birr_account_name || t("Store account")} · <strong>{portal.organization.cbe_birr_account_number}</strong></p>}
            <form onSubmit={(event) => submitPaymentReference(event, order.id)}>
              <label className="form-field"><span>{t("Transaction reference")}</span><input value={paymentReferences[order.id] || ""} onChange={(event) => setPaymentReferences((references) => ({ ...references, [order.id]: event.target.value }))} minLength={4} maxLength={120} required /></label>
              <label className="form-field"><span>{t("Payment screenshot")}</span><input type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => setPaymentProofFiles((proofFiles) => ({ ...proofFiles, [order.id]: event.target.files?.[0] || null }))} />{paymentProofFiles[order.id] && <small>{paymentProofFiles[order.id].name}</small>}</label>
              <Button type="submit" disabled={busy}>{busy ? t("Submitting...") : t("Submit payment reference")}</Button>
            </form>
          </div>}
          {order.payment_reference && <p className="user-invite-note">{t("Submitted reference")}: {order.payment_reference}</p>}
          {order.payment_proof_path && <CustomerPaymentProof path={order.payment_proof_path} />}
          {order.sales_id && <p className="user-invite-note">{t("Completed purchase")}: {order.sales_id.slice(0, 8).toUpperCase()}</p>}
        </article>)}
        {!portal.orders.length && <section className="panel customer-order-empty">
          <div className="customer-order-empty-heading">
            <span><ClipboardList size={22} /></span>
            <div><h2>{t("You have no order requests yet.")}</h2><p>{t("Your order requests and branch updates will appear here. Browse the catalog to get started.")}</p></div>
          </div>
          <div className="customer-order-empty-process">
            <h3>{t("How online ordering works")}</h3>
            <ol>
              <li><span>1</span><p>{t("Choose a pickup branch and add products to your order.")}</p></li>
              <li><span>2</span><p>{t("Send your request. The branch confirms stock and the final total.")}</p></li>
              <li><span>3</span><p>{t("Pay after confirmation, then collect when the order is ready.")}</p></li>
            </ol>
          </div>
          <p className="customer-order-empty-payment"><Info size={15} />{t("For Telebirr or CBE Birr, transfer only after confirmation and submit your transaction reference and screenshot for staff review.")}</p>
          <Button icon={ShoppingBag} onClick={() => selectTab("Shop")}>{t("Shop products")}</Button>
        </section>}
        {portal.orders.length > 0 && <button type="button" className="customer-order-refresh" onClick={onRefresh} disabled={busy}><RefreshCw size={14} />{t("Refresh orders")}</button>}
        </section>}

      {orderHistoryTab === "Purchases" && <section className="customer-order-list">
        {portal.purchases.map((purchase) => <article className="panel customer-order-card" key={purchase.id}>
          <div className="panel-heading"><div><h2>{t("Receipt")} {purchase.receipt_number}</h2><p>{branchName(purchase.branch_id)} · {formatLocalDate(purchase.created_at, locale, true)}</p></div><strong>{moneyText(purchase.total)}</strong></div>
          {purchase.items.map((item, index) => <div className="stock-alert-row" key={`${purchase.id}-${index}`}><span className="stock-product"><strong>{item.products?.name || item.product_name || t("Product")}</strong><small>{item.quantity} × {moneyText(Number(item.unit_price))}</small></span><span className="stock-level"><strong>{moneyText(Number(item.line_total))}</strong></span></div>)}
        </article>)}
        {!portal.purchases.length && <section className="panel"><p className="empty-note">{t("Your completed purchases will appear here.")}</p></section>}
      </section>}
      </section>}

      {tab === "My account" && <form className="panel customer-account-form" onSubmit={saveProfile}>
        <label className="form-field"><span>{t("Full name")}</span><input required maxLength={160} value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} /></label>
        <label className="form-field"><span>{t("Email")}</span><input value={portal.customer.email || ""} readOnly /></label>
        <label className="form-field"><span>{t("Phone")}</span><input type="tel" maxLength={40} value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} /></label>
        <label className="form-field"><span>{t("Address")}</span><textarea rows="3" maxLength={300} value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} /></label>
        <Button type="submit" disabled={busy}>{busy ? t("Saving...") : t("Save account details")}</Button>
        <Button type="button" className="customer-account-mobile-logout" variant="outline" onClick={onSignOut}><LogOut size={16} />{t("Log out")}</Button>
      </form>}
    </main>
    <footer className="customer-store-footer">
      <span>© 2026 {companyName}. {t("All rights reserved.")}</span>
      <nav aria-label={t("Store footer navigation")}>
        {["Shop", "Inventory", "About us", "Contact", "Orders"].map((id) => <button key={id} type="button" className={tab === id ? "selected" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => selectTab(id)}>{t(id)}</button>)}
      </nav>
    </footer>
    {detailsProduct && <div className="modal-backdrop customer-product-details-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailsProduct(null); }}>
      <section className="modal customer-product-details-modal" role="dialog" aria-modal="true" aria-labelledby="customer-product-details-title">
        <div className="modal-header"><div><span className="eyebrow">{t(detailsProduct.category)}</span><h2 id="customer-product-details-title">{detailsProduct.name}</h2></div><button type="button" className="icon-button" autoFocus onClick={() => setDetailsProduct(null)} aria-label={t("Close dialog")}><X size={19} /></button></div>
        <div className="customer-product-details-layout">
          <div className={`customer-product-details-image ${detailsProduct.color}`}><ProductArtwork product={detailsProduct} variant="customer-detail" /></div>
          <div className="customer-product-details-info">
            <strong className="customer-product-details-price">{moneyText(detailsProduct.price)}</strong>
            <p>{t("Select a pickup branch to check availability and add this item to your order.")}</p>
            <ProductSpecifications product={detailsProduct} />
            {detailsProduct.sku && <p className="customer-product-sku">{t("SKU")}: {detailsProduct.sku}</p>}
          </div>
        </div>
        <section className="customer-product-availability">
          <h3>{t("Availability by branch")}</h3>
          {portal.branches.map((branch) => {
            const quantity = Number(detailsProduct.branchStocks.find((stock) => stock.branchId === branch.id)?.quantity || 0);
            const cartQuantity = branchId === branch.id ? cart.find((item) => item.id === detailsProduct.id)?.quantity || 0 : 0;
            return <div className="customer-product-branch-row" key={branch.id}>
              <span><strong>{branch.name}</strong><small>{quantity > 0 ? t("{count} available", { count: quantity.toLocaleString(locale) }) : t("Currently unavailable")}</small></span>
              <Button type="button" icon={ShoppingCart} disabled={quantity < 1 || cartQuantity >= quantity || cartQuantity >= 99} onClick={() => orderFromProductDetails(detailsProduct, branch.id)}>{t("Order from this branch")}</Button>
            </div>;
          })}
        </section>
      </section>
    </div>}
    {toast && <div role="status" className="toast"><Check size={17} />{toast}</div>}
    </div>
    <nav className="customer-mobile-nav" aria-label={t("Store navigation")}>
      {mobileTabs.map(({ id, icon: Icon }) => id === "More"
        ? <button key={id} type="button" className={isMoreMenuOpen || ["About us", "Contact", "My account"].includes(tab) ? "selected" : ""} aria-controls="customer-mobile-more-menu" aria-expanded={isMoreMenuOpen} onClick={() => setIsMoreMenuOpen((open) => !open)}>
          <Icon size={20} /><span>{t(id)}</span>
        </button>
        : <button key={id} type="button" className={tab === id ? "selected" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => selectTab(id)}>
          <Icon size={20} /><span>{t(id)}</span>{id === "Shop" && cartItemCount > 0 && <i>{cartItemCount}</i>}
        </button>)}
      {isMoreMenuOpen && <div id="customer-mobile-more-menu" className="customer-mobile-more-menu" role="menu">{tabs.filter(({ id }) => ["About us", "Contact", "My account"].includes(id)).map(({ id, icon: Icon }) => <button key={id} type="button" role="menuitem" onClick={() => selectTab(id)}><Icon size={17} />{t(id)}</button>)}</div>}
    </nav>
  </div>;
}

function OrdersPage({ orders, currency, onUpdate, onReviewPayment, onRefresh, isAdmin, busy }) {
  const { t, locale } = useLanguage();
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const nextStatus = {
    pending: ["confirmed", "cancelled"],
    confirmed: ["ready", "cancelled"],
    ready: ["completed", "cancelled"],
  };
  const label = { confirmed: "Confirm order", ready: "Mark ready", completed: "Complete & record sale", cancelled: "Cancel order" };
  return <div className="page-content">
    <PageHeading
      eyebrow={t("CUSTOMER SERVICE")}
      title={t("Customer orders")}
      description={t("Review online requests, confirm stock and the final total, review transfer proof, and record the sale at pickup.")}
      actions={<Button variant="outline" icon={RefreshCw} onClick={onRefresh} disabled={busy}>{t("Refresh orders")}</Button>}
    />
    <section className="customer-order-list">
      {orders.map((order) => <article className="panel customer-order-card" key={order.id}>
        <div className="panel-heading"><div><h2>{order.customerName} · {order.id.slice(0, 8).toUpperCase()}</h2><p>{order.branchName} · {formatLocalDate(order.created_at, locale, true)}</p></div><span className={`status-pill ${order.status === "completed" ? "completed" : order.status === "cancelled" ? "voided" : "pending"}`}><i />{t(order.status)}</span></div>
        <CustomerOrderProgress status={order.status} />
        {order.items.map((item, index) => <div className="stock-alert-row" key={`${order.id}-${index}`}><span className="stock-product"><strong>{item.product_name}</strong><small>{item.quantity} × {money(Number(item.unit_price), currency, locale)}</small></span><span className="stock-level"><strong>{money(Number(item.line_total), currency, locale)}</strong></span></div>)}
        <div className="customer-order-total"><span>{t("Estimated total")}</span><strong>{money(order.total, currency, locale)}</strong></div>
        {order.note && <p className="user-invite-note">{t("Customer note")}: {order.note}</p>}
        {order.payment_method && <p className="user-invite-note">{t("Customer payment preference")}: {t(({ cash: "Cash", card: "Card", mobile: "Mobile money", telebirr: "Telebirr", cbe: "CBE Birr" })[order.payment_method] || order.payment_method)}</p>}
        <CustomerOrderPaymentStatus status={order.payment_status} />
        {order.payment_reference && <p className="user-invite-note">{t("Submitted reference")}: <strong>{order.payment_reference}</strong></p>}
        {order.payment_proof_path && <CustomerPaymentProof path={order.payment_proof_path} />}
        {order.payment_status === "reference_submitted" && <div className="customer-order-actions">
          <Button disabled={busy} onClick={() => onReviewPayment(order.id, true)}>{t("Verify transfer")}</Button>
          <Button variant="outline" disabled={busy} onClick={() => onReviewPayment(order.id, false)}>{t("Reject reference")}</Button>
        </div>}
        {order.status === "ready" && !["telebirr", "cbe"].includes(order.payment_method) && <label className="form-field payment-select"><span>{t("Payment method at collection")}</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="mobile">{t("Mobile money")}</option></select></label>}
        {nextStatus[order.status] && <div className="customer-order-actions">{nextStatus[order.status].map((status) => {
          const transfer = ["telebirr", "cbe"].includes(order.payment_method);
          const completionNeedsReview = status === "completed" && transfer && order.payment_status !== "verified";
          return <Button key={status} variant={status === "cancelled" ? "outline" : "primary"} disabled={busy || completionNeedsReview} title={completionNeedsReview ? t("Verify the transfer before completing this order.") : undefined} onClick={() => onUpdate(order.id, status, status === "completed" ? transfer ? order.payment_method : paymentMethod : null)}>{t(label[status])}</Button>;
        })}</div>}
      </article>)}
      {!orders.length && <section className="panel customer-orders-empty">
        <div className="customer-orders-empty-heading">
          <span><ClipboardCheck size={21} /></span>
          <div>
            <h2>{t(isAdmin ? "No customer orders are visible in this store yet." : "No customer orders are visible for your assigned branch yet.")}</h2>
            <p>{t("An order appears here only after a customer submits it from the online store. Products left in the cart are not sent to staff.")}</p>
          </div>
        </div>
        <ol className="customer-orders-empty-steps">
          <li><span>1</span>{t("Customer chooses this store and an active pickup branch.")}</li>
          <li><span>2</span>{t("Customer adds products and selects Send order request.")}</li>
          <li><span>3</span>{t("Refresh this page. Staff confirm stock before any transfer payment.")}</li>
        </ol>
        <p className="customer-orders-empty-note"><Info size={15} />{t("Administrators can see requests for all active branches. Other staff can see requests for their assigned branch.")}</p>
      </section>}
    </section>
  </div>;
}

function ProductPage({ products, customers, customerId, setCustomerId, branchId, onOpenModal, onUpdateProductImage, onArchiveProduct, cart, addToCart, removeFromCart, updateCartUnitPrice, onAddNewSaleProduct, onCheckout, searchQuery, taxRate, currency, paymentMethod, setPaymentMethod, busy, canSell, canManageProducts, canArchiveProducts }) {
  const { t, locale } = useLanguage();
  const [filter, setFilter] = useState("All products");
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState(canSell ? "pos" : "catalog");
  const [newPhoneOpen, setNewPhoneOpen] = useState(false);
  const [newPhone, setNewPhone] = useState({
    name: "",
    brand: "",
    model: "",
    color: "",
    storageGb: "",
    sku: "",
    cost: "",
    quantityOnHand: "",
    quantitySold: "1",
    unitPrice: "",
    reorderLevel: "3",
  });
  const activeTab = canSell ? tab : "catalog";
  const categories = useMemo(() => [...new Set(products.map((product) => product.category).filter(Boolean))], [products]);
  const shown = useMemo(() => products.filter((p) => (filter === "All products" || (filter === "Low stock" ? p.stock <= p.reorderLevel : p.category === filter)) && `${p.name} ${p.brand || ""} ${p.model || ""} ${p.deviceColor || ""} ${p.storageGb || ""} ${p.sku} ${p.category}`.toLowerCase().includes(`${search} ${searchQuery}`.trim().toLowerCase())), [products, filter, search, searchQuery]);
  const subtotal = cart.reduce((total, item) => total + Number(item.unitPrice ?? item.price) * item.quantity, 0);
  const tax = subtotal * Number(taxRate || 0);
  const formatMoney = (value) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  const validCartPrices = cart.every((item) => {
    const value = item.unitPrice ?? item.price;
    return String(value).trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
  });
  const canAddProduct = (product) => branchId !== "all"
    && (cart.find((item) => item.id === product.id)?.quantity || 0) < product.stock;
  const sellOne = (product) => {
    addToCart(product);
    setTab("pos");
  };
  const productSubtitle = (product) => [
    product.brand && product.model ? `${product.brand} ${product.model}` : product.brand || product.model,
    product.storageGb ? `${product.storageGb} GB` : null,
    product.deviceColor,
  ].filter(Boolean).join(" · ") || product.category;
  const totalUnits = products.reduce((sum, product) => sum + product.stock, 0);
  const setNewPhoneField = (field) => (event) => {
    setNewPhone((current) => ({ ...current, [field]: event.target.value }));
  };
  const addNewPhoneToSale = (event) => {
    event.preventDefault();
    const stockOnHand = Number(newPhone.quantityOnHand);
    const quantitySold = Number(newPhone.quantitySold);
    const cost = Number(newPhone.cost);
    const unitPrice = Number(newPhone.unitPrice);
    if (!newPhone.name.trim() || !Number.isInteger(stockOnHand) || stockOnHand < 1
      || !Number.isInteger(quantitySold) || quantitySold < 1 || quantitySold > stockOnHand
      || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return;
    }
    onAddNewSaleProduct({
      id: crypto.randomUUID(),
      isNewSaleProduct: true,
      newProductDetails: {
        name: newPhone.name.trim(),
        brand: newPhone.brand.trim(),
        model: newPhone.model.trim(),
        color: newPhone.color.trim(),
        storageGb: newPhone.storageGb ? Number(newPhone.storageGb) : null,
        sku: newPhone.sku.trim(),
        cost,
        quantityOnHand: stockOnHand,
        reorderLevel: Number(newPhone.reorderLevel),
      },
      name: newPhone.name.trim(),
      brand: newPhone.brand.trim(),
      model: newPhone.model.trim(),
      deviceColor: newPhone.color.trim(),
      storageGb: newPhone.storageGb ? Number(newPhone.storageGb) : null,
      sku: newPhone.sku.trim(),
      category: "Phones",
      price: unitPrice,
      unitPrice: unitPrice.toFixed(2),
      cost,
      stock: stockOnHand,
      quantity: quantitySold,
    });
    setNewPhone({
      name: "",
      brand: "",
      model: "",
      color: "",
      storageGb: "",
      sku: "",
      cost: "",
      quantityOnHand: "",
      quantitySold: "1",
      unitPrice: "",
      reorderLevel: "3",
    });
    setNewPhoneOpen(false);
    setTab("pos");
  };
  return <div className="page-content">
    <PageHeading eyebrow={t("PRODUCT CATALOG")} title={t("Products & POS")} description={t("{products} products · {units} units in stock{branches}.", { products: products.length.toLocaleString(locale), units: totalUnits.toLocaleString(locale), branches: branchId === "all" ? t(" across all branches") : "" })} actions={canManageProducts && <Button className="add-product-button" icon={Plus} onClick={onOpenModal}>{t("Add product")}</Button>} />
    <div className="pos-layout">
      <section className="panel catalog-panel">
        <div className="catalog-toolbar"><div className="tab-switch"><button className={activeTab === "catalog" ? "selected" : ""} onClick={() => setTab("catalog")}><Package size={16} />{t("Catalog")}</button></div><div className="catalog-controls"><label className="field-search"><Search size={16} /><input autoFocus={canSell && activeTab === "pos" && branchId !== "all"} aria-label={t(activeTab === "pos" ? "Search products to sell..." : "Search products...")} placeholder={t(activeTab === "pos" ? "Search products to sell..." : "Search products...")} value={search} onChange={(e) => setSearch(e.target.value)} /></label><select aria-label={t("Filter products")} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="All products">{t("All products")}</option><option value="Low stock">{t("Low stock")}</option>{categories.map((category) => <option key={category} value={category}>{t(category)}</option>)}</select></div></div>
        <div className="category-chips">{["All products", "Low stock", ...categories].map((item) => <button className={filter === item ? "chip-active" : ""} key={item} onClick={() => setFilter(item)}>{t(item)}</button>)}</div>
        {activeTab === "catalog" ? <div className="product-grid">{shown.map((product) => <article className="product-card" key={product.id}><div className={`product-card-image ${product.color}`}><ProductArtwork product={product} variant="catalog" />{canManageProducts && <label className="product-image-admin-button" title={t(product.imageUrl ? "Replace product photo" : "Add product photo")}><input type="file" accept="image/jpeg,image/png,image/webp" aria-label={t(product.imageUrl ? "Replace photo for {name}" : "Add photo for {name}", { name: product.name })} disabled={busy} onChange={(event) => { const imageFile = event.target.files?.[0]; event.target.value = ""; if (imageFile) onUpdateProductImage(product, imageFile); }} /><ImagePlus size={15} /><span>{t(product.imageUrl ? "Change photo" : "Add photo")}</span></label>}<button aria-label={t("Add {name} to cart", { name: product.name })} onClick={() => addToCart(product)} disabled={!canSell || branchId === "all" || !canAddProduct(product)} title={!canSell ? undefined : branchId === "all" ? t("Select one branch to make a sale") : undefined}><Plus size={17} /></button></div><div className="product-card-body"><span className="product-category">{t(productSubtitle(product))}</span><h3>{product.name}</h3><small className="product-sku">{product.sku} · {t(product.category)}</small><div className="product-card-footer"><strong>{formatMoney(product.price)}</strong><span className={product.stock <= product.reorderLevel ? "stock-warning" : ""}>{t("{count} in stock", { count: product.stock.toLocaleString(locale) })}</span></div>{canSell && <button type="button" className="product-sell-button" onClick={() => sellOne(product)} disabled={!canAddProduct(product)} title={branchId === "all" ? t("Select one branch to make a sale") : undefined}>{t("Sell one")}</button>}{canArchiveProducts && <button type="button" className="product-archive-button" onClick={() => onArchiveProduct(product)} disabled={busy} title={t("Archive product keeps sales history")}><Trash2 size={14} />{t("Archive product")}</button>}{branchId === "all" && product.branchStocks?.length > 0 && <small className="product-branch-stock">{product.branchStocks.filter((branch) => branch.quantity > 0).map((branch) => `${branch.branchName}: ${branch.quantity.toLocaleString(locale)}`).join(" · ") || t("No stock assigned to a branch yet")}</small>}</div></article>)}</div> : <div className="pos-list">{shown.map((product) => <ProductTile key={product.id} product={product} onSellOne={sellOne} currency={currency} disabled={!canAddProduct(product)} />)}</div>}
        {shown.length === 0 && <p className="empty-note">{t("No products match your search. Add your first product to get started.")}</p>}
      </section>
      {canSell && <aside className={`panel cart-panel${tab === "pos" ? " cart-panel-focus" : ""}`}><div className="cart-heading"><div><h2>{t("Current order")}</h2><p>{t(cart.length === 1 ? "1 item" : "{count} items", { count: cart.length })}</p></div><button className="icon-button" onClick={() => cart.forEach((item) => removeFromCart(item.id))} aria-label={t("Clear cart")}><Trash2 size={17} /></button></div>
        {branchId === "all" && <p className="branch-required-note">{t("Select a branch from the workspace menu to start a sale.")}</p>}
        <label className="form-field payment-select"><span>{t("Customer")}</span><select value={customerId} onChange={(event) => setCustomerId(event.target.value)}><option value="">{t("Walk-in customer")}</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.email ? ` · ${customer.email}` : ""}</option>)}</select></label>
        <button type="button" className="new-sale-product-toggle" onClick={() => setNewPhoneOpen((open) => !open)} disabled={branchId === "all" || busy}>
          <Plus size={16} />{t(newPhoneOpen ? "Close phone form" : "Add a new phone")}
        </button>
        {newPhoneOpen && <form className="new-sale-product-form" onSubmit={addNewPhoneToSale}>
          <div className="new-sale-product-heading"><strong>{t("Register phone and add to sale")}</strong><small>{t("The phone and its stock will be saved to this branch catalog when the sale is completed.")}</small></div>
          <label className="form-field"><span>{t("Phone name")}</span><input autoFocus required maxLength={160} value={newPhone.name} onChange={setNewPhoneField("name")} placeholder={t("e.g. Galaxy S24")} /></label>
          <div className="form-row"><label className="form-field"><span>{t("Brand")}</span><input maxLength={120} value={newPhone.brand} onChange={setNewPhoneField("brand")} placeholder="Samsung" /></label><label className="form-field"><span>{t("Model")}</span><input maxLength={120} value={newPhone.model} onChange={setNewPhoneField("model")} /></label></div>
          <div className="form-row"><label className="form-field"><span>{t("Color")}</span><input maxLength={60} value={newPhone.color} onChange={setNewPhoneField("color")} /></label><label className="form-field"><span>{t("Storage (GB)")}</span><input type="number" min="1" step="1" value={newPhone.storageGb} onChange={setNewPhoneField("storageGb")} /></label></div>
          <label className="form-field"><span>{t("SKU / barcode")} <small>({t("optional")})</small></span><input maxLength={80} value={newPhone.sku} onChange={setNewPhoneField("sku")} placeholder={t("Generated if left blank")} /></label>
          <div className="form-row"><label className="form-field"><span>{t("Cost price")}</span><input type="number" min="0" step="0.01" required value={newPhone.cost} onChange={setNewPhoneField("cost")} /></label><label className="form-field"><span>{t("Sold price")}</span><input type="number" min="0.01" step="0.01" required value={newPhone.unitPrice} onChange={setNewPhoneField("unitPrice")} /></label></div>
          <div className="form-row"><label className="form-field"><span>{t("Stock on hand")}</span><input type="number" min="1" step="1" required value={newPhone.quantityOnHand} onChange={setNewPhoneField("quantityOnHand")} /></label><label className="form-field"><span>{t("Quantity sold")}</span><input type="number" min="1" max={newPhone.quantityOnHand || undefined} step="1" required value={newPhone.quantitySold} onChange={setNewPhoneField("quantitySold")} /></label></div>
          <label className="form-field"><span>{t("Low-stock alert at")}</span><input type="number" min="0" step="1" required value={newPhone.reorderLevel} onChange={setNewPhoneField("reorderLevel")} /></label>
          <p className="new-sale-stock-note">{t("Quantity sold cannot exceed the stock on hand. Sales, remaining stock, and gross profit are calculated automatically.")}</p>
          <Button type="submit" disabled={busy || branchId === "all"}>{t("Add phone to sale")}</Button>
        </form>}
        <div className="cart-items">{cart.length === 0 ? <div className="empty-cart"><strong>{t("Your cart is empty")}</strong><p>{t("Add products to start a sale")}</p></div> : cart.map((item) => {
          const unitPrice = Number(item.unitPrice ?? item.price);
          const specifications = [item.brand, item.model, item.storageGb ? `${item.storageGb} GB` : null, item.deviceColor, item.sku && `${t("SKU")} ${item.sku}`].filter(Boolean).join(" · ");
          return <div className="cart-item" key={item.id}><ProductArtwork product={item} variant="cart" /><span className="cart-item-copy"><strong>{item.name}</strong>{specifications && <small>{specifications}</small>}<label className="cart-price-input"><span>{t("Sold price")}</span><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={t("Sold price for {name}", { name: item.name })} value={item.unitPrice ?? item.price} onChange={(event) => updateCartUnitPrice(item.id, event.target.value)} onBlur={(event) => { const value = event.currentTarget.value; if (value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0) updateCartUnitPrice(item.id, Number(value).toFixed(2)); }} /></label><small className={`cart-item-profit${unitPrice < Number(item.cost) ? " loss" : ""}`}>{t("Estimated gross profit")}: {formatMoney((unitPrice - Number(item.cost)) * item.quantity)}</small><span className="quantity-controls"><button onClick={() => removeFromCart(item.id)} aria-label={t("Decrease quantity")}><Minus size={13} /></button><b>{item.quantity.toLocaleString(locale)}</b><button onClick={() => addToCart(item)} aria-label={t("Increase quantity")}><Plus size={13} /></button></span></span><strong>{formatMoney(unitPrice * item.quantity)}</strong></div>;
        })}</div>
        <label className="form-field payment-select"><span>{t("Payment method")}</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="mobile">{t("Mobile money")}</option><option value="telebirr">{t("Telebirr")}</option><option value="cbe">{t("CBE Birr")}</option></select></label>
        <div className="cart-summary"><div><span>{t("Subtotal")}</span><strong>{formatMoney(subtotal)}</strong></div><div><span>{t("Tax")} ({(Number(taxRate || 0) * 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)</span><strong>{formatMoney(tax)}</strong></div><div className="cart-total"><span>{t("Total")}</span><strong>{formatMoney(subtotal + tax)}</strong></div></div>
        <Button className="checkout-button" onClick={onCheckout} disabled={!cart.length || !validCartPrices || busy}>{busy ? t("Saving sale...") : t("Charge {amount}", { amount: formatMoney(subtotal + tax) })}</Button>
      </aside>}
    </div>
  </div>;
}

function InventoryPage({ products, branches, transfers, profile, branchId, onBranchChange, onRestock, onTransfer, onTransferAction, onDeleteProduct, currency, canRestock, isAdmin, busy }) {
  const { t, locale } = useLanguage();
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
  const [monthlySales, setMonthlySales] = useState({});
  const [monthlySalesLoading, setMonthlySalesLoading] = useState(false);
  const [monthlySalesError, setMonthlySalesError] = useState("");
  const previousBranchId = useRef(branchId === "all" ? branches[0]?.id || "" : branchId);
  const branchIds = useMemo(() => branchId === "all"
    ? branches.map((branch) => branch.id)
    : branchId ? [branchId] : [], [branchId, branches]);
  const showAllBranches = branchId === "all";
  const stockAtBranch = (product, targetBranchId) => product.branchStocks?.find((stock) => stock.branchId === targetBranchId)?.quantity ?? 0;
  const soldAtBranch = (product, targetBranchId) => monthlySales[`${targetBranchId}:${product.id}`] || 0;
  useEffect(() => {
    if (branchId !== "all" && branchId) previousBranchId.current = branchId;
  }, [branchId]);
  useEffect(() => {
    let active = true;
    if (!branchIds.length) {
      setMonthlySales({});
      setMonthlySalesLoading(false);
      setMonthlySalesError("");
      return undefined;
    }
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
    setMonthlySales({});
    setMonthlySalesLoading(true);
    setMonthlySalesError("");
    loadBranchProductSales({ branchIds, start: monthStart, end: nextMonthStart })
      .then((sales) => { if (active) setMonthlySales(sales); })
      .catch((salesError) => { if (active) setMonthlySalesError(salesError.message || "Unable to load monthly product sales."); })
      .finally(() => { if (active) setMonthlySalesLoading(false); });
    return () => { active = false; };
  }, [branchIds]);
  const lowStock = products.filter((product) => product.isLowStock ?? product.stock <= product.reorderLevel);
  const formatMoney = (value) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  const stockValue = products.reduce((sum, product) => sum + product.stock * product.cost, 0);
  const totalStock = products.reduce((sum, product) => sum + product.stock, 0);
  const totalSoldThisMonth = Object.values(monthlySales).reduce((sum, quantity) => sum + quantity, 0);
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const branchProducts = !showAllBranches && stockFilter === "in-stock"
    ? products.filter((product) => stockAtBranch(product, branchId) > 0)
    : products;
  const filtered = branchProducts.filter((product) => `${product.name} ${product.brand || ""} ${product.model || ""} ${product.deviceColor || ""} ${product.storageGb || ""} ${product.sku} ${product.category}`.toLowerCase().includes(query.toLowerCase()));
  const inventoryActions = <div className="inventory-heading-actions">
    {isAdmin && branches.length > 1 && <Button variant="outline" icon={Building2} onClick={() => onBranchChange(showAllBranches ? previousBranchId.current || branches[0].id : "all")}>{t(showAllBranches ? "Back to selected branch" : "Back to all branches")}</Button>}
    {canRestock && !showAllBranches && <Button variant="outline" icon={Truck} onClick={onTransfer} disabled={busy || !products.length}>{t("Transfer stock")}</Button>}
    {canRestock && !showAllBranches && <Button icon={SlidersHorizontal} onClick={() => onRestock(null)} disabled={!products.length || busy}>{t("Adjust inventory")}</Button>}
  </div>;
  return <div className="page-content">
    <PageHeading eyebrow={t("STOCK CONTROL")} title={t(showAllBranches ? "Inventory" : selectedBranch ? "{branch} branch inventory" : "Inventory", { branch: selectedBranch?.name })} description={t(showAllBranches ? "Compare each branch's live stock with products sold this month." : "Monitor device and accessory stock and monthly sales at the selected branch.")} actions={inventoryActions} />
    <section className="metrics-grid inventory-metrics">
      <MetricCard title={t("Stock units")} value={totalStock.toLocaleString(locale)} change={t("Live")} note={t(showAllBranches ? "across all branches" : "selected branch")} icon={Boxes} tone="blue" />
      <MetricCard title={t("Units sold this month")} value={totalSoldThisMonth.toLocaleString(locale)} change={t("Current month")} note={t(showAllBranches ? "across all branches" : "selected branch")} icon={ShoppingCart} tone="violet" />
      <MetricCard title={t("Low stock items")} value={lowStock.length.toLocaleString(locale)} change={t("Live")} note={t("at reorder level")} icon={AlertTriangle} tone="amber" />
      <MetricCard title={t("Out of stock")} value={products.filter((product) => product.stock === 0).length.toLocaleString(locale)} change={t("Live")} note={t(showAllBranches ? "across all branches" : "selected branch")} icon={Package} tone="rose" />
      <MetricCard title={t("Stock value")} value={formatMoney(stockValue)} change={t("Live")} note={t(showAllBranches ? "across all branches" : "cost value")} icon={CircleDollarSign} tone="green" />
    </section>
    {showAllBranches && <section className="panel inventory-branch-picker">
      <div className="inventory-branch-picker-heading"><div><h2>{t("Choose a branch")}</h2><p>{t("Select a branch to view its full product inventory.")}</p></div></div>
      <div className="inventory-branch-button-grid">
        {branches.map((branch) => {
          const branchStock = products.reduce((sum, product) => sum + stockAtBranch(product, branch.id), 0);
          const branchSales = products.reduce((sum, product) => sum + soldAtBranch(product, branch.id), 0);
          return <button type="button" className="inventory-branch-button" key={branch.id} aria-label={t("Open inventory for {branch}", { branch: branch.name })} onClick={() => { setStockFilter("all"); onBranchChange(branch.id); }}>
            <span className="inventory-branch-button-top"><span className="inventory-branch-button-icon"><Building2 size={18} /></span><strong>{branch.name}</strong><ChevronRight size={17} /></span>
            <span className="inventory-branch-button-metrics"><span><small>{t("Stock units")}</small><strong>{branchStock.toLocaleString(locale)}</strong></span><span><small>{t("Sold this month")}</small><strong>{monthlySalesLoading || monthlySalesError ? "-" : branchSales.toLocaleString(locale)}</strong></span></span>
            <small className="inventory-branch-button-foot">{t("Available products: {count}", { count: products.filter((product) => stockAtBranch(product, branch.id) > 0).length.toLocaleString(locale) })}</small>
          </button>;
        })}
      </div>
    </section>}
    <section className="panel table-panel inventory-table">
      <div className="panel-heading"><div><h2>{t(showAllBranches ? "Stock overview" : "{branch} products", { branch: selectedBranch?.name })}</h2><p>{t(showAllBranches ? "Current stock and units sold this month by branch." : stockFilter === "in-stock" ? "Products currently in stock at this branch." : "Inventory at the selected branch.")}</p></div><div className="inventory-table-tools">
        {!showAllBranches && <div className="inventory-stock-filter" role="group" aria-label={t("Filter branch products")}>
          <button type="button" className={stockFilter === "in-stock" ? "selected" : ""} onClick={() => setStockFilter("in-stock")}>{t("In-stock products")} <span>{products.filter((product) => stockAtBranch(product, branchId) > 0).length.toLocaleString(locale)}</span></button>
          <button type="button" className={stockFilter === "all" ? "selected" : ""} onClick={() => setStockFilter("all")}>{t("All products")} <span>{products.length.toLocaleString(locale)}</span></button>
        </div>}
        <label className="field-search"><Search size={15} /><input aria-label={t("Search products")} placeholder={t("Search products")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      </div></div>
      {monthlySalesError && <p className="app-error" role="alert">{t(monthlySalesError)}</p>}
      {monthlySalesLoading && <p className="inventory-sales-loading">{t("Loading monthly product sales...")}</p>}
      <div className="table-scroll"><table className={showAllBranches ? "inventory-all-branches-table" : ""}>
        <thead>
          <tr>
            <th rowSpan={showAllBranches ? 2 : 1}>{t("PRODUCT")}</th><th rowSpan={showAllBranches ? 2 : 1}>{t("SKU")}</th><th rowSpan={showAllBranches ? 2 : 1}>{t("CATEGORY")}</th>
            {showAllBranches
              ? branches.map((branch) => <th className="inventory-branch-heading" colSpan="2" key={branch.id}>{branch.name}</th>)
              : <><th>{t("IN STOCK")}</th><th>{t("Sold this month")}</th></>}
            {showAllBranches && <><th rowSpan="2">{t("Total stock")}</th><th rowSpan="2">{t("Total sold this month")}</th></>}
            <th rowSpan={showAllBranches ? 2 : 1}>{t("REORDER LEVEL")}</th><th rowSpan={showAllBranches ? 2 : 1}>{t("STATUS")}</th>
            {(isAdmin || (canRestock && !showAllBranches)) && <th rowSpan={showAllBranches ? 2 : 1}>{t("ACTION")}</th>}
          </tr>
          {showAllBranches && <tr>{branches.map((branch) => <Fragment key={branch.id}><th>{t("IN STOCK")}</th><th>{t("Sold this month")}</th></Fragment>)}</tr>}
        </thead>
        <tbody>{filtered.map((product) => {
          const branchStockTotal = showAllBranches
            ? branches.reduce((sum, branch) => sum + stockAtBranch(product, branch.id), 0)
            : product.stock;
          const soldTotal = showAllBranches
            ? branches.reduce((sum, branch) => sum + soldAtBranch(product, branch.id), 0)
            : soldAtBranch(product, branchId);
          const lowBranches = showAllBranches ? branches.filter((branch) => {
            const branchStock = product.branchStocks?.find((stock) => stock.branchId === branch.id);
            return branchStock && branchStock.quantity <= branchStock.reorderLevel;
          }) : [];
          const isLowStock = showAllBranches
            ? lowBranches.length > 0
            : product.stock <= product.reorderLevel;
          const status = branchStockTotal === 0 ? "Out of stock" : isLowStock ? "Low stock" : "In stock";
          return <tr key={product.id}>
            <td><span className="customer-cell"><ProductArtwork product={product} variant="thumbnail" /><span className="inventory-product-copy"><strong>{product.name}</strong><small>{[product.brand, product.model, product.storageGb ? `${product.storageGb} GB` : null, product.deviceColor].filter(Boolean).join(" · ") || t("No model details")}</small></span></span></td>
            <td>{product.sku}</td><td>{t(product.category)}</td>
            {showAllBranches
              ? branches.map((branch) => <Fragment key={`${product.id}-${branch.id}`}><td className="inventory-branch-cell">{stockAtBranch(product, branch.id).toLocaleString(locale)}</td><td className="inventory-branch-cell">{soldAtBranch(product, branch.id).toLocaleString(locale)}</td></Fragment>)
              : <><td className="strong-cell">{product.stock.toLocaleString(locale)}</td><td className="inventory-branch-cell">{soldTotal.toLocaleString(locale)}</td></>}
            {showAllBranches && <><td className="strong-cell">{branchStockTotal.toLocaleString(locale)}</td><td className="strong-cell">{soldTotal.toLocaleString(locale)}</td></>}
            <td>{product.reorderLevel.toLocaleString(locale)}</td>
            <td><span className={`status-pill ${status === "In stock" ? "completed" : "pending"}`}><i />{t(status)}</span>{showAllBranches && lowBranches.length > 0 && <small className="inventory-low-branch-note">{t("Low stock at")}: {lowBranches.map((branch) => branch.name).join(", ")}</small>}</td>
            {(isAdmin || (canRestock && !showAllBranches)) && <td><div className="inventory-row-actions">
              {canRestock && !showAllBranches && <button type="button" className="inventory-adjust-button" aria-label={t("Adjust stock for {name}", { name: product.name })} onClick={() => onRestock(product)} disabled={busy}><SlidersHorizontal size={14} />{t("Adjust stock")}</button>}
              {isAdmin && <button type="button" className="inventory-delete-button" aria-label={t("Permanently delete {name}", { name: product.name })} title={t("Permanent delete product warning")} onClick={() => onDeleteProduct(product)} disabled={busy}><Trash2 size={14} />{t("Delete permanently")}</button>}
            </div></td>}
          </tr>;
        })}</tbody>
      </table>{filtered.length === 0 && <p className="empty-note">{stockFilter === "in-stock" && !showAllBranches && !query ? t("No products are currently in stock at this branch.") : t("No products match your search.")}</p>}</div>
    </section>
    <InventoryTransferList transfers={transfers} branchId={branchId} profile={profile} onTransferAction={onTransferAction} busy={busy} />
  </div>;
}

function InventoryTransferList({ transfers, branchId, profile, onTransferAction, busy }) {
  const { t, locale } = useLanguage();
  const isAdmin = profile.role === "admin";
  const canApprove = ["admin", "manager"].includes(profile.role);
  const canProcess = ["admin", "manager", "inventory_officer"].includes(profile.role);
  const branchTransfers = transfers.filter((transfer) => branchId === "all"
    || transfer.source_branch_id === branchId
    || transfer.destination_branch_id === branchId);
  return <section className="panel inventory-transfer-panel">
    <div className="panel-heading"><div><h2>{t("Branch transfers")}</h2><p>{t("Review direct stock movements between branches.")}</p></div><span className="transfer-count">{branchTransfers.length.toLocaleString(locale)}</span></div>
    {branchTransfers.length > 0
      ? <div className="inventory-transfer-list">{branchTransfers.map((transfer) => {
        const canActAtSource = isAdmin || profile.branch_id === transfer.source_branch_id;
        const canActAtDestination = isAdmin || profile.branch_id === transfer.destination_branch_id;
        const actions = transfer.status === "requested" && canApprove && canActAtSource
          ? [{ action: "approve", label: "Approve", icon: Check }, { action: "reject", label: "Reject", icon: X }]
          : transfer.status === "approved" && canProcess && canActAtSource
            ? [{ action: "dispatch", label: "Dispatch", icon: Truck }]
            : transfer.status === "dispatched" && canProcess && canActAtDestination
              ? [{ action: "receive", label: "Receive transfer", icon: Package }]
              : [];
        return <article className="inventory-transfer-card" key={transfer.id}>
          <div className="inventory-transfer-route"><strong>{transfer.sourceBranchName}</strong><Truck size={16} aria-hidden="true" /><strong>{transfer.destinationBranchName}</strong><span className={`status-pill ${transfer.status === "dispatched" || transfer.status === "requested" ? "pending" : "completed"}`}><i />{t(({ requested: "Requested", approved: "Approved", dispatched: "In transit", received: "Received" })[transfer.status] || transfer.status)}</span></div>
          <p className="inventory-transfer-items">{transfer.items.map((item) => `${item.productName} × ${item.quantity.toLocaleString(locale)}`).join(", ")}</p>
          {transfer.notes && <p className="inventory-transfer-notes">{transfer.notes}</p>}
          <div className="inventory-transfer-footer"><small>{formatLocalDate(transfer.requested_at, locale, true)}</small>{actions.length > 0 && <div className="inventory-transfer-actions">{actions.map(({ action, label, icon }) => <Button key={action} variant={action === "reject" ? "outline" : "primary"} icon={icon} onClick={() => onTransferAction(transfer, action)} disabled={busy}>{t(label)}</Button>)}</div>}</div>
        </article>;
      })}</div>
      : <p className="empty-note">{t("No transfers recorded for this branch.")}</p>}
  </section>;
}

function TransferModal({ products, branches, transferBranches, transferBranchError, sourceBranchId, onClose, onSave, busy, error }) {
  const { t, locale } = useLanguage();
  const [values, setValues] = useState({ destinationBranchId: "", productId: "", quantity: "1", serialIds: [], notes: "" });
  const [serials, setSerials] = useState([]);
  const [serialLoading, setSerialLoading] = useState(false);
  const [serialError, setSerialError] = useState("");
  const sourceBranch = branches.find((branch) => branch.id === sourceBranchId);
  const destinationBranches = transferBranches.filter((branch) => branch.id !== sourceBranchId);
  const selectedProduct = products.find((product) => product.id === values.productId);
  const availableAtSource = selectedProduct?.branchStocks?.find((stock) => stock.branchId === sourceBranchId)?.quantity ?? selectedProduct?.stock ?? 0;
  const change = (field) => (event) => setValues((current) => ({ ...current, [field]: event.target.value }));
  useEffect(() => {
    let active = true;
    setSerials([]);
    setSerialError("");
    setValues((current) => ({ ...current, serialIds: [] }));
    if (!selectedProduct?.is_serialized) {
      setSerialLoading(false);
      return () => { active = false; };
    }
    setSerialLoading(true);
    loadAvailableTransferSerials({ branchId: sourceBranchId, productId: selectedProduct.id })
      .then((availableSerials) => { if (active) setSerials(availableSerials); })
      .catch((loadError) => { if (active) setSerialError(loadError.message || "Unable to load available serial numbers."); })
      .finally(() => { if (active) setSerialLoading(false); });
    return () => { active = false; };
  }, [selectedProduct?.id, selectedProduct?.is_serialized, sourceBranchId]);
  const quantity = selectedProduct?.is_serialized ? values.serialIds.length : Number(values.quantity);
  const toggleSerial = (serialId, checked) => setValues((current) => ({
    ...current,
    serialIds: checked ? [...current.serialIds, serialId] : current.serialIds.filter((id) => id !== serialId),
  }));
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form className="modal inventory-transfer-modal" onSubmit={(event) => {
      event.preventDefault();
      onSave({
        sourceBranchId,
        destinationBranchId: values.destinationBranchId,
        productId: values.productId,
        quantity,
        serialIds: values.serialIds,
        notes: values.notes,
      });
    }} role="dialog" aria-modal="true" aria-labelledby="inventory-transfer-title">
      <div className="modal-header"><div><span className="eyebrow">{t("STOCK CONTROL")}</span><h2 id="inventory-transfer-title">{t("Transfer stock")}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("Close dialog")} disabled={busy}><X size={19} /></button></div>
      <p className="inventory-transfer-modal-route">{t("Moving stock from")} <strong>{sourceBranch?.name || t("Selected branch")}</strong> {t("to another branch.")}</p>
      <label className="form-field"><span>{t("Destination branch")}</span><select autoFocus required value={values.destinationBranchId} onChange={change("destinationBranchId")} disabled={Boolean(transferBranchError) || !destinationBranches.length}><option value="" disabled>{t("Choose a destination branch")}</option>{destinationBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
      {transferBranchError && <p className="form-error" role="alert">{t(transferBranchError)}</p>}
      {!transferBranchError && !destinationBranches.length && <p className="empty-note">{t("No other active branches are available.")}</p>}
      <label className="form-field"><span>{t("Mobile product")}</span><select required value={values.productId} onChange={(event) => setValues((current) => ({ ...current, productId: event.target.value, quantity: "1", serialIds: [] }))}><option value="" disabled>{t("Choose a product")}</option>{products.filter((product) => (product.branchStocks?.find((stock) => stock.branchId === sourceBranchId)?.quantity ?? product.stock) > 0).map((product) => <option key={product.id} value={product.id}>{product.name} · {t("{count} in stock", { count: (product.branchStocks?.find((stock) => stock.branchId === sourceBranchId)?.quantity ?? product.stock).toLocaleString(locale) })}</option>)}</select></label>
      {selectedProduct && <p className="restock-product">{selectedProduct.name} · {t("Available at source")}: {availableAtSource.toLocaleString(locale)}</p>}
      {selectedProduct?.is_serialized
        ? <section className="transfer-serial-picker"><strong>{t("Select the phone serial numbers")}</strong>{serialLoading ? <p className="empty-note">{t("Loading available serial numbers...")}</p> : serialError ? <p className="form-error" role="alert">{t(serialError)}</p> : serials.length > 0 ? <div className="transfer-serial-list">{serials.map((serial) => {
          const label = serial.serial_number || serial.imei;
          return <label key={serial.id}><input type="checkbox" checked={values.serialIds.includes(serial.id)} onChange={(event) => toggleSerial(serial.id, event.target.checked)} /><span>{label}{serial.imei && serial.serial_number && <small>{t("IMEI")}: {serial.imei}</small>}</span></label>;
        })}</div> : <p className="form-error" role="alert">{t("No available serialized phones were found at this branch.")}</p>}<small>{t("Selected phones")}: {quantity.toLocaleString(locale)}</small></section>
        : <label className="form-field"><span>{t("Quantity to transfer")}</span><input type="number" min="1" max={availableAtSource} step="1" required value={values.quantity} onChange={change("quantity")} disabled={!selectedProduct} /></label>}
      <label className="form-field"><span>{t("Transfer notes")} <small>({t("optional")})</small></span><textarea rows={3} maxLength={500} value={values.notes} onChange={change("notes")} /></label>
      <p className="user-invite-note">{t("Transfers are immediate: source stock is deducted and destination stock is added together.")}</p>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className="modal-actions"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button><Button type="submit" icon={Truck} disabled={busy || Boolean(transferBranchError) || !destinationBranches.length || serialLoading || Boolean(serialError) || !values.destinationBranchId || !selectedProduct || quantity < 1 || quantity > availableAtSource || (selectedProduct.is_serialized && quantity !== values.serialIds.length)}>{busy ? t("Saving...") : t("Transfer now")}</Button></div>
    </form>
  </div>;
}

function GenericPage({ page, workspace, onOpenModal, onSaveSettings, onAssignBranch, onEditMember, onEditCustomer, onDeleteCustomer, onVoidSale, onDeleteSale, busy }) {
  const { t, locale } = useLanguage();
  const [filter, setFilter] = useState("");
  const [salesDate, setSalesDate] = useState(localDateInputValue);
  const [dailySales, setDailySales] = useState(null);
  const [dailySalesLoading, setDailySalesLoading] = useState(false);
  const [dailySalesError, setDailySalesError] = useState("");
  const [name, setName] = useState(workspace.organization.name);
  const [taxRate, setTaxRate] = useState((Number(workspace.organization.tax_rate) * 100).toString());
  const [currency, setCurrency] = useState(workspace.organization.currency);
  const [storefrontEmail, setStorefrontEmail] = useState(workspace.organization.storefront_email || "");
  const [storefrontPhone, setStorefrontPhone] = useState(workspace.organization.storefront_phone || "");
  const [telebirrAccountName, setTelebirrAccountName] = useState(workspace.organization.telebirr_account_name || "");
  const [telebirrAccountNumber, setTelebirrAccountNumber] = useState(workspace.organization.telebirr_account_number || "");
  const [cbeBirrAccountName, setCbeBirrAccountName] = useState(workspace.organization.cbe_birr_account_name || "");
  const [cbeBirrAccountNumber, setCbeBirrAccountNumber] = useState(workspace.organization.cbe_birr_account_number || "");
  const config = {
    Sales: ["SALES & CHECKOUT", "Sales", "Completed transactions for the selected date and branch.", "Add sale"],
    Expenses: ["FINANCIALS", "Expenses", "Track operating costs for this branch.", "Add expense"],
    Reports: ["INSIGHTS", "Reports", "Sales and profit summaries for this branch.", "Print report"],
    Users: ["TEAM ACCESS", "Users", "People who can access your organization.", ""],
    Branches: ["LOCATIONS", "Branches", "Switch between branch stock and sales.", "Add branch"],
    Settings: ["PREFERENCES", "Settings", "Manage your organization-wide settings.", "Save settings"],
  };
  const [eyebrowKey, titleKey, descriptionKey, buttonLabelKey] = config[page];
  useEffect(() => {
    if (page !== "Sales" && page !== "Reports") return undefined;
    let active = true;
    const branchIds = workspace.branchId === "all"
      ? workspace.branches.map((branch) => branch.id)
      : [workspace.branchId];
    const teamById = new Map(workspace.team.map((member) => [member.id, member.full_name]));
    setDailySales(null);
    setDailySalesError("");
    setDailySalesLoading(true);
    loadSalesRegister({ branchIds, branches: workspace.branches, date: salesDate })
      .then((sales) => {
        if (active) {
          setDailySales(sales.map((sale) => ({
            ...sale,
            cashier: teamById.get(sale.cashierId) || "Team member",
          })));
        }
      })
      .catch((error) => {
        if (active) setDailySalesError(error.message || "Unable to load the daily sales register.");
      })
      .finally(() => {
        if (active) setDailySalesLoading(false);
      });
    return () => { active = false; };
  }, [page, salesDate, workspace.branchId, workspace.branches, workspace.team]);

  const rows = page === "Sales" || page === "Reports" ? dailySales || []
    : page === "Expenses" ? workspace.expenses
      : page === "Branches" ? workspace.branches.map((branch) => ({
        id: branch.id.slice(0, 8).toUpperCase(),
        customer: branch.name,
        date: branch.address || t("No address"),
        method: "Branch",
        amount: 0,
        status: branch.active ? "Active" : "Inactive",
      }))
        : workspace.team.map((member) => ({
          id: member.id.slice(0, 8).toUpperCase(),
          customer: member.full_name || member.email,
          date: member.email,
          method: member.branch_id === workspace.branchId ? "Selected branch" : "Team",
          amount: 0,
          status: member.role,
        }));
  const filtered = rows.filter((row) => `${row.id} ${row.customer} ${row.branch || ""} ${row.cashier || ""} ${row.method} ${row.items?.map((item) => item.name).join(" ") || ""}`.toLowerCase().includes(filter.toLowerCase()));
  const filteredTeam = workspace.team.filter((member) =>
    `${member.full_name} ${member.email} ${member.role} ${member.status} ${workspace.branches.find((branch) => branch.id === member.branch_id)?.name || ""}`
      .toLowerCase().includes(filter.toLowerCase()));
  const filteredCustomers = (workspace.customers || []).filter((customer) =>
    `${customer.name} ${customer.email || ""} ${customer.phone || ""} ${workspace.branches.find((branch) => branch.id === customer.branch_id)?.name || ""}`
      .toLowerCase().includes(filter.toLowerCase()));
  const visibleCount = page === "Users" ? filteredTeam.length : filtered.length;
  const teamManagementAvailable = !workspace.teamManagementError;
  const formatMoney = (value) => new Intl.NumberFormat(locale, { style: "currency", currency: workspace.organization.currency }).format(value);
  const completedDailySales = (dailySales || []).filter((sale) => sale.status === "Completed");
  const productSalesRows = page === "Sales"
    ? filtered.filter((sale) => sale.status === "Completed")
      .flatMap((sale) => (sale.items || []).map((item) => ({ sale, item })))
    : [];
  const dailyUnitsSold = completedDailySales.reduce((total, sale) => total + sale.totalQuantity, 0);
  const dailyPhonesSold = completedDailySales.reduce((total, sale) => total
    + sale.items.filter((item) => item.category.toLowerCase() === "phones")
      .reduce((itemTotal, item) => itemTotal + item.quantity, 0), 0);
  const dailyRevenue = completedDailySales.reduce((total, sale) => total + sale.amount, 0);
  const dailyGrossProfit = completedDailySales.reduce((total, sale) => total + Number(sale.grossProfit || 0), 0);
  const eyebrow = t(eyebrowKey);
  const title = t(titleKey);
  const description = t(descriptionKey);
  if (page === "Settings") return <div className="page-content">
    <PageHeading eyebrow={eyebrow} title={title} description={description} />
    <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); onSaveSettings({ name, taxRate: Number(taxRate) / 100, currency, storefrontEmail, storefrontPhone, telebirrAccountName, telebirrAccountNumber, cbeBirrAccountName, cbeBirrAccountNumber }); }}>
      <label className="form-field"><span>{t("Business name")}</span><input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></label>
      <div className="form-row"><label className="form-field"><span>{t("Sales tax (%)")}</span><input type="number" min="0" max="100" step="0.01" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} required /></label><label className="form-field"><span>{t("Currency")}</span><select value={currency} onChange={(event) => setCurrency(event.target.value)}><option value="USD">{t("USD — US Dollar")}</option><option value="ETB">{t("ETB — Ethiopian Birr")}</option><option value="KES">{t("KES — Kenyan Shilling")}</option><option value="UGX">{t("UGX — Ugandan Shilling")}</option><option value="TZS">{t("TZS — Tanzanian Shilling")}</option></select></label></div>
      <h2>{t("Storefront contact details")}</h2>
      <p className="user-invite-note">{t("Customers will see these public contact details on the Contact page.")}</p>
      <div className="form-row"><label className="form-field"><span>{t("Public contact email")}</span><input type="email" autoComplete="email" value={storefrontEmail} onChange={(event) => setStorefrontEmail(event.target.value)} maxLength={254} /></label><label className="form-field"><span>{t("Public contact phone")}</span><input type="tel" autoComplete="tel" value={storefrontPhone} onChange={(event) => setStorefrontPhone(event.target.value)} maxLength={40} /></label></div>
      <h2>{t("Customer transfer accounts")}</h2>
      <p className="user-invite-note">{t("Customers will see these account details when they choose a manual Telebirr or CBE Birr transfer. Staff must verify each reference in the provider account.")}</p>
      <div className="form-row"><label className="form-field"><span>{t("Telebirr account name")}</span><input value={telebirrAccountName} onChange={(event) => setTelebirrAccountName(event.target.value)} maxLength={120} /></label><label className="form-field"><span>{t("Telebirr account number")}</span><input inputMode="tel" value={telebirrAccountNumber} onChange={(event) => setTelebirrAccountNumber(event.target.value)} maxLength={80} /></label></div>
      <div className="form-row"><label className="form-field"><span>{t("CBE Birr account name")}</span><input value={cbeBirrAccountName} onChange={(event) => setCbeBirrAccountName(event.target.value)} maxLength={120} /></label><label className="form-field"><span>{t("CBE Birr account number")}</span><input inputMode="tel" value={cbeBirrAccountNumber} onChange={(event) => setCbeBirrAccountNumber(event.target.value)} maxLength={80} /></label></div>
      <Button type="submit" disabled={busy}>{busy ? t("Saving...") : t("Save settings")}</Button>
    </form>
  </div>;
  const summary = workspace.summary;
  const rowsCount = page === "Sales" || page === "Reports" ? dailySales?.length || 0 : page === "Expenses" ? workspace.expenses.length : page === "Branches" ? workspace.branches.length : workspace.team.length;
  return <div className="page-content">
    <PageHeading eyebrow={eyebrow} title={title} description={description} actions={page === "Users"
      ? <><Button className="add-user-button" icon={UserPlus} onClick={() => onOpenModal("customer")} disabled={!teamManagementAvailable}>{t("Add Customer")}</Button><Button className="add-user-button" icon={UserPlus} onClick={() => onOpenModal("user")} disabled={!teamManagementAvailable} title={!teamManagementAvailable ? t("Deploy the team-management function to enable this action.") : undefined}>{t("Add User")}</Button></>
      : buttonLabelKey && <Button icon={page === "Reports" ? Printer : Plus} onClick={() => page === "Reports" ? window.print() : onOpenModal(page === "Sales" ? "sale" : page === "Branches" ? "branch" : "expense")} disabled={page === "Reports" && (dailySalesLoading || Boolean(dailySalesError))}>{t(buttonLabelKey)}</Button>} />
    {page === "Reports" && <section className="metrics-grid report-metrics">
      <MetricCard title={t("Revenue this month")} value={formatMoney(Number(summary.revenue || 0))} change={t("Live")} note={t("selected branch")} icon={CircleDollarSign} tone="green" />
      <MetricCard title={t("Expenses this month")} value={formatMoney(Number(summary.expenses || 0))} change={t("Live")} note={t("selected branch")} icon={Wallet} tone="rose" />
      <MetricCard title={t("Gross profit")} value={formatMoney(Number(summary.gross_profit || 0))} change={t("Live")} note={t("before expenses")} icon={TrendingUp} tone="blue" />
      <MetricCard title={t("Net profit")} value={formatMoney(Number(summary.gross_profit || 0) - Number(summary.expenses || 0))} change={t("Live")} note={t("after expenses")} icon={Activity} tone="violet" />
    </section>}
    {page === "Reports" &&     <section className="panel revenue-panel"><div className="panel-heading"><div><h2>{t("Revenue trends")}</h2><p>{t("Recent transaction totals")}</p></div></div><SalesChart sales={workspace.sales} currency={workspace.organization.currency} /></section>}
    {page === "Reports" && <section className="panel daily-register-panel">
      <div className="panel-heading daily-register-heading"><div><h2>{t("Daily phone sales report")}</h2><p>{t(dailySalesLoading ? "Loading sales..." : "Daily phone sales report description")}</p></div><label className="form-field daily-register-date"><span>{t("Sales date")}</span><input type="date" value={salesDate} onChange={(event) => setSalesDate(event.target.value)} /></label></div>
      {dailySalesError && <p className="app-error" role="alert">{t(dailySalesError)}</p>}
      <div className="metrics-grid daily-register-metrics">
        <MetricCard title={t("Transactions")} value={(dailySales || []).length.toLocaleString(locale)} change={t("Selected date")} note={t("sales records")} icon={ShoppingCart} tone="blue" />
        <MetricCard title={t("Phones sold")} value={dailyPhonesSold.toLocaleString(locale)} change={t("Selected date")} note={t("phone units")} icon={Package} tone="green" />
        <MetricCard title={t("Sales total")} value={formatMoney(dailyRevenue)} change={t("Selected date")} note={t("completed sales")} icon={CircleDollarSign} tone="violet" />
        <MetricCard title={t("Gross profit")} value={formatMoney(dailyGrossProfit)} change={t("Selected date")} note={t("before expenses")} icon={TrendingUp} tone="blue" />
      </div>
    </section>}
    {page === "Sales" && <section className="panel daily-register-panel">
      <div className="panel-heading daily-register-heading"><div><h2>{t("Daily sales register")}</h2><p>{t(dailySalesLoading ? "Loading sales..." : "Sales are recorded using the selected date and branch.")}</p></div><label className="form-field daily-register-date"><span>{t("Sales date")}</span><input type="date" value={salesDate} onChange={(event) => setSalesDate(event.target.value)} /></label></div>
      {dailySalesError && <p className="app-error" role="alert">{t(dailySalesError)}</p>}
      <div className="metrics-grid daily-register-metrics">
        <MetricCard title={t("Transactions")} value={(dailySales || []).length.toLocaleString(locale)} change={t("Selected date")} note={t("sales records")} icon={ShoppingCart} tone="blue" />
        <MetricCard title={t("Units sold")} value={dailyUnitsSold.toLocaleString(locale)} change={t("Selected date")} note={t("completed sales")} icon={Package} tone="green" />
        <MetricCard title={t("Phones sold")} value={dailyPhonesSold.toLocaleString(locale)} change={t("Selected date")} note={t("phone units")} icon={Package} tone="green" />
        <MetricCard title={t("Sales total")} value={formatMoney(dailyRevenue)} change={t("Selected date")} note={t("completed sales")} icon={CircleDollarSign} tone="violet" />
        <MetricCard title={t("Gross profit")} value={formatMoney(dailyGrossProfit)} change={t("Selected date")} note={t("before expenses")} icon={TrendingUp} tone="blue" />
      </div>
    </section>}
    {page === "Sales" && <section className="panel table-panel product-sales-breakdown">
      <div className="panel-heading"><div><h2>{t("Products sold by branch")}</h2><p>{t("Each completed sale item shows its branch, quantity, actual unit price, and total.")}</p></div></div>
      <div className="table-scroll"><table className="branch-product-sales-table"><thead><tr>
        <th>{t("BRANCH")}</th><th>{t("DATE & TIME")}</th><th>{t("RECEIPT")}</th><th>{t("SOLD BY")}</th>
        <th>{t("PRODUCT")}</th><th>{t("UNITS SOLD")}</th><th>{t("Sold price")}</th><th>{t("Line total")}</th><th>{t("GROSS PROFIT")}</th>
      </tr></thead><tbody>
        {productSalesRows.map(({ sale, item }) => <tr key={`${sale.id}:${item.id}`}>
          <td>{sale.branch}</td><td>{formatLocalDate(sale.date, locale, true)}</td><td className="strong-cell">{sale.id}</td>
          <td>{sale.cashier || t("Team member")}</td><td><span className="branch-sale-product"><strong>{item.name}</strong>{item.sku && <small>{item.sku}</small>}</span></td>
          <td className="strong-cell">{item.quantity.toLocaleString(locale)}</td><td>{formatMoney(item.unitPrice)}</td>
          <td className="strong-cell">{formatMoney(item.lineTotal)}</td>
          <td className="sale-profit-cell">{formatMoney(item.lineTotal - item.unitCost * item.quantity)}</td>
        </tr>)}
      </tbody></table>
      {productSalesRows.length === 0 && <p className="empty-note">{t(dailySalesLoading ? "Loading sales..." : "No completed product sales for this date.")}</p>}</div>
    </section>}
    {page === "Users" && workspace.teamManagementError && <div className="team-management-notice" role="status"><AlertTriangle size={18} /><div><strong>{t("Team management is temporarily unavailable.")}</strong><p>{t("The member list is read-only until the team-members Edge Function is redeployed with gateway JWT verification disabled. The function still validates each session and administrator role.")}</p></div></div>}
    {page === "Reports" && <section className="panel table-panel data-table-panel daily-report-table">
      <div className="panel-heading"><div><h2>{t("Transactions for selected date")}</h2><p>{t("{count} records in this view", { count: rowsCount.toLocaleString(locale) })}</p></div><label className="field-search"><Search size={15} /><input aria-label={t("Search...")} placeholder={t("Search...")} value={filter} onChange={(event) => setFilter(event.target.value)} /></label></div>
      <SalesTable rows={filtered} currency={workspace.organization.currency} showSalesDetails emptyMessage="No sales recorded for this date." />
    </section>}
    {page !== "Reports" && <section className="panel table-panel data-table-panel">
      <div className="panel-heading"><div><h2>{t(page === "Sales" ? "Sales for selected date" : page === "Expenses" ? "Recent expenses" : page === "Branches" ? "Branches" : page === "Users" ? "Team members" : "Records")}</h2><p>{t("{count} records in this view", { count: rowsCount.toLocaleString(locale) })}</p></div><label className="field-search"><Search size={15} /><input aria-label={t("Search...")} placeholder={t("Search...")} value={filter} onChange={(event) => setFilter(event.target.value)} /></label></div>
      {page === "Users"
        ? <TeamMembersTable members={filteredTeam} branches={workspace.branches} onAssignBranch={onAssignBranch} onEdit={onEditMember} disabled={!teamManagementAvailable} />
        : <SalesTable rows={filtered} currency={workspace.organization.currency} showSalesDetails={page === "Sales"} emptyMessage={page === "Sales" ? "No sales recorded for this date." : undefined} onVoidSale={page === "Sales" ? onVoidSale : undefined} onDeleteSale={page === "Sales" ? onDeleteSale : undefined} busy={busy} />}
      <div className="pagination"><span>{t("Showing")} <strong>{visibleCount ? `1–${visibleCount.toLocaleString(locale)}` : "0"}</strong> {t("of")} <strong>{rowsCount.toLocaleString(locale)}</strong> {t("records")}</span></div>
    </section>}
    {page === "Users" && <section className="panel table-panel data-table-panel customer-admin-panel">
      <div className="panel-heading"><div><h2>{t("Customers")}</h2><p>{t("{count} customer accounts", { count: filteredCustomers.length })}</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>{t("Customer")}</th><th>{t("Email")}</th><th>{t("Phone")}</th><th>{t("Branch")}</th><th>{t("Account")}</th><th>{t("Actions")}</th></tr></thead><tbody>
        {filteredCustomers.map((customer) => <tr key={customer.id}>
          <td className="strong-cell">{customer.name}</td>
          <td>{customer.email || "-"}</td>
          <td>{customer.phone || "-"}</td>
          <td>{workspace.branches.find((branch) => branch.id === customer.branch_id)?.name || t("All branches")}</td>
          <td><span className={`status-pill ${customer.auth_user_id ? "completed" : "pending"}`}><i />{t(customer.auth_user_id ? "Linked" : "Sales only")}</span></td>
          <td><div className="inventory-row-actions"><button type="button" className="inventory-adjust-button" disabled={busy} onClick={() => onEditCustomer(customer)}>{t("Edit")}</button><button type="button" className="inventory-delete-button" disabled={busy} onClick={() => onDeleteCustomer(customer)}>{t("Delete")}</button></div></td>
        </tr>)}
      </tbody></table></div>
      {filteredCustomers.length === 0 && <p className="empty-note">{t("No customers found.")}</p>}
    </section>}
  </div>;
}

function SaleModal({ branches, products, customers, branchId, taxRate, currency, onClose, onSave, busy, error }) {
  const { t, locale } = useLanguage();
  const [values, setValues] = useState({
    branchId: branchId === "all" ? branches[0]?.id || "" : branchId,
    productId: "",
    quantity: "1",
    unitPrice: "",
    paymentMethod: "cash",
    customerId: "",
  });
  const getBranchStock = (product, targetBranchId) => product.branchStocks?.find((stock) => stock.branchId === targetBranchId)?.quantity ?? 0;
  const availableProducts = products.filter((product) => getBranchStock(product, values.branchId) > 0);
  const selectedProduct = products.find((product) => product.id === values.productId);
  const selectedStock = selectedProduct ? getBranchStock(selectedProduct, values.branchId) : 0;
  const quantity = Number(values.quantity);
  const unitPrice = Number(values.unitPrice);
  const subtotal = quantity * unitPrice;
  const tax = subtotal * Number(taxRate || 0);
  const formatMoney = (amount) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);

  useEffect(() => {
    if (availableProducts.some((product) => product.id === values.productId)) return;
    const firstAvailable = availableProducts[0];
    setValues((current) => ({
      ...current,
      productId: firstAvailable?.id || "",
      unitPrice: firstAvailable ? Number(firstAvailable.price).toFixed(2) : "",
      quantity: "1",
    }));
  }, [values.branchId, values.productId, products]);

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const selectProduct = (event) => {
    const product = products.find((item) => item.id === event.target.value);
    setValues((current) => ({
      ...current,
      productId: event.target.value,
      unitPrice: product ? Number(product.price).toFixed(2) : "",
      quantity: "1",
    }));
  };
  const submit = (event) => {
    event.preventDefault();
    if (!selectedProduct || !Number.isInteger(quantity) || quantity < 1 || quantity > selectedStock
      || !Number.isFinite(unitPrice) || unitPrice < 0) return;
    const customer = customers.find((item) => item.id === values.customerId);
    onSave({
      branchId: values.branchId,
      items: [{ id: selectedProduct.id, quantity, unitPrice }],
      paymentMethod: values.paymentMethod,
      customerId: values.customerId,
      customerName: customer?.name,
    });
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form className="modal sale-entry-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="sale-modal-title">
      <div className="modal-header"><div><span className="eyebrow">{t("SALES & CHECKOUT")}</span><h2 id="sale-modal-title">{t("Add sale")}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("Close dialog")} disabled={busy}><X size={19} /></button></div>
      {branchId === "all" && <label className="form-field"><span>{t("Select branch")}</span><select required value={values.branchId} onChange={(event) => set("branchId")(event)}><option value="" disabled>{t("Select branch")}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
      {branchId !== "all" && <div className="sale-branch-label"><span>{t("Branch")}</span><strong>{branches.find((branch) => branch.id === values.branchId)?.name || t("Selected branch")}</strong></div>}
      <label className="form-field"><span>{t("Select product to sell")}</span><select autoFocus required value={values.productId} onChange={selectProduct} disabled={!availableProducts.length}><option value="" disabled>{t(availableProducts.length ? "Choose a product" : "No products in stock for this branch")}</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name}{product.brand || product.model ? ` · ${[product.brand, product.model].filter(Boolean).join(" ")}` : ""}{product.storageGb ? ` · ${product.storageGb} GB` : ""} · {t("{count} in stock", { count: getBranchStock(product, values.branchId).toLocaleString(locale) })}</option>)}</select></label>
      {selectedProduct && <div className="sale-product-stock-note"><span>{t("Available at this branch")}</span><strong>{selectedStock.toLocaleString(locale)}</strong><small>{[selectedProduct.brand, selectedProduct.model, selectedProduct.deviceColor, selectedProduct.storageGb ? `${selectedProduct.storageGb} GB` : null].filter(Boolean).join(" · ") || selectedProduct.sku}</small></div>}
      <div className="form-row"><label className="form-field"><span>{t("Quantity sold")}</span><input type="number" min="1" max={selectedStock || undefined} step="1" required value={values.quantity} onChange={set("quantity")} disabled={!selectedProduct} /></label><label className="form-field"><span>{t("Sold price")}</span><input type="number" min="0" step="0.01" inputMode="decimal" required value={values.unitPrice} onChange={set("unitPrice")} disabled={!selectedProduct} /></label></div>
      {selectedProduct && <p className="sale-entry-profit">{t("Estimated gross profit")}: {formatMoney((unitPrice - selectedProduct.cost) * quantity)}</p>}
      <label className="form-field"><span>{t("Customer")}</span><select value={values.customerId} onChange={set("customerId")}><option value="">{t("Walk-in customer")}</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></label>
      <label className="form-field"><span>{t("Payment method")}</span><select value={values.paymentMethod} onChange={set("paymentMethod")}><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="mobile">{t("Mobile money")}</option><option value="telebirr">{t("Telebirr")}</option><option value="cbe">{t("CBE Birr")}</option></select></label>
      <div className="sale-entry-total"><span>{t("Total")}</span><strong>{formatMoney(subtotal + tax)}</strong></div>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      {!availableProducts.length && <p className="empty-note">{t("No products in stock for this branch.")}</p>}
      <div className="modal-actions"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button><Button type="submit" disabled={busy || !selectedProduct || !Number.isInteger(quantity) || quantity < 1 || quantity > selectedStock || !Number.isFinite(unitPrice) || unitPrice < 0}>{busy ? t("Saving sale...") : t("Complete sale")}</Button></div>
    </form>
  </div>;
}

function Modal({ type, record, branches = [], products = [], onClose, onSave, busy, error }) {
  const { t, locale } = useLanguage();
  const [imageFile, setImageFile] = useState(null);
  const [imageError, setImageError] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [values, setValues] = useState({
    name: record?.name || "",
    sku: "",
    productId: record?.id || "",
    category: type === "expense" ? "Rent" : "Phones",
    brand: "",
    model: "",
    color: "",
    storageGb: "",
    branchStocks: branches.map((branch) => ({ branchId: branch.id, quantity: "0" })),
    price: "",
    cost: "",
    quantity: "",
    reorderLevel: String(record?.reorderLevel ?? 3),
    address: "",
    amount: "",
  });
  useEffect(() => {
    if (!imageFile) {
      setImagePreview("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const setBranchStock = (branchId) => (event) => {
    const quantity = event.target.value;
    setValues((current) => ({
      ...current,
      branchStocks: current.branchStocks.map((stock) => stock.branchId === branchId
        ? { ...stock, quantity }
        : stock),
    }));
  };
  const totalOpeningStock = values.branchStocks.reduce((total, stock) => total + (Number(stock.quantity) || 0), 0);
  const stockProduct = type === "restock"
    ? record || products.find((product) => product.id === values.productId)
    : null;
  const selectImage = (event) => {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setImageFile(null);
      setImageError(t("Choose a JPG, PNG, or WebP image."));
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setImageError(t("Product images must be 5 MB or smaller."));
      return;
    }
    setImageFile(file);
    setImageError("");
    setValues((current) => ({ ...current, imageFile: file }));
  };
  const clearImage = () => {
    setImageFile(null);
    setImageError("");
    setValues((current) => ({ ...current, imageFile: null }));
  };
  const headings = { product: "Add product", expense: "Record expense", branch: "Add branch", restock: "Adjust inventory" };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><form className={`modal${type === "product" ? " product-modal" : ""}`} onSubmit={(event) => { event.preventDefault(); onSave(values); }}>
    <div className="modal-header"><div><span className="eyebrow">{t(type === "product" ? "PRODUCT CATALOG" : "MOBILE RETAIL")}</span><h2>{t(headings[type])}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("Close dialog")} disabled={busy}><X size={19} /></button></div>
    {type === "product" && <>
      <label className="form-field"><span>{t("Product name")}</span><input autoFocus required maxLength={160} value={values.name} onChange={set("name")} placeholder={t("e.g. Samsung Galaxy S24")} /></label>
      <div className="form-row"><label className="form-field"><span>{t("Brand")}</span><input maxLength={120} value={values.brand} onChange={set("brand")} placeholder={t("e.g. Samsung")} /></label><label className="form-field"><span>{t("Model")}</span><input maxLength={120} value={values.model} onChange={set("model")} placeholder={t("e.g. Galaxy S24")} /></label></div>
      <div className="form-row"><label className="form-field"><span>{t("Category")}</span><select value={values.category} onChange={set("category")}><option value="Phones">{t("Phones")}</option><option value="Accessories">{t("Accessories")}</option><option value="Repairs">{t("Repairs")}</option><option value="General">{t("General")}</option></select></label><label className="form-field"><span>{t("Storage (GB)")}</span><input type="number" min="1" step="1" value={values.storageGb} onChange={set("storageGb")} placeholder="e.g. 256" /></label></div>
      <div className="form-row"><label className="form-field"><span>{t("Color")}</span><input maxLength={60} value={values.color} onChange={set("color")} placeholder={t("e.g. Black")} /></label><label className="form-field"><span>{t("SKU / barcode")} <small>({t("optional")})</small></span><input maxLength={80} value={values.sku} onChange={set("sku")} placeholder={t("Generated if left blank")} /></label></div>
      <div className="form-field product-image-field">
        <span>{t("Product photo")} <small>({t("optional")})</small></span>
        <label className={`product-image-upload${imagePreview ? " has-preview" : ""}`}>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectImage} aria-label={t("Upload product photo")} />
          {imagePreview
            ? <><img src={imagePreview} alt={t("Product image preview")} /><span className="product-image-change">{t("Choose a different image")}</span></>
            : <span className="product-image-prompt"><ImagePlus size={23} /><strong>{t("Add a product photo")}</strong><small>{t("JPG, PNG or WebP · up to 5 MB")}</small></span>}
        </label>
        {imagePreview && <button type="button" className="product-image-remove" onClick={clearImage}>{t("Remove photo")}</button>}
        {imageError && <p className="form-error" role="alert">{imageError}</p>}
        <small className="field-hint">{t("Customers will see this photo in the shop. If you skip it, the phone color illustration will be used.")}</small>
      </div>
      <div className="form-row"><label className="form-field"><span>{t("Selling price")}</span><input type="number" min="0.01" step="0.01" required value={values.price} onChange={set("price")} /></label><label className="form-field"><span>{t("Cost price")}</span><input type="number" min="0" step="0.01" required value={values.cost} onChange={set("cost")} /></label></div>
      <section className="product-stock-allocation" aria-labelledby="product-stock-allocation-title">
        <div className="product-stock-allocation-heading"><strong id="product-stock-allocation-title">{t("Opening stock by branch")}</strong><small>{t("Enter the actual opening quantity at each branch. Use 0 where there is no stock.")}</small></div>
        {branches.length > 0
          ? <><div className="product-stock-branch-grid">{branches.map((branch) => <label className="product-stock-branch-field" key={branch.id}><span>{branch.name}</span><input type="number" min="0" max="2147483647" step="1" required value={values.branchStocks.find((stock) => stock.branchId === branch.id)?.quantity ?? "0"} onChange={setBranchStock(branch.id)} /></label>)}</div><small className="product-stock-allocation-total">{t("Total opening stock")}: {totalOpeningStock.toLocaleString(locale)}</small></>
          : <p className="form-error" role="alert">{t("No active branches are available.")}</p>}
      </section>
      <label className="form-field"><span>{t("Low-stock alert at")}</span><input type="number" min="0" step="1" required value={values.reorderLevel} onChange={set("reorderLevel")} /></label>
    </>}
    {type === "expense" && <><label className="form-field"><span>{t("Expense description")}</span><input autoFocus required value={values.name} onChange={set("name")} placeholder={t("e.g. Store rent")} /></label><div className="form-row"><label className="form-field"><span>{t("Amount")}</span><input type="number" min="0.01" step="0.01" required value={values.amount} onChange={set("amount")} /></label><label className="form-field"><span>{t("Category")}</span><select value={values.category} onChange={set("category")}><option value="Rent">{t("Rent")}</option><option value="Utilities">{t("Utilities")}</option><option value="Transport">{t("Transport")}</option><option value="Supplies">{t("Supplies")}</option><option value="Payroll">{t("Payroll")}</option><option value="Other">{t("Other")}</option></select></label></div></>}
    {type === "branch" && <><label className="form-field"><span>{t("Branch name")}</span><input autoFocus required maxLength={120} value={values.name} onChange={set("name")} placeholder={t("e.g. City Center")} /></label><label className="form-field"><span>{t("Address (optional)")}</span><input value={values.address} onChange={set("address")} placeholder={t("Street, city")} /></label><p className="empty-note">{t("A stock record will be created for each active product at this branch.")}</p></>}
    {type === "restock" && <>
      {!record && <label className="form-field"><span>{t("Select product")}</span><select autoFocus required value={values.productId} onChange={(event) => {
        const selected = products.find((product) => product.id === event.target.value);
        setValues((current) => ({ ...current, productId: event.target.value, quantity: "", reorderLevel: String(selected?.reorderLevel ?? 3) }));
      }}><option value="" disabled>{t("Choose a product")}</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {t("{count} in stock", { count: product.stock.toLocaleString(locale) })}</option>)}</select></label>}
      {stockProduct && <p className="restock-product">{stockProduct.name} · {t("Current stock")}: {stockProduct.stock.toLocaleString(locale)}</p>}
      <div className="form-row"><label className="form-field"><span>{t("Units received")}</span><input autoFocus={Boolean(record)} type="number" min="1" max="2147483647" step="1" required value={values.quantity} onChange={set("quantity")} disabled={!stockProduct} /></label><label className="form-field"><span>{t("New low-stock alert")}</span><input type="number" min="0" step="1" required value={values.reorderLevel} onChange={set("reorderLevel")} disabled={!stockProduct} /></label></div>
    </>}
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    <div className="modal-actions"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button><Button type="submit" disabled={busy || Boolean(imageError) || (type === "restock" && !stockProduct)}>{busy ? t("Saving...") : t(type === "product" && imageFile ? "Add product with photo" : type === "product" ? "Add product" : type === "restock" ? "Save stock adjustment" : "Save")}</Button></div>
  </form></div>;
}

function CustomerModal({ record, branches, onClose, onSave, error, busy }) {
  const { t } = useLanguage();
  const [values, setValues] = useState({
    fullName: record?.name || "",
    email: record?.email || "",
    phone: record?.phone || "",
    address: record?.address || "",
    branchId: record?.branch_id || "",
    password: "",
  });
  const set = (field) => (event) => setValues((current) => ({
    ...current,
    [field]: event.target.value,
  }));
  return <div className="modal-backdrop" role="presentation"><form className="modal-card" onSubmit={(event) => {
    event.preventDefault();
    onSave(values);
  }}>
    <div className="modal-heading"><div><span className="eyebrow">{record ? t("MANAGE CUSTOMER") : t("NEW CUSTOMER")}</span><h2>{record ? t("Edit customer") : t("Add customer")}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("Close")} disabled={busy}><X size={18} /></button></div>
    <div className="form-row">
      <label className="form-field"><span>{t("Full name")}</span><input value={values.fullName} onChange={set("fullName")} required maxLength={160} /></label>
      <label className="form-field"><span>{t("Email")}</span><input type="email" value={values.email} onChange={set("email")} required maxLength={254} /></label>
    </div>
    <div className="form-row">
      <label className="form-field"><span>{t("Phone")}</span><input value={values.phone} onChange={set("phone")} maxLength={40} /></label>
      <label className="form-field"><span>{t("Preferred branch")}</span><select value={values.branchId} onChange={set("branchId")}><option value="">{t("Any branch")}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
    </div>
    {!record && <label className="form-field"><span>{t("Password")}</span><input type="password" value={values.password} onChange={set("password")} required minLength={8} autoComplete="new-password" /></label>}
    <label className="form-field"><span>{t("Address")}</span><textarea value={values.address} onChange={set("address")} maxLength={240} rows={3} /></label>
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    <div className="modal-actions"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? t("Saving...") : record ? t("Save customer") : t("Create customer")}</Button></div>
  </form></div>;
}

function TeamMemberModal({ type, record, branches, onClose, onSave, onRemove, error, busy }) {
  const { t } = useLanguage();
  const isInvite = type === "user";
  const isBranchOnly = type === "assignBranch";
  const [values, setValues] = useState({
    fullName: record?.full_name || "",
    email: record?.email || "",
    password: "",
    confirmPassword: "",
    role: record?.role || "cashier",
    branchId: record?.branch_id || (record?.role === "admin" ? "all" : isInvite ? branches[0]?.id || "" : ""),
  });
  const allBranchesAllowed = (isBranchOnly ? record?.role : values.role) === "admin";
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const setRole = (event) => setValues((current) => ({
    ...current,
    role: event.target.value,
    branchId: event.target.value === "admin"
      ? "all"
      : current.branchId === "all" || !current.branchId ? branches[0]?.id || "" : current.branchId,
  }));
  const submit = (event) => {
    event.preventDefault();
    if (isInvite && values.password.length < 8) {
      alert(t("Use at least 8 characters for the staff password."));
      return;
    }
    if (isInvite && values.password !== values.confirmPassword) {
      alert(t("The passwords do not match."));
      return;
    }
    const branchId = values.branchId === "all" ? null : values.branchId || null;
    onSave(isBranchOnly
      ? { branchId }
      : { fullName: values.fullName.trim(), email: values.email.trim(), password: values.password, role: values.role, branchId });
  };
  const heading = isInvite ? t("Add user") : isBranchOnly ? `${t("Assign branch")} · ${record?.full_name || record?.email}` : t("Edit team member");

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form className="modal user-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="team-modal-title">
      <div className="modal-header"><div><span className="eyebrow">{t("TEAM ACCESS")}</span><h2 id="team-modal-title">{heading}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("Close dialog")} disabled={busy}><X size={19} /></button></div>
      {!isBranchOnly && <>
        <label className="form-field"><span>{t("Full Name")}</span><input autoFocus required maxLength={120} value={values.fullName} onChange={set("fullName")} placeholder={t("e.g. Alex Morgan")} /></label>
        <label className="form-field"><span>{t("Email Address")}</span><input type="email" autoComplete="email" required maxLength={254} value={values.email} onChange={set("email")} placeholder="name@example.com" disabled={!isInvite} /></label>
        {isInvite && <>
          <div className="form-row">
            <label className="form-field"><span>{t("Password")}</span><input type="password" autoComplete="new-password" required minLength={8} value={values.password} onChange={set("password")} /></label>
            <label className="form-field"><span>{t("Confirm password")}</span><input type="password" autoComplete="new-password" required minLength={8} value={values.confirmPassword} onChange={set("confirmPassword")} /></label>
          </div>
        </>}
        <label className="form-field"><span>{t("Role")}</span><select value={values.role} onChange={setRole}><option value="admin">{t("Admin")}</option><option value="manager">{t("Branch Manager")}</option><option value="cashier">{t("Staff")}</option><option value="inventory_officer">{t("Inventory Officer")}</option></select></label>
      </>}
      <label className="form-field"><span>{t("Assign Branch")}</span><select autoFocus={isBranchOnly} required={!allBranchesAllowed} value={values.branchId} onChange={set("branchId")}><option value="" disabled={!allBranchesAllowed}>{t(allBranchesAllowed ? "Unassigned" : "Select branch")}</option>{allBranchesAllowed && <option value="all">{t("All Branches")}</option>}{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
      {isInvite && <p className="user-invite-note">{t("Create a password for this staff member. Give the email and password to the staff member so they can sign in immediately.")}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className={`modal-actions user-modal-actions${type === "editUser" ? " has-remove" : ""}`}>
        {type === "editUser" && <button type="button" className="modal-danger-button" onClick={onRemove} disabled={busy}><Trash2 size={15} />{t("Remove user")}</button>}
        <Button type="button" variant="outline" className="user-cancel-button" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
        <Button type="submit" className="user-submit-button" disabled={busy}>{busy ? t("Saving...") : t(isInvite ? "Create & Assign User" : isBranchOnly ? "Save Branch" : "Save Changes")}</Button>
      </div>
    </form>
  </div>;
}

function AuthPage() {
  const { t } = useLanguage();
  const [mode, setMode] = useState("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [organizations, setOrganizations] = useState([]);
  const [organizationsLoading, setOrganizationsLoading] = useState(true);
  const [storefront, setStorefront] = useState(null);
  const [storefrontLoading, setStorefrontLoading] = useState(false);
  const [storefrontError, setStorefrontError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    withTimeout(
      listCustomerSignupOrganizations(),
      10000,
      t("Loading stores took too long. Check your connection or Supabase configuration."),
    ).then((items) => {
      if (!active) return;
      setOrganizations(items);
      if (items.length === 1) setOrganizationId(items[0].id);
      if (!items.length) setStorefrontError(t("Customer registration is not available yet."));
    }).catch((requestError) => {
      if (active) setStorefrontError(requestError.message || t("Unable to load available stores."));
    }).finally(() => {
      if (active) setOrganizationsLoading(false);
    });
    return () => { active = false; };
  }, [t]);

  useEffect(() => {
    if (mode !== "register" || !organizationId) {
      setStorefront(null);
      setStorefrontLoading(false);
      return undefined;
    }
    let active = true;
    setStorefrontLoading(true);
    setStorefrontError("");
    withTimeout(
      loadPublicCustomerStorefront(organizationId),
      10000,
      t("Loading this store took too long. Check your connection or Supabase configuration."),
    ).then((nextStorefront) => {
      if (!active) return;
      if (!nextStorefront.branches.length) {
        throw new Error(t("This store has no active pickup branches yet."));
      }
      setStorefront(nextStorefront);
      setBranchId((current) => nextStorefront.branches.some((branch) => branch.id === current)
        ? current
        : nextStorefront.branches[0].id);
    }).catch((requestError) => {
      if (active) {
        setStorefront(null);
        setStorefrontError(requestError.message || t("Unable to load this store's catalog."));
      }
    }).finally(() => {
      if (active) setStorefrontLoading(false);
    });
    return () => { active = false; };
  }, [mode, organizationId, t]);

  const changeOrganization = (nextOrganizationId) => {
    setOrganizationId(nextOrganizationId);
    setBranchId("");
    setStorefront(null);
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "register") {
        if (password.length < 8) throw new Error(t("Use at least 8 characters for your password."));
        if (password !== confirmPassword) throw new Error(t("The passwords do not match."));
        if (!organizations.some((organization) => organization.id === organizationId)) {
          throw new Error(t("Choose a store before creating your account."));
        }
        if (!storefront?.branches.some((branch) => branch.id === branchId)) {
          throw new Error(t("Choose an active pickup branch before creating your account."));
        }
      }
      if (mode === "register") {
        await createCustomerAccount({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          phone: phone.trim(),
          organizationId,
          branchId,
        });
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      } else {
        const loginEmail = email.trim();
        let { error: signInError } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
        if (signInError && /email not confirmed/i.test(signInError.message)) {
          await confirmUnverifiedAccount({ email: loginEmail });
          ({ error: signInError } = await supabase.auth.signInWithPassword({ email: loginEmail, password }));
        }
        if (signInError) throw signInError;
      }
    } catch (requestError) {
      const message = requestError?.message || "";
      if (/Database error (saving|creating) new user/i.test(message)) {
        setError(t("The database could not create the account. Apply the customer-account migrations and try again."));
      } else if (/email not confirmed/i.test(message)) {
        setError(t("This account could not be matched to a customer or staff profile. Contact your administrator."));
      } else if (/User already registered|already been registered/i.test(message)) {
        setError(t("This email is already registered. Sign in instead."));
      } else {
        setError(message || t("Authentication failed. Please try again."));
      }
    } finally {
      setBusy(false);
    }
  };

  return <main className="auth-shell customer-auth-shell">
    <section className="auth-card public-auth-card customer-auth-form-card customer-auth-only-form">
        <div className="auth-card-top"><Logo /><LanguagePicker className="auth-language" /></div>
        <span className="eyebrow">{t(mode === "register" ? "CUSTOMER ACCOUNT" : "RODAS WORKSPACE")}</span>
        <h1>{t(mode === "register" ? "Create your customer account" : "Welcome back")}</h1>
        <p>{t(mode === "register" ? "Register to browse products, send order requests to a branch, and track your purchases." : "Sign in to your Rodas customer, staff, or administrator account.")}</p>
        <div className="public-auth-tabs" role="tablist" aria-label={t("Account access")}>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "selected" : ""} onClick={() => { setMode("register"); setError(""); }}>{t("Create account")}</button>
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "selected" : ""} onClick={() => { setMode("login"); setError(""); }}>{t("Sign in")}</button>
        </div>
        <form onSubmit={submit}>
          {mode === "register" && <>
            <label className="form-field"><span>{t("Full name")}</span><input autoComplete="name" required maxLength={160} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
            <label className="form-field"><span>{t("Store")}</span><select required value={organizationId} onChange={(event) => changeOrganization(event.target.value)} disabled={organizationsLoading || !organizations.length}><option value="">{t(organizationsLoading ? "Loading stores..." : "Select a store")}</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></label>
            <label className="form-field"><span>{t("Preferred branch")}</span><select required value={branchId} onChange={(event) => setBranchId(event.target.value)} disabled={!storefront?.branches.length}><option value="">{t(storefrontLoading ? "Loading branches..." : "Select branch")}</option>{storefront?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            <label className="form-field"><span>{t("Phone (optional)")}</span><input type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
          </>}
          <label className="form-field"><span>{t("Email")}</span><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="form-field"><span>{t(mode === "register" ? "Password (at least 8 characters)" : "Password")}</span><input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 8 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {mode === "register" && <label className="form-field"><span>{t("Confirm password")}</span><input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>}
          {mode === "register" && storefrontError && <p className="form-error" role="alert">{t(storefrontError)}</p>}
          {error && <p className="form-error" role="alert">{t(error)}</p>}
          <Button type="submit" disabled={busy || (mode === "register" && (organizationsLoading || !storefront?.branches.length))}>{busy ? t(mode === "register" ? "Creating account..." : "Signing in...") : t(mode === "register" ? "Create customer account" : "Sign in securely")}</Button>
        </form>
        <p className="auth-footnote">{t(mode === "register" ? "Already have an account?" : "New customer?")}{` `}<button type="button" className="text-button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setError(""); }}>{t(mode === "register" ? "Sign in" : "Create account")}</button></p>
    </section>
  </main>;
}

function PasswordSetupPage() {
  const { t } = useLanguage();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError(t("Use at least 8 characters for your password."));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("The passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
        data: { team_invite_token: null },
      });
      if (updateError) throw updateError;
      setSaved(true);
    } catch (requestError) {
      setError(requestError.message || t("Unable to set your password. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return <main className="auth-shell"><div className="auth-card">
    <div className="auth-card-top"><Logo /><LanguagePicker className="auth-language" /></div>
    <span className="eyebrow">{t("SECURE ACCOUNT SETUP")}</span>
    <h1>{t(saved ? "Your account is ready" : "Choose your password")}</h1>
    <p>{t(saved ? "Your password is saved. Your assigned branch workspace is ready." : "Create a private password for your account. Your administrator will never see it.")}</p>
    {!saved ? <form onSubmit={submit}>
      <label className="form-field"><span>{t("New password")}</span><input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label className="form-field"><span>{t("Confirm password")}</span><input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? t("Saving...") : t("Save password and continue")}</Button>
    </form> : <p className="user-invite-note">{t("You are signing in to the branch assigned by your administrator.")}</p>}
  </div></main>;
}

function App() {
  const { t } = useLanguage();
  const [page, setPage] = useState("Dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [cart, setCart] = useState([]);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState("");
  const [session, setSession] = useState(null);
  const sessionUserId = useRef(null);
  const [workspace, setWorkspace] = useState(null);
  const [customerPortal, setCustomerPortal] = useState(null);
  const [branchId, setBranchId] = useState(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const lastBackgroundRefresh = useRef(0);

  const notify = (message) => {
    setToast(t(message));
    window.setTimeout(() => setToast(""), 3000);
  };

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    let active = true;
    const loadingWatchdog = window.setTimeout(() => {
      if (!active) return;
      setLoading(false);
      setError((current) => current || "Checking your sign-in took too long. Refresh the page and try again.");
    }, 10000);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        const nextUserId = nextSession?.user?.id || null;
        if (sessionUserId.current !== nextUserId) {
          sessionUserId.current = nextUserId;
          setWorkspace(null);
          setCustomerPortal(null);
          setBranchId(null);
          setSelectedCustomerId("");
          setPage("Dashboard");
        }
        setSession(nextSession);
      }
    });
    withTimeout(supabase.auth.getSession(), 8000, "Checking your sign-in took too long. Refresh the page and try again.")
      .then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      sessionUserId.current = data.session?.user?.id || null;
      setSession(data.session);
      setWorkspace(null);
      setCustomerPortal(null);
      setLoading(false);
      window.clearTimeout(loadingWatchdog);
      }).catch((sessionError) => {
        if (active) setError(sessionError.message || "Unable to check your sign-in status.");
        if (active) setLoading(false);
        if (active) window.clearTimeout(loadingWatchdog);
      });
    return () => {
      active = false;
      window.clearTimeout(loadingWatchdog);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      setWorkspace(null);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError("");
    const loadingWatchdog = window.setTimeout(() => {
      if (!active) return;
      setLoading(false);
      setError((current) => current || "Loading your workspace took too long. Refresh the page and try again.");
    }, 20000);
    (async () => {
      if (session.user.user_metadata?.account_type === "customer") {
        try {
          const nextCustomerPortal = await withTimeout(
            loadCustomerPortal(),
            15000,
            "Loading your customer account took too long. Check your connection and try again.",
          );
          if (!active) return;
          setCustomerPortal(nextCustomerPortal);
          setWorkspace(null);
          setError("");
        } catch (loadError) {
          if (!active) return;
          setError(customerPortalLoadErrorMessage(loadError));
        } finally {
          if (active) {
            window.clearTimeout(loadingWatchdog);
            setLoading(false);
          }
        }
        return;
      }

      try {
        const nextWorkspace = await withTimeout(
          loadWorkspace(userId, branchId),
          15000,
          "Loading your workspace took too long. Check your connection or Supabase configuration and try again.",
        );
        if (!active) return;
        nextWorkspace.profile.organization_name = nextWorkspace.organization.name;
        setWorkspace(nextWorkspace);
        setCustomerPortal(null);
        setBranchId(nextWorkspace.branchId);
        setError("");
      } catch (loadError) {
        if (!active) return;
        setCustomerPortal(null);
        setWorkspace(null);
        setError(workspaceLoadErrorMessage(loadError));
      } finally {
        if (active) {
          window.clearTimeout(loadingWatchdog);
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(loadingWatchdog);
    };
  }, [session?.user?.id, branchId]);

  useEffect(() => {
    if (!session?.user?.id) return undefined;
    let active = true;
    const refreshVisibleWorkspace = async () => {
      if (document.visibilityState !== "visible" || busy || loading) return;
      const now = Date.now();
      if (now - lastBackgroundRefresh.current < 10000) return;
      lastBackgroundRefresh.current = now;
      try {
        if (session.user.user_metadata?.account_type === "customer") {
          const nextPortal = await withTimeout(
            loadCustomerPortal(),
            15000,
            "Refreshing the product catalog took too long. Try again.",
          );
          if (active) setCustomerPortal(nextPortal);
          return;
        }
        const nextWorkspace = await withTimeout(
          loadWorkspace(session.user.id, branchId),
          15000,
          "Refreshing the branch workspace took too long. Try again.",
        );
        if (!active) return;
        nextWorkspace.profile.organization_name = nextWorkspace.organization.name;
        setWorkspace(nextWorkspace);
      } catch (refreshError) {
        if (active) setError(refreshError.message || "Unable to refresh the latest products and stock.");
      }
    };
    const refreshTimer = window.setInterval(refreshVisibleWorkspace, 15000);
    window.addEventListener("focus", refreshVisibleWorkspace);
    document.addEventListener("visibilitychange", refreshVisibleWorkspace);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      window.removeEventListener("focus", refreshVisibleWorkspace);
      document.removeEventListener("visibilitychange", refreshVisibleWorkspace);
    };
  }, [session?.user?.id, session?.user?.user_metadata?.account_type, branchId, busy, loading]);

  useEffect(() => {
    if (!session?.user?.id) return undefined;
    let active = true;
    let debounceId = null;

    const refreshOnOrderChange = () => {
      if (!active || busy || loading) return;
      window.clearTimeout(debounceId);
      debounceId = window.setTimeout(async () => {
        try {
          if (session.user.user_metadata?.account_type === "customer") {
            const nextPortal = await loadCustomerPortal();
            if (active) setCustomerPortal(nextPortal);
          } else {
            const nextWorkspace = await loadWorkspace(session.user.id, branchId);
            if (!active) return;
            nextWorkspace.profile.organization_name = nextWorkspace.organization.name;
            setWorkspace(nextWorkspace);
          }
        } catch (refreshError) {
          if (active) setError(refreshError.message || "Unable to refresh the latest order updates.");
        }
      }, 300);
    };

    const channel = supabase
      .channel(`customer-order-live-${session.user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_orders" }, refreshOnOrderChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_order_items" }, refreshOnOrderChange)
      .subscribe();

    return () => {
      active = false;
      window.clearTimeout(debounceId);
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id, session?.user?.user_metadata?.account_type, branchId, busy, loading]);

  const runOperation = async (operation, successMessage, refreshBranchId = branchId) => {
    setBusy(true);
    setError("");
    let result;
    try {
      result = await operation();
    } catch (operationError) {
      setError(operationError.message || "The operation failed. Please try again.");
      setBusy(false);
      return false;
    }

    setModal(null);
    if (successMessage) notify(typeof successMessage === "function" ? successMessage(result) : successMessage);
    try {
      const nextWorkspace = await loadWorkspace(session.user.id, refreshBranchId);
      nextWorkspace.profile.organization_name = nextWorkspace.organization.name;
      setWorkspace(nextWorkspace);
      setBranchId(nextWorkspace.branchId);
      setError("");
    } catch (refreshError) {
      setError(t("The operation completed successfully, but the workspace could not refresh. Do not submit it again. Refresh the page to see the saved changes. {error}", {
        error: refreshError.message || "",
      }));
    } finally {
      setBusy(false);
    }
    return true;
  };

  const addToCart = (product) => {
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if ((existing?.quantity || 0) >= product.stock) {
        notify("There is not enough stock for this item.");
        return current;
      }
      if (existing) return current.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      return [...current, { ...product, unitPrice: Number(product.price).toFixed(2), quantity: 1 }];
    });
  };
  const addNewSaleProduct = (product) => {
    setCart((current) => [...current, product]);
  };
  const removeFromCart = (id) => setCart((current) => current.map((item) => item.id === id ? { ...item, quantity: item.quantity - 1 } : item).filter((item) => item.quantity > 0));
  const updateCartUnitPrice = (id, unitPrice) => setCart((current) => current.map((item) => item.id === id ? { ...item, unitPrice } : item));
  const checkout = () => {
    if (!cart.length) return;
    const customer = workspace.customers.find((item) => item.id === selectedCustomerId);
    const includesNewProducts = cart.some((item) => item.isNewSaleProduct);
    runOperation(() => createSale({
      branchId,
      items: cart,
      paymentMethod,
      customerId: selectedCustomerId,
      customerName: customer?.name,
    }), includesNewProducts
      ? "Sale completed successfully. New phones were saved to this branch catalog."
      : "Sale completed successfully.")
      .then((succeeded) => {
        if (succeeded) {
          setCart([]);
          setSelectedCustomerId("");
        }
      });
  };

  const runCustomerOperation = async (operation, successMessage, verifyOrderVisibility = false) => {
    setBusy(true);
    setError("");
    let result;
    try {
      result = await operation();
    } catch (operationError) {
      setError(operationError.message || t("The operation failed. Please try again."));
      setBusy(false);
      return false;
    }
    let orderVisible = true;
    try {
      const nextPortal = await loadCustomerPortal();
      setCustomerPortal(nextPortal);
      if (verifyOrderVisibility && typeof result === "string"
        && !nextPortal.orders.some((order) => order.id === result)) {
        orderVisible = false;
        setError(t("Order {id} was accepted, but is not visible in order history. Do not send it again. Ask the administrator to apply migration 202612100001_customer_portal_order_history.sql.", {
          id: result.slice(0, 8).toUpperCase(),
        }));
      }
    } catch (refreshError) {
      if (verifyOrderVisibility) orderVisible = false;
      const refreshMessage = verifyOrderVisibility && typeof result === "string"
        ? t("Order {id} was accepted, but order history could not be verified. Do not send it again. Refresh later or ask the administrator to check order visibility. {error}", {
          id: result.slice(0, 8).toUpperCase(),
          error: refreshError.message || "",
        })
        : `${t("Your update succeeded, but the account view could not be refreshed. Refresh the page to see the latest status.")} ${refreshError.message || ""}`.trim();
      setError(refreshMessage);
    } finally {
      setBusy(false);
    }
    if (successMessage && orderVisible) notify(successMessage);
    return result || true;
  };
  const saveModal = (values) => {
    if (modal?.type === "customer") {
      return runOperation(() => createManagedCustomer(values), `Customer account created. Email: ${values.email.trim()}.`);
    }
    if (modal?.type === "editCustomer") {
      return runOperation(() => updateManagedCustomer({
        customerId: modal.record.id,
        ...values,
      }), "Customer account updated successfully.");
    }
    if (modal?.type === "user") {
      return runOperation(() => inviteTeamMember(values), `Staff account created. Email: ${values.email.trim()}. The administrator assigned the password entered in the form.`);
    }
    if (modal?.type === "assignBranch") {
      return runOperation(() => assignTeamMemberBranch({ userId: modal.record.id, branchId: values.branchId }), "Branch assignment updated successfully.");
    }
    if (modal?.type === "editUser") {
      return runOperation(() => updateTeamMember({ userId: modal.record.id, ...values }), "Team member updated successfully.");
    }
    if (modal?.type === "transfer") {
      const sourceProduct = products.find((product) => product.id === values.productId);
      const sourceQuantity = sourceProduct?.branchStocks?.find((stock) => stock.branchId === values.sourceBranchId)?.quantity ?? sourceProduct?.stock ?? 0;
      if (!sourceProduct || !Number.isSafeInteger(values.quantity) || values.quantity < 1 || values.quantity > sourceQuantity) {
        setError(t("Transfer quantity must be a positive whole number within source stock."));
        return false;
      }
      if (sourceProduct.is_serialized && values.serialIds.length !== values.quantity) {
        setError(t("Select a serial number for each phone being transferred."));
        return false;
      }
      return runOperation(() => createInventoryTransfer(values), "Stock transferred successfully. Source stock was deducted and destination stock was added.");
    }
    if (modal?.type === "product") {
      if (!values.branchStocks?.length) {
        setError("No active branches are available.");
        return false;
      }
      if (!values.name?.trim()) {
        setError("Product name is required.");
        return false;
      }
      return runOperation(() => createProduct({
        organizationId: workspace.profile.organization_id,
        branchStocks: values.branchStocks.map((stock) => ({
          branchId: stock.branchId,
          quantity: Number(stock.quantity),
        })),
        sku: values.sku,
        name: values.name,
        category: values.category,
        brand: values.brand,
        model: values.model,
        color: values.color,
        storageGb: values.storageGb,
        imageFile: values.imageFile,
        price: Number(values.price),
        cost: Number(values.cost),
        reorderLevel: Number(values.reorderLevel),
      }), "Product added successfully. Opening stock was assigned by branch.");
    }
    if (modal?.type === "sale") {
      return runOperation(() => createSale({
        branchId: values.branchId,
        items: values.items,
        paymentMethod: values.paymentMethod,
        customerId: values.customerId,
        customerName: values.customerName,
      }), "Sale completed successfully.", branchId);
    }
    if (modal?.type === "restock") {
      const quantity = Number(values.quantity);
      const stockProduct = products.find((product) => product.id === values.productId);
      if (!stockProduct || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647) {
        setError(t("Enter a valid stock adjustment for the selected branch."));
        return;
      }
      return runOperation(() => adjustStock({
        branchId,
        productId: values.productId,
        quantityDelta: quantity,
        reorderLevel: Number(values.reorderLevel),
      }), "Inventory increased successfully.");
    }
    if (modal?.type === "expense") {
      return runOperation(() => createExpense({
        organizationId: workspace.profile.organization_id,
        branchId,
        userId: session.user.id,
        title: values.name,
        category: values.category,
        amount: Number(values.amount),
      }), "Expense recorded successfully.");
    }
    if (modal?.type === "branch") {
      return runOperation(() => createBranch({
        organizationId: workspace.profile.organization_id,
        name: values.name,
        address: values.address,
      }), "Branch added successfully.");
    }
  };
  const removeMember = () => {
    if (!modal?.record || !window.confirm(t("Remove {name} from this workspace?", { name: modal.record.full_name || modal.record.email }))) return;
    return runOperation(() => removeTeamMember({ userId: modal.record.id }), "Team member removed successfully.");
  };
  const deleteCustomer = (customer) => {
    if (!window.confirm(t("Delete customer account confirmation", { name: customer.name }))) return;
    return runOperation(() => deleteManagedCustomer({ customerId: customer.id }), "Customer account deleted successfully.");
  };
  const saveSettings = ({
    name,
    taxRate,
    currency,
    storefrontEmail,
    storefrontPhone,
    telebirrAccountName,
    telebirrAccountNumber,
    cbeBirrAccountName,
    cbeBirrAccountNumber,
  }) => runOperation(() => updateOrganization({
    organizationId: workspace.profile.organization_id,
    name,
    taxRate,
    currency,
    storefrontEmail,
    storefrontPhone,
    telebirrAccountName,
    telebirrAccountNumber,
    cbeBirrAccountName,
    cbeBirrAccountNumber,
  }), "Settings saved successfully.");
  const updateProductPhoto = (product, imageFile) => runOperation(
    () => updateProductImage({
      organizationId: workspace.profile.organization_id,
      productId: product.id,
      imagePath: product.imagePath,
      imageFile,
    }),
    ({ cleanupError }) => cleanupError
      ? `Product photo updated, but the previous photo could not be removed: ${cleanupError}`
      : "Product photo updated successfully.",
  );
  const archiveCatalogProduct = (product) => {
    if (!window.confirm(t("Archive product confirmation", { name: product.name }))) return;
    return runOperation(
      () => archiveProduct(product.id),
      "Product removed from the active catalog. Historical sales are preserved.",
    );
  };
  const voidCompletedSale = (sale) => {
    if (workspace?.profile?.role !== "admin") {
      setError(t("Only an administrator can void sales."));
      return false;
    }
    if (!sale.saleId) {
      setError(t("This sale could not be identified. Reload the sales register and try again."));
      return false;
    }
    if (!window.confirm(t("Void sale confirmation", { receipt: sale.id, branch: sale.branch }))) return false;
    return runOperation(
      () => voidSale(sale.saleId),
      "Sale voided successfully. Stock has been restored and any linked customer order requires a refund.",
    );
  };
  const permanentlyDeleteSale = (sale) => {
    if (workspace?.profile?.role !== "admin") {
      setError(t("Only an administrator can permanently delete sales."));
      return false;
    }
    if (!sale.saleId) {
      setError(t("This sale could not be identified. Reload the sales register and try again."));
      return false;
    }
    if (!window.confirm(t("Permanent sale deletion confirmation", { receipt: sale.id, branch: sale.branch }))) return false;
    return runOperation(
      () => deleteSalePermanently(sale.saleId),
      "Sale permanently deleted. Stock was restored if the sale had not already been voided. Any linked completed customer order was cancelled and marked refund required.",
    );
  };
  const viewAllSales = () => {
    if (workspace?.profile?.role === "admin") setBranchId("all");
    setPage("Sales");
  };
  const permanentlyDeleteInventoryProduct = (product) => {
    if (!window.confirm(t("Permanent delete product confirmation", { name: product.name }))) return false;
    return runOperation(
      () => deleteProductPermanently(product.id),
      ({ cleanupError }) => cleanupError
        ? `Product permanently deleted, but its photo could not be removed: ${cleanupError}`
        : "Product permanently deleted successfully.",
    );
  };
  const reviewOrderPayment = (orderId, approved) => runOperation(
    () => reviewCustomerOrderPayment({ orderId, approved }),
    approved ? "Payment reference verified." : "Payment reference rejected.",
  );
  const updateOrder = (orderId, status, orderPaymentMethod) => runOperation(
    () => updateCustomerOrderStatus({ orderId, status, paymentMethod: orderPaymentMethod }),
    status === "completed" ? "Order completed and sale recorded." : `Order ${status}.`,
  );
  const updateInventoryTransfer = (transfer, action) => {
    if (action === "reject" && !window.confirm(t("Reject this stock transfer request?"))) return false;
    const actions = {
      approve: () => approveInventoryTransfer(transfer.id),
      reject: () => rejectInventoryTransfer(transfer.id),
      dispatch: () => dispatchInventoryTransfer(transfer.id),
      receive: () => receiveInventoryTransfer(transfer.id),
    };
    const successMessages = {
      approve: "Transfer approved.",
      reject: "Transfer rejected.",
      dispatch: "Transfer dispatched. Source stock was deducted.",
      receive: "Transfer received. Destination stock was added.",
    };
    if (!actions[action]) {
      setError(t("This transfer action is not available."));
      return false;
    }
    const refreshBranchId = action === "receive" ? transfer.destination_branch_id : branchId;
    return runOperation(actions[action], successMessages[action], refreshBranchId);
  };
  const openModal = (type) => {
    if (type === "expense" && branchId === "all") {
      notify(t("Select a branch to record an expense."));
      return;
    }
    setError("");
    setModal({ type });
  };
  if (!isSupabaseConfigured) {
    return <main className="auth-shell"><section className="auth-card setup-card">
      <div className="auth-card-top"><Logo /><LanguagePicker className="auth-language" /></div>
      <span className="eyebrow">{t("GET STARTED")}</span>
      <h1>{t("Connect your Supabase project")}</h1>
      <p>{t(supabaseConfigError || "The app server is running, but it needs Supabase settings before you can sign in.")}</p>
      <ol>
        <li>{t("In Render, set VITE_SUPABASE_URL to the Project URL from the same Supabase project.")}</li>
        <li>{t("Set VITE_SUPABASE_PUBLISHABLE_KEY to that project's publishable key.")}</li>
        <li>{t("Save the environment settings and trigger a new deploy; Vite reads these values during the build.")}</li>
      </ol>
      <p>{t("See SUPABASE_SETUP.md for database setup instructions.")}</p>
    </section></main>;
  };

  if (loading) return <main className="auth-shell"><div className="auth-card"><div className="auth-card-top"><Logo /><LanguagePicker className="auth-language" /></div><p>{t("Loading your workspace...")}</p></div></main>;
  if (!session) return <AuthPage />;
  if (session.user.user_metadata?.team_invite_token && !session.user.user_metadata?.staff_password_set) return <PasswordSetupPage />;
  if (customerPortal) return <CustomerPortal
    portal={customerPortal}
    busy={busy}
    error={error}
    toast={toast}
    onSignOut={() => supabase.auth.signOut()}
    onRefresh={() => runCustomerOperation(() => Promise.resolve(), null)}
    onPlaceOrder={({ branchId: orderBranchId, items, note, paymentMethod }) => runCustomerOperation(
      () => createCustomerOrder({ branchId: orderBranchId, items, note, paymentMethod }),
      "Order request sent to the branch.",
      true,
    )}
    onSubmitPaymentReference={({ orderId, reference, proofFile }) => runCustomerOperation(
      () => submitCustomerOrderPaymentReference({
        orderId,
        reference,
        proofFile,
        customerId: customerPortal.customer.id,
        organizationId: customerPortal.organization.id,
      }),
      "Payment reference submitted for review.",
    )}
    onSaveProfile={(values) => runCustomerOperation(
      () => updateCustomerProfile({ customerId: customerPortal.customer.id, ...values }),
      "Account details saved.",
    )}
  />;
  if (error && !workspace) return <main className="auth-shell"><div className="auth-card"><div className="auth-card-top"><Logo /><LanguagePicker className="auth-language" /></div><h1>{t("Workspace unavailable")}</h1><p className="form-error" role="alert">{t(error)}</p><Button variant="outline" onClick={() => supabase.auth.signOut()}>{t("Sign out")}</Button></div></main>;
  if (!workspace) return null;

  const { products, transfers, transferBranches, transferBranchError, branchInventoryError, sales, recentSales, branches, summary, expenses, team, customers, profile, organization } = workspace;
  const allowedPagesByRole = {
    admin: ["Dashboard", "Sales", "Products", "Inventory", "Expenses", "Reports", "Orders", "Users", "Branches", "Settings"],
    manager: ["Dashboard", "Sales", "Products", "Inventory", "Expenses", "Reports", "Orders"],
    cashier: ["Dashboard", "Sales", "Products", "Orders"],
    inventory_officer: ["Dashboard", "Products", "Inventory"],
  };
  const allowedPages = allowedPagesByRole[profile.role] || ["Dashboard"];
  const activePage = allowedPages.includes(page) ? page : "Dashboard";
  const canSell = ["admin", "manager", "cashier"].includes(profile.role);
  const canManageProducts = ["admin", "manager"].includes(profile.role);
  const canRestock = ["admin", "manager", "inventory_officer"].includes(profile.role);
  return <div className="app-shell">
    <Sidebar
      page={activePage}
      onNavigate={setPage}
      open={sidebarOpen}
      onClose={() => setSidebarOpen(false)}
      profile={profile}
      branches={branches}
      branchId={branchId}
      onBranchChange={setBranchId}
      lowStockCount={products.filter((product) => product.isLowStock ?? product.stock <= product.reorderLevel).length}
      onSignOut={() => supabase.auth.signOut()}
      allowedPages={allowedPages}
    />
    <main className="main-area">
      <Topbar
        page={activePage}
        onMenu={() => setSidebarOpen(true)}
        query={globalSearch}
        setQuery={setGlobalSearch}
        profile={profile}
        orders={workspace.orders}
        currency={organization.currency}
        onViewOrders={allowedPages.includes("Orders") ? () => setPage("Orders") : undefined}
        onRefreshNotifications={allowedPages.includes("Orders") ? () => runOperation(() => Promise.resolve(), "Notifications refreshed.") : undefined}
      />
      {error && !modal && <div className="app-error" role="alert">{t(error)}</div>}
      {activePage === "Dashboard" ? <Dashboard products={products} sales={sales} recentSales={recentSales} branches={branches} summary={summary} expenses={expenses} orders={workspace.orders} profile={profile} onNavigate={setPage} onViewAllSales={allowedPages.includes("Sales") ? viewAllSales : undefined} onViewOrders={allowedPages.includes("Orders") ? () => setPage("Orders") : undefined} onVoidSale={profile.role === "admin" ? voidCompletedSale : undefined} onDeleteSale={profile.role === "admin" ? permanentlyDeleteSale : undefined} busy={busy} currency={organization.currency} branchId={branchId} branchInventoryError={branchInventoryError} />
        : activePage === "Inventory" ? <InventoryPage products={products} branches={branches} transfers={transfers} profile={profile} branchId={workspace.branchId} onBranchChange={setBranchId} onTransfer={() => {
          if (workspace.branchId === "all") {
            notify(t("Select a source branch before transferring stock."));
            return;
          }
          setError("");
          setModal({ type: "transfer" });
        }} onTransferAction={updateInventoryTransfer} onDeleteProduct={permanentlyDeleteInventoryProduct} onRestock={(product) => {
          if (branchId === "all") {
            notify("Select a branch to change inventory.");
            return;
          }
          setError("");
          setModal({ type: "restock", record: product });
        }} currency={organization.currency} canRestock={canRestock} isAdmin={profile.role === "admin"} busy={busy} />
        : activePage === "Products" ? <ProductPage products={products} customers={customers} customerId={selectedCustomerId} setCustomerId={setSelectedCustomerId} branchId={branchId} onOpenModal={() => { setError(""); setModal({ type: "product" }); }} onUpdateProductImage={updateProductPhoto} onArchiveProduct={archiveCatalogProduct} cart={cart} addToCart={addToCart} removeFromCart={removeFromCart} updateCartUnitPrice={updateCartUnitPrice} onAddNewSaleProduct={addNewSaleProduct} onCheckout={checkout} searchQuery={globalSearch} taxRate={organization.tax_rate} currency={organization.currency} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} busy={busy} canSell={false} canManageProducts={canManageProducts} canArchiveProducts={profile.role === "admin"} />
        : activePage === "Orders" ? <OrdersPage orders={workspace.orders} currency={organization.currency} onUpdate={updateOrder} onReviewPayment={reviewOrderPayment} onRefresh={() => runOperation(() => Promise.resolve(), "Orders refreshed.")} isAdmin={profile.role === "admin"} busy={busy} />
            : <GenericPage key={activePage} page={activePage} workspace={workspace} onOpenModal={openModal} onAssignBranch={(record) => { setError(""); setModal({ type: "assignBranch", record }); }} onEditMember={(record) => { setError(""); setModal({ type: "editUser", record }); }} onEditCustomer={(record) => { setError(""); setModal({ type: "editCustomer", record }); }} onDeleteCustomer={deleteCustomer} onVoidSale={profile.role === "admin" ? voidCompletedSale : undefined} onDeleteSale={profile.role === "admin" ? permanentlyDeleteSale : undefined} onSaveSettings={saveSettings} busy={busy} />}
    </main>
    <MobileNavigation page={activePage} onNavigate={setPage} allowedPages={allowedPages} />
    {modal && (modal.type === "customer" || modal.type === "editCustomer"
      ? <CustomerModal key={`${modal.type}-${modal.record?.id || "new"}`} record={modal.record} branches={branches} onClose={() => setModal(null)} onSave={saveModal} error={error} busy={busy} />
      : ["user", "assignBranch", "editUser"].includes(modal.type)
      ? <TeamMemberModal key={`${modal.type}-${modal.record?.id || "new"}`} type={modal.type} record={modal.record} branches={branches} onClose={() => setModal(null)} onSave={saveModal} onRemove={removeMember} error={error} busy={busy} />
      : modal.type === "sale" ? <SaleModal branches={branches} products={products} customers={customers} branchId={branchId} taxRate={organization.tax_rate} currency={organization.currency} onClose={() => setModal(null)} onSave={saveModal} error={error} busy={busy} />
      : modal.type === "transfer" ? <TransferModal products={products} branches={branches} transferBranches={transferBranches} transferBranchError={transferBranchError} sourceBranchId={branchId} onClose={() => setModal(null)} onSave={saveModal} busy={busy} error={error} />
      : <Modal type={modal.type} record={modal.record} branches={branches} products={products} onClose={() => setModal(null)} onSave={saveModal} busy={busy} error={error} />)}
    {toast && <div role="status" className="toast"><Check size={17} />{toast}</div>}
  </div>;
}

export default App;
