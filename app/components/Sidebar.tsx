'use client';

import { useState, useEffect } from 'react';
import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession, signOut } from 'next-auth/react';
import { useMenuAccess } from '@/hooks/useMenuAccess';
import { useUsers } from '@/lib/UserContext';
import SantaHat from './SantaHat';
import {
  Home, Building2, Users, Target, CheckSquare, BarChart3, DollarSign,
  ScanLine, Lightbulb, Archive, FlaskConical, Package, Settings, BookUser,
} from 'lucide-react';

const ICON_PROPS = { className: 'w-5 h-5', strokeWidth: 1.8 } as const;

const HomeIcon      = () => <Home {...ICON_PROPS} />;
const AccountsIcon  = () => <Building2 {...ICON_PROPS} />;
const ContactsIcon  = () => <Users {...ICON_PROPS} />;
const OppsIcon      = () => <Target {...ICON_PROPS} />;
const TasksIcon     = () => <CheckSquare {...ICON_PROPS} />;
const ReportsIcon   = () => <BarChart3 {...ICON_PROPS} />;
const SalesIcon     = () => <DollarSign {...ICON_PROPS} />;
const ScanCardIcon  = () => <ScanLine {...ICON_PROPS} />;
const InsightsIcon  = () => <Lightbulb {...ICON_PROPS} />;
const ArchiveIcon   = () => <Archive {...ICON_PROPS} />;
const RndIcon       = () => <FlaskConical {...ICON_PROPS} />;
const ProductsIcon  = () => <Package {...ICON_PROPS} />;
const AdminIcon     = () => <Settings {...ICON_PROPS} />;
const DirectoryIcon = () => <BookUser {...ICON_PROPS} />;

const navItems = [
  { href: '/dashboard', label: 'Home', icon: HomeIcon },
  { href: '/accounts', label: 'Accounts', icon: AccountsIcon },
  { href: '/contacts', label: 'Contacts', icon: ContactsIcon },
  { href: '/opportunities', label: 'Opportunities', icon: OppsIcon },
  { href: '/tasks', label: 'Tasks', icon: TasksIcon },
];

const PRIMARY_COLOR = 'var(--sidebar-bg)';

const salesDashSubItems = [
  { href: '/sales-dashboard/all', label: 'All' },
  { href: '/sales-dashboard/monogastrics', label: 'Monogastrics' },
  { href: '/sales-dashboard/ruminants', label: 'Ruminants' },
  { href: '/sales-dashboard/latam', label: 'LATAM' },
  { href: '/sales-dashboard/familyb2b', label: 'Family / B2B' },
];

