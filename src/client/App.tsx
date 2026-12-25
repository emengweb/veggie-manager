import React, { useEffect, useState } from "react";
import {
  BarChart3,
  Calendar,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Plus,
  Settings,
  Sprout,
  Users,
} from "lucide-react";
import type { Account, AppSettings, Cycle, Tag } from "../server/types";
import { apiFetch } from "./api";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { CalendarPlanPage } from "./pages/CalendarPlanPage";
import { CyclesPage } from "./pages/CyclesPage";
import { AccountsPage } from "./pages/AccountsPage";
import { FinancePage } from "./pages/FinancePage";
import { SettingsPage } from "./pages/SettingsPage";
import { PlantModal } from "./components/PlantModal";
import { AccountFormModal } from "./components/AccountFormModal";
import { SellModal } from "./components/SellModal";

type TabId =
  | "dashboard"
  | "calendar"
  | "cycles"
  | "accounts"
  | "finance"
  | "settings";

const NAV_ITEMS: { id: TabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "总览首页", shortLabel: "首页", icon: <LayoutDashboard className="h-5 w-5" /> },
  { id: "calendar", label: "日历与计划", shortLabel: "日历", icon: <Calendar className="h-5 w-5" /> },
  { id: "cycles", label: "菜品周期", shortLabel: "周期", icon: <ListChecks className="h-5 w-5" /> },
  { id: "accounts", label: "账号列表", shortLabel: "账号", icon: <Users className="h-5 w-5" /> },
  { id: "finance", label: "收支统计", shortLabel: "收支", icon: <BarChart3 className="h-5 w-5" /> },
  { id: "settings", label: "系统设置", shortLabel: "设置", icon: <Settings className="h-5 w-5" /> },
];

