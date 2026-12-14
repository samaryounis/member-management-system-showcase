import { BrandLogo } from "@/components/common/brand-logo";
import { GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";

/** Centered layout for the login and forced password-change screens (no sidebar). Light page, white card (SPEC §3). */
export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <BrandLogo height={120} priority />
        <p className="mt-4 text-sm text-muted-foreground">محافظة {GOVERNORATE_NAME}</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground">نظام عضوية {PARTY_NAME}</h1>
      </div>
      <div className="w-full max-w-sm">{children}</div>
      <p className="mt-8 text-center text-xs text-muted-foreground">
        نظام داخلي للعاملين المصرح لهم فقط. جميع العمليات مسجلة.
      </p>
    </main>
  );
}
