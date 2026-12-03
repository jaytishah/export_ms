import { APP_NAME } from '@jahaaz/shared';

const SAMPLE = [
  ['Shipment', 'SHP-001'],
  ['ITC-HS', '6907 21 00'],
  ['Port of loading', 'INMUN1 Mundra'],
  ['Gross weight', '14,000.000 kg'],
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(420px,520px)]">
      <aside className="hidden flex-col justify-between bg-navy-900 p-10 text-navy-100 lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold text-white">
          <span aria-hidden className="inline-block size-3 rotate-45 bg-accent-700" /> {APP_NAME}
        </div>
        <div className="max-w-md space-y-5">
          <p className="font-display text-[34px] leading-tight font-semibold text-white">From enquiry to realisation, every export on one record.</p>
          <div className="grid grid-cols-2 gap-4" aria-hidden>
            {SAMPLE.map(([label, value]) => (
              <div key={label} className="docfield !border-navy-700 !bg-navy-800">
                <span className="docfield-label !bg-navy-800 !text-navy-300">{label}</span>
                <div className="docfield-value text-white">{value}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-navy-300">Regulatory values in this build are labelled samples. Verify before go-live.</p>
      </aside>
      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
