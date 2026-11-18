import { LegalPage } from "@/components/legal-page";
import { pageTitle } from "@/lib/i18n/server";

export const generateMetadata = pageTitle("legal.terms.title");

export default function TermsPage() {
  return (
    <LegalPage
      page="terms"
      sections={["access", "use", "data", "availability", "liability", "privacy", "changes"]}
    />
  );
}
