import React from "react";
import {
  Activity,
  Briefcase,
  Eye,
  EyeOff,
  PieChart,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { usePrivacy } from "../context/PrivacyContext";

export type TabKey = "dashboard" | "activity" | "assets" | "more";

interface LayoutProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  activityBadge: number;
  refreshing: boolean;
  onRefreshQuotes: () => void;
  onOpenNewTx: () => void;
  children: React.ReactNode;
}

const TAB_TITLES: Record<TabKey, string> = {
  dashboard: "Cartera",
  activity: "Actividad",
  assets: "Activos",
  more: "Ajustes",
};

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  activityBadge,
  refreshing,
  onRefreshQuotes,
  onOpenNewTx,
  children,
}) => {
  const { hideAmounts, toggleHideAmounts } = usePrivacy();

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: "dashboard", label: "Cartera", icon: <PieChart className="h-[20px] w-[20px] stroke-[1.8]" /> },
    {
      key: "activity",
      label: "Actividad",
      icon: <Activity className="h-[20px] w-[20px] stroke-[1.8]" />,
      badge: activityBadge > 0 ? activityBadge : undefined,
    },
    { key: "assets", label: "Activos", icon: <Briefcase className="h-[20px] w-[20px] stroke-[1.8]" /> },
    { key: "more", label: "Más", icon: <SlidersHorizontal className="h-[20px] w-[20px] stroke-[1.8]" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg-canvas)] text-[var(--label-primary)]">
      {/* macOS Tahoe style floating neutral Liquid Glass sidebar */}
      <aside className="hidden md:flex md:w-[236px] md:flex-col md:fixed md:top-4 md:bottom-4 md:left-4 z-30 liquid-glass rounded-[26px] p-3">
        <div className="px-3 pt-2 pb-4">
          <div className="text-[17px] font-bold tracking-tight text-[var(--label-primary)]">
            Finanzas
          </div>
          <div className="text-[11px] text-[var(--label-tertiary)] mt-0.5">
            Patrimonio personal · EUR
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectTab(item.key)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[14px] text-[13px] transition cursor-pointer ${
                  active
                    ? "liquid-glass-active text-[var(--label-primary)] font-semibold"
                    : "text-[var(--label-secondary)] hover:bg-[var(--bg-grouped-row-hover)] hover:text-[var(--label-primary)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--amber)] text-white text-[10px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-3 ios-hairline-t">
          <button
            onClick={onOpenNewTx}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 ios-btn-primary text-[13px] cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.2]" />
            Nueva operación
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-[260px] flex flex-col min-h-screen">
        {/* Minimal Native iOS Top Bar (Zero heavy borders or noisy pills) */}
        <header className="sticky top-0 z-20 safe-top bg-[var(--bg-canvas)]/82 backdrop-blur-xl px-4 sm:px-6 pt-3 pb-2.5 flex items-center justify-between max-w-4xl w-full mx-auto">
          <h1 className="text-[17px] font-semibold tracking-tight text-[var(--label-primary)]">
            {TAB_TITLES[activeTab]}
          </h1>

          <div className="flex items-center gap-1">
            <button
              onClick={toggleHideAmounts}
              aria-label={hideAmounts ? "Mostrar cifras" : "Ocultar cifras"}
              className="h-9 w-9 rounded-full flex items-center justify-center text-[var(--label-secondary)] hover:text-[var(--label-primary)] hover:bg-[var(--bg-chip)] transition cursor-pointer"
              title={hideAmounts ? "Mostrar cifras en €" : "Ocultar cifras"}
            >
              {hideAmounts ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>

            <button
              onClick={onRefreshQuotes}
              disabled={refreshing}
              aria-label="Actualizar cotizaciones"
              className="h-9 w-9 rounded-full flex items-center justify-center text-[var(--label-secondary)] hover:text-[var(--label-primary)] hover:bg-[var(--bg-chip)] transition cursor-pointer disabled:opacity-40"
              title="Actualizar cotizaciones"
            >
              <RefreshCw className={`h-[18px] w-[18px] ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </header>

        {/* Content Stream */}
        <main className="flex-1 px-4 sm:px-6 pt-1 pb-28 md:pb-12 max-w-4xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Authentic iOS 26 Floating Neutral Liquid Glass Dock (4 Tabs + Detached Glass '+' Button) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 safe-bottom px-4 pt-2 pointer-events-none">
        <div className="max-w-[380px] mx-auto flex items-center gap-2.5">
          <nav
            aria-label="Navegación"
            className="pointer-events-auto flex-1 liquid-glass rounded-full p-1 grid grid-cols-4"
          >
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onSelectTab(item.key)}
                  className={`relative flex flex-col items-center justify-center py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                    active
                      ? "liquid-glass-active text-[var(--label-primary)]"
                      : "text-[var(--label-secondary)]"
                  }`}
                >
                  {item.icon}
                  <span className={`text-[10px] mt-0.5 leading-tight ${active ? "font-semibold" : "font-medium"}`}>
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className="absolute top-1 right-3.5 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--amber)] text-white text-[9px] font-bold flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <button
            onClick={onOpenNewTx}
            aria-label="Nueva operación"
            className="pointer-events-auto h-[52px] w-[52px] shrink-0 rounded-full liquid-glass flex items-center justify-center text-[var(--label-primary)] active:scale-95 transition cursor-pointer"
          >
            <Plus className="h-[22px] w-[22px] stroke-[2.2]" />
          </button>
        </div>
      </div>
    </div>
  );
};
