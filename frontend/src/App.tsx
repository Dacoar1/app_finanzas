import React, { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./api/client";
import { Layout, type TabKey } from "./components/Layout";
import { TransactionModal } from "./components/TransactionModal";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { PrivacyProvider } from "./context/PrivacyContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AssetsPage } from "./pages/AssetsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LedgerPage } from "./pages/LedgerPage";
import { LoginPage } from "./pages/LoginPage";
import { PendingPage } from "./pages/PendingPage";
import { TemplatesPage } from "./pages/TemplatesPage";
import type { Asset, DashboardSummary, Template, Transaction } from "./types";

const AuthenticatedShell: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [dueReminders, setDueReminders] = useState<Template[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [prefillTemplate, setPrefillTemplate] = useState<Template | null>(null);

  const reloadAll = useCallback(async () => {
    const [sum, asList, tplList, dueList] = await Promise.all([
      apiFetch<DashboardSummary>("/api/dashboard/summary"),
      apiFetch<Asset[]>("/api/assets"),
      apiFetch<Template[]>("/api/templates"),
      apiFetch<Template[]>("/api/templates/due-reminders"),
    ]);
    setSummary(sum);
    setAssets(asList);
    setTemplates(tplList);
    setDueReminders(dueList);
    setRefreshSignal((s) => s + 1);
  }, []);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  const handleRefreshQuotes = async () => {
    setRefreshingQuotes(true);
    try {
      await apiFetch("/api/assets/refresh-quotes?force=true", { method: "POST" });
      await reloadAll();
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const openNewTx = () => {
    setEditingTx(null);
    setPrefillTemplate(null);
    setTxModalOpen(true);
  };

  const openUseTemplate = (tpl: Template) => {
    setEditingTx(null);
    setPrefillTemplate(tpl);
    setTxModalOpen(true);
  };

  const openEditTx = (tx: Transaction) => {
    setPrefillTemplate(null);
    setEditingTx(tx);
    setTxModalOpen(true);
  };

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      pendingCount={summary?.pending_count ?? 0}
      unreviewedCount={summary?.unreviewed_count ?? 0}
      refreshing={refreshingQuotes}
      onRefreshQuotes={() => void handleRefreshQuotes()}
      onOpenNewTx={openNewTx}
    >
      {activeTab === "dashboard" && (
        <DashboardPage
          summary={summary}
          dueReminders={dueReminders}
          onUseTemplate={openUseTemplate}
        />
      )}
      {activeTab === "ledger" && (
        <LedgerPage
          refreshSignal={refreshSignal}
          onEditTx={openEditTx}
          onChanged={() => void reloadAll()}
        />
      )}
      {activeTab === "pending" && (
        <PendingPage
          assets={assets}
          refreshSignal={refreshSignal}
          onResolved={() => void reloadAll()}
        />
      )}
      {activeTab === "assets" && (
        <AssetsPage assets={assets} onChanged={() => void reloadAll()} />
      )}
      {activeTab === "templates" && (
        <TemplatesPage
          templates={templates}
          assets={assets}
          onChanged={() => void reloadAll()}
          onUseTemplate={openUseTemplate}
        />
      )}

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        onSaved={() => void reloadAll()}
        assets={assets}
        templates={templates}
        editingTx={editingTx}
        prefillTemplate={prefillTemplate}
      />
    </Layout>
  );
};

const RootGate: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-[var(--text-muted)]">
        Iniciando sesión segura...
      </div>
    );
  }
  return user ? <AuthenticatedShell /> : <LoginPage />;
};

export const App: React.FC = () => (
  <ThemeProvider>
    <AuthProvider>
      <PrivacyProvider>
        <RootGate />
      </PrivacyProvider>
    </AuthProvider>
  </ThemeProvider>
);

export default App;
