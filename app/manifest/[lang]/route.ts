import { locales } from "@/lib/i18n/config";
import { isSupportedLocale, loadI18nForLocale } from "@/lib/i18n/load";
import { webManifest } from "@/lib/web-manifest";
import { installShortcuts } from "@/modules/registry";

/** One web app manifest per language, linked from the root layout (lib/web-manifest.ts). */
export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function GET(_request: Request, { params }: RouteContext<"/manifest/[lang]">) {
  const { lang } = await params;
  if (!isSupportedLocale(lang)) return new Response(null, { status: 404 });
  return Response.json(webManifest(await loadI18nForLocale(lang), installShortcuts), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
