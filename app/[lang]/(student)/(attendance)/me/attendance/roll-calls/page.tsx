/**
 * The Roll calls list in the Student account's shell, for a Roll call taker (ADR 0008). The proxy
 * serves `/attendance` from here to anyone who isn't staff, so the URL stays `/attendance`; the page
 * itself is the staff one, which checks access (requireRollCallAccess).
 */
export { default, generateMetadata } from "@/app/[lang]/(staff)/(attendance)/attendance/page";
