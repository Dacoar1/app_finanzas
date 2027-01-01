import React, { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, CalendarClock, Download, Edit3, KeyRound, LogOut, Play, Plus, Send, Trash2, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme, type ThemeMode } from "../context/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useSheetSwipeDismiss } from "../hooks/useSheetSwipeDismiss";
import type { Asset, PlatformType, PushConfig, Template } from "../types";
import { formatDate, formatEur, formatPct, PLATFORM_LABELS } from "../utils/format";

interface MorePageProps {
  templates: Template[];
  assets: Asset[];
  onChanged: () => void;
  onUseTemplate: (tpl: Template) => void;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const MorePage: React.FC<MorePageProps> = ({
  templates,
  assets,
  onChanged,
  onUseTemplate,
}) => {
  const { user, logout } = useAuth();
  const { mode, setMode } = useTheme();

  // Push notifications & price alerts state
  const [pushConfig, setPushConfig] = useState<PushConfig | null>(null);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushErr, setPushErr] = useState<string | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [cryptoPct, setCryptoPct] = useState("5");
  const [stockPct, setStockPct] = useState("3");
  const [etfPct, setEtfPct] = useState("3");
  const [fundPct, setFundPct] = useState("2");
  const [cooldownH, setCooldownH] = useState("8");
  const [savingAlerts, setSavingAlerts] = useState(false);

