import React, { useState } from "react";
import { Lock, Monitor, Moon, Sun, TrendingUp } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { mode, cycleTheme } = useTheme();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de inicio de sesión");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center px-4">
      <div className="ambient-canvas" aria-hidden="true" />

      <button
        type="button"
        onClick={cycleTheme}
        className="fixed top-5 right-5 z-20 lg-pill-btn rounded-full p-2.5 cursor-pointer"
        title="Cambiar tema Claro / Oscuro / Auto"
      >
        {mode === "light" ? (
          <Sun className="h-4 w-4 text-amber-500" />
        ) : mode === "dark" ? (
          <Moon className="h-4 w-4 text-sky-400" />
        ) : (
          <Monitor className="h-4 w-4" />
        )}
      </button>

      <div className="relative z-10 w-full max-w-sm rounded-[32px] lg-sheet p-8">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="h-16 w-16 rounded-[22px] bg-gradient-to-br from-emerald-400 via-teal-500 to-sky-500 flex items-center justify-center shadow-xl shadow-emerald-500/30 mb-4">
            <TrendingUp className="h-8 w-8 text-white stroke-[2.4]" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Mis Inversiones
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1.5">
            MyInvestor · Trade Republic · Crypto.com
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="username"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Usuario
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full content-input px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Contraseña
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full content-input px-3.5 py-2.5 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-xs text-[var(--accent-negative)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-full lg-primary-btn font-semibold text-sm cursor-pointer disabled:opacity-50 mt-2"
          >
            <Lock className="h-4 w-4" />
            {loading ? "Verificando..." : "Entrar"}
          </button>
        </form>
      </div>
    </div>
  );
};
