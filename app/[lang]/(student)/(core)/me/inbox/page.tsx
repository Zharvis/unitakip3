import { pageTitle } from "@/lib/i18n/server";
import { SharedInboxPage } from "@/app/[lang]/inbox-shared";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/me/inbox">;

export default function StudentInboxPage({ searchParams }: Props) {
  return <SharedInboxPage searchParams={searchParams} shell="student" />;
}
