import { LegalPage } from "@/components/legal-page";
import { pageTitle } from "@/lib/i18n/server";

export const generateMetadata = pageTitle("legal.privacy.title");

export default function PrivacyPage() {
  return (
    <LegalPage
      page="privacy"
      sections={["collect", "use", "sharing", "storage", "cookies", "retention", "rights", "changes"]}
    />
  );
}
