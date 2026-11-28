import { getTranslations } from "next-intl/server";
import { SignUpForm } from "@/components/sign-up-form";
import { AUTH_LOCALE } from "@/lib/auth-labels";

export default async function Page() {
  const t = await getTranslations({ locale: AUTH_LOCALE, namespace: "Auth" });
  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <SignUpForm googleLabel={t("google")} orLabel={t("or")} />
      </div>
    </div>
  );
}
