import React from "react";
import {
  BarChart3,
  BookOpen,
  Coins,
  Eye,
  EyeOff,
  Inbox,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Repeat,
  Sun,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { usePrivacy } from "../context/PrivacyContext";
import { useTheme } from "../context/ThemeContext";

export type TabKey = "dashboard" | "ledger" | "pending" | "assets" | "templates";

interface LayoutProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  pendingCount: number;
  unreviewedCount: number;
  refreshing: boolean;
  onRefreshQuotes: () => void;
  onOpenNewTx: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  pendingCount,
  unreviewedCount,
  refreshing,
  onRefreshQuotes,
  onOpenNewTx,
  children,
}) => {
  const { user, logout } = useAuth();
  const { hideAmounts, toggleHideAmounts } = usePrivacy();
  const { mode, cycleTheme } = useTheme();

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: "dashboard", label: "Resumen", icon: <BarChart3 className="h-[18px] w-[18px]" /> },
    {
      key: "ledger",
      label: "Movimientos",
      icon: <BookOpen className="h-[18px] w-[18px]" />,
      badge: unreviewedCount > 0 ? unreviewedCount : undefined,
    },
    {
      key: "pending",
      label: "Pendientes",
      icon: <Inbox className="h-[18px] w-[18px]" />,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    { key: "assets", label: "Activos", icon: <Coins className="h-[18px] w-[18px]" /> },
    { key: "templates", label: "Plantillas", icon: <Repeat className="h-[18px] w-[18px]" /> },
  ];

  const themeIcon =
    mode === "light" ? (
      <Sun className="h-4 w-4 text-amber-500" />
    ) : mode === "dark" ? (
      <Moon className="h-4 w-4 text-sky-400" />
    ) : (
      <Monitor className="h-4 w-4" />
    );

  const themeLabel = mode === "system" ? "Auto" : mode === "light" ? "Claro" : "Oscuro";

  return (
    <div className="relative min-h-screen flex flex-col md:flex-row">
      {/* Atmospheric backdrop behind content layer so Liquid Glass refracts real color */}
      <div className="ambient-canvas" aria-hidden="true" />

      {/* macOS Tahoe style detached floating Liquid Glass sidebar */}
      <aside className="hidden md:flex md:w-[264px] md:flex-col md:fixed md:top-4 md:bottom-4 md:left-4 z-30 lg-glass rounded-[28px] overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-500 to-sky-500 flex items-center justify-center shadow-lg shadow-emerald-500/25">
            <TrendingUp className="h-5 w-5 text-white stroke-[2.4]" />
          </div>
          <div>
            <div className="font-semibold tracking-tight text-[15px] text-[var(--text-primary)]">
              Mis Inversiones
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">Cartera Unificada · EUR</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectTab(item.key)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-[13px] font-medium transition-all duration-200 cursor-pointer ${
                  active
                    ? "lg-active-lens text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className={active ? "text-[var(--accent-primary)]" : ""}>{item.icon}</span>
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                      item.key === "pending"
                        ? "bg-amber-500/20 text-[var(--accent-warn)]"
                        : "bg-sky-500/20 text-[var(--accent-info)]"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 space-y-3 border-t border-[var(--border-hairline)]">
          <button
            onClick={onOpenNewTx}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-full lg-primary-btn font-semibold text-[13px] cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Nueva operación
          </button>
          <div className="flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
            <span className="truncate font-medium">{user?.username}</span>
            <button
              onClick={() => void logout()}
              className="flex items-center gap-1 hover:text-[var(--accent-negative)] transition cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area (scrolls freely beneath floating Liquid Glass controls) */}
      <div className="relative z-10 flex-1 md:pl-[288px] flex flex-col min-h-screen">
        {/* Floating Liquid Glass Top Toolbar */}
        <header className="sticky top-0 z-20 safe-top px-4 md:px-8 pt-3 pb-3 flex items-center justify-between pointer-events-none">
          <div className="pointer-events-auto lg-glass rounded-full px-3.5 py-2 flex items-center gap-2.5">
            <div className="md:hidden h-6 w-6 rounded-full bg-gradient-to-br from-emerald-400 to-sky-500 flex items-center justify-center">
              <TrendingUp className="h-3.5 w-3.5 text-white stroke-[2.5]" />
            </div>
            <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
              {navItems.find((i) => i.key === activeTab)?.label}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              onClick={cycleTheme}
              className="lg-pill-btn rounded-full px-3 py-2 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              title={`Tema: ${themeLabel} (pulsar para cambiar)`}
            >
              {themeIcon}
              <span className="hidden sm:inline">{themeLabel}</span>
            </button>

            <button
              onClick={toggleHideAmounts}
              className={`lg-pill-btn rounded-full px-3 py-2 text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                hideAmounts ? "!text-[var(--accent-warn)]" : ""
              }`}
              title={hideAmounts ? "Mostrar cifras en €" : "Ocultar cifras en € (Modo privacidad)"}
            >
              {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              <span className="hidden sm:inline">{hideAmounts ? "Privado" : "Visible"}</span>
            </button>

            <button
              onClick={onRefreshQuotes}
              disabled={refreshing}
              className="lg-pill-btn rounded-full px-3 py-2 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Actualizar cotizaciones"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin text-[var(--accent-primary)]" : ""}`}
              />
              <span className="hidden sm:inline">Cotizaciones</span>
            </button>

            <button
              onClick={() => void logout()}
              className="md:hidden lg-pill-btn rounded-full p-2 text-[var(--text-secondary)] hover:text-[var(--accent-negative)] cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Content Layer */}
        <main className="flex-1 px-4 md:px-8 pt-2 pb-28 md:pb-10 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* iOS 26 style Floating Liquid Glass Pill Tab Bar + Detached Circular + Action Button */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 safe-bottom px-3 pt-2 pointer-events-none">
        <div className="max-w-md mx-auto flex items-center gap-2.5">
          <nav
            aria-label="Navegación principal"
            className="pointer-events-auto flex-1 lg-glass rounded-full p-1.5 grid grid-cols-5 gap-0.5"
          >
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onSelectTab(item.key)}
                  className={`relative flex flex-col items-center justify-center py-1.5 px-1 rounded-full text-[10px] font-medium transition-all duration-200 cursor-pointer ${
                    active
                      ? "lg-active-lens text-[var(--accent-primary)] font-semibold"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  {item.icon}
                  <span className="mt-0.5 truncate max-w-full">{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`absolute top-0.5 right-1.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center text-white ${
                        item.key === "pending" ? "bg-amber-500" : "bg-sky-500"
                      }`}
                    >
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
            className="pointer-events-auto h-[54px] w-[54px] shrink-0 rounded-full lg-primary-btn flex items-center justify-center cursor-pointer"
          >
            <Plus className="h-6 w-6 stroke-[2.4]" />
          </button>
        </div>
      </div>
    </div>
  );
};