  // Recurring operations / templates sheet
  const [tplOpen, setTplOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<Template | null>(null);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<PlatformType>("trade_republic");
  const [assetId, setAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [defaultAmount, setDefaultAmount] = useState("50");
  const [defaultFees, setDefaultFees] = useState("0");
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDay, setReminderDay] = useState("2");
  const [autoExecute, setAutoExecute] = useState(true);
  const [shiftWeekends, setShiftWeekends] = useState(true);

  // Password change sheet
  const [pwdOpen, setPwdOpen] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const anySheetOpen = tplOpen || pwdOpen;
  useBodyScrollLock(anySheetOpen);
  const { sheetRef, scrollRef, sheetStyle, backdropStyle } = useSheetSwipeDismiss(
    anySheetOpen,
    () => {
      setTplOpen(false);
      setPwdOpen(false);
    },
    tplOpen ? "tpl" : pwdOpen ? "pwd" : "closed"
  );

  const pushSupported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  const isIosBrowserNotStandalone =
    typeof window !== "undefined" &&
    /iPhone|iPad|iPod/i.test(navigator.userAgent) &&
    !(window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  const loadPushState = async () => {
    try {
      const cfg = await apiFetch<PushConfig>("/api/push/config");
      setPushConfig(cfg);
      setAlertsEnabled(cfg.enabled);
      setCryptoPct(String(Number(cfg.crypto_threshold_pct)));
      setStockPct(String(Number(cfg.stock_threshold_pct)));
      setEtfPct(String(Number(cfg.etf_threshold_pct)));
      setFundPct(String(Number(cfg.fund_threshold_pct)));
      setCooldownH(String(cfg.cooldown_hours));
    } catch {
      // ignore if offline
    }
    if (pushSupported) {
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        setDeviceSubscribed(Boolean(sub));
      } catch {
        setDeviceSubscribed(false);
      }
    }
  };

  useEffect(() => {
    void loadPushState();
  }, []);

  const handleToggleDevicePush = async () => {
    setPushErr(null);
    setPushMsg(null);
    if (!pushSupported) {
      setPushErr(
        isIosBrowserNotStandalone
          ? "En iPhone abre la app desde el icono instalado en tu pantalla de inicio para activar alertas."
          : "Este navegador no soporta notificaciones Web Push."
      );
      return;
    }
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing && deviceSubscribed) {
        await apiFetch("/api/push/unsubscribe", {
          method: "POST",
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        setDeviceSubscribed(false);
        setPushMsg("Notificaciones desactivadas en este dispositivo.");
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          setPushErr("Permiso de notificaciones denegado. Actívalo en los ajustes del dispositivo.");
          return;
        }
        const cfg = pushConfig ?? (await apiFetch<PushConfig>("/api/push/config"));
        if (!cfg.vapid_public_key) {
          setPushErr("Clave VAPID no disponible en el servidor.");
          return;
        }
        const sub =
          existing ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(cfg.vapid_public_key),
          }));
        const raw = sub.toJSON();
        if (!raw.endpoint || !raw.keys?.p256dh || !raw.keys?.auth) {
          throw new Error("Suscripción push incompleta");
        }
        await apiFetch("/api/push/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: raw.endpoint,
            keys: { p256dh: raw.keys.p256dh, auth: raw.keys.auth },
          }),
        });
        setDeviceSubscribed(true);
        setPushMsg("Alertas activadas en este dispositivo.");
      }
      await loadPushState();
    } catch (err) {
      setPushErr(err instanceof Error ? err.message : "No se pudo configurar las notificaciones");
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushErr(null);
    setPushMsg(null);
    setPushBusy(true);
    try {
      const res = await apiFetch<{ message: string }>("/api/push/test", { method: "POST" });
      setPushMsg(res.message);
    } catch (err) {
      setPushErr(err instanceof Error ? err.message : "Error enviando prueba");
    } finally {
      setPushBusy(false);
    }
  };

  const handleSaveAlertConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAlerts(true);
    setPushErr(null);
    setPushMsg(null);
    try {
      const updated = await apiFetch<PushConfig>("/api/push/config", {
        method: "PUT",
        body: JSON.stringify({
          enabled: alertsEnabled,
          crypto_threshold_pct: cryptoPct || "5",
          stock_threshold_pct: stockPct || "3",
          etf_threshold_pct: etfPct || "3",
          fund_threshold_pct: fundPct || "2",
          cooldown_hours: Number(cooldownH) || 8,
        }),
      });
      setPushConfig(updated);
      setPushMsg("Umbrales de alerta guardados.");
    } catch (err) {
      setPushErr(err instanceof Error ? err.message : "Error guardando umbrales");
    } finally {
      setSavingAlerts(false);
    }
  };

  const openCreateTemplate = () => {
    setEditingTpl(null);
    setName("");
    setPlatform("trade_republic");
    setAssetId(assets[0]?.id ?? 0);
    setDefaultAmount("50");
    setDefaultFees("0");
    setReminderEnabled(true);
    setReminderDay("2");
    setAutoExecute(true);
    setShiftWeekends(true);
    setTplOpen(true);
  };

  const openEditTemplate = (tpl: Template) => {
    setEditingTpl(tpl);
    setName(tpl.name);
    setPlatform(tpl.platform);
    setAssetId(tpl.asset_id);
    setDefaultAmount(tpl.default_amount_eur);
    setDefaultFees(tpl.default_fees_eur);
    setReminderEnabled(tpl.reminder_enabled);
    setReminderDay(String(tpl.reminder_day_of_month ?? 2));
    setAutoExecute(tpl.auto_execute);
    setShiftWeekends(tpl.shift_weekends);
    setTplOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      platform,
      asset_id: Number(assetId || assets[0]?.id),
      tx_type: "buy",
      default_amount_eur: defaultAmount || "0",
      default_fees_eur: defaultFees || "0",
      reminder_enabled: reminderEnabled || autoExecute,
      reminder_day_of_month: reminderEnabled || autoExecute ? Number(reminderDay || 2) : null,
      auto_execute: autoExecute,
      shift_weekends: shiftWeekends,
    };
    if (editingTpl) {
      await apiFetch(`/api/templates/${editingTpl.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch("/api/templates", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    setEditingTpl(null);
    setName("");
    setTplOpen(false);
    onChanged();
  };

  const handleDeleteTemplate = async (id: number) => {
    if (!confirm("¿Eliminar esta operación recurrente?")) return;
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
      {/* Section 1: Native Web Push Price Alerts */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
            Alertas de precio
          </h2>
          {pushConfig && pushConfig.subscription_count > 0 && (
            <span className="text-[11px] text-[var(--pos)] font-medium">
              {pushConfig.subscription_count}{" "}
              {pushConfig.subscription_count === 1 ? "dispositivo" : "dispositivos"}
            </span>
          )}
        </div>

        <div className="ios-group p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[var(--label-primary)] flex items-center gap-2">
                {deviceSubscribed ? (
                  <BellRing className="h-4 w-4 text-[var(--pos)] shrink-0" />
                ) : (
                  <BellOff className="h-4 w-4 text-[var(--label-tertiary)] shrink-0" />
                )}
                <span>Notificaciones en este dispositivo</span>
              </div>
              <p className="text-[12px] text-[var(--label-secondary)] mt-0.5">
                Aviso push si un activo en cartera tiene un cambio brusco frente al cierre anterior.
              </p>
            </div>
          </div>

          {isIosBrowserNotStandalone && (
            <div className="rounded-xl bg-[var(--amber-bg)] text-[var(--amber)] px-3 py-2 text-[12px]">
              En iPhone, abre <strong>Finanzas</strong> desde el icono de tu pantalla de inicio para activar las notificaciones nativas.
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleToggleDevicePush()}
              className={`flex-1 py-2.5 px-4 rounded-full text-[13px] font-semibold transition cursor-pointer disabled:opacity-45 ${
                deviceSubscribed
                  ? "bg-[var(--bg-chip)] text-[var(--label-primary)]"
                  : "ios-btn-primary"
              }`}
            >
              {pushBusy
                ? "Procesando..."
                : deviceSubscribed
                ? "Desactivar en este dispositivo"
                : "Activar notificaciones"}
            </button>

            {deviceSubscribed && (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void handleTestPush()}
                className="py-2.5 px-3.5 rounded-full bg-[var(--bg-chip)] text-[13px] font-semibold text-[var(--label-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                title="Enviar notificación de prueba"
              >
                <Send className="h-3.5 w-3.5" />
                Probar
              </button>
            )}
          </div>

          {/* Thresholds Form */}
          <form onSubmit={handleSaveAlertConfig} className="pt-3 ios-hairline-t space-y-3">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[var(--label-primary)]">Umbrales de alerta (± %)</span>
              <label className="inline-flex items-center gap-2 text-[12px] text-[var(--label-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertsEnabled}
                  onChange={(e) => setAlertsEnabled(e.target.checked)}
                  className="accent-[var(--pos)]"
                />
                Motor activo
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Cripto (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  value={cryptoPct}
                  onChange={(e) => setCryptoPct(e.target.value)}
                  className="w-full ios-input px-2.5 py-2 text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Acciones (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  value={stockPct}
                  onChange={(e) => setStockPct(e.target.value)}
                  className="w-full ios-input px-2.5 py-2 text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">ETFs/Oro (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  value={etfPct}
                  onChange={(e) => setEtfPct(e.target.value)}
                  className="w-full ios-input px-2.5 py-2 text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Fondos (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  value={fundPct}
                  onChange={(e) => setFundPct(e.target.value)}
                  className="w-full ios-input px-2.5 py-2 text-[13px] tabular-nums"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Pausa (h)</label>
                <input
                  type="number"
                  min="1"
                  max="72"
                  value={cooldownH}
                  onChange={(e) => setCooldownH(e.target.value)}
                  className="w-full ios-input px-2.5 py-2 text-[13px] tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-[var(--label-tertiary)]">
                Revisión cada 15 min · repite antes solo si empeora +2,5 % extra.
              </span>
              <button
                type="submit"
                disabled={savingAlerts}
                className="px-3.5 py-1.5 rounded-full bg-[var(--bg-chip)] text-[12px] font-semibold text-[var(--label-primary)] hover:opacity-85 shrink-0 cursor-pointer disabled:opacity-45"
              >
                {savingAlerts ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>

          {pushMsg && <div className="text-[12px] text-[var(--pos)]">{pushMsg}</div>}
          {pushErr && <div className="text-[12px] text-[var(--neg)]">{pushErr}</div>}

          {pushConfig && pushConfig.recent_alerts.length > 0 && (
            <div className="pt-3 ios-hairline-t space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
                Últimas alertas enviadas
              </div>
              <div className="space-y-1.5">
                {pushConfig.recent_alerts.slice(0, 4).map((al) => (
                  <div
                    key={al.id}
                    className="flex items-center justify-between text-[12px] tabular-nums"
                  >
                    <span className="text-[var(--label-primary)] truncate pr-2">
                      {al.asset_name} ·{" "}
                      <span className="text-[var(--label-tertiary)]">{formatDate(al.triggered_at)}</span>
                    </span>
                    <span
                      className={`font-semibold shrink-0 ${
                        al.direction === "up" ? "text-[var(--pos)]" : "text-[var(--neg)]"
                      }`}
                    >
                      {formatPct(al.change_pct)} ({formatEur(al.price_eur, false)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Recurring Operations */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
            Operaciones recurrentes
          </h2>
          {assets.length > 0 && (
            <button
              onClick={openCreateTemplate}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--blue)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva
            </button>
          )}
        </div>

        {templates.length === 0 ? (
          <div className="ios-group p-5 text-[13px] text-[var(--label-secondary)]">
            Programa aportaciones mensuales automáticas (como tu plan de ahorro en Trade Republic): el servidor crea la compra y te avisa para ajustar las participaciones reales.
          </div>
        ) : (
          <div className="ios-group ios-divider">
            {templates.map((tpl) => (
              <div key={tpl.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[var(--label-primary)] flex items-center gap-2">
                    <span className="truncate">{tpl.name}</span>
                    {tpl.auto_execute ? (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--pos-bg)] text-[var(--pos)] text-[10px] font-semibold shrink-0">
                        Auto
                      </span>
                    ) : tpl.is_due_this_month ? (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--amber-bg)] text-[var(--amber)] text-[10px] font-semibold shrink-0">
                        Pendiente
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[12px] text-[var(--label-secondary)] mt-0.5 tabular-nums truncate">
                    {PLATFORM_LABELS[tpl.platform]} · {tpl.asset_name} · {formatEur(tpl.default_amount_eur, false)}
                  </div>
                  {tpl.auto_execute && tpl.reminder_day_of_month ? (
                    <div className="text-[11px] text-[var(--label-tertiary)] mt-0.5 flex items-center gap-1 tabular-nums">
                      <CalendarClock className="h-3 w-3 shrink-0" />
                      <span>
                        Día {tpl.reminder_day_of_month}
                        {tpl.shift_weekends ? " (hábil)" : ""}
                        {tpl.next_execution_date ? ` · Próx. ${formatDate(tpl.next_execution_date)}` : ""}
                      </span>
                    </div>
                  ) : tpl.reminder_enabled && tpl.reminder_day_of_month ? (
                    <div className="text-[11px] text-[var(--label-tertiary)] mt-0.5 flex items-center gap-1">
                      <Bell className="h-3 w-3" /> Recordatorio día {tpl.reminder_day_of_month}
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!tpl.auto_execute && (
                    <button
                      onClick={() => onUseTemplate(tpl)}
                      className="px-3 py-1.5 ios-btn-primary text-[12px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="h-3 w-3" /> Usar
                    </button>
                  )}
                  <button
                    onClick={() => openEditTemplate(tpl)}
                    className="p-2 rounded-full text-[var(--label-tertiary)] hover:text-[var(--label-primary)] cursor-pointer"
                    title="Editar"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => void handleDeleteTemplate(tpl.id)}
                    className="p-2 rounded-full text-[var(--label-tertiary)] hover:text-[var(--neg)] cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Appearance (iOS Settings style) */}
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

      {/* Section 4: Data & Export */}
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

      {/* Section 5: Account & Security */}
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
          style={backdropStyle}
          onClick={() => setTplOpen(false)}
        >
          <div
            ref={sheetRef}
            style={sheetStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-full sm:max-h-[90vh] flex flex-col will-change-transform"
          >
            <div data-sheet-handle="true" className="touch-none select-none">
              <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
              </div>
              <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
                <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">
                  {editingTpl ? "Editar operación recurrente" : "Nueva operación recurrente"}
                </h3>
                <button
                  onClick={() => setTplOpen(false)}
                  className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div ref={scrollRef} data-modal-scroll="true" className="overflow-y-auto overscroll-contain no-scrollbar">
              <form onSubmit={handleSaveTemplate} className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-3.5">
                <input
                  type="text"
                  required
                  placeholder="Nombre (ej. Plan de ahorro Oro)"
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
                  <div>
                    <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Importe (€)</label>
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder="50"
                      value={defaultAmount}
                      onChange={(e) => setDefaultAmount(e.target.value)}
                      className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--label-tertiary)] mb-1">Comisión (€)</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="0"
                      value={defaultFees}
                      onChange={(e) => setDefaultFees(e.target.value)}
                      className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                    />
                  </div>
                </div>

                <div className="rounded-2xl bg-[var(--bg-input)] p-3.5 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--label-primary)] cursor-pointer">
                    <span>Crear automáticamente y avisar por push</span>
                    <input
                      type="checkbox"
                      checked={autoExecute}
                      onChange={(e) => {
                        setAutoExecute(e.target.checked);
                        if (e.target.checked) setReminderEnabled(true);
                      }}
                      className="accent-[var(--pos)] h-4 w-4"
                    />
                  </label>

                  <div className="flex items-center justify-between text-[13px] text-[var(--label-secondary)]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      {!autoExecute && (
                        <input
                          type="checkbox"
                          checked={reminderEnabled}
                          onChange={(e) => setReminderEnabled(e.target.checked)}
                          className="accent-[var(--pos)]"
                        />
                      )}
                      <span>Ejecutar el día del mes</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      required={autoExecute}
                      disabled={!autoExecute && !reminderEnabled}
                      value={reminderDay}
                      onChange={(e) => setReminderDay(e.target.value)}
                      className="w-16 ios-input px-2.5 py-1.5 text-center text-[14px] tabular-nums disabled:opacity-40"
                    />
                  </div>

                  {autoExecute && (
                    <label className="flex items-center gap-2 text-[12px] text-[var(--label-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={shiftWeekends}
                        onChange={(e) => setShiftWeekends(e.target.checked)}
                        className="accent-[var(--pos)]"
                      />
                      <span>Si cae en fin de semana o festivo, pasar al siguiente día hábil</span>
                    </label>
                  )}
                </div>

                <button type="submit" className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer">
                  {editingTpl ? "Guardar cambios" : "Guardar operación recurrente"}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Sheet */}
      {pwdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
          style={backdropStyle}
          onClick={() => setPwdOpen(false)}
        >
          <div
            ref={sheetRef}
            style={sheetStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-full sm:max-h-[90vh] flex flex-col will-change-transform"
          >
            <div data-sheet-handle="true" className="touch-none select-none">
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
            </div>
            <div ref={scrollRef} data-modal-scroll="true" className="overflow-y-auto overscroll-contain no-scrollbar">
              <form onSubmit={handleChangePassword} className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-3.5">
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
        </div>
      )}
    </div>
  );
};
