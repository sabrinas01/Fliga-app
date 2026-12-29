import { AlertCircle, Check, Receipt, Users } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  pendingInviteCode: string | null;
  loading: boolean;
  error: string | null;
  onSignIn: () => void;
  onOpenPrivacy: () => void;
}

export function AuthScreen({
  pendingInviteCode,
  loading,
  error,
  onSignIn,
  onOpenPrivacy,
}: AuthScreenProps) {
  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      <header className="w-full border-b border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Fliga
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600">
            <a href="#como-funciona" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Cómo funciona
            </a>
            <a href="#reglas" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              División justa
            </a>
          </nav>
          <button
            type="button"
            onClick={onSignIn}
            disabled={loading}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? 'Ingresando…' : 'Entrar con Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-10 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            {/* Left column: Value prop & Sign-in CTA */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              {pendingInviteCode && (
                <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 flex items-start gap-3">
                  <Users className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                  <div className="text-sm text-blue-950 leading-relaxed">
                    <p className="font-semibold">
                      Tenés una invitación lista para unirte a una familia
                    </p>
                    <p className="text-blue-800 mt-0.5">
                      Código detectado:{' '}
                      <span className="font-mono font-semibold tracking-wider">
                        {pendingInviteCode}
                      </span>
                      . Iniciá sesión con Google para confirmar tu ingreso.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <p className="text-sm font-medium text-blue-700">
                  Cuentas claras para compras en familia
                </p>
                <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.12] max-w-2xl">
                  Dividí el ticket del súper en menos de dos minutos
                </h1>
                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  Subí la foto o el PDF de la compra conjunta. Fliga lee los
                  productos, cada integrante tilda lo suyo desde su celular y ve
                  al instante cuánto transferir a quien pagó.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 flex items-start gap-2.5 max-w-md">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={loading}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60 text-white font-medium text-sm sm:text-base inline-flex items-center justify-center gap-3 shadow-sm transition-all whitespace-nowrap touch-manipulation"
                  >
                    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#FFFFFF"
                        d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.69 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.88s2.59-5.88 5.76-5.88c1.81 0 3.02.77 3.71 1.43l2.53-2.45C16.79 4.14 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.55s4.01 9.35 8.97 9.35c5.18 0 8.61-3.64 8.61-8.77 0-.59-.07-1.36-.17-2.03h.74z"
                      />
                    </svg>
                    {loading ? 'Conectando con Google…' : 'Continuar con Google'}
                  </button>
                  <PWAInstallButton variant="inline" />
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Datos privados por familia · Acceso solo por invitación ·{' '}
                  <a
                    href="/privacidad"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPrivacy();
                    }}
                    className="underline hover:text-slate-700 transition-colors"
                  >
                    Política de privacidad
                  </a>
                </p>
              </div>
            </div>

            {/* Right column: Concrete receipt-splitting preview card */}
            <div
              id="como-funciona"
              className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between space-y-6"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Supermercado Los Gemelos
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pagó Mamá · 3 productos de ejemplo
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                    <Receipt className="w-4 h-4" />
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          Galletitas surtidas × 2
                        </p>
                        <p className="text-xs text-slate-500">
                          Sabri · Matías (mitad cada uno)
                        </p>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 shrink-0">
                      $3.600
                    </span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          Shampoo 400 ml
                        </p>
                        <p className="text-xs text-slate-500">Sabri</p>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 shrink-0">
                      $5.400
                    </span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-lg border border-slate-300 bg-white shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          Aceite de girasol 1,5 L
                        </p>
                        <p className="text-xs text-slate-500">
                          Mamá (quien pagó · $0 deuda)
                        </p>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 shrink-0">
                      $3.100
                    </span>
                  </div>
                </div>
              </div>

              <div
                id="reglas"
                className="rounded-xl bg-[#F5F7FA] p-4 space-y-2 border border-slate-200/70"
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">Sabri le transfiere a Mamá</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700">
                    $7.200
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">Matías le transfiere a Mamá</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    $1.800
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