const menuMap: Record<string, string> = {
  '/dashboard': 'Home', '/accounts': 'Accounts', '/contacts': 'Contacts',
  '/opportunities': 'Opportunities', '/tasks': 'Tasks', '/reports': 'Reports',
  '/sales': 'Sales', '/admin': 'Admin', '/directory': 'Directory',
};

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Desktop collapsible sidebar (Linear/Vercel pattern). When collapsed
  // the rail is 64px and shows icon-only; expanded is 240px as before.
  // State is persisted to localStorage so the preference survives
  // reloads and tab switches.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      const stored = localStorage.getItem('sidebar_collapsed');
      if (stored === '1') setCollapsed(true);
    } catch { /* */ }
  }, []);
  // Expose the collapsed state at the document level so a tiny CSS
  // rule in globals.css can shrink the main-content left margin from
  // 240px to 64px without every page re-wiring its layout.
  useEffect(() => {
    try {
      document.documentElement.dataset.sidebarCollapsed = collapsed ? '1' : '0';
      localStorage.setItem('sidebar_collapsed', collapsed ? '1' : '0');
    } catch { /* */ }
  }, [collapsed]);
  const [salesDashOpen, setSalesDashOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(pathname.startsWith('/reports'));
  // R&D / Marketing parent menu — expandable. Default-expanded if the
  // user is already on one of the child routes so they don't have to
  // click it back open on every navigation.
  const [rndMarketingOpen, setRndMarketingOpen] = useState(
    pathname.startsWith('/rnd') || pathname.startsWith('/marketing-budget') || pathname.startsWith('/trials'),
  );
  // Products parent menu — expandable, admin-curated list of external
  // Product catalog — sidebar shows the admin-curated product list.
  // Each entry links to /products/<slug>, an in-app catalog page
  // (PPT-style, with descriptions + Sales Tools file downloads).
  // Old external-URL rows were auto-migrated in
  // data-migration/25-product-catalog.sql.
  const [productsOpen, setProductsOpen] = useState(false);
  // Catalog uses folder entities (data-migration/34). We fetch
  // folders + products and render a recursive tree in the sidebar
  // that mirrors the Admin-Marketing drag-and-drop view.
  type SbProduct = { id: string; slug: string; name: string; folderId: string | null };
  type SbFolder = { id: string; name: string; parentId: string | null; displayOrder: number };
  const [productLinks, setProductLinks] = useState<SbProduct[]>([]);
  const [sbFolders, setSbFolders] = useState<SbFolder[]>([]);
  // Which folders are currently expanded. Keyed by folder id.
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    import('@/lib/productCatalog').then(({ listProducts, listFolders }) =>
      Promise.all([listProducts(), listFolders()])
        .then(([pr, fo]) => {
          if (cancelled) return;
          setProductLinks(pr.map((r) => ({ id: r.id, slug: r.slug, name: r.name, folderId: r.folderId })));
          setSbFolders(fo.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, displayOrder: f.displayOrder })));
          // First load: auto-expand every folder so the full tree is
          // visible. Users can collapse later; subsequent reloads keep
          // their choices.
          setOpenFolders((prev) => prev.size === 0 ? new Set(fo.map((x) => x.id)) : prev);
        })
        .catch(() => { /* silent — sidebar just hides the section */ }),
    );
    return () => { cancelled = true; };
  }, []);

  // Lookup indexes for the recursive renderer.
  const foldersByParent = (() => {
    const map = new Map<string | null, SbFolder[]>();
    for (const f of sbFolders) {
      const arr = map.get(f.parentId) || [];
      arr.push(f);
      map.set(f.parentId, arr);
    }
    for (const [, arr] of map) arr.sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
    return map;
  })();
  const productsByFolder = (() => {
    const map = new Map<string | null, SbProduct[]>();
    for (const p of productLinks) {
      const arr = map.get(p.folderId) || [];
      arr.push(p);
      map.set(p.folderId, arr);
    }
    for (const [, arr] of map) arr.sort((a, b) => a.name.localeCompare(b.name));
    return map;
  })();

  function toggleFolder(id: string) {
    setOpenFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Recursive renderer — returns the nodes under one parent (null = root).
  function renderFolderChildren(parentId: string | null, depth: number): React.ReactNode[] {
    const subFolders = foldersByParent.get(parentId) || [];
    const subProducts = productsByFolder.get(parentId) || [];
    const indent = `${depth * 10 + 4}px`;
    const nodes: React.ReactNode[] = [];
    for (const f of subFolders) {
      const open = openFolders.has(f.id);
      const childCount = (foldersByParent.get(f.id)?.length || 0) + (productsByFolder.get(f.id)?.length || 0);
      nodes.push(
        <div key={`f-${f.id}`}>
          <button
            onClick={() => toggleFolder(f.id)}
            style={{ paddingLeft: indent }}
            className="w-full flex items-center gap-1.5 pr-2 py-1 rounded-md text-sm transition-all text-white/60 hover:text-white hover:bg-white/5"
          >
            <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            <span className="truncate flex-1 text-left">{f.name}</span>
            <span className="text-[10px] text-white/40">{childCount}</span>
          </button>
          {open && (
            <div>{renderFolderChildren(f.id, depth + 1)}</div>
          )}
        </div>
      );
    }
    for (const p of subProducts) {
      const active = pathname === `/products/${p.slug}` || pathname.startsWith(`/products/${p.slug}/`);
      nodes.push(
        <Link
          key={`p-${p.id}`}
          href={`/products/${p.slug}`}
          onClick={() => setMobileOpen(false)}
          style={{ paddingLeft: indent }}
          className={`block pr-2 py-1 rounded-md text-sm transition-all truncate ${
            active ? 'bg-white/15 text-white font-medium' : 'text-white/50 hover:text-white hover:bg-white/5'
          }`}
          title={p.name}
        >
          {p.name}
        </Link>
      );
    }
    return nodes;
  }
  const { data: session } = useSession();
  const role = (session?.user as { role?: string })?.role ?? '';
  const userId = session?.user?.id ?? '';
  const { users } = useUsers();
  const currentUser = users.find((u) => u.id === userId);
  const userTeam = (currentUser as { team?: string } | undefined)?.team ?? '';
  const { canAccess } = useMenuAccess();

  // Swipe right to open sidebar on mobile
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    function onTouchStart(e: TouchEvent) { startX = e.touches[0].clientX; startY = e.touches[0].clientY; }
    function onTouchEnd(e: TouchEvent) {
      const dx = e.changedTouches[0].clientX - startX;
      const dy = Math.abs(e.changedTouches[0].clientY - startY);
      if (startX < 30 && dx > 60 && dy < 50) setMobileOpen(true);
      if (mobileOpen && dx < -60 && dy < 50) setMobileOpen(false);
    }
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => { window.removeEventListener('touchstart', onTouchStart); window.removeEventListener('touchend', onTouchEnd); };
  }, [mobileOpen]);

  const isAdminRole = ['admin', 'administrative_manager', 'ceo'].includes(role);

  const isSalesDashActive = pathname.startsWith('/sales-dashboard');

  // Build menu from navItems + permission check
  const menuMap: Record<string, string> = {
    '/dashboard': 'home', '/accounts': 'accounts', '/contacts': 'contacts',
    '/opportunities': 'opportunities', '/tasks': 'tasks',
    '/archive': 'archive',
    '/rnd': 'rnd',
    '/rnd-budget': 'rnd_budget',
    '/marketing-budget': 'marketing_budget',
    '/trials': 'trials',
    '/reports': 'reports',
    '/insights': 'insights', '/scan-card': 'contacts', '/sales': 'sales',
    '/admin-marketing': 'marketing',
    '/admin': 'admin',
  };

  const allItems = [
    ...navItems,
    // Archive sits right after Tasks: it's a personal log of everything
    // the user recorded. Available to every role (see useMenuAccess
    // ROLE_DEFAULTS — `archive` is in every set).
    { href: '/archive' as const, label: 'Archive', icon: ArchiveIcon },
    // Directory — company staff list with birthdays. Everyone can view;
    // add / edit / delete is gated by role inside the page itself.
    { href: '/directory' as const, label: 'Directory', icon: DirectoryIcon },
    // NOTE: /rnd is now rendered as a sub-item under the "R&D / Marketing"
    // expandable parent below — don't add it back to allItems.
    { href: '/reports' as const, label: 'Reports', icon: ReportsIcon },
    { href: '/insights' as const, label: 'Insights', icon: InsightsIcon },
    { href: '/scan-card' as const, label: 'Scan Card', icon: ScanCardIcon },
    { href: '/sales' as const, label: 'Sales', icon: SalesIcon },
    { href: '/admin-marketing' as const, label: 'Admin-Marketing', icon: ProductsIcon },
    { href: '/admin' as const, label: 'Admin', icon: AdminIcon },
  ];

  const items = allItems
    .filter((item, idx, arr) => arr.findIndex((i) => i.href === item.href) === idx)
    .filter((item) => canAccess(menuMap[item.href] ?? item.label.toLowerCase()));

  function isActive(href: string) {
    if (href === '/dashboard') return pathname === '/dashboard' || pathname === '/';
    return pathname.startsWith(href);
  }

  const sidebarContent = (
    <div className="flex flex-col h-screen overflow-x-hidden" style={{ backgroundColor: PRIMARY_COLOR }}>
      {/* Logo / Brand — Pathway symbol + wordmark, clicks go Home.
          Symbol is sized by height (h-12) so the portrait 258×479
          glyph stays slim and sits snug against the text block
          without inflating the brand row. `shrink-0` prevents the
          sidebar's 240px width from squeezing it on narrow dark
          mode / zoom situations. */}
      <Link
        href="/dashboard"
        onClick={() => setMobileOpen(false)}
        className="px-4 py-5 border-b border-white/10 flex items-center justify-center gap-2.5 hover:bg-white/5 transition-colors"
        aria-label="Pathway Intermediates Americas — go to Home"
        title="Go to Home"
      >
        {/* Just the "p" mark — the full wordmark was redundant with
            the "Pathway Intermediates / AMERICAS" text block
            immediately to the right of it, and looked cluttered.
            Using /pathway-logo-mark.png which is the same brand
            file cropped to the mark only. No white chip either,
            since the mark alone sits cleanly on the dark sidebar. */}
        <div className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pathway-logo-mark.png" alt=""
            className="h-12 w-auto block select-none"
            draggable={false} />
          {/* SantaHat is self-gated — renders nothing outside the
              Dec 1 → Jan 7 window or when the user opted out of
              the holiday decor. Positioned over the top of the
              "p" person figure in the mark. */}
          <SantaHat />
        </div>
        <div className="text-left">
          <span className="text-white font-bold text-base block" style={{ letterSpacing: '-0.3px', lineHeight: '1.2' }}>Pathway</span>
          <span className="text-white font-bold text-base block" style={{ letterSpacing: '-0.3px', lineHeight: '1.2' }}>Intermediates</span>
          <span className="block mt-0.5 text-xs font-medium tracking-widest uppercase" style={{ color: 'rgba(255,255,255,0.6)' }}>Americas</span>
        </div>
      </Link>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {items.filter((i) => i.href !== '/reports').map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              isActive(href)
                ? 'bg-white/15 text-white'
                : 'text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Icon />
            {label}
            {label === 'Admin' && (
              <span className="ml-auto text-xs bg-white/20 text-white px-1.5 py-0.5 rounded font-medium">
                Admin
              </span>
            )}
          </Link>
        ))}

        {/* Reports — expandable sub-menu */}
        {canAccess('reports') && (
          <div>
            <button
              onClick={() => setReportsOpen(!reportsOpen)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                pathname.startsWith('/reports') ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ReportsIcon />
              <span>Reports</span>
              <svg className={`w-4 h-4 ml-auto transition-transform ${reportsOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {reportsOpen && (
              <div className="ml-4 mt-1 space-y-0.5">
                {(() => {
                  // Map each team value to the report(s) the user is allowed to see.
                  // Swine is part of Monogastrics group, so it maps to the same report.
                  const teamReports: Record<string, string[]> = {
                    monogastrics: ['/reports/monogastrics'],
                    swine: ['/reports/monogastrics'],
                    ruminants: ['/reports/ruminants'],
                    latam: ['/reports/latam'],
                  };
                  const allowedHrefs = isAdminRole ? null : (teamReports[userTeam] || []);
                  return [
                    { href: '/reports/ceo', label: 'CEO Report', icon: '🏢', adminOnly: true },
                    { href: '/reports/monogastrics', label: 'Monogastrics', icon: '🐔', adminOnly: false },
                    { href: '/reports/ruminants', label: 'Ruminants', icon: '🐄', adminOnly: false },
                    { href: '/reports/latam', label: 'LATAM', icon: '🌎', adminOnly: false },
                  ].filter((item) => {
                    if (item.adminOnly) return isAdminRole;
                    if (allowedHrefs === null) return true; // admin → all reports
                    return allowedHrefs.includes(item.href);
                  });
                })()
                .map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-md text-[13px] transition-all ${
                      pathname === item.href ? 'bg-white/20 text-white font-medium' : 'text-white/60 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span style={{ fontSize: '14px' }}>{item.icon}</span>
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* R&D / Marketing — expandable parent. Sub-items:
              · R&D Budget       → /rnd-budget       (per-team monthly plan vs spend)
              · Marketing Budget → /marketing-budget (same grid, marketing scope)
              · Trial Tracker    → /trials           (weekly trial updates + Weekly Report)
            2026-12-17: split the old single "Budget Tracker" (/rnd) into
            two scoped pages so each department sees only its own dollars. */}
        {(canAccess('rnd_budget') || canAccess('marketing_budget') || canAccess('trials')) && (
          <div>
            <button
              onClick={() => setRndMarketingOpen(!rndMarketingOpen)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                pathname.startsWith('/rnd') || pathname.startsWith('/marketing-budget') || pathname.startsWith('/trials') ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
              }`}
            >
              <RndIcon />
              <span>R&amp;D / Marketing</span>
              <svg className={`w-4 h-4 ml-auto transition-transform ${rndMarketingOpen || pathname.startsWith('/rnd') || pathname.startsWith('/marketing-budget') || pathname.startsWith('/trials') ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {(rndMarketingOpen || pathname.startsWith('/rnd') || pathname.startsWith('/marketing-budget') || pathname.startsWith('/trials')) && (
              <div className="ml-8 mt-1 space-y-0.5">
                {canAccess('rnd_budget') && (
                  <Link
                    href="/rnd-budget"
                    onClick={() => setMobileOpen(false)}
                    className={`block px-3 py-1.5 rounded-md text-sm transition-all ${
                      pathname === '/rnd-budget' || pathname.startsWith('/rnd-budget/') || pathname === '/rnd' ? 'bg-white/15 text-white font-medium' : 'text-white/50 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    R&amp;D Budget
                  </Link>
                )}
                {canAccess('marketing_budget') && (
                  <Link
                    href="/marketing-budget"
                    onClick={() => setMobileOpen(false)}
                    className={`block px-3 py-1.5 rounded-md text-sm transition-all ${
                      pathname === '/marketing-budget' || pathname.startsWith('/marketing-budget/') ? 'bg-white/15 text-white font-medium' : 'text-white/50 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    Marketing Budget
                  </Link>
                )}
                {canAccess('trials') && (
                  <Link
                    href="/trials"
                    onClick={() => setMobileOpen(false)}
                    className={`block px-3 py-1.5 rounded-md text-sm transition-all ${
                      pathname === '/trials' || pathname.startsWith('/trials/') ? 'bg-white/15 text-white font-medium' : 'text-white/50 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    Trial Tracker
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {/* Products — recursive folder tree, mirrors Admin-Marketing.
            Everyone can see it; the structure is curated via
            /admin-marketing. Folders expand/collapse; products link
            to their catalog page. */}
        {(productLinks.length > 0 || sbFolders.length > 0) && (
          <div>
            <button
              onClick={() => setProductsOpen(!productsOpen)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all text-white/60 hover:bg-white/10 hover:text-white"
            >
              <ProductsIcon />
              <span>Products</span>
              <svg className={`w-4 h-4 ml-auto transition-transform ${productsOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {productsOpen && (
              <div className="ml-5 mt-1 space-y-0.5">
                {renderFolderChildren(null, 0)}
              </div>
            )}
          </div>
        )}

        {/* Inventory — operations / leadership only. Replaces the
            Monday board (current stock per product × location) and
            the per-product Excel forecast workbook. */}
        {canAccess('inventory') && (
          <Link
            href="/inventory"
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              pathname === '/inventory' || pathname.startsWith('/inventory/')
                ? 'bg-white/15 text-white'
                : 'text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
            </svg>
            Inventory
          </Link>
        )}

        {/* Sales Dashboard — collapsible */}
        {canAccess('sales_dashboard') && <div>
          <button
            onClick={() => setSalesDashOpen(!salesDashOpen)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              isSalesDashActive ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16 8v8m-4-5v5m-4-2v2m-2 4h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            Sales Dashboard
            <svg className={`w-4 h-4 ml-auto transition-transform ${salesDashOpen || isSalesDashActive ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {(salesDashOpen || isSalesDashActive) && (
            <div className="ml-8 mt-1 space-y-0.5">
              {salesDashSubItems.map((sub) => (
                <Link
                  key={sub.href}
                  href={sub.href}
                  onClick={() => setMobileOpen(false)}
                  className={`block px-3 py-1.5 rounded-md text-sm transition-all ${
                    pathname === sub.href ? 'bg-white/15 text-white font-medium' : 'text-white/50 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {sub.label}
                </Link>
              ))}
            </div>
          )}
        </div>}
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-white/10">
        <button
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-white/60 hover:bg-white/10 hover:text-white transition-all"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          Sign out
        </button>
        <div className="px-3 pt-2 pb-1">
          <p className="text-white/30 text-xs">CRM Platform v2.0_Powered by Dave AI</p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar — width animates between 240px and 64px. The
          collapse toggle button sits in the top-right corner of the
          rail; keyboard users can hit [ or ] to toggle too (bound in
          a global listener below). */}
      <div
        className="hidden md:flex fixed left-0 top-0 h-full flex-col z-30 transition-[width] duration-200 ease-out"
        style={{ width: collapsed ? 64 : 240 }}
      >
        {sidebarContent}
        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute top-5 right-2 w-6 h-6 rounded-md flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors"
        >
          <svg className={`w-4 h-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      </div>

      {/* Mobile hamburger */}
      <button
        className="md:hidden fixed top-3 left-3 z-50 p-2 rounded-lg text-white"
        style={{ backgroundColor: PRIMARY_COLOR }}
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <>
          <div className="md:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="md:hidden fixed left-0 top-0 h-full z-50" style={{ width: 240 }}>
            {sidebarContent}
          </div>
        </>
      )}
    </>
  );
}
