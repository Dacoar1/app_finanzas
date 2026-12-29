import React, { useState } from "react";
import { Bell, Download, KeyRound, LogOut, Play, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme, type ThemeMode } from "../context/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import type { Asset, PlatformType, Template } from "../types";
import { formatEur, PLATFORM_LABELS } from "../utils/format";

interface MorePageProps {
  templates: Template[];
  assets: Asset[];
  onChanged: () => void;
  onUseTemplate: (tpl: Template) => void;
}

export const MorePage: React.FC<MorePageProps> = ({
  templates,
  assets,
  onChanged,
  onUseTemplate,
}) => {
  const { user, logout } = useAuth();
  const { mode, setMode } = useTheme();

  // New template sheet
  const [tplOpen, setTplOpen] = useState(false);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<PlatformType>("trade_republic");
  const [assetId, setAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [defaultAmount, setDefaultAmount] = useState("100");
  const [defaultFees, setDefaultFees] = useState("0");
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDay, setReminderDay] = useState("5");

  // Password change sheet
  const [pwdOpen, setPwdOpen] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  useBodyScrollLock(tplOpen || pwdOpen);

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/api/templates", {
      method: "POST",
      body: JSON.stringify({
        name,
        platform,
        asset_id: Number(assetId || assets[0]?.id),
        tx_type: "buy",
        default_amount_eur: defaultAmount || "0",
        default_fees_eur: defaultFees || "0",
        reminder_enabled: reminderEnabled,
        reminder_day_of_month: reminderEnabled ? Number(reminderDay) : null,
      }),
    });
    setName("");
    setTplOpen(false);
    onChanged();
  };

  const handleDeleteTemplate = async (id: number) => {
    if (!confirm("¿Eliminar esta plantilla?")) return;
    await apiFetch(`/api/templates/${id}`, { method: "DELETE" });
    onChanged();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr(null);
    setPwdMsg(null);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPwd, new_password: newPwd }),
      });
      setPwdMsg("Contraseña actualizada correctamente.");
      setCurPwd("");
      setNewPwd("");
      setTimeout(() => setPwdOpen(false), 1200);
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : "Error cambiando contraseña");
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Recurring Templates */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
            Plantillas recurrentes
          </h2>
          {assets.length > 0 && (
            <button
              onClick={() => {
                setAssetId(assets[0]?.id ?? 0);
                setTplOpen(true);
              }}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--blue)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva
            </button>
          )}
        </div>

        {templates.length === 0 ? (
          <div className="ios-group p-5 text-[13px] text-[var(--label-secondary)]">
            Crea una plantilla (ej. aportación mensual en Trade Republic) para registrar compras en 1 toque.
          </div>
        ) : (
          <div className="ios-group ios-divider">
            {templates.map((tpl) => (
              <div key={tpl.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[var(--label-primary)] flex items-center gap-2">
                    <span className="truncate">{tpl.name}</span>
                    {tpl.is_due_this_month && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--pos-bg)] text-[var(--pos)] text-[10px] font-semibold shrink-0">
                        Pendiente
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] text-[var(--label-secondary)] mt-0.5 tabular-nums">
                    {PLATFORM_LABELS[tpl.platform]} · {tpl.asset_name} · {formatEur(tpl.default_amount_eur, false)}
                  </div>
                  {tpl.reminder_enabled && tpl.reminder_day_of_month && (
                    <div className="text-[11px] text-[var(--label-tertiary)] mt-0.5 flex items-center gap-1">
                      <Bell className="h-3 w-3" /> Día {tpl.reminder_day_of_month} de cada mes
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onUseTemplate(tpl)}
                    className="px-3 py-1.5 ios-btn-primary text-[12px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="h-3 w-3" /> Usar
                  </button>
                  <button
                    onClick={() => void handleDeleteTemplate(tpl.id)}
                    className="p-2 rounded-full text-[var(--label-tertiary)] hover:text-[var(--neg)] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Appearance (iOS Settings style) */}
      <section className="space-y-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] px-1">
          Apariencia
        </h2>
        <div className="ios-group p-3.5">
          <div className="grid grid-cols-3 p-1 rounded-full bg-[var(--bg-chip)]">
            {(
              [
                { key: "system", label: "Automático" },
                { key: "light", label: "Claro" },
                { key: "dark", label: "Oscuro" },
              ] as { key: ThemeMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.key}
                onClick={() => setMode(opt.key)}
                className={`py-1.5 rounded-full text-[13px] font-semibold transition cursor-pointer ${
                  mode === opt.key
                    ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
                    : "text-[var(--label-secondary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Data & Export */}
      <section className="space-y-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] px-1">
          Datos y copias
        </h2>
        <div className="ios-group ios-divider">
          <a
            href="/api/export/csv"
            className="px-4 py-3.5 flex items-center justify-between text-[14px] text-[var(--label-primary)] hover:bg-[var(--bg-grouped-row-hover)] transition"
          >
            <span>Exportar ledger a CSV (Excel)</span>
            <Download className="h-4 w-4 text-[var(--label-tertiary)]" />
          </a>
          <a
            href="/api/export/json"
            className="px-4 py-3.5 flex items-center justify-between text-[14px] text-[var(--label-primary)] hover:bg-[var(--bg-grouped-row-hover)] transition"
          >
            <span>Exportar copia completa (JSON)</span>
            <Download className="h-4 w-4 text-[var(--label-tertiary)]" />
          </a>
        </div>
      </section>

      {/* Section 4: Account & Security */}
      <section className="space-y-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] px-1">
          Cuenta ({user?.username})
        </h2>
        <div className="ios-group ios-divider">
          <button
            onClick={() => {
              setPwdErr(null);
              setPwdMsg(null);
              setPwdOpen(true);
            }}
            className="w-full px-4 py-3.5 flex items-center justify-between text-[14px] text-[var(--label-primary)] hover:bg-[var(--bg-grouped-row-hover)] transition cursor-pointer"
          >
            <span>Cambiar contraseña</span>
            <KeyRound className="h-4 w-4 text-[var(--label-tertiary)]" />
          </button>
          <button
            onClick={() => void logout()}
            className="w-full px-4 py-3.5 flex items-center justify-between text-[14px] font-medium text-[var(--neg)] hover:bg-[var(--bg-grouped-row-hover)] transition cursor-pointer"
          >
            <span>Cerrar sesión</span>
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* New Template Sheet */}
      {tplOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] sm:p-4"
          onClick={() => setTplOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden"
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
            </div>
            <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
              <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">Nueva plantilla</h3>
              <button
                onClick={() => setTplOpen(false)}
                className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTemplate} className="p-5 space-y-3.5 safe-bottom">
              <input
                type="text"
                required
                placeholder="Nombre (ej. Aportación mensual Oro TR)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full ios-input px-3.5 py-2.5 text-[14px]"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as PlatformType)}
                  className="ios-input px-3 py-2.5 text-[14px]"
                >
                  <option value="trade_republic">Trade Republic</option>
                  <option value="myinvestor">MyInvestor</option>
                  <option value="cryptocom">Crypto.com</option>
                  <option value="other">Otras</option>
                </select>
                <select
                  value={assetId || assets[0]?.id}
                  onChange={(e) => setAssetId(Number(e.target.value))}
                  className="ios-input px-3 py-2.5 text-[14px]"
                >
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  step="any"
                  placeholder="Importe habitual (€)"
                  value={defaultAmount}
                  onChange={(e) => setDefaultAmount(e.target.value)}
                  className="ios-input px-3 py-2.5 text-[14px]"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Comisión (€)"
                  value={defaultFees}
                  onChange={(e) => setDefaultFees(e.target.value)}
                  className="ios-input px-3 py-2.5 text-[14px]"
                />
              </div>
              <div className="flex items-center justify-between text-[13px] text-[var(--label-secondary)] py-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reminderEnabled}
                    onChange={(e) => setReminderEnabled(e.target.checked)}
                    className="accent-[var(--pos)]"
                  />
                  Recordatorio mensual el día
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  disabled={!reminderEnabled}
                  value={reminderDay}
                  onChange={(e) => setReminderDay(e.target.value)}
                  className="w-16 ios-input px-2.5 py-1.5 text-center text-[14px] disabled:opacity-40"
                />
              </div>
              <button type="submit" className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer">
                Guardar plantilla
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Sheet */}
      {pwdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] sm:p-4"
          onClick={() => setPwdOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden"
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
            </div>
            <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
              <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">Cambiar contraseña</h3>
              <button
                onClick={() => setPwdOpen(false)}
                className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-5 space-y-3.5 safe-bottom">
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Contraseña actual"
                value={curPwd}
                onChange={(e) => setCurPwd(e.target.value)}
                className="w-full ios-input px-3.5 py-2.5 text-[14px]"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Nueva contraseña (mín. 8 caracteres)"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                className="w-full ios-input px-3.5 py-2.5 text-[14px]"
              />
              {pwdErr && <div className="text-[13px] text-[var(--neg)]">{pwdErr}</div>}
              {pwdMsg && <div className="text-[13px] text-[var(--pos)]">{pwdMsg}</div>}
              <button type="submit" className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer">
                Actualizar contraseña
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
