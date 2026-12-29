import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';

interface PrivacyPolicyProps {
  onBack: () => void;
}

export function PrivacyPolicy({ onBack }: PrivacyPolicyProps) {
  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] -ml-2 px-2 rounded-xl text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-2 transition-colors touch-manipulation"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Fliga
          </button>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Fliga
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 text-slate-700 leading-relaxed">
          <div className="space-y-2 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
              <ShieldCheck className="w-4 h-4" />
              Política de Privacidad
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              Política de Privacidad de Fliga
            </h1>
            <p className="text-xs text-slate-500">
              Última actualización: diciembre de 2026
            </p>
          </div>

          <section className="space-y-2 text-sm">
            <h2 className="font-display text-base font-bold text-slate-900">
              1. Información que recopilamos
            </h2>
            <p>
              Fliga utiliza únicamente los datos indispensables para permitirte
              dividir tickets de compra con tu familia:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Cuenta de Google:</strong> nombre visible, correo
                electrónico y foto de perfil provistos al iniciar sesión con
                Google mediante Firebase Authentication.
              </li>
              <li>
                <strong>Grupos familiares:</strong> nombre de la familia, código
                de invitación y lista de integrantes que aceptaron unirse.
              </li>
              <li>
                <strong>Tickets y compras:</strong> nombre del comercio, fecha,
                productos, montos, quién pagó, selecciones de cada integrante y
                la imagen o archivo PDF del comprobante cargado voluntariamente.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="font-display text-base font-bold text-slate-900">
              2. Cómo usamos los datos y acceso a la cámara
            </h2>
            <p>
              Cuando subís una foto o PDF de un ticket, el archivo se envía de
              forma cifrada (HTTPS) a nuestro servidor únicamente para extraer
              los productos y precios automáticamente y mostrar el comprobante a
              los integrantes de tu misma familia. Fliga accede a la cámara o
              galería solo cuando elegís cargar un ticket.
            </p>
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="font-display text-base font-bold text-slate-900">
              3. Privacidad por familia y terceros
            </h2>
            <div className="rounded-xl bg-[#F5F7FA] border border-slate-200/80 p-4 flex items-start gap-3">
              <Lock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-slate-700">
                Cada familia es privada. Solo las personas que cuentan con el
                enlace o código de invitación pueden acceder a los tickets y
                montos de ese grupo. No vendemos datos personales ni mostramos
                publicidad de terceros.
              </p>
            </div>
            <p>
              La autenticación y el almacenamiento en tiempo real operan sobre
              infraestructura de Google Firebase bajo conexiones cifradas en
              tránsito.
            </p>
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="font-display text-base font-bold text-slate-900">
              4. Retención y eliminación de datos
            </h2>
            <p>
              Podés eliminar tickets y sus comprobantes adjuntos directamente
              desde la aplicación en cualquier momento. Si deseás solicitar la
              eliminación completa de tu cuenta y datos asociados, escribinos al
              correo de soporte publicado en la ficha de Google Play Store.
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
