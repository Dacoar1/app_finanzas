import React from "react";
import {
  BarChart3,
  BookOpen,
  Coins,
  Eye,
  EyeOff,
  Inbox,
  LogOut,
  Plus,
  RefreshCw,
  Repeat,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { usePrivacy } from "../context/PrivacyContext";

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

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: "dashboard", label: "Resumen", icon: <BarChart3 className="h-5 w-5" /> },
    {
      key: "ledger",
      label: "Movimientos",
      icon: <BookOpen className="h-5 w-5" />,
      badge: unreviewedCount > 0 ? unreviewedCount : undefined,
    },
    {
      key: "pending",
      label: "Pendientes",
      icon: <Inbox className="h-5 w-5" />,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    { key: "assets", label: "Activos", icon: <Coins className="h-5 w-5" /> },
    { key: "templates", label: "Plantillas", icon: <Repeat className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-800/80 bg-[#0d1321]">
        <div className="flex items-center gap-3 px-6 py-5 border-b border-slate-800/80">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center shadow-lg shadow-emerald-950/50">
            <TrendingUp className="h-5 w-5 text-slate-950 stroke-[2.5]" />
          </div>
          <div>
            <div className="font-semibold tracking-tight text-white">Mis Inversiones</div>
            <div className="text-xs text-slate-400">Cartera Unificada · EUR</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectTab(item.key)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                      item.key === "pending"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-sky-500/20 text-sky-300"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-2">
          <button
            onClick={onOpenNewTx}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Nueva operación
          </button>
          <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
            <span className="truncate">{user?.username}</span>
            <button
              onClick={() => void logout()}
              className="flex items-center gap-1 text-slate-400 hover:text-rose-400 transition cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-64 flex flex-col min-h-screen">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 safe-top bg-[#090d16]/85 backdrop-blur-md border-b border-slate-800/80 px-4 md:px-8 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5 md:hidden">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-slate-950 stroke-[2.5]" />
            </div>
            <span className="font-semibold text-white text-sm">Mis Inversiones</span>
          </div>
          <div className="hidden md:block text-sm font-medium text-slate-300">
            {navItems.find((i) => i.key === activeTab)?.label}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleHideAmounts}
              className={`p-2 rounded-xl border text-xs flex items-center gap-1.5 transition cursor-pointer ${
                hideAmounts
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800"
              }`}
              title={hideAmounts ? "Mostrar cifras en €" : "Ocultar cifras en € (Modo privacidad)"}
            >
              {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              <span className="hidden sm:inline">{hideAmounts ? "Privado" : "Visible"}</span>
            </button>

            <button
              onClick={onRefreshQuotes}
              disabled={refreshing}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              title="Actualizar cotizaciones"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin text-emerald-400" : ""}`} />
              <span className="hidden sm:inline">Cotizaciones</span>
            </button>

            <button
              onClick={onOpenNewTx}
              className="md:hidden p-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold flex items-center cursor-pointer"
              title="Nueva operación"
            >
              <Plus className="h-4 w-4" />
            </button>

            <button
              onClick={() => void logout()}
              className="md:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-4 md:px-8 py-5 pb-24 md:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (iPhone PWA) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 safe-bottom bg-[#0d1321]/95 backdrop-blur-lg border-t border-slate-800/80 px-2 pt-1.5">
        <div className="grid grid-cols-5 gap-1">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectTab(item.key)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-medium transition ${
                  active ? "text-emerald-400" : "text-slate-400"
                }`}
              >
                {item.icon}
                <span className="mt-1 truncate max-w-full">{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`absolute top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      item.key === "pending"
                        ? "bg-amber-500 text-slate-950"
                        : "bg-sky-500 text-slate-950"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
