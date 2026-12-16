import { Suspense } from "react";
import { AdministrationNav } from "@/components/administration-nav";
import { isFacilityAdminRole } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import { administrationCategories } from "@/modules/registry";

/**
 * Administration (Staff): its categories as a sub-navigation above the page. The Users category
 * is listed for admins only; each page checks access itself.
 */
export default function AdministrationLayout({ children }: LayoutProps<"/[lang]/administration">) {
  return (
    <>
      <Suspense fallback={<div aria-hidden className="mb-4 h-9" />}>
        <Categories />
      </Suspense>
      {children}
    </>
  );
}

async function Categories() {
  const { staff } = await requireStaff();
  return <AdministrationNav categories={administrationCategories(isFacilityAdminRole(staff.role))} />;
}
