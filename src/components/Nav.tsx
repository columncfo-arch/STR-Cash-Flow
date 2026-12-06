'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { UserButton } from '@clerk/nextjs';
import PropertySwitcher from './PropertySwitcher';
import { BarChart3, CalendarDays, BookOpen, KeyRound, Settings, Home, Receipt, TrendingUp, Target, Users, Zap, Wifi, Menu, X, ChevronDown } from 'lucide-react';

type SubLink = { href: string; label: string; icon: React.ComponentType<{ className?: string }> };
type NavLink = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; children?: SubLink[] };

const links: NavLink[] = [
  { href: '/', label: 'CFO Dashboard', icon: Home },
  {
    href: '/income-statement',
    label: 'Income Statement',
    icon: BarChart3,
    children: [
      { href: '/bookings', label: 'Bookings', icon: CalendarDays },
      { href: '/leases', label: 'Leases', icon: KeyRound },
      { href: '/expenses', label: 'Expenses', icon: Receipt },
    ],
  },
  { href: '/forecast', label: 'Long Term Forecast', icon: TrendingUp },
  { href: '/optimization', label: 'Optimization', icon: Target },
  {
    href: '/guest-list',
    label: 'Guest List',
    icon: Users,
    children: [
      { href: '/guest-list/guests', label: 'Guest Roster', icon: Users },
      { href: '/guest-list/direct-booking', label: 'Direct Booking', icon: Zap },
      { href: '/guest-list/welcome', label: 'Welcome Page', icon: Wifi },
    ],
  },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export default function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  /**
   * Which groups the reader has shut.
   *
   * Collapsed by exception rather than expanded by exception: a group opens by
   * default, and one holding the current page stays open whatever is stored,
   * so following a link can never hide the thing it just went to.
   */
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const navContent = (
    <>
      <div className="px-4 py-5 border-b border-slate-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-emerald-400" />
          <span className="font-semibold text-sm leading-tight">HostCFO</span>
        </div>
        <button onClick={() => setOpen(false)} className="md:hidden text-slate-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>
      <PropertySwitcher />
      <ul className="flex-1 py-4 space-y-1 px-2 overflow-y-auto">
        {links.map(({ href, label, icon: Icon, children }) => {
          const active = pathname === href;
          const inGroup = children?.some(c => pathname === c.href) ?? false;
          // A group holding the current page stays open whatever is stored.
          const showChildren = inGroup || !collapsed[href];
          return (
            <li key={href} className="relative">
              <Link
                href={href}
                onClick={() => setOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  children ? 'pr-9' : ''
                } ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : inGroup
                    ? 'bg-slate-800 text-slate-200'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </Link>
              {children && (
                <button
                  type="button"
                  onClick={() => setCollapsed(c => ({ ...c, [href]: !c[href] }))}
                  aria-expanded={showChildren}
                  aria-label={`${showChildren ? 'Collapse' : 'Expand'} ${label}`}
                  className="absolute right-1 top-1.5 p-1.5 rounded-md text-slate-500 hover:text-white hover:bg-slate-700 transition-colors"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showChildren ? '' : '-rotate-90'}`}
                  />
                </button>
              )}
              {showChildren && children && (
                <ul className="mt-1 ml-3 pl-3 border-l border-slate-700 space-y-0.5">
                  {children.map(({ href: ch, label: cl, icon: CI }) => {
                    const childActive = pathname === ch;
                    return (
                      <li key={ch}>
                        <Link
                          href={ch}
                          onClick={() => setOpen(false)}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors ${
                            childActive
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <CI className="w-3.5 h-3.5" />
                          {cl}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <div className="px-4 py-3 border-t border-slate-700 flex items-center gap-3">
        <UserButton appearance={{ elements: { avatarBox: 'w-7 h-7' } }} />
        <span className="text-xs text-slate-500 truncate">My account</span>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile hamburger bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 bg-slate-900 text-white flex items-center gap-3 px-4 py-3 border-b border-slate-700">
        <button onClick={() => setOpen(true)} className="text-slate-300 hover:text-white">
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span className="font-semibold text-sm">HostCFO</span>
        </div>
      </div>

      {/* Mobile overlay */}
      {open && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div className="bg-slate-900 text-white w-56 flex flex-col h-full">
            {navContent}
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setOpen(false)} />
        </div>
      )}

      {/* Desktop sidebar */}
      <nav className="hidden md:flex bg-slate-900 text-white h-screen w-56 flex-col fixed left-0 top-0">
        {navContent}
      </nav>
    </>
  );
}
