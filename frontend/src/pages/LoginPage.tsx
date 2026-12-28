import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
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
      setError(err instanceof Error ? err.message : "Credenciales incorrectas");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[var(--bg-canvas)] px-6">
      <div className="w-full max-w-[340px] mx-auto space-y-8">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[var(--label-primary)] leading-tight">
            Finanzas
          </h1>
          <p className="text-[14px] text-[var(--label-secondary)] mt-1">
            Inicia sesión para consultar tu cartera.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="ios-group ios-divider">
            <div className="px-4 py-3">
              <label htmlFor="username" className="block text-[11px] font-medium text-[var(--label-tertiary)] mb-0.5">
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
                className="w-full bg-transparent text-[15px] text-[var(--label-primary)] focus:outline-none"
              />
            </div>

            <div className="px-4 py-3">
              <label htmlFor="password" className="block text-[11px] font-medium text-[var(--label-tertiary)] mb-0.5">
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
                className="w-full bg-transparent text-[15px] text-[var(--label-primary)] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="text-[13px] text-[var(--neg)] px-1">{error}</div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer disabled:opacity-40"
          >
            {loading ? "Entrando..." : "Continuar"}
          </button>
        </form>
      </div>
    </div>
  );
};
