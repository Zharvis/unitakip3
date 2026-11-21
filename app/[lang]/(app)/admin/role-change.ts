import type { Database } from "@/lib/database.types";

export type Role = Database["public"]["Enums"]["app_role"];

/** One account's new role; `studentId` is the linked Student for student accounts, else null. */
export type RoleChange = { id: string; role: Role; studentId: number | null };
