import { pageTitle } from "@/lib/i18n/server";
import { SharedInboxPage } from "@/app/[lang]/inbox-shared";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/guest/inbox">;

export default function GuestInboxPage({ searchParams }: Props) {
  return <SharedInboxPage searchParams={searchParams} shell="guest" />;
}
