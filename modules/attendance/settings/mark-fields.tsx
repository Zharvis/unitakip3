"use client";

import { useState } from "react";
import { input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { suggestMarkCode } from "../marking";

/**
 * A Roll call mark's name and code in its Settings editor. Adding a mark (no `entry`), the code
 * follows the suggestion from the name until the admin types one of their own; an existing mark's
 * code is the admin's own, so renaming it leaves the code alone. The code field has no `maxLength`:
 * it counts UTF-16 units, and a valid code may be two astral characters; saving checks the length.
 */
export function MarkFields({
  entry,
  takenCodes = [],
  nameCaption,
  namePlaceholder,
}: {
  entry?: { name: string; code: string };
  takenCodes?: readonly string[];
  nameCaption: string;
  namePlaceholder?: string;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState(entry?.code ?? "");
  const [codeTouched, setCodeTouched] = useState(entry !== undefined);

  return (
    <>
      <label className={label}>
        {nameCaption}
        <input
          name="name"
          required
          defaultValue={entry?.name}
          placeholder={namePlaceholder}
          onChange={(e) => !codeTouched && setCode(suggestMarkCode(e.target.value, takenCodes))}
          className={input}
        />
      </label>
      <label className={`${label} w-20`}>
        {t("attendance.settings.code")}
        <input
          name="code"
          required
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setCodeTouched(true);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t("attendance.settings.codePlaceholder")}
          className={`${input} font-semibold lowercase`}
        />
      </label>
    </>
  );
}
