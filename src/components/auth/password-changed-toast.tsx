"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

/** Shows a one-time success toast after a password change, then removes ?passwordChanged=1 from the URL. */
export function PasswordChangedToast() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    toast.success("تم تغيير كلمة المرور بنجاح");
    router.replace(pathname);
  }, [router, pathname]);
  return null;
}