export const App: React.FC = () => {
  const [authChecked, setAuthChecked] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("dashboard");
  const [refreshKey, setRefreshKey] = useState(0);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [nextCode, setNextCode] = useState("#001");
  const [tags, setTags] = useState<Tag[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  // Modals
  const [plantModalOpen, setPlantModalOpen] = useState(false);
  const [plantInitialDate, setPlantInitialDate] = useState<string | undefined>();
  const [editingCycle, setEditingCycle] = useState<Cycle | null>(null);
  const [sellingCycle, setSellingCycle] = useState<Cycle | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  useEffect(() => {
    apiFetch<{ authenticated: boolean; user?: { username: string } }>(
      "/api/auth/me"
    )
      .then((res) => {
        if (res.authenticated && res.user) setUsername(res.user.username);
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  const loadSharedData = () => {
    Promise.all([
      apiFetch<{ accounts: Account[]; next_code: string }>("/api/accounts"),
      apiFetch<{ tags: Tag[] }>("/api/tags"),
      apiFetch<{ settings: AppSettings }>("/api/settings"),
    ])
      .then(([accRes, tagRes, setRes]) => {
        setAccounts(accRes.accounts);
        setNextCode(accRes.next_code);
        setTags(tagRes.tags);
        setSettings(setRes.settings);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (username) loadSharedData();
  }, [username, refreshKey]);

  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  const handleLogout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUsername(null);
  };

  const handleRenewCycle = async (cycle: Cycle) => {
    if (
      !confirm(
        `确认对 ${cycle.account_code} ${cycle.account_name} 一键续期 1 个月？（原周期将归档为「已续期」，自动生成下月同日新周期）`
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/cycles/${cycle.id}/renew`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      showToast("已自动续期 1 个月");
      bumpRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "续期失败");
    }
  };

  const handleMuteCycle = async (cycle: Cycle) => {
    try {
      await apiFetch(`/api/cycles/${cycle.id}`, {
        method: "PUT",
        body: JSON.stringify({ muted: true }),
      });
      showToast("已静音该周期提醒");
      bumpRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        正在加载...
      </div>
    );
  }

  if (!username) {
    return <LoginPage onSuccess={(u) => setUsername(u)} />;
  }

  const currencySymbol = settings?.currency_symbol || "¥";

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 bg-slate-900 text-slate-200">
        <div className="flex items-center gap-2.5 px-5 py-5 border-b border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white">
            <Sprout className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">种菜管理器</div>
            <div className="text-[11px] text-slate-400">Veggie Manager</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <button
            onClick={() => {
              setEditingCycle(null);
              setPlantInitialDate(undefined);
              setPlantModalOpen(true);
            }}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-white hover:bg-emerald-400 transition"
          >
            <Plus className="h-4 w-4" />
            快速种菜
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出 ({username})
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Sprout className="h-4 w-4" />
          </div>
          <span className="font-bold text-sm text-slate-900">种菜管理器</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setEditingCycle(null);
              setPlantInitialDate(undefined);
              setPlantModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            种菜
          </button>
          <button
            onClick={handleLogout}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            title="退出登录"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-56 pb-20 md:pb-8">
        <div className="max-w-6xl mx-auto p-3.5 sm:p-6">
          {tab === "dashboard" && (
            <DashboardPage
              refreshKey={refreshKey}
              onPlantNow={(d) => {
                setEditingCycle(null);
                setPlantInitialDate(d);
                setPlantModalOpen(true);
              }}
              onSellCycle={setSellingCycle}
              onRenewCycle={handleRenewCycle}
              onMuteCycle={handleMuteCycle}
              onNavigate={(t) => setTab(t as TabId)}
              onToast={showToast}
            />
          )}

          {tab === "calendar" && (
            <CalendarPlanPage
              refreshKey={refreshKey}
              onPlantOnDate={(d) => {
                setEditingCycle(null);
                setPlantInitialDate(d);
                setPlantModalOpen(true);
              }}
              onToast={showToast}
            />
          )}

          {tab === "cycles" && (
            <CyclesPage
              refreshKey={refreshKey}
              currencySymbol={currencySymbol}
              accounts={accounts}
              tags={tags}
              onTagsChanged={loadSharedData}
              onEditAccount={setEditingAccount}
              onNewCycle={() => {
                setEditingCycle(null);
                setPlantInitialDate(undefined);
                setPlantModalOpen(true);
              }}
              onEditCycle={(c) => {
                setEditingCycle(c);
                setPlantInitialDate(undefined);
                setPlantModalOpen(true);
              }}
              onSellCycle={setSellingCycle}
              onRenewCycle={handleRenewCycle}
              onToast={showToast}
            />
          )}

          {tab === "accounts" && (
            <AccountsPage
              refreshKey={refreshKey}
              onChanged={bumpRefresh}
              onToast={showToast}
            />
          )}

          {tab === "finance" && (
            <FinancePage refreshKey={refreshKey} onToast={showToast} />
          )}

          {tab === "settings" && (
            <SettingsPage
              onSettingsUpdated={(s) => {
                setSettings(s);
                bumpRefresh();
              }}
              onToast={showToast}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center py-2 text-[10px] font-medium transition ${
                  active ? "text-emerald-600" : "text-slate-500"
                }`}
              >
                <div className="scale-90">{item.icon}</div>
                <span className="mt-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Plant / Edit Cycle Modal */}
      {plantModalOpen && settings && (
        <PlantModal
          initialDate={plantInitialDate}
          editingCycle={editingCycle}
          accounts={accounts}
          nextCode={nextCode}
          tags={tags}
          settings={settings}
          onTagsChanged={loadSharedData}
          onClose={() => {
            setPlantModalOpen(false);
            setEditingCycle(null);
          }}
          onSuccess={bumpRefresh}
          onToast={showToast}
        />
      )}

      {/* Sell Modal */}
      {sellingCycle && (
        <SellModal
          cycle={sellingCycle}
          currencySymbol={currencySymbol}
          onClose={() => setSellingCycle(null)}
          onSuccess={bumpRefresh}
          onToast={showToast}
        />
      )}

      {/* Account Edit Modal (from CyclesPage or elsewhere) */}
      {editingAccount && (
        <AccountFormModal
          account={editingAccount}
          nextCode={nextCode}
          onClose={() => setEditingAccount(null)}
          onSaved={bumpRefresh}
          onToast={showToast}
        />
      )}

      {/* Global Toast */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-slate-900/95 px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};
