"use client";

import { Fragment } from "react";
import { parseChangelogNote } from "@/domain/changelog";
import "./note-text.css";

/**
 * Tek satırlık sürüm notu metnini konu vurgusu, kısayol tuşu ve komut
 * biçimlendirmesiyle sunar.
 */
export function ChangelogNoteText({ text }: { text: string }) {
  const { lead, body } = parseChangelogNote(text);
  return (
    <>
      {lead && (
        <>
          <strong className="changelog-note-lead">{lead}:</strong>{" "}
        </>
      )}
      {body.map((segment, index) => {
        if (segment.kind === "kbd") {
          return <kbd className="changelog-kbd" key={index}>{segment.value}</kbd>;
        }
        if (segment.kind === "code") {
          return <code className="changelog-code" key={index}>{segment.value}</code>;
        }
        return <Fragment key={index}>{segment.value}</Fragment>;
      })}
    </>
  );
}
